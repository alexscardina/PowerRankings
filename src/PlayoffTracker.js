import React from 'react';
import { PLAYOFF_WEEKS } from './buildPlayoffBattleRoyale';

function formatPoints(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Number(value).toFixed(2);
}

function rowClassName(place, rowsLength, emphasize) {
  if (emphasize === 'medal') {
    if (place === 1) return 'is-gold';
    if (place === 2) return 'is-silver';
    return undefined;
  }
  if (emphasize === 'bottom' && place === rowsLength) return 'is-bottom';
  return undefined;
}

function StandingsTable({
  title,
  subtitle,
  rows,
  sortHint,
  emphasize
}) {
  return (
    <section className="playoff-tracker__bracket">
      <header className="playoff-tracker__bracket-header">
        <h2>{title}</h2>
        <p>{subtitle}</p>
        <p className="playoff-tracker__sort-hint">{sortHint}</p>
      </header>
      <div className="playoff-tracker__table-wrap">
        <table className="playoff-tracker__table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Team</th>
              {PLAYOFF_WEEKS.map((week) => (
                <th key={week} scope="col">
                  W{week}
                </th>
              ))}
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3 + PLAYOFF_WEEKS.length}>
                  No teams available yet.
                </td>
              </tr>
            ) : (
              rows.map((row, index) => {
                const place = index + 1;
                return (
                  <tr
                    key={row.id}
                    className={rowClassName(place, rows.length, emphasize)}
                  >
                    <td>{place}</td>
                    <td>
                      <span className="playoff-tracker__team-name">
                        {row.name}
                      </span>
                      {row.owner ? (
                        <span className="playoff-tracker__owner">
                          {row.owner}
                        </span>
                      ) : null}
                    </td>
                    {PLAYOFF_WEEKS.map((week) => (
                      <td key={week} className="playoff-tracker__pts">
                        {formatPoints(row.weekPoints?.[week])}
                      </td>
                    ))}
                    <td className="playoff-tracker__total">
                      {formatPoints(row.total)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function PlayoffTracker({
  standings,
  loading,
  error,
  onRefresh,
  lastUpdated,
  live = true,
  year = null
}) {
  return (
    <div className="playoff-tracker">
      <div className="playoff-tracker__intro">
        <div>
          <h2 className="playoff-tracker__title">
            {year ? `${year} ` : ''}Playoff Battle Royale
          </h2>
          <p>
            Combined fantasy points from weeks 15–17. Championship race is the
            six playoff teams (highest total wins). Losers bracket is everyone
            else (lowest total eats wings).
          </p>
          {live && lastUpdated ? (
            <p className="playoff-tracker__updated">
              Updated {lastUpdated.toLocaleTimeString()}
            </p>
          ) : null}
        </div>
        {live && onRefresh ? (
          <button
            type="button"
            className="playoff-tracker__refresh"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? 'Refreshing…' : 'Refresh scores'}
          </button>
        ) : null}
      </div>

      {error ? <p className="playoff-tracker__error">{error}</p> : null}

      <StandingsTable
        title="Championship"
        subtitle="Playoff teams · most points wins"
        sortHint="Sorted by combined score, highest first"
        rows={standings?.championship || []}
        emphasize="medal"
      />
      <StandingsTable
        title="Losers Bracket"
        subtitle="Non-playoff teams · fewest points loses"
        sortHint="Sorted by combined score, highest first"
        rows={standings?.losers || []}
        emphasize="bottom"
      />
    </div>
  );
}
