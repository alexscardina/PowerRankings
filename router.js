const express = require("express");
const router = express.Router();

const { getLeagueData } = require("./server/getLeagueData");
const { trimLeagueData } = require("./server/trimLeagueData");
const { getTrades } = require("./server/getTrades");
const {
  readRankings,
  startSeason,
  writeRankings,
  listYears,
  getYearBucket
} = require("./server/rankingsStore");
const { login, isValidToken } = require("./server/adminAuth");
const { envValue } = require("./server/env");
const { sortedEditionEntries } = require("./server/editionUtils");

const { readArchive } = require("./server/archiveStore");
const {
  archivedLeagueData,
  maybeArchive,
  backupTrades
} = require("./server/seasonArchive");

/** Resolve which season a league request is for and whether it is archived. */
async function resolveSeason(req) {
  const requested = req.query.year ? Number(req.query.year) : null;
  if (requested != null) {
    const archive = await readArchive(requested);
    if (archive) return { season: requested, archive };
  }
  const data = await readRankings();
  const season = requested ?? Number(data.currentYear);
  const bucket = getYearBucket(data, season);
  if (bucket?.archived) return { season, archive: await readArchive(season) };
  if (!bucket?.live || season !== Number(data.currentYear)) {
    return { season, unavailable: true };
  }
  return { season };
}

router.get("/league", async (req, res) => {
  try {
    const scoringPeriodId = req.query.scoringPeriodId
      ? Number(req.query.scoringPeriodId)
      : undefined;
    const period = Number.isFinite(scoringPeriodId) ? scoringPeriodId : undefined;

    const { season, archive, unavailable } = await resolveSeason(req);
    if (archive) return res.json(archivedLeagueData(archive, period));
    if (unavailable) {
      return res.status(404).json({ error: `No league data for ${season}` });
    }

    if (!envValue("LEAGUE_ID") || !envValue("ESPN_S2") || !envValue("ESPN_SWID")) {
      return res.status(500).json({
        error: "Missing LEAGUE_ID, ESPN_S2, or ESPN_SWID environment variables"
      });
    }

    const data = await getLeagueData(
      season,
      ["mTeam", "mRoster", "mMatchupScore", "mSettings"],
      period
    );
    await maybeArchive(season, data);
    res.json(trimLeagueData(data, period));
  } catch (error) {
    const details = error.response?.data || error.message;
    console.error(details);
    res.status(500).json({
      error: "Failed to retrieve ESPN league",
      details: typeof details === "string" ? details : JSON.stringify(details)
    });
  }
});

router.get("/trades", async (req, res) => {
  try {
    const { season, archive, unavailable } = await resolveSeason(req);
    if (archive) return res.json({ season, trades: archive.trades || [] });
    if (unavailable) {
      return res.status(404).json({ error: `No trade data for ${season}` });
    }

    if (!envValue("LEAGUE_ID") || !envValue("ESPN_S2") || !envValue("ESPN_SWID")) {
      return res.status(500).json({
        error: "Missing LEAGUE_ID, ESPN_S2, or ESPN_SWID environment variables"
      });
    }
    const trades = await getTrades(season);
    await backupTrades(season, trades);
    res.json({ season, trades });
  } catch (error) {
    console.error(error.response?.data || error.message);
    res.status(500).json({ error: "Failed to retrieve ESPN trades" });
  }
});

router.get("/rankings/years", async (req, res) => {
  try {
    const data = await readRankings();
    res.json({
      currentYear: data.currentYear,
      years: listYears(data)
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({
      error: "Failed to list ranking years",
      details: error.message
    });
  }
});

router.get("/rankings", async (req, res) => {
  try {
    const data = await readRankings();
    const year = req.query.year ? Number(req.query.year) : data.currentYear;
    const bucket = getYearBucket(data, year);
    if (!bucket) {
      return res.status(404).json({ error: `No rankings for year ${year}` });
    }

    const editions = sortedEditionEntries(bucket.editions).map(([id, edition]) => ({
      id,
      ...edition
    }));

    res.json({
      currentYear: data.currentYear,
      year,
      live: bucket.live,
      archived: Boolean(bucket.archived),
      activeEditionId: bucket.activeEditionId,
      editions,
      years: listYears(data)
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({
      error: "Failed to read rankings",
      details: error.message
    });
  }
});

router.put("/rankings", async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;

  if (!isValidToken(token)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const {
    year,
    editionId,
    type,
    create,
    teamIds,
    blurbs,
    names,
    owners,
    meta,
    intro,
    label,
    week,
    weeks,
    activeEditionId,
    remove
  } = req.body || {};

  if (year !== undefined && (typeof year !== "number" || !Number.isFinite(year))) {
    return res.status(400).json({ error: "year must be a number" });
  }
  if (teamIds !== undefined && !Array.isArray(teamIds)) {
    return res.status(400).json({ error: "teamIds must be an array" });
  }
  if (
    blurbs !== undefined &&
    (typeof blurbs !== "object" || blurbs === null || Array.isArray(blurbs))
  ) {
    return res.status(400).json({ error: "blurbs must be an object" });
  }
  if (
    names !== undefined &&
    (typeof names !== "object" || names === null || Array.isArray(names))
  ) {
    return res.status(400).json({ error: "names must be an object" });
  }
  if (intro !== undefined && typeof intro !== "string") {
    return res.status(400).json({ error: "intro must be a string" });
  }
  if (
    year === undefined &&
    editionId === undefined &&
    !create &&
    !remove &&
    teamIds === undefined &&
    blurbs === undefined &&
    names === undefined &&
    owners === undefined &&
    meta === undefined &&
    intro === undefined &&
    week === undefined &&
    weeks === undefined &&
    label === undefined &&
    activeEditionId === undefined
  ) {
    return res.status(400).json({ error: "Nothing to save" });
  }
  if (weeks !== undefined && !Array.isArray(weeks)) {
    return res.status(400).json({ error: "weeks must be an array" });
  }

  try {
    const next = await writeRankings({
      year,
      editionId,
      type,
      create: Boolean(create),
      teamIds,
      blurbs,
      names,
      owners,
      meta,
      intro,
      label,
      week,
      weeks,
      activeEditionId,
      remove: Boolean(remove)
    });

    const y = year ?? next.currentYear;
    const bucket = getYearBucket(next, y);
    const editions = sortedEditionEntries(bucket.editions).map(([id, edition]) => ({
      id,
      ...edition
    }));

    res.json({
      currentYear: next.currentYear,
      year: y,
      live: bucket.live,
      archived: Boolean(bucket.archived),
      activeEditionId: bucket.activeEditionId,
      editions,
      years: listYears(next)
    });
  } catch (error) {
    console.error("Failed to save rankings:", error);
    res.status(500).json({
      error: "Failed to save rankings",
      details: error.message
    });
  }
});

router.post("/seasons", async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!isValidToken(token)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const data = await readRankings();
    const current = Number(data.currentYear);
    if (!getYearBucket(data, current)?.archived) {
      return res
        .status(409)
        .json({ error: `The ${current} season hasn't been archived yet` });
    }
    const year = current + 1;
    try {
      const league = await getLeagueData(year, ["mTeam"]);
      if (!league?.teams?.length) throw new Error("No teams");
    } catch (error) {
      return res
        .status(409)
        .json({ error: `ESPN doesn't have the ${year} league available yet` });
    }
    const next = await startSeason(year);
    res.json({ currentYear: next.currentYear, years: listYears(next) });
  } catch (error) {
    console.error("Failed to start season:", error);
    res.status(500).json({ error: "Failed to start the next season" });
  }
});

router.post("/admin/login", (req, res) => {
  const { password } = req.body || {};
  const token = login(password);

  if (!token) {
    return res.status(401).json({ error: "Invalid password" });
  }

  res.json({ token });
});

module.exports = router;
