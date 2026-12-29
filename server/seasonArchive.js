const { getLeagueData } = require("./getLeagueData");
const { trimLeagueData } = require("./trimLeagueData");
const { getTrades } = require("./getTrades");
const { readStoredRankings } = require("./rankingsStore");
const {
  FIRST_ARCHIVABLE_SEASON,
  readKey,
  writeKey,
  readArchive,
  writeArchive
} = require("./archiveStore");

const LEAGUE_VIEWS = ["mTeam", "mMatchupScore", "mSettings"];
const DEFAULT_FINAL_WEEK = 17;
// Leave time for NFL stat corrections before freezing the scores.
const GRACE_MS = 3 * 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const TRADE_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const NON_STARTER_SLOTS = new Set([20, 21]);

let lastCheck = 0;
let lastTradeBackup = 0;
let inFlight = null;

function finalWeek(data) {
  const periods = Object.keys(
    data?.settings?.scheduleSettings?.matchupPeriods || {}
  ).map(Number);
  return Math.max(DEFAULT_FINAL_WEEK, ...periods.filter(Number.isFinite));
}

function isSeasonComplete(data) {
  const teams = data?.teams || [];
  const week = finalWeek(data);
  const games = (data?.schedule || []).filter(
    (m) => m.matchupPeriodId === week
  );
  if (!teams.length || !games.length) return false;

  const played = games.filter((m) => m.home?.teamId && m.away?.teamId);
  if (!played.length) return false;
  if (played.some((m) => !m.winner || m.winner === "UNDECIDED")) return false;

  const scored = new Set();
  for (const game of games) {
    for (const side of [game.home, game.away]) {
      if (side?.teamId && typeof side.totalPoints === "number") {
        scored.add(side.teamId);
      }
    }
  }
  return teams.every((team) => scored.has(team.id));
}

/** Same scoring the live cards use in src/buildTeamCardStats.js. */
function weekPoints(entry, week, pointsByStatId) {
  const actual = (entry?.playerPoolEntry?.player?.stats || []).find(
    (stat) =>
      stat.scoringPeriodId === week &&
      stat.statSourceId === 0 &&
      stat.statSplitTypeId === 1
  );
  if (!actual) return null;
  if (pointsByStatId.size && actual.stats && typeof actual.stats === "object") {
    let total = 0;
    let scored = false;
    for (const [statId, value] of Object.entries(actual.stats)) {
      const points = pointsByStatId.get(Number(statId));
      if (points == null || typeof value !== "number") continue;
      total += points * value;
      scored = true;
    }
    if (scored) return total;
  }
  return actual.appliedTotal ?? null;
}

function compactStarters(entries, week, pointsByStatId) {
  const starters = [];
  for (const entry of entries || []) {
    if (typeof entry?.lineupSlotId !== "number") continue;
    if (NON_STARTER_SLOTS.has(entry.lineupSlotId)) continue;
    const points = weekPoints(entry, week, pointsByStatId);
    if (points == null) continue;
    starters.push({
      slot: entry.lineupSlotId,
      id: entry.playerId,
      name: entry.playerPoolEntry?.player?.fullName || "Unknown",
      points
    });
  }
  return starters;
}

async function fetchWeekRosters(season, week, teamIds, pointsByStatId) {
  const rosters = {};
  const box = await getLeagueData(season, ["mBoxscore"], week);
  for (const game of box.schedule || []) {
    if (game.matchupPeriodId !== week) continue;
    for (const side of [game.home, game.away]) {
      const entries = side?.rosterForCurrentScoringPeriod?.entries;
      if (side?.teamId && entries?.length) {
        rosters[side.teamId] = compactStarters(entries, week, pointsByStatId);
      }
    }
  }
  if (teamIds.some((id) => !rosters[id])) {
    const full = await getLeagueData(season, ["mRoster"], week);
    for (const team of full.teams || []) {
      if (!rosters[team.id]) {
        rosters[team.id] = compactStarters(
          team.roster?.entries,
          week,
          pointsByStatId
        );
      }
    }
  }
  return rosters;
}

async function backupTrades(season, trades) {
  if (!trades?.length) return;
  if (Date.now() - lastTradeBackup < TRADE_BACKUP_INTERVAL_MS) return;
  lastTradeBackup = Date.now();
  try {
    const key = `${season}-trades.json`;
    const saved = await readKey(key);
    if (!saved || saved.length <= trades.length) await writeKey(key, trades);
  } catch (error) {
    console.error("Trade backup failed:", error.message);
  }
}

async function tradesForArchive(season) {
  // ESPN eventually deletes trade history, so fall back to the in-season copy.
  const saved = (await readKey(`${season}-trades.json`)) || [];
  try {
    const trades = await getTrades(season);
    return trades.length >= saved.length ? trades : saved;
  } catch (error) {
    if (saved.length) return saved;
    throw error;
  }
}

async function buildArchive(season, data) {
  const league = trimLeagueData(data);
  const pointsByStatId = new Map();
  for (const item of league.settings.scoringSettings.scoringItems) {
    if (item?.statId == null || typeof item.points !== "number") continue;
    pointsByStatId.set(Number(item.statId), item.points);
  }

  const teamIds = league.teams.map((team) => team.id);
  const weeks = Array.from({ length: finalWeek(data) }, (_, i) => i + 1);
  const rosters = {};
  const tradesPromise = tradesForArchive(season);
  tradesPromise.catch(() => {});
  for (let i = 0; i < weeks.length; i += 6) {
    await Promise.all(
      weeks.slice(i, i + 6).map(async (week) => {
        rosters[week] = await fetchWeekRosters(
          season,
          week,
          teamIds,
          pointsByStatId
        );
      })
    );
  }
  const trades = await tradesPromise;

  // Points are precomputed, so the client reads appliedTotal directly.
  league.settings.scoringSettings.scoringItems = [];
  league.teams = league.teams.map(({ roster, ...team }) => team);
  for (const game of league.schedule) {
    for (const side of [game.home, game.away]) {
      if (side) delete side.totalPointsLive;
    }
  }

  return {
    season,
    archivedAt: new Date().toISOString(),
    league,
    rosters,
    trades
  };
}

/** Rebuild the /league response shape for one week of an archived season. */
function archivedLeagueData(archive, week) {
  const rosters = (week != null && archive.rosters[week]) || {};
  return {
    ...archive.league,
    archived: true,
    teams: archive.league.teams.map((team) => ({
      ...team,
      roster: {
        entries: (rosters[team.id] || []).map((player) => ({
          lineupSlotId: player.slot,
          playerId: player.id,
          playerPoolEntry: {
            player: {
              id: player.id,
              fullName: player.name,
              stats: [
                {
                  scoringPeriodId: Number(week),
                  statSourceId: 0,
                  statSplitTypeId: 1,
                  appliedTotal: player.points
                }
              ]
            }
          }
        }))
      }
    }))
  };
}

async function archiveIfComplete(season, data, now = Date.now()) {
  if (season < FIRST_ARCHIVABLE_SEASON) return { season, status: "skipped" };
  if (await readArchive(season)) return { season, status: "archived" };

  const league = data || (await getLeagueData(season, LEAGUE_VIEWS));
  if (!isSeasonComplete(league)) return { season, status: "in-progress" };

  const longOver = now >= Date.UTC(season + 1, 1, 1);
  if (!longOver) {
    const key = `${season}-completed.json`;
    let completed = await readKey(key);
    if (!completed) {
      completed = { at: now };
      await writeKey(key, completed);
    }
    if (now - completed.at < GRACE_MS) return { season, status: "waiting" };
  }

  await writeArchive(await buildArchive(season, league));
  return { season, status: "archived" };
}

async function runSeasonMaintenance() {
  const { currentYear } = await readStoredRankings({ strict: true });
  const season = Number(currentYear);
  const result = await archiveIfComplete(season);
  if (result.status !== "archived" && result.status !== "skipped") {
    await backupTrades(season, await getTrades(season));
  }
  return result;
}

/** Fallback check driven by live traffic, at most once an hour per instance. */
async function maybeArchive(season, data) {
  if (!isSeasonComplete(data)) return;
  if (inFlight) return inFlight;
  if (Date.now() - lastCheck < CHECK_INTERVAL_MS) return;
  lastCheck = Date.now();
  inFlight = archiveIfComplete(season, data)
    .catch((error) => {
      console.error("Season archive failed:", error.message);
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

module.exports = {
  isSeasonComplete,
  buildArchive,
  archivedLeagueData,
  archiveIfComplete,
  runSeasonMaintenance,
  maybeArchive,
  backupTrades
};
