const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { syncBuiltinESMExports } = require("node:module");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "usage-stats-title-"));
const ROOT = path.join(TMP, "dsh-home");
const SESSIONS = path.join(ROOT, "storages", "session_projcache", "sessions");
fs.mkdirSync(SESSIONS, { recursive: true });

function writeRecord(id, record) {
  const file = path.join(SESSIONS, `${id}.json`);
  fs.writeFileSync(file, JSON.stringify(record));
  return file;
}

function recordWithTitle(title, fallback = "first message fallback") {
  // 真实 projcache 文件是 {version, record:{identity, rows}} 两层包装（DSH storage schema 7）。
  return { version: 7, record: { identity: { formatVersion: 4 }, rows: { title: { val: title }, titleInput: { val: { first: { text: fallback } } } } } };
}

async function countReads(file, run) {
  const promises = fs.promises;
  const originalOpen = promises.open;
  const originalReadFile = promises.readFile;
  const target = path.resolve(file);
  let reads = 0;
  const count = (candidate) => {
    if (typeof candidate === "string" && path.resolve(candidate) === target) reads += 1;
  };
  promises.open = async (...args) => {
    count(args[0]);
    return originalOpen.apply(promises, args);
  };
  promises.readFile = async (...args) => {
    count(args[0]);
    return originalReadFile.apply(promises, args);
  };
  syncBuiltinESMExports();
  try {
    return await run(() => reads);
  } finally {
    promises.open = originalOpen;
    promises.readFile = originalReadFile;
    syncBuiltinESMExports();
  }
}

(async () => {
  const { readSessionTitles } = await import(pathToFileURL(path.join(__dirname, "..", "lib", "session-title-core.mjs")).href);

  writeRecord("title-wins", recordWithTitle("  Generated\n\t title  ", "ignored fallback"));
  writeRecord("title-fallback", recordWithTitle("   ", "  First\n message\ttext  "));
  const extracted = await readSessionTitles(ROOT, ["title-wins", "title-fallback"]);
  assert.equal(extracted["title-wins"], "Generated title", "generated title wins and whitespace is normalized");
  assert.equal(extracted["title-fallback"], "First message text", "blank generated title uses first-message fallback");

  writeRecord("exact", recordWithTitle("exact filename title"));
  writeRecord("session-exact", recordWithTitle("variant filename title"));
  writeRecord("session-aaa", recordWithTitle("prefixed variant title"));
  writeRecord("bbb", recordWithTitle("stripped variant title"));
  const variants = await readSessionTitles(ROOT, ["exact", "aaa", "session-bbb"]);
  assert.equal(variants.exact, "exact filename title", "exact ID filename wins over session- variant");
  assert.equal(variants.aaa, "prefixed variant title", "session- prefix variant is tried");
  assert.equal(variants["session-bbb"], "stripped variant title", "session- prefix is stripped for the variant");

  writeRecord("long-title", recordWithTitle("x".repeat(300)));
  const capped = await readSessionTitles(ROOT, ["long-title"]);
  assert.equal(capped["long-title"], "x".repeat(240), "title text is capped at 240 characters");

  fs.writeFileSync(path.join(SESSIONS, "malformed.json"), "{not-json");
  fs.writeFileSync(path.join(SESSIONS, "oversized.json"), Buffer.alloc(1024 * 1024 + 1, 0x20));
  writeRecord("wrong-shape", { rows: { title: { val: 42 }, titleInput: { val: { first: { text: 99 } } } } });
  writeRecord("good-after-failures", recordWithTitle("still available"));
  const failures = await readSessionTitles(ROOT, [
    "missing", "malformed", "oversized", "wrong-shape", "good-after-failures", "unknown",
  ]);
  for (const id of ["missing", "malformed", "oversized", "wrong-shape", "unknown"]) {
    assert.equal(Object.prototype.hasOwnProperty.call(failures, id), false, `${id} has no title entry`);
  }
  assert.equal(failures["good-after-failures"], "still available", "per-file failures do not stop later IDs");

  const escapeId = "../escape";
  const absoluteId = path.join(TMP, "absolute");
  fs.writeFileSync(path.join(SESSIONS, "..", "escape.json"), JSON.stringify(recordWithTitle("escape")));
  fs.writeFileSync(`${absoluteId}.json`, JSON.stringify(recordWithTitle("absolute")));
  fs.mkdirSync(path.join(SESSIONS, "nested"), { recursive: true });
  fs.writeFileSync(path.join(SESSIONS, "nested", "id.json"), JSON.stringify(recordWithTitle("nested")));
  fs.writeFileSync(path.join(SESSIONS, "nested\\id.json"), JSON.stringify(recordWithTitle("backslash")));
  fs.writeFileSync(path.join(SESSIONS, ".json"), JSON.stringify(recordWithTitle("empty")));
  fs.writeFileSync(path.join(SESSIONS, "..json"), JSON.stringify(recordWithTitle("dot")));
  fs.writeFileSync(path.join(SESSIONS, "...json"), JSON.stringify(recordWithTitle("dotdot")));
  const unsafeIds = [escapeId, absoluteId, "nested/id", "nested\\id", "", ".", "..", "bad\0id"];
  const unsafe = await readSessionTitles(ROOT, unsafeIds);
  for (const id of unsafeIds) {
    assert.equal(Object.prototype.hasOwnProperty.call(unsafe, id), false, `unsafe ID ${JSON.stringify(id)} is ignored`);
  }

  const duplicateFile = writeRecord("duplicate", recordWithTitle("read once"));
  await countReads(duplicateFile, async (readCount) => {
    const duplicates = await readSessionTitles(ROOT, ["duplicate", "duplicate", "duplicate-unknown"]);
    assert.equal(duplicates.duplicate, "read once");
    assert.equal(Object.prototype.hasOwnProperty.call(duplicates, "duplicate-unknown"), false);
    assert.equal(readCount(), 1, "duplicate candidate IDs read their file once");
  });

  console.log("session-title-core: PASS");
})().catch((error) => {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.error(error);
  process.exit(1);
});
