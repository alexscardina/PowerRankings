import React, { useEffect, useState } from 'react';

function weekLabel(week) {
  return week > 0 ? `Week ${week}` : 'Preseason';
}

function TradeSide({ side, team, teamNames }) {
  const name =
    teamNames?.[String(side.teamId)] || team?.name || `Team ${side.teamId}`;
  return (
    <div className="trade-card__side">
      <h3 className="trade-card__team">{name}</h3>
      {team?.owner ? <p className="trade-card__owner">{team.owner}</p> : null}
      <p className="trade-card__label">Received</p>
      {side.received.length ? (
        <ul className="trade-card__players">
          {side.received.map((item) => (
            <li key={item.id} className={item.faab ? 'is-faab' : undefined}>
              <span>{item.name}</span>
              {item.position ? (
                <span className="trade-card__pos">{item.position}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="trade-card__owner">Nothing</p>
      )}
    </div>
  );
}

export default function TradesList({ year, teams, teamNames }) {
  const [trades, setTrades] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/trades?year=${year}`);
        if (!res.ok) throw new Error('Failed to load trades');
        const data = await res.json();
        if (!cancelled) setTrades(data.trades || []);
      } catch {
        if (!cancelled) setError('Failed to load trades.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year, attempt]);

  const teamsById = new Map(teams.map((team) => [String(team.id), team]));

  return (
    <div className="trades">
      <div>
        <h2 className="trades__title">{year} Trade Center</h2>
        {trades && trades.length > 0 ? (
          <p className="trades__summary">
            {trades.length} accepted {trades.length === 1 ? 'trade' : 'trades'} this
            season, newest first.
          </p>
        ) : null}
      </div>

      {error ? (
        <div className="trades__error">
          <p>{error}</p>
          <button
            type="button"
            className="playoff-tracker__refresh"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      ) : null}
      {!trades && !error ? <p className="trades__summary">Loading trades…</p> : null}
      {trades && trades.length === 0 ? (
        <p className="trades__summary">No trades have been accepted this season.</p>
      ) : null}

      {(trades || []).map((trade) => (
        <article key={trade.id} className="trade-card">
          <header className="trade-card__header">
            <span className="trade-card__week">{weekLabel(trade.week)}</span>
            <span className="trade-card__status">{trade.status}</span>
          </header>
          <div className="trade-card__body">
            {trade.sides.map((side) => (
              <TradeSide
                key={side.teamId}
                side={side}
                team={teamsById.get(String(side.teamId))}
                teamNames={teamNames}
              />
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
