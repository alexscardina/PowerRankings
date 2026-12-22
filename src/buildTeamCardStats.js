export function getCompletedWeek(leagueData) {
  const current =
    leagueData?.status?.currentMatchupPeriod ||
    leagueData?.scoringPeriodId ||
    1;
  return Math.max(1, current - 1);
}

function scoringPointsByStatId(leagueData) {
  const items = leagueData?.settings?.scoringSettings?.scoringItems;
  if (!Array.isArray(items) || !items.length) return null;

  const pointsByStatId = new Map();
  for (const item of items) {
    if (item?.statId == null || typeof item.points !== "number") continue;
    pointsByStatId.set(Number(item.statId), item.points);
  }
  return pointsByStatId.size ? pointsByStatId : null;
}

/** League-settings fantasy points for a week (half-PPR, etc.). */
function getWeekPoints(entry, week, pointsByStatId) {
  const stats = entry?.playerPoolEntry?.player?.stats || [];
  const actual = stats.find(
    (stat) =>
      stat.scoringPeriodId === week &&
      stat.statSourceId === 0 &&
      stat.statSplitTypeId === 1
  );
  if (!actual) return null;

  if (pointsByStatId && actual.stats && typeof actual.stats === "object") {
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

  // Fall back to ESPN appliedTotal only if league settings were unavailable
  return actual.appliedTotal ?? null;
}

function playerHeadshotUrl(playerId) {
  if (!playerId) return null;
  return `https://a.espncdn.com/i/headshots/nfl/players/full/${playerId}.png`;
}

// ESPN lineupSlotId: 20 = Bench, 21 = IR
const NON_STARTER_SLOTS = new Set([20, 21]);

function isStarterEntry(entry) {
  const slot = entry?.lineupSlotId;
  return typeof slot === "number" && !NON_STARTER_SLOTS.has(slot);
}

export function ordinal(n) {
  const value = Number(n);
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

function scoringPlaces(matchups) {
  const scores = [];
  for (const matchup of matchups) {
    for (const side of [matchup.home, matchup.away]) {
      if (!side?.teamId || typeof side.totalPoints !== "number") continue;
      scores.push({ teamId: side.teamId, points: side.totalPoints });
    }
  }

  scores.sort((a, b) => b.points - a.points || a.teamId - b.teamId);

  const places = new Map();
  scores.forEach((row, index) => {
    const place = index + 1;
    places.set(row.teamId, {
      place,
      placeLabel: ordinal(place),
      medianResult: place <= 6 ? "W" : "L",
      points: row.points
    });
  });
  return places;
}

function emptyRecord() {
  return { wins: 0, losses: 0, ties: 0 };
}

function formatRecord(record) {
  if (!record) return "0-0";
  const { wins = 0, losses = 0, ties = 0 } = record;
  return ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

/** H2H + median through `week` (2 results per completed week). */
function recordsThroughWeek(schedule, week) {
  const records = new Map();

  function ensure(teamId) {
    if (!records.has(teamId)) {
      records.set(teamId, emptyRecord());
    }
    return records.get(teamId);
  }

  for (let period = 1; period <= week; period++) {
    const matchups = (schedule || []).filter(
      (matchup) => matchup.matchupPeriodId === period
    );
    if (!matchups.length) continue;

    const places = scoringPlaces(matchups);

    for (const matchup of matchups) {
      if (!matchup.winner || matchup.winner === "UNDECIDED") continue;

      const home = ensure(matchup.home.teamId);
      const away = ensure(matchup.away.teamId);

      if (matchup.winner === "TIE") {
        home.ties += 1;
        away.ties += 1;
      } else if (matchup.winner === "HOME") {
        home.wins += 1;
        away.losses += 1;
      } else if (matchup.winner === "AWAY") {
        away.wins += 1;
        home.losses += 1;
      }
    }

    for (const [teamId, scoring] of places) {
      const record = ensure(teamId);
      if (scoring.medianResult === "W") {
        record.wins += 1;
      } else {
        record.losses += 1;
      }
    }
  }

  return records;
}

function teamNameFor(team, teamNames) {
  if (!team) return "Opponent";
  return (
    teamNames?.[String(team.id)] ||
    teamNames?.[team.id] ||
    team.name ||
    "Opponent"
  );
}

function matchupRowsForWeek(schedule, teamsById, week, teamNames) {
  const matchups = (schedule || []).filter(
    (matchup) => matchup.matchupPeriodId === week
  );
  const places = scoringPlaces(matchups);
  const byTeamId = {};

  for (const matchup of matchups) {
    const sides = [
      { self: matchup.home, opp: matchup.away, won: matchup.winner === "HOME" },
      { self: matchup.away, opp: matchup.home, won: matchup.winner === "AWAY" }
    ];

    for (const side of sides) {
      if (!side.self?.teamId) continue;
      const opponent = teamsById.get(side.opp?.teamId);
      const points = side.self.totalPoints ?? 0;
      const oppPoints = side.opp?.totalPoints ?? 0;
      const result =
        matchup.winner === "UNDECIDED"
          ? "TBD"
          : side.won
            ? "W"
            : points === oppPoints
              ? "T"
              : "L";
      const scoring = places.get(side.self.teamId);

      byTeamId[side.self.teamId] = {
        week,
        result,
        points,
        oppPoints,
        opponentName: teamNameFor(opponent, teamNames),
        opponentOwner: opponent?.owner || "",
        medianResult: scoring?.medianResult ?? null,
        scoringPlace: scoring?.place ?? null,
        scoringPlaceLabel: scoring?.placeLabel ?? null
      };
    }
  }

  for (const [teamId, scoring] of places) {
    if (byTeamId[teamId]) continue;
    byTeamId[teamId] = {
      week,
      result: null,
      points: scoring.points ?? null,
      oppPoints: null,
      opponentName: null,
      opponentOwner: null,
      medianResult: scoring.medianResult ?? null,
      scoringPlace: scoring.place ?? null,
      scoringPlaceLabel: scoring.placeLabel ?? null
    };
  }

  return byTeamId;
}

export default function buildTeamCardStats(
  leagueData,
  teams,
  weekOverride,
  teamNames = {}
) {
  const weekList = Array.isArray(weekOverride)
    ? [...new Set(weekOverride.map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort(
        (a, b) => a - b
      )
    : null;
  const week =
    weekList?.length
      ? weekList[weekList.length - 1]
      : weekOverride ?? getCompletedWeek(leagueData);
  const weeks = weekList?.length ? weekList : [week];
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const schedule = leagueData.schedule || [];
  const records = recordsThroughWeek(schedule, week);
  const pointsByStatId = scoringPointsByStatId(leagueData);
  const weekRows = weeks.map((period) =>
    matchupRowsForWeek(schedule, teamsById, period, teamNames)
  );
  const latestRows = weekRows[weekRows.length - 1] || {};
  const byTeamId = {};

  for (const team of teams) {
    const entries = team.roster?.entries || [];
    let topPlayer = null;

    for (const entry of entries) {
      if (!isStarterEntry(entry)) continue;
      const weekPts = getWeekPoints(entry, week, pointsByStatId);
      if (weekPts == null) continue;
      if (!topPlayer || weekPts > topPlayer.points) {
        topPlayer = {
          name: entry.playerPoolEntry?.player?.fullName || "Unknown",
          points: Number(weekPts.toFixed(2)),
          playerId: entry.playerId,
          headshotUrl: playerHeadshotUrl(entry.playerId)
        };
      }
    }

    const record = records.get(team.id) || emptyRecord();
    const weeksForTeam = weeks.map((period, index) => {
      const row = weekRows[index]?.[team.id];
      return (
        row || {
          week: period,
          result: null,
          points: null,
          oppPoints: null,
          opponentName: null,
          opponentOwner: null,
          medianResult: null,
          scoringPlace: null,
          scoringPlaceLabel: null
        }
      );
    });
    const latest = latestRows[team.id] || weeksForTeam[weeksForTeam.length - 1];

    byTeamId[team.id] = {
      week,
      weeks: weeksForTeam,
      result: latest?.result ?? null,
      points: latest?.points ?? null,
      oppPoints: latest?.oppPoints ?? null,
      opponentName: latest?.opponentName ?? null,
      opponentOwner: latest?.opponentOwner ?? null,
      medianResult: latest?.medianResult ?? null,
      scoringPlace: latest?.scoringPlace ?? null,
      scoringPlaceLabel: latest?.scoringPlaceLabel ?? null,
      record,
      recordLabel: formatRecord(record),
      topPlayer
    };
  }

  return { week, weeks, byTeamId };
}

function weekIsComplete(matchups) {
  if (!matchups.length) return false;
  return matchups.every(
    (matchup) => matchup.winner && matchup.winner !== "UNDECIDED"
  );
}

function formatPointsScored(place, total, weeksPlayed, teamCount) {
  const avg = weeksPlayed > 0 ? total / weeksPlayed : 0;
  const emoji = place === 1 ? " 🏆" : place === teamCount ? " 💩" : "";
  return `${ordinal(place)} - ${total.toFixed(2)} (${avg.toFixed(2)} avg.)${emoji}`;
}

/** Season H2H, vs-median, and points through completed weeks up to `week`. */
export function buildMidseasonCardStats(leagueData, teams, weekOverride) {
  const week = weekOverride ?? getCompletedWeek(leagueData);
  const schedule = leagueData?.schedule || [];
  const h2h = new Map();
  const median = new Map();
  const points = new Map();
  let weeksPlayed = 0;

  function ensure(map, teamId) {
    if (!map.has(teamId)) {
      map.set(teamId, emptyRecord());
    }
    return map.get(teamId);
  }

  function addPoints(teamId, value) {
    if (!teamId || typeof value !== "number") return;
    points.set(teamId, (points.get(teamId) || 0) + value);
  }

  for (let period = 1; period <= week; period++) {
    const matchups = schedule.filter(
      (matchup) => matchup.matchupPeriodId === period
    );
    if (!weekIsComplete(matchups)) continue;
    weeksPlayed += 1;

    for (const matchup of matchups) {
      const home = ensure(h2h, matchup.home?.teamId);
      const away = ensure(h2h, matchup.away?.teamId);

      if (matchup.winner === "TIE") {
        home.ties += 1;
        away.ties += 1;
      } else if (matchup.winner === "HOME") {
        home.wins += 1;
        away.losses += 1;
      } else if (matchup.winner === "AWAY") {
        away.wins += 1;
        home.losses += 1;
      }

      addPoints(matchup.home?.teamId, matchup.home?.totalPoints);
      addPoints(matchup.away?.teamId, matchup.away?.totalPoints);
    }

    const places = scoringPlaces(matchups);
    for (const [teamId, scoring] of places) {
      const record = ensure(median, teamId);
      if (scoring.medianResult === "W") {
        record.wins += 1;
      } else {
        record.losses += 1;
      }
    }
  }

  const ranked = [...teams]
    .map((team) => ({
      id: team.id,
      points: points.get(team.id) || 0
    }))
    .sort((a, b) => b.points - a.points || a.id - b.id);

  const placeById = new Map();
  ranked.forEach((row, index) => {
    placeById.set(row.id, index + 1);
  });

  const byTeamId = {};
  for (const team of teams) {
    const h2hRecord = h2h.get(team.id) || emptyRecord();
    const medianRecord = median.get(team.id) || emptyRecord();
    const combined = {
      wins: h2hRecord.wins + medianRecord.wins,
      losses: h2hRecord.losses + medianRecord.losses,
      ties: h2hRecord.ties + medianRecord.ties
    };
    const place = placeById.get(team.id) || teams.length;
    const total = points.get(team.id) || 0;

    byTeamId[team.id] = {
      week,
      h2hRecord: formatRecord(h2hRecord),
      medianRecord: formatRecord(medianRecord),
      medianWins: String(medianRecord.wins),
      pointsScored: formatPointsScored(place, total, weeksPlayed, teams.length),
      pointsTotal: total,
      scoringPlace: place,
      record: combined,
      recordLabel: formatRecord(combined)
    };
  }

  return { week, byTeamId };
}
