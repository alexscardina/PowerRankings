const PLAYOFF_WEEKS = [15, 16, 17];

// Source files: data/2024-playoffs.txt, data/2024-losers-bracket.txt,
// data/2025-playoffs.txt, data/2025-losers-bracket.txt.
// Columns: owner, week 15, week 16, week 17, combined total.
const HISTORICAL_PLAYOFFS = {
  2024: {
    championship: [
      ['Connor', 'New Year Chris Leak', 93.6, 154.18, 145.22, 393],
      ['Nick', 'Cook ‘n ACLs', 156.46, 126.74, 90.64, 373.84],
      ['Liam', 'CeeDeez Nuts', 105.14, 97.08, 83.08, 285.3],
      ['Tyler', 'Kamara your Magahomie is Back', 88.76, 83.9, 121.7, 294.36],
      ['Cameron', 'Scott Hanson’s Protege', 127.78, 79.94, 108.88, 316.6],
      ['Matt', 'Scientology', 100.48, 146.82, 90.36, 337.66]
    ],
    losers: [
      ['Alex', 'Short Kings', 87.06, 99.48, 122.54, 309.08],
      ['Xander', 'Smith Guarantee', 113.18, 74.56, 122.28, 310.02],
      ['Richard', 'To Infinity And Bijan', 109.5, 79, 101.58, 290.08],
      ['Rocco', 'team of bums v7', 123.04, 139.22, 127.08, 389.34],
      ['Austin', '404 - Projections Not Found', 101.4, 72.24, 69.42, 243.06],
      ['Steven', 'It’s So Over', 58.54, 90.92, 113.06, 262.52]
    ]
  },
  2025: {
    championship: [
      ['Connor', 'New Year Chris Leak', 159.6, 95.6, 57.52, 312.72],
      ['Nick', 'Dakshots at the Hampton Inn', 98.86, 80.96, 91.48, 271.3],
      ['Alex', 'She Maye Gibbs Me Head', 78.7, 114.8, 89.04, 282.54],
      ['Richard', 'The Pollard Express', 104.66, 114.56, 91.38, 310.6],
      ['Cameron', 'Scott Hanson’s Protege', 126.22, 107, 58.6, 291.82],
      ['Xander', 'HE. BLEEDS. PINK.', 117.92, 112.9, 91.08, 321.9]
    ],
    losers: [
      ['Tyler', 'Team Strong 2025', 105.8, 92.18, 66.36, 264.34],
      ['Steven', 'I Am A Stupid Idiot', 107.5, 152.4, 142.22, 402.12],
      ['Matt', '. (The team formerly known as Jeanty In My Pants)', 109.34, 77.02, 101.7, 288.06],
      ['Rocco', 'team of bums v8', 113.18, 104.58, 84.78, 302.54],
      ['Liam', 'RashEez Nuts', 80.5, 100.4, 134.7, 315.6],
      ['Austin', 'Cyborg Squad', 72, 90.54, 56.04, 218.58]
    ]
  }
};

function toRows(entries, year, bracket) {
  return entries
    .map(([owner, name, week15, week16, week17, total]) => ({
      id: `${year}-${bracket}-${owner}`,
      name,
      owner,
      weekPoints: {
        15: week15,
        16: week16,
        17: week17
      },
      total
    }))
    .sort((a, b) => b.total - a.total || a.owner.localeCompare(b.owner));
}

export function hasHistoricalPlayoffs(year) {
  return Boolean(HISTORICAL_PLAYOFFS[Number(year)]);
}

export function buildHistoricalPlayoffs(year) {
  const source = HISTORICAL_PLAYOFFS[Number(year)];
  if (!source) return null;
  return {
    weeks: PLAYOFF_WEEKS,
    championship: toRows(source.championship, year, 'championship'),
    losers: toRows(source.losers, year, 'losers')
  };
}
