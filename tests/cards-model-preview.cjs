const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function createModelPreview() {
  const { css, runtime } = require('../build/cards/build.cjs').buildCards();
  const root = path.join(__dirname, '..');
  const { CARD_ASSETS } = await import(pathToFileURL(path.join(root, 'lib/card-assets.mjs')).href);
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      const family = ['gpt', 'claude', 'deepseek'].includes(url.searchParams.get('family')) ? url.searchParams.get('family') : 'gpt';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>${family} · 生产挂载五级验收</title><link rel="icon" href="data:,">
        <style>body{margin:0;background:#e9edf3;color:#172238;font:14px system-ui}.ust-page{min-height:100vh;padding:28px;box-sizing:border-box}h1{font-size:20px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}article{min-width:0}h2{font-size:16px;text-align:center}.face{width:280px;max-width:100%;margin:auto}p{line-height:1.6}@media(max-width:360px){.ust-page{padding-inline:10px}}</style>
        <style>${css}</style><body><div class="ust-page"><h1>${family} · 生产挂载五级验收</h1>
        <p>仅使用合成用量；复用实际插件构建库、挂载包装与严格素材白名单，不读取宿主 profile。</p>
        <main>${['N', 'R', 'SR', 'SSR', 'UR'].map((tier) => `<article><h2>${tier}</h2><div class="face" data-tier="${tier}"></div></article>`).join('')}</main></div>
        <script>${runtime}
        window.instances=[...document.querySelectorAll('.face')].map(host=>{const tier=host.dataset.tier;
          const instance=mountCollectibleCard(host,{family:${JSON.stringify(family)},tier,usage:'223.41亿'});
          host.querySelector('.card-size').dataset.option=tier;return instance;});</script></html>`);
    }
    const prefix = '/api/usage-stats/card-assets/';
    const name = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
    if (!Object.hasOwn(CARD_ASSETS, name)) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', CARD_ASSETS[name]);
    res.end(fs.readFileSync(path.join(root, 'assets/cards', name)));
  });
}

module.exports = { createModelPreview };
if (require.main === module) createModelPreview().then((server) => {
  server.listen(Number(process.env.PORT || 4181), '127.0.0.1', () => console.log('Production card mount preview: http://127.0.0.1:' + server.address().port));
}).catch((error) => { console.error(error); process.exitCode = 1; });
