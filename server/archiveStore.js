const fs = require("fs");
const path = require("path");

const FIRST_ARCHIVABLE_SEASON = 2026;
const ARCHIVE_DIR =
  process.env.ARCHIVE_DIR || path.join(__dirname, "..", "data", "archive");

// Finished archives never change, so they can be cached for the process lifetime.
const cache = new Map();

function isServerlessRuntime() {
  return Boolean(
    process.env.NETLIFY ||
      process.env.NETLIFY_DEV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT ||
      process.env.NETLIFY_BLOBS_CONTEXT ||
      globalThis.netlifyBlobsContext
  );
}

function blobStore() {
  const { getStore } = require("@netlify/blobs");
  return getStore("season-archive");
}

async function readKey(key) {
  if (isServerlessRuntime()) {
    return (await blobStore().get(key, { type: "json" })) || null;
  }
  const file = path.join(ARCHIVE_DIR, key);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function writeKey(key, value) {
  if (isServerlessRuntime()) {
    await blobStore().setJSON(key, value);
    return;
  }
  fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
  const file = path.join(ARCHIVE_DIR, key);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

async function readArchive(year) {
  const season = Number(year);
  if (!Number.isInteger(season) || season < FIRST_ARCHIVABLE_SEASON) return null;
  if (cache.has(season)) return cache.get(season);
  const archive = await readKey(`${season}.json`);
  if (archive) cache.set(season, archive);
  return archive;
}

async function writeArchive(archive) {
  const existing = await readArchive(archive.season);
  if (existing) return existing;
  await writeKey(`${archive.season}.json`, archive);
  cache.set(archive.season, archive);
  return archive;
}

module.exports = {
  FIRST_ARCHIVABLE_SEASON,
  isServerlessRuntime,
  readKey,
  writeKey,
  readArchive,
  writeArchive
};
