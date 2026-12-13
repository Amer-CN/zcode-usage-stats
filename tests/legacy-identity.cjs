/* 合成内存数据：匿名历史不凭时间丢弃，稳定身份去重，披露真实贡献。 */
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const DAY = "2026-12-13";
const OLD = "C:\\private-source\\old.jsonl";
const OLD2 = "C:\\private-source\\old-2.jsonl";
const LIVE = "/live/new.jsonl";
const COPY = "/live/copy.jsonl";
let core;
const row = (input, extra = {}) => ({
  created: 100, last: 200, ver: 3, m: 1, t: { [DAY]: 1 },
  u: { [DAY]: { model: [input, 0, 0, 0] } }, h: {}, ...extra,
});
const live = (sourcePath, id, input, extra = {}) => ({
  path: sourcePath, rev: "r1", size: 100, mtimeMs: 10,
  parsed: row(input, { ver: 4, id, cwd: "/project", ...extra }),
});
const migrate = (files, liveSessions, cacheV3 = null) => core.migrateV3State({
  stateV3: { schema: 3, files }, liveSessions, cacheV3,
});
function totals(state) {
  const rows = [...Object.values(state.sessions), { ...state.legacy, m: state.legacy.messageCount }];
  return rows.reduce((sum, record) => ({
    input: sum.input + (record.u?.[DAY]?.model?.[0] || 0),
    turns: sum.turns + (record.t?.[DAY] || 0),
    messages: sum.messages + (record.m || 0),
  }), { input: 0, turns: 0, messages: 0 });
}

// Restoring timestamp folding must fail these independent, hand-counted fixtures.
for (const fixture of [
  { name: "1旧→1live", files: { [OLD]: row(5) }, lives: [live(LIVE, "a", 8)], want: [13, 2, 2, 2] },
  { name: "2旧→1live", files: { [OLD]: row(5), [OLD2]: row(7) }, lives: [live(LIVE, "a", 8)], want: [20, 3, 3, 3] },
  { name: "1旧→2不同ID", files: { [OLD]: row(5) }, lives: [live(LIVE, "a", 8), live(COPY, "b", 11)], want: [24, 3, 3, 3] },
  { name: "1旧→2同ID副本", files: { [OLD]: row(5) }, lives: [live(LIVE, "a", 8), { ...live(COPY, "a", 11), size: 10 }], want: [13, 2, 2, 2] },
  { name: "双方无创建时间", files: { [OLD]: row(5, { created: 0 }) }, lives: [live(LIVE, "a", 8, { created: 0 })], want: [13, 2, 2, 2] },
  { name: "旧记录缺创建时间", files: { [OLD]: row(5, { created: undefined }) }, lives: [live(LIVE, "a", 8)], want: [13, 2, 2, 2] },
]) {
  test(`${fixture.name}：匿名旧贡献独立保留`, () => {
    const state = migrate(fixture.files, fixture.lives);
    const actual = totals(state);
    assert.deepEqual([actual.input, actual.turns, actual.messages, Object.keys(state.sessions).length], fixture.want);
    const old = state.sessions["path:C:/private-source/old.jsonl"];
    assert.equal(old.id, null);
    assert.equal(old.cwd, null);
    assert.equal(old.sourcePath, OLD);
    assert.deepEqual(state.legacy, { u: {}, t: {}, messageCount: 0, sessionCount: 0 });
  });
}

test("同稳定ID：继续按版本而非用量选择canonical", () => {
  const state = migrate({ [OLD]: row(99, { id: "a", ver: 5 }) }, [live(LIVE, "a", 8)]);
  assert.deepEqual(Object.keys(state.sessions), ["id:a"]);
  assert.deepEqual(totals(state), { input: 99, turns: 1, messages: 1 });
  assert.equal(state.sessions["id:a"].cwd, null);
  assert.equal(state.sources[LIVE].sessionKey, "id:a");
});

test("同路径后补ID：旧匿名记录替换为一个稳定身份", () => {
  const state = migrate({ [OLD]: row(5) }, [live(OLD, "restored", 8)]);
  assert.deepEqual(Object.keys(state.sessions), ["id:restored"]);
  assert.deepEqual(totals(state), { input: 8, turns: 1, messages: 1 });
  assert.equal(state.sessions["id:restored"].cwd, "/project");
  assert.equal(state.sources[OLD].sessionKey, "id:restored");
});

test("重复迁移、删源与快照重启：历史与legacy残差均只保留一次", () => {
  const cache = { ok: true, schemaVersion: 3, messageCount: 4, sessionCount: 4,
    days: [{ date: DAY, turns: 5, byModel: [{ model: "model", input: 20, output: 0, cacheRead: 0, cacheWrite: 0 }] }] };
  const first = migrate({ [OLD]: row(5) }, [live(LIVE, "a", 8)], cache);
  assert.deepEqual(first.legacy, { u: { [DAY]: { model: [7, 0, 0, 0] } }, t: { [DAY]: 3 }, messageCount: 2, sessionCount: 2 });
  assert.deepEqual(totals(first), { input: 20, turns: 5, messages: 4 });
  assert.deepEqual(migrate({ [OLD]: row(5) }, [live(LIVE, "a", 8)], cache), first);
  const snapshot = { sessions: Object.entries(first.sessions).map(([key, record]) => ({ key, ...record })), legacy: first.legacy };
  const restored = core.stateFromSnapshot(JSON.parse(JSON.stringify(snapshot)));
  const twice = core.pruneMissingSources(core.pruneMissingSources(restored, []), []);
  assert.deepEqual(totals(twice), { input: 20, turns: 5, messages: 4 });
  assert.equal(Object.keys(twice.sessions).length + twice.legacy.sessionCount, 4);
  assert.equal(twice.sessions["path:C:/private-source/old.jsonl"].id, null);
  assert.equal(twice.sessions["path:C:/private-source/old.jsonl"].sourcePath, null);
  assert.deepEqual(twice.legacy, first.legacy);
});

test("warning：匿名实际贡献披露且不泄露内部路径或重复逐行告警", () => {
  assert.equal(typeof core.identityWarningsOf, "function", "缺少匿名身份披露helper");
  const state = migrate({ [OLD]: row(5), [OLD2]: row(7) }, [live(LIVE, "a", 8)]);
  const before = JSON.stringify(state);
  const warnings = core.identityWarningsOf(state);
  assert.equal(warnings.length, 1);
  assert.equal(typeof warnings[0], "string");
  assert.match(warnings[0], /稳定.*ID/i);
  assert.match(warnings[0], /无法.*去重/);
  assert.match(warnings[0], /可能.*重复/);
  for (const secret of [OLD, OLD2, LIVE, "private-source", "path:", "old.jsonl"]) assert.ok(!warnings[0].includes(secret));
  assert.deepEqual(core.identityWarningsOf(state), warnings);
  assert.equal(JSON.stringify(state), before);
  const restored = core.stateFromSnapshot({ sessions: [{ id: null, m: 1 }] });
  assert.equal(core.identityWarningsOf(restored).length, 1, "快照匿名记录无sourcePath也要披露");
});

test("warning：usage每桶、turn或message单独有贡献均披露", () => {
  assert.equal(typeof core.identityWarningsOf, "function", "缺少匿名身份披露helper");
  const contributions = [
    { u: { [DAY]: { model: [1, 0, 0, 0] } } },
    { u: { [DAY]: { model: [0, 1, 0, 0] } } },
    { u: { [DAY]: { model: [0, 0, 1, 0] } } },
    { u: { [DAY]: { model: [0, 0, 0, "1"] } } },
    { t: { [DAY]: 1 } }, { m: 1 },
  ];
  for (const contribution of contributions) {
    assert.equal(core.identityWarningsOf({ sessions: { anonymous: { id: null, ...contribution } } }).length, 1,
      JSON.stringify(contribution));
  }
});

test("warning：稳定ID、空匿名行、畸形无贡献与legacy-only均不告警", () => {
  assert.equal(typeof core.identityWarningsOf, "function", "缺少匿名身份披露helper");
  for (const state of [null, undefined, {}, { sessions: null },
    { sessions: { stable: row(5, { id: "a" }) } },
    { sessions: { anonymous: { id: null, created: 1, last: 2, cwd: "/metadata", sourcePath: OLD, m: 0, t: { [DAY]: 0 }, u: { [DAY]: { model: [0, 0, 0, 0] } } } } },
    { sessions: { a: null, b: 42, c: { m: NaN, t: null, u: { [DAY]: { model: "broken" } } } } },
    { sessions: {}, legacy: { u: { [DAY]: { model: [5, 0, 0, 0] } }, messageCount: 1 } },
  ]) assert.deepEqual(core.identityWarningsOf(state), []);
});

(async () => {
  core = await import(pathToFileURL(path.join(__dirname, "..", "lib", "usage-core.mjs")).href);
  let failed = 0;
  const selected = tests.filter(({ name }) => !process.argv[2] || name.includes(process.argv[2]));
  assert.ok(selected.length, "没有匹配的测试");
  for (const { name, fn } of selected) {
    try { await fn(); process.stdout.write(`PASS ${name}\n`); }
    catch (error) { failed++; process.stderr.write(`FAIL ${name}\n${error.stack}\n`); }
  }
  process.stdout.write(`${selected.length - failed}/${selected.length} passed\n`);
  process.exitCode = failed ? 1 : 0;
})().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
