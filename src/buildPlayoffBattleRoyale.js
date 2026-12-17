export const PLAYOFF_WEEKS = [15, 16, 17];

function sidePoints(side) {
  if (!side) return 0;
  if (typeof side.totalPointsLive === 'number') return side.totalPointsLive;
  if (typeof side.totalPoints === 'number') return side.totalPoints;
  return 0;
}

function pointsByTeamForWeek(schedule, week) {
  const byTeamId = new Map();
  const matchups = (schedule || []).filter(
    (matchup) => matchup.matchupPeriodId === week
  );

  for (const matchup of matchups) {
    for (const side of [matchup.home, matchup.away]) {
      if (!side?.teamId) continue;
      byTeamId.set(side.teamId, sidePoints(side));
    }
  }

  return byTeamId;
}

function playoffTeamCount(leagueData) {
  const count = Number(leagueData?.settings?.scheduleSettings?.playoffTeamCount);
  return Number.isFinite(count) && count > 0 ? count : 6;
}

function teamSortKey(team) {
  const seed = Number(team.playoffSeed);
  if (Number.isFinite(seed) && seed > 0) return seed;
  const rank = Number(team.record?.overall?.rank);
  if (Number.isFinite(rank) && rank > 0) return rank;
  const pointsFor = Number(team.record?.overall?.pointsFor);
  return Number.isFinite(pointsFor) ? -pointsFor : Number.POSITIVE_INFINITY;
}

/**
 * Split ESPN teams into playoff (top N seeds) and losers-bracket groups.
 */
export function splitPlayoffBrackets(teams, leagueData) {
  const count = playoffTeamCount(leagueData);
  const sorted = [...(teams || [])].sort(
    (a, b) => teamSortKey(a) - teamSortKey(b) || Number(a.id) - Number(b.id)
  );

  const withSeeds = sorted.filter(
    (team) => Number.isFinite(Number(team.playoffSeed)) && Number(team.playoffSeed) > 0
  );

  const ordered = withSeeds.length >= count ? withSeeds : sorted;
  const playoff = ordered.slice(0, count);
  const playoffIds = new Set(playoff.map((team) => team.id));
  const toilet = sorted.filter((team) => !playoffIds.has(team.id));

  return { playoff, toilet, playoffCount: count };
}

function buildBracketRows(teams, weekMaps, teamNames = {}) {
  return [...(teams || [])]
    .map((team) => {
      const weekPoints = {};
      let total = 0;
      for (const week of PLAYOFF_WEEKS) {
        const points = weekMaps.get(week)?.get(team.id) ?? 0;
        weekPoints[week] = points;
        total += points;
      }
      return {
        id: team.id,
        name:
          teamNames[String(team.id)] ||
          teamNames[team.id] ||
          team.name ||
          `Team ${team.id}`,
        owner: team.owner || '',
        playoffSeed: team.playoffSeed ?? null,
        weekPoints,
        total
      };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/**
 * Build championship and losers-bracket battle-royale standings
 * from ESPN schedule points for weeks 15–17.
 */
export default function buildPlayoffBattleRoyale(
  leagueData,
  teams,
  teamNames = {}
) {
  const schedule = leagueData?.schedule || [];
  const weekMaps = new Map(
    PLAYOFF_WEEKS.map((week) => [week, pointsByTeamForWeek(schedule, week)])
  );
  const { playoff, toilet } = splitPlayoffBrackets(teams, leagueData);

  return {
    weeks: PLAYOFF_WEEKS,
    championship: buildBracketRows(playoff, weekMaps, teamNames),
    losers: buildBracketRows(toilet, weekMaps, teamNames)
  };
}
