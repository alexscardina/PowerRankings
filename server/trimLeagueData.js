function trimStats(stats, scoringPeriodId) {
  return (stats || [])
    .filter((stat) => {
      if (stat?.statSourceId !== 0 || stat?.statSplitTypeId !== 1) return false;
      if (
        scoringPeriodId != null &&
        Number(stat.scoringPeriodId) !== Number(scoringPeriodId)
      ) {
        return false;
      }
      return true;
    })
    .map((stat) => ({
      scoringPeriodId: stat.scoringPeriodId,
      statSourceId: stat.statSourceId,
      statSplitTypeId: stat.statSplitTypeId,
      appliedTotal: stat.appliedTotal,
      stats: stat.stats
    }));
}

function trimEntry(entry, scoringPeriodId) {
  const player = entry?.playerPoolEntry?.player;
  return {
    lineupSlotId: entry?.lineupSlotId,
    playerId: entry?.playerId,
    playerPoolEntry: {
      player: player
        ? {
            id: player.id,
            fullName: player.fullName,
            stats: trimStats(player.stats, scoringPeriodId)
          }
        : undefined
    }
  };
}

function trimSide(side) {
  if (!side) return side;
  return {
    teamId: side.teamId,
    totalPoints: side.totalPoints,
    totalPointsLive: side.totalPointsLive
  };
}

/**
 * ESPN's mRoster payload is several megabytes, mostly unused player outlooks
 * and rankings. Netlify Functions reject responses over 6 MB, which is why
 * some 2026 scoring periods fail in production while the same request works
 * locally.
 */
function trimLeagueData(data, scoringPeriodId) {
  const period =
    scoringPeriodId != null && Number.isFinite(Number(scoringPeriodId))
      ? Number(scoringPeriodId)
      : null;

  return {
    scoringPeriodId: data?.scoringPeriodId,
    seasonId: data?.seasonId,
    status: {
      currentMatchupPeriod: data?.status?.currentMatchupPeriod,
      latestScoringPeriod: data?.status?.latestScoringPeriod
    },
    settings: {
      scoringSettings: {
        scoringItems: data?.settings?.scoringSettings?.scoringItems || []
      },
      scheduleSettings: {
        playoffTeamCount:
          data?.settings?.scheduleSettings?.playoffTeamCount ?? null
      }
    },
    members: (data?.members || []).map((member) => ({
      id: member.id,
      firstName: member.firstName,
      lastName: member.lastName
    })),
    teams: (data?.teams || []).map((team) => ({
      id: team.id,
      name: team.name,
      abbrev: team.abbrev,
      primaryOwner: team.primaryOwner,
      playoffSeed: team.playoffSeed,
      record: team.record,
      roster: {
        entries: (team.roster?.entries || []).map((entry) =>
          trimEntry(entry, period)
        )
      }
    })),
    schedule: (data?.schedule || []).map((matchup) => ({
      matchupPeriodId: matchup.matchupPeriodId,
      winner: matchup.winner,
      home: trimSide(matchup.home),
      away: trimSide(matchup.away)
    }))
  };
}

module.exports = {
  trimLeagueData
};
