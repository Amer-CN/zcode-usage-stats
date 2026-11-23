/* 侧栏入口契约：0.2.0 起统计页从「设置面板」搬到「左侧栏 + main 整页」。
 * 这里只读合成产物 lib/client.js（= build/client.new.js），确保构建产物里真的有这两个座位。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const client = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8');

let checks = 0;
const check = (name, fn) => {
  fn();
  checks++;
  console.log('  ok  ' + name);
};

check('侧栏入口注册到 sidebar.panellist，id 与 main 的 key 同名', () => {
  assert.match(client, /const PLUGIN_ID = "dsh-usage-stats"/);
  assert.match(client, /ctx\.slots\.inject\("sidebar\.panellist"/);
  assert.match(client, /name: "sidebar\.panellist",\s*\n\s*id: PLUGIN_ID/);
  assert.match(client, /ctx\.slots\.inject\("main"/);
  assert.match(client, /name: "main",\s*\n\s*key: PLUGIN_ID/);
});

check('不再占用设置页分区（只有一个入口）', () => {
  assert.doesNotMatch(client, /settings\.section/);
});

check('侧栏图标：更新圆点画在 viewBox 内', () => {
  assert.match(client, /ust-nav-badge/);
  assert.match(client, /cx: 20, cy: 4, r: 3\.2/);
});

check('页脚有版本号，命中更新时给可复制指令', () => {
  assert.match(client, /className: "ust-ver"/);
  assert.match(client, /ust-update-prompt/);
  assert.match(client, /复制更新指令/);
});

check('版本只从宿主端点取，客户端不直连 GitHub', () => {
  assert.match(client, /"\/api\/usage-stats\/version"/);
  assert.doesNotMatch(client, /api\.github\.com/);
});

check('整页容器使用 .ust-page（padding / max-width 由 layout.cjs 统一换算）', () => {
  assert.match(client, /className: "ust-root ust-page"/);
});

check('整页自己撑满高度并滚动（main 座位不给滚动容器）', () => {
  const css = fs.readFileSync(path.join(root, 'build', 'panel.css'), 'utf8');
  const block = /\.ust-page\s*\{([^}]*)\}/.exec(css);
  assert.ok(block, '.ust-page 规则存在');
  assert.match(block[1], /height:\s*100%/, '高度撑满座位');
  assert.match(block[1], /min-height:\s*0/, '允许在 flex 里收缩');
  assert.match(block[1], /overflow-y:\s*auto/, '内容超高时自己滚动');
});

console.log(`OK: ${checks} sidebar checks passed`);
