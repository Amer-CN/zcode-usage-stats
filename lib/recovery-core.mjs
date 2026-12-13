// Pure decisions and canonical comparisons for ledger/snapshot recovery.
const plainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER;
const count = (value) => {
  let parsed;
  if (typeof value === 'number') parsed = value;
  else if (typeof value === 'string' && value.trim() !== '') parsed = Number(value);
  else return 0;
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(-MAX_SAFE_COUNT, Math.min(MAX_SAFE_COUNT, parsed));
};
const normalizedCounts = (value) => {
  if (Array.isArray(value)) return Array.from({ length: 4 }, (_, index) => count(value[index]));
  if (!plainObject(value)) return {};
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key,
    plainObject(child) || Array.isArray(child) ? normalizedCounts(child) : count(child)]));
};
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (!plainObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
};
function recordContribution(record) {
  const row = record && typeof record === 'object' ? record : {};
  return stable({
    id: typeof row.id === 'string' && row.id ? row.id : null,
    cwd: typeof row.cwd === 'string' && row.cwd ? row.cwd : null,
    m: count(row.m),
    t: normalizedCounts(row.t),
    u: normalizedCounts(row.u),
    h: normalizedCounts(row.h),
  });
}
function contributions(rows) {
  return (Array.isArray(rows) ? rows : []).map(recordContribution).map((row) => JSON.stringify(row)).sort();
}
function normalizedLegacy(value) {
  const legacy = plainObject(value) ? value : {};
  return stable({
    u: normalizedCounts(legacy.u),
    t: normalizedCounts(legacy.t),
    messageCount: count(legacy.messageCount),
    sessionCount: count(legacy.sessionCount),
  });
}
export function legacyMatches(left, right) {
  return JSON.stringify(normalizedLegacy(left)) === JSON.stringify(normalizedLegacy(right));
}
export function snapshotKindOf(snapshot) {
  if (snapshot && (snapshot.snapshotKind === 'full' || snapshot.snapshotKind === 'legacy-only')) return snapshot.snapshotKind;
  return Array.isArray(snapshot && snapshot.sessions) && snapshot.sessions.length > 0 ? 'full' : 'unknown';
}
export function stateMatchesSnapshot(state, snapshot) {
  if (!plainObject(state) || !plainObject(state.sessions) || !snapshot || !Array.isArray(snapshot.sessions)) return false;
  const left = contributions(Object.values(state.sessions));
  const right = contributions(snapshot.sessions);
  return left.length === right.length && left.every((row, index) => row === right[index])
    && JSON.stringify(normalizedLegacy(state.legacy)) === JSON.stringify(normalizedLegacy(snapshot.legacy));
}
export function recoveryDecision({ state, hasState, snapshot, hasSnapshot, isV3, hasV3Cache = false, legacyMatchesV3 = false }) {
  if (isV3 && snapshotKindOf(snapshot) === 'legacy-only') return hasV3Cache ? { mode: 'migrate-v3' } : { mode: 'conflict' };
  if (isV3 && hasSnapshot && snapshotKindOf(snapshot) === 'unknown' && Array.isArray(snapshot.sessions) && snapshot.sessions.length === 0) {
    return { mode: hasV3Cache && legacyMatchesV3 ? 'migrate-v3' : 'conflict' };
  }
  if (hasSnapshot && snapshotKindOf(snapshot) === 'unknown') {
    if (!hasState) return { mode: 'restore-snapshot' };
    return stateMatchesSnapshot(state, snapshot) ? { mode: 'adopt-matching' } : { mode: 'conflict' };
  }
  if (hasSnapshot && snapshotKindOf(snapshot) === 'full') {
    if (!hasState) return { mode: 'restore-snapshot' };
    if (state && state.ledgerComplete === true && state.ledgerGeneration && snapshot.ledgerGeneration
        && state.ledgerGeneration === snapshot.ledgerGeneration) return { mode: 'use-state' };
    if (state && state.snapshotGeneration && state.snapshotGeneration === snapshot.generation) return { mode: 'restore-snapshot' };
    if (state && state.ledgerComplete === true && state.ledgerGeneration && snapshot.ledgerGeneration) return { mode: 'restore-snapshot' };
    if (stateMatchesSnapshot(state, snapshot)) return { mode: 'adopt-matching' };
    return { mode: 'conflict' };
  }
  if (hasState && state && state.ledgerComplete === true && !hasSnapshot) return { mode: 'rebuild-from-state' };
  if (hasSnapshot && snapshotKindOf(snapshot) === 'legacy-only') return { mode: 'use-legacy-only' };
  if (hasState && !hasSnapshot) return { mode: 'use-state' };
  return { mode: 'scan' };
}
export function markLedger(state, generation) {
  return { ...state, ledgerGeneration: generation, ledgerComplete: true };
}
