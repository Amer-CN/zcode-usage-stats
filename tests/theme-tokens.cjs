/* 从 build/panel.css 解析明暗主题令牌：
 *   --x: #HEX                     → HEX
 *   --x: var(--dsw-host, #HEX)    → HEX（宿主变量缺席时的回退值，与发布的宿主主题同值）
 *   --x: var(--y)                 → 同一主题块里 --y 的结果
 * 对比度与色板门禁共用，避免各自维护一份脱离真源的硬编码色板。 */
const fs = require('node:fs');
const path = require('node:path');

const LIGHT_BLOCK = /\.ust-root\s*\{([^}]*)\}/;
const DARK_BLOCK = /body\[data-ds-dark-theme\]\s*\.ust-root\s*\{([^}]*)\}/;

function readCss() {
  return fs.readFileSync(path.join(__dirname, '..', 'build', 'panel.css'), 'utf8');
}

function parseBlock(block) {
  const raw = {};
  for (const match of block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) raw[match[1]] = match[2].trim();
  const resolved = {};
  const resolve = (name, seen = new Set()) => {
    if (name in resolved) return resolved[name];
    if (seen.has(name) || !(name in raw)) return undefined;
    seen.add(name);
    const value = raw[name];
    let hex;
    if (/^#[\da-f]{6}$/i.test(value)) hex = value.toUpperCase();
    else {
      const fallback = /^var\(--[\w-]+\s*,\s*(#[\da-f]{6})\s*\)$/i.exec(value);
      const local = /^var\(--([\w-]+)\)$/i.exec(value);
      if (fallback) hex = fallback[1].toUpperCase();
      else if (local) hex = resolve(local[1], seen);
    }
    resolved[name] = hex;
    return hex;
  };
  Object.keys(raw).forEach((name) => resolve(name));
  return resolved;
}

function themeTokens(css = readCss()) {
  const light = LIGHT_BLOCK.exec(css), dark = DARK_BLOCK.exec(css);
  if (!light || !dark) throw new Error('panel.css must declare light and dark .ust-root theme blocks');
  return { light: parseBlock(light[1]), dark: parseBlock(dark[1]) };
}

module.exports = { themeTokens };
