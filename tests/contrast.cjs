/* 从实际 CSS 读取明暗主题令牌（含 DSH 宿主变量的回退值），不用一份脱离真源的硬编码色板自证合规。 */
const { themeTokens } = require('./theme-tokens.cjs');
function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255).map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
}
function ratio(a, b) { const values = [luminance(a), luminance(b)].sort((x, y) => y - x); return (values[0] + .05) / (values[1] + .05); }
const tokens = themeTokens();
let bad = 0;
function check(a, b, minimum, label) {
  if (!a || !b) { bad++; console.log(`  FAIL ${label} 缺少令牌`); return; }
  const value = ratio(a, b), pass = value >= minimum;
  if (!pass) bad++;
  console.log(`  ${pass ? 'PASS' : 'FAIL'} ${label} ${value.toFixed(2)}:1 (≥${minimum})`);
}
for (const [theme, p] of [['浅色', tokens.light], ['深色', tokens.dark]]) {
  console.log('=== ' + theme + ' · 实际 CSS ===');
  for (const background of ['bg', 'surface', 'well', 'accent-soft']) {
    for (const text of ['ink', 'muted', 'faint']) check(p[text], p[background], 4.5, text + ' / ' + background);
  }
  check(p['accent-ink'], p['action-fill'], 4.5, '主操作文字');
  check(p['action-fill'], p.surface, 4.5, '链接与状态文字');
  check(p['action-fill'], p['seg-pill'], 4.5, '选中分段文字');
  check(p.muted, p['seg-track'], 4.5, '未选分段文字');
  check(p.accent, p.bg, 3, '焦点 / 数据状态');
  check(p.accent, p.well, 3, '占比条 / 进度条');
  check(p['tip-fg'], p['tip-bg'], 4.5, '提示框文字');
  check(p['error-ink'], p['error-bg'], 4.5, '升级失败文字');
  for (const [key, min] of [['l0', 3], ['l1', 3], ['l2', 3], ['l3', 3], ['l4', 2.2], ['l5', 1.6], ['quiet', 1.2]]) check(p[key], p.bg, min, key);
}
console.log(bad ? `${bad} 项未达标。` : '实际主题文字与图形对比度全部达标。');
process.exitCode = bad ? 1 : 0;
