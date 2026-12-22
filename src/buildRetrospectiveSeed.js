import buildPlayoffBattleRoyale from './buildPlayoffBattleRoyale';
import { buildMidseasonCardStats, ordinal } from './buildTeamCardStats';
import { EDITION_TYPES } from './editionUtils';

const REGULAR_SEASON_WEEKS = 14;

function rankingFromEdition(edition, teamId) {
  const ids = edition?.teamIds || [];
  const index = ids.findIndex((id) => String(id) === String(teamId));
  if (index < 0) return null;
  const rank = ids.length - index;
  const label = ordinal(rank);
  return rank === 1 ? `${label} 🏆` : label;
}

function playoffLabel(place, bracket, punished) {
  const medal =
    bracket === 'Playoffs'
      ? place === 1
        ? ' 🥇'
        : place === 2
          ? ' 🥈'
          : place === 3
            ? ' 🥉'
            : ''
      : place === 6
        ? ' 💩'
        : '';
  const heat = punished ? ' 🌶️🥵' : '';
  const bracketName =
    bracket === 'Playoffs' ? 'Playoffs' : 'Loser’s Bracket';
  return `${ordinal(place)} in ${bracketName}${medal}${heat}`;
}

function regularSeasonPlaces(teams, statsByTeamId) {
  const ranked = [...teams].sort((a, b) => {
    const aStats = statsByTeamId[a.id] || statsByTeamId[String(a.id)] || {};
    const bStats = statsByTeamId[b.id] || statsByTeamId[String(b.id)] || {};
    const winDiff = (bStats.record?.wins || 0) - (aStats.record?.wins || 0);
    if (winDiff) return winDiff;
    const pointsDiff = (bStats.pointsTotal || 0) - (aStats.pointsTotal || 0);
    if (pointsDiff) return pointsDiff;
    return Number(a.id) - Number(b.id);
  });
  const places = new Map();
  ranked.forEach((team, index) => places.set(String(team.id), index + 1));
  return places;
}

/**
 * Initial order and metadata for a newly created Season Retrospective.
 * teamIds are stored from rank 12 at the top to rank 1 at the bottom.
 */
export default function buildRetrospectiveSeed({
  leagueData,
  teams,
  editions,
  teamNames = {}
}) {
  const seasonStats = buildMidseasonCardStats(
    leagueData,
    teams,
    REGULAR_SEASON_WEEKS
  );
  const playoffs = buildPlayoffBattleRoyale(leagueData, teams, teamNames);
  const draft = (editions || []).find(
    (edition) => edition.type === EDITION_TYPES.draft
  );
  const midseason = (editions || []).find(
    (edition) => edition.type === EDITION_TYPES.midseason
  );
  const standings = regularSeasonPlaces(teams, seasonStats.byTeamId);

  const finishes = [];
  [...playoffs.losers].reverse().forEach((row, index) => {
    finishes.push({
      id: row.id,
      place: playoffs.losers.length - index,
      bracket: 'Losers'
    });
  });
  [...playoffs.championship].reverse().forEach((row, index) => {
    finishes.push({
      id: row.id,
      place: playoffs.championship.length - index,
      bracket: 'Playoffs'
    });
  });

  const known = new Set(finishes.map((row) => String(row.id)));
  for (const team of teams) {
    if (!known.has(String(team.id))) {
      finishes.unshift({ id: team.id, place: null, bracket: null });
    }
  }

  const meta = {};
  for (const finish of finishes) {
    const key = String(finish.id);
    const stats =
      seasonStats.byTeamId[finish.id] || seasonStats.byTeamId[key] || {};
    const regularSeasonRank = standings.get(key) || null;
    const punished =
      finish.bracket === 'Losers' &&
      finish.place === playoffs.losers.length &&
      regularSeasonRank === teams.length;

    const entry = {
      record: stats.recordLabel,
      medianWins: stats.medianWins,
      pointsScored: stats.pointsScored,
      regularSeasonRank
    };
    if (finish.place != null) {
      entry.playoffPerformance = playoffLabel(
        finish.place,
        finish.bracket,
        punished
      );
    }
    if (punished) entry.doubleLast = true;

    const draftRank = rankingFromEdition(draft, finish.id);
    const midRank = rankingFromEdition(midseason, finish.id);
    if (draftRank) entry.draftRecapRanking = draftRank;
    if (midRank) entry.midSeasonRanking = midRank;
    meta[key] = entry;
  }

  return {
    teamIds: finishes.map((finish) => finish.id),
    meta
  };
}

export function isDoubleLastRetrospective(meta, teamCount = 12) {
  if (meta?.doubleLast) return true;
  const playoff = String(meta?.playoffPerformance || '');
  return (
    /6th in Loser/i.test(playoff) &&
    Number(meta?.regularSeasonRank) === Number(teamCount)
  );
}
