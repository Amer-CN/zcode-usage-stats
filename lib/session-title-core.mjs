import { open } from "node:fs/promises";
import { isAbsolute, join, win32 } from "node:path";

const MAX_TITLE_FILE_BYTES = 1024 * 1024;
const MAX_TITLE_CHARS = 240;
const READ_CHUNK_BYTES = 64 * 1024;
const UNSAFE_BASENAME_RE = /[<>:"/\\|?*\u0000-\u001f]/;

function safeSessionId(id) {
  if (typeof id !== "string" || id === "" || id.trim() === "") return false;
  if (id === "." || id === ".." || UNSAFE_BASENAME_RE.test(id)) return false;
  if (id.endsWith(".") || id.endsWith(" ")) return false;
  if (isAbsolute(id) || win32.isAbsolute(id)) return false;
  return true;
}

function candidatesFor(id) {
  const variant = id.startsWith("session-") ? id.slice("session-".length) : `session-${id}`;
  return variant && variant !== id ? [id, variant] : [id];
}

function normalizeTitle(value) {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/gu, " ").trim();
  return Array.from(text).slice(0, MAX_TITLE_CHARS).join("");
}

function titleOf(record) {
  // 真实 projcache 文件是 {version, record:{identity, rows}} 两层包装；兼容顶层 rows 的旧形状。
  const rows = record?.record?.rows || record?.rows;
  return normalizeTitle(rows?.title?.val)
    || normalizeTitle(rows?.titleInput?.val?.first?.text);
}

// 只读当前页用到的标题文件；单文件最大 1 MiB，坏文件不影响其它会话。
async function readTitleRecord(file) {
  let handle;
  try {
    handle = await open(file, "r");
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_TITLE_FILE_BYTES) return null;
    const chunks = [];
    let total = 0;
    while (total <= MAX_TITLE_FILE_BYTES) {
      const length = Math.min(READ_CHUNK_BYTES, MAX_TITLE_FILE_BYTES + 1 - total);
      const chunk = Buffer.alloc(length);
      const { bytesRead } = await handle.read(chunk, 0, length, null);
      if (bytesRead === 0) break;
      chunks.push(chunk.subarray(0, bytesRead));
      total += bytesRead;
      if (total > MAX_TITLE_FILE_BYTES) return null;
    }
    return JSON.parse(Buffer.concat(chunks, total).toString("utf8"));
  } catch {
    return null;
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* 读失败已经按无标题处理 */ }
    }
  }
}

export async function readSessionTitles(root, ids) {
  if (typeof root !== "string" || root.trim() === "" || !Array.isArray(ids)) return {};
  const dir = join(root, "storages", "session_projcache", "sessions");
  const records = new Map();
  const titles = new Map();
  const readRecord = (file) => {
    if (!records.has(file)) records.set(file, readTitleRecord(file));
    return records.get(file);
  };

  for (const id of new Set(ids)) {
    if (!safeSessionId(id)) continue;
    for (const candidate of candidatesFor(id)) {
      const record = await readRecord(join(dir, `${candidate}.json`));
      const title = titleOf(record);
      if (!title) continue;
      titles.set(id, title);
      break;
    }
  }
  return Object.fromEntries(titles);
}
