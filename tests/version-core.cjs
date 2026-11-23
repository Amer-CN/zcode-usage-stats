/* 版本比较 / 更新判定：宿主路由与测试共用 lib/version-core.mjs 这一份口径 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const core = await import(pathToFileURL(path.join(__dirname, '..', 'lib', 'version-core.mjs')).href);
  const { parseVersion, compareVersions, pickLatest, isFresh, updateAvailable, updatePrompt, VERSION_TTL_MS } = core;

  let checks = 0;
  const check = (name, fn) => {
    fn();
    checks++;
    console.log('  ok  ' + name);
  };

  check('解析：v 前缀、预发布、非法输入', () => {
    assert.equal(parseVersion('v0.1.4').major, 0);
    assert.equal(parseVersion('0.2.0-rc.1').pre.join('.'), 'rc.1');
    assert.equal(parseVersion('nightly'), null);
    assert.equal(parseVersion(null), null);
  });

  check('比较：大小、预发布低于正式版、无法解析时不乱比', () => {
    assert.equal(compareVersions('0.2.0', '0.1.9'), 1);
    assert.equal(compareVersions('0.1.10', '0.1.9'), 1);
    assert.equal(compareVersions('0.2.0-rc.1', '0.2.0'), -1);
    assert.equal(compareVersions('0.2.0', '0.2.0'), 0);
    assert.equal(compareVersions('nightly', '0.2.0'), 0);
  });

  check('取最高稳定版：跳过预发布和非版本 tag', () => {
    assert.equal(pickLatest(['v0.1.4', 'v0.2.1-rc.2', 'v0.2.0', 'nightly', 'v0.1.10']), '0.2.0');
    assert.equal(pickLatest([{ name: 'v0.1.4' }, { name: 'v0.1.9' }]), '0.1.9');
  });

  check('只有预发布时不上报（不把 beta 推给普通用户）', () => {
    assert.equal(pickLatest(['v0.3.0-rc.1', 'v0.3.0-beta.2']), null);
    assert.equal(pickLatest([]), null);
  });

  check('atom 兜底：从 tags.atom 里认出版本，忽略 feed 标题和其它链接', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Tags from zcode-usage-stats</title>
  <entry><title>v0.2.1</title><link href="https://github.com/x/y/releases/tag/v0.2.1"/></entry>
  <entry><title>v0.2.0</title></entry>
  <entry><title>友链</title></entry>
</feed>`;
    assert.equal(core.pickLatestFromAtom(xml), '0.2.1');
    assert.equal(core.pickLatestFromAtom(''), null);
    assert.equal(core.pickLatestFromAtom('<feed><title>Tags from x</title></feed>'), null);
  });

  check('缓存新鲜度：6 小时', () => {
    assert.equal(VERSION_TTL_MS, 6 * 60 * 60 * 1000);
    assert.equal(isFresh(Date.now() - 1000, Date.now()), true);
    assert.equal(isFresh(Date.now() - VERSION_TTL_MS - 1, Date.now()), false);
    assert.equal(isFresh(0, Date.now()), false);
  });

  check('更新判定：只在远端更高时为真', () => {
    assert.equal(updateAvailable('0.1.4', '0.2.0'), true);
    assert.equal(updateAvailable('0.2.0', '0.2.0'), false);
    assert.equal(updateAvailable('0.2.1', '0.2.0'), false);
    assert.equal(updateAvailable('', null), false);
  });

  check('更新指令：一句话、带版本和仓库，可直接丢给 AI', () => {
    const prompt = updatePrompt('v0.2.0', 'Amer-CN/zcode-usage-stats');
    assert.match(prompt, /zcode-usage-stats/);
    assert.match(prompt, /更新到 v0\.2\.0/);
    assert.match(prompt, /https:\/\/github\.com\/Amer-CN\/zcode-usage-stats/);
    assert.equal(updatePrompt('', 'x'), '');
  });

  console.log(`OK: ${checks} version-core checks passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
