const { getLeagueData } = require("./getLeagueData");

const LAST_SCORING_PERIOD = 18;
const TRADE_MESSAGE = 244;
const BUDGET_MESSAGE = 290;
const MATCH_WINDOW_MS = 5 * 60 * 1000;
const CACHE_MS = 60 * 1000;
const POSITIONS = { 1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "D/ST" };

let cache = null;

function filterHeader(filter) {
  return { "X-Fantasy-Filter": JSON.stringify(filter) };
}

async function fetchTransactions(season) {
  const headers = filterHeader({
    transactions: {
      filterType: {
        value: ["TRADE_UPHOLD", "TRADE_ACCEPT", "TRADE_PROPOSAL", "TRADE_VETO"]
      }
    }
  });
  const periods = Array.from({ length: LAST_SCORING_PERIOD + 1 }, (_, i) => i);
  const results = await Promise.all(
    periods.map((period) =>
      getLeagueData(season, ["mTransactions2"], period, headers)
    )
  );
  const byId = new Map();
  for (const result of results) {
    for (const tx of result.transactions || []) byId.set(tx.id, tx);
  }
  return [...byId.values()];
}

async function fetchTradeActivity(season) {
  const data = await getLeagueData(
    season,
    ["kona_league_communication"],
    undefined,
    filterHeader({
      topics: {
        filterType: { value: ["ACTIVITY_TRANSACTIONS"] },
        limit: 200,
        limitPerMessageSet: { value: 50 },
        offset: 0,
        sortMessageDate: { sortPriority: 1, sortAsc: false },
        sortFor: { sortPriority: 2, sortAsc: false },
        filterIncludeMessageTypeIds: { value: [TRADE_MESSAGE, BUDGET_MESSAGE] }
      }
    }),
    "/communication/"
  );
  return data.topics || [];
}

async function fetchPlayers(season, ids) {
  if (!ids.length) return new Map();
  const data = await getLeagueData(
    season,
    ["kona_player_info"],
    undefined,
    filterHeader({
      players: {
        filterIds: { value: ids },
        filterStatsForTopScoringPeriodIds: { value: 1 }
      }
    })
  );
  return new Map(
    (data.players || []).map((entry) => [
      entry.id,
      {
        name: entry.player?.fullName,
        position: POSITIONS[entry.player?.defaultPositionId] || ""
      }
    ])
  );
}

function movesFromTopic(topic) {
  return (topic.messages || [])
    .filter((m) => !m.isDeleted)
    .map((m) => {
      const base = { from: m.from, to: m.to };
      if (m.messageTypeId === TRADE_MESSAGE) return { ...base, playerId: m.targetId };
      if (m.messageTypeId === BUDGET_MESSAGE && m.targetId > 0) {
        return { ...base, budget: m.targetId };
      }
      return null;
    })
    .filter(Boolean);
}

function movesFromTransaction(tx) {
  return (tx?.items || [])
    .filter((item) => item.type === "TRADE")
    .map((item) => ({
      from: item.fromTeamId,
      to: item.toTeamId,
      playerId: item.playerId
    }));
}

function buildTrades(transactions, topics) {
  const byId = new Map(transactions.map((tx) => [tx.id, tx]));
  const groups = new Map();
  for (const tx of transactions) {
    const key = tx.relatedTransactionId || tx.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }

  // A trade completes either when the commissioner upholds it or when ESPN
  // processes it automatically after the review period.
  const completed = [];
  for (const [key, group] of groups) {
    const uphold = group.find(
      (tx) =>
        tx.type === "TRADE_UPHOLD" &&
        tx.isLeagueManager &&
        tx.status === "EXECUTED"
    );
    const accepts = group.filter((tx) => tx.type === "TRADE_ACCEPT");
    const processed = accepts.find(
      (tx) => tx.executionType === "PROCESS" && tx.status === "EXECUTED"
    );
    const completion = processed || uphold;
    if (!completion) continue;
    if (!processed) {
      if (group.some((tx) => tx.type === "TRADE_VETO" && tx.status === "EXECUTED")) {
        continue;
      }
      if (accepts.some((tx) => tx.status === "CANCELED")) continue;
    }
    completed.push({ key, group, completion, processed });
  }

  // ESPN usually omits the items on transaction records, so the activity
  // feed supplies them. Each activity topic can belong to only one trade.
  const available = new Map(
    topics.filter((t) => !t.isDeleted).map((t) => [t.id, t])
  );
  const matched = new Map();
  for (const trade of completed) {
    const ids = new Set([trade.key, ...trade.group.map((tx) => tx.id)]);
    const topic = [...available.values()].find((t) => ids.has(t.targetId));
    if (topic) {
      matched.set(trade.key, topic);
      available.delete(topic.id);
    }
  }

  const pairs = [];
  for (const trade of completed) {
    if (matched.has(trade.key)) continue;
    const at = trade.completion.proposedDate;
    for (const topic of available.values()) {
      const other = byId.get(topic.targetId);
      if (other && (other.relatedTransactionId || other.id) !== trade.key) continue;
      const gap = Math.abs(topic.date - at);
      if (gap > MATCH_WINDOW_MS) continue;
      const involvesTeam = (topic.messages || []).some(
        (m) => m.from === trade.completion.teamId || m.to === trade.completion.teamId
      );
      if (involvesTeam) pairs.push({ trade, topic, gap });
    }
  }
  pairs.sort((a, b) => a.gap - b.gap);
  for (const { trade, topic } of pairs) {
    if (matched.has(trade.key) || !available.has(topic.id)) continue;
    matched.set(trade.key, topic);
    available.delete(topic.id);
  }

  return completed
    .map(({ key, completion, processed }) => {
      const topic = matched.get(key);
      let moves = topic ? movesFromTopic(topic) : [];
      if (!moves.length) {
        moves = movesFromTransaction(processed || byId.get(key));
      }
      const seen = new Set();
      moves = moves.filter((move) => {
        if (!(move.to > 0)) return false;
        const sig = `${move.from}:${move.to}:${move.playerId ?? `$${move.budget}`}`;
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      });

      const teamIds = [];
      for (const id of [completion.teamId, ...moves.flatMap((m) => [m.from, m.to])]) {
        if (id > 0 && !teamIds.includes(id)) teamIds.push(id);
      }
      return {
        id: key,
        week: completion.scoringPeriodId,
        date: topic?.date || processed?.processDate || completion.proposedDate,
        status: "Accepted",
        sides: teamIds.map((teamId) => ({
          teamId,
          received: moves
            .filter((m) => m.to === teamId)
            .sort((a, b) => Number(Boolean(a.budget)) - Number(Boolean(b.budget)))
        }))
      };
    })
    .filter((trade) => trade.sides.length >= 2)
    .sort((a, b) => b.date - a.date);
}

async function loadTrades(season) {
  const [transactions, topics] = await Promise.all([
    fetchTransactions(season),
    fetchTradeActivity(season)
  ]);
  const trades = buildTrades(transactions, topics);
  const playerIds = [
    ...new Set(
      trades.flatMap((t) =>
        t.sides.flatMap((s) => s.received.map((m) => m.playerId).filter(Boolean))
      )
    )
  ];
  const players = await fetchPlayers(season, playerIds);

  return trades.map((trade) => ({
    ...trade,
    sides: trade.sides.map((side) => ({
      teamId: side.teamId,
      received: side.received.map((move) => {
        if (move.budget) {
          return {
            id: `budget-${move.from}`,
            name: `+$${move.budget} FAAB`,
            position: "",
            faab: true
          };
        }
        const player = players.get(move.playerId);
        return {
          id: String(move.playerId),
          name: player?.name || "Unknown player",
          position: player?.position || ""
        };
      })
    }))
  }));
}

async function getTrades(season) {
  if (cache && cache.season === season && Date.now() - cache.at < CACHE_MS) {
    return cache.promise;
  }
  const entry = { season, at: Date.now(), promise: loadTrades(season) };
  cache = entry;
  entry.promise.catch(() => {
    if (cache === entry) cache = null;
  });
  return entry.promise;
}

module.exports = { getTrades, buildTrades };
