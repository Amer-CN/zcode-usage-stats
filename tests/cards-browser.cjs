/* 独立 Chromium 验证真实卡面，不读取宿主 profile。CARD_BROWSER 可指定 Chromium。 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { buildCards } = require('../build/cards/build.cjs');
const { css, runtime } = buildCards();
const root = path.join(__dirname, '..');
let html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#eee;color:#111}.ust-page{height:100vh;overflow:auto;padding:20px;box-sizing:border-box}.face{width:280px;max-width:100%;margin:60px auto}.ust-card-runtime{width:100%}</style><style>${css}</style><button id="outside">Outside</button><div class="ust-page"><div class="face"></div><div style="height:900px"></div></div><script>${runtime}\nwindow.instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'UR',usage:'398.69亿'});</script>`;
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(html); }
  const name = req.url.split('/').pop();
  const file = path.join(root, 'assets/cards', name);
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', name.endsWith('.svg') ? 'image/svg+xml' : name.endsWith('.png') ? 'image/png' : 'font/ttf');
  res.end(fs.readFileSync(file));
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  if (process.env.CARD_FULL_PAGE) {
    const { createHarness } = require('./client-harness.cjs');
    const h = createHarness();
    const card = { key: 'deepseek', label: 'DeepSeek', tier: 'N', artwork: false, total: 39869000000, activeDays: 59, equivDays: 63.6,
      next: { tier: 'R', days: 7, equiv: 5, ready: true } };
    h.setResponder((req) => req.path === '/api/usage-stats' ? { status: 200, body: { ...h.summaryBody(), cards: { base: 627000000, cards: [card,
      { ...card, key: 'glm', label: 'GLM', total: 1200000, activeDays: 2, equivDays: .2, next: { ...card.next, ready: false } },
      { ...card, key: 'qwen', label: 'Qwen', total: 350000, activeDays: 1, equivDays: .1, next: { ...card.next, ready: false } }] } } } : undefined);
    await h.mount(); await h.click('卡册');
    const firstBack = h.htmlOf(h.nodesOfClass('ust-card-back')[0]);
    const markup = h.html().replace(firstBack, '<div class="face ust-card-face"></div>');
    h.unmount();
    html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}#outside{position:fixed;left:-1000px}.ust-page{height:100vh}</style><style>${fs.readFileSync(path.join(root, 'build/panel.css'), 'utf8')}\n${css}</style><body><button id="outside">Outside</button>${markup}<script>${runtime}\nwindow.instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'N',usage:'398.69亿'});</script>`;
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'album-browser-'));
  const browser = spawn(process.env.CARD_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    '--headless', '--no-first-run', '--disable-background-timer-throttling', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let port;
    for (let i = 0; i < 300 && !port; i++) { try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} await sleep(30); }
    assert.ok(port, 'browser started');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => { socket.onopen = resolve; });
    let id = 0; const calls = new Map(), errors = [];
    socket.onmessage = ({ data }) => { const packet = JSON.parse(data); if (packet.method === 'Runtime.exceptionThrown') errors.push(packet.params.exceptionDetails.exception?.description || packet.params.exceptionDetails.text); const call = calls.get(packet.id); if (call) { calls.delete(packet.id); packet.error ? call.reject(Error(JSON.stringify(packet.error))) : call.resolve(packet.result); } };
    const send = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; calls.set(key, { resolve, reject }); socket.send(JSON.stringify({ id: key, method, params })); });
    const ev = async (expression) => { const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result.value; };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 2, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    for (let i = 0; i < 200; i++) { if (await ev('document.querySelector(".ust-card-runtime")?.dataset.reflect === "ready"')) break; await sleep(40); }
    assert.equal(await ev('document.querySelector(".ust-card-runtime")?.dataset.reflect'), 'ready');
    assert.equal(await ev('document.querySelector(".archive-number").textContent'), '398.69');
    assert.equal(await ev('getComputedStyle(document.querySelector("#outside")).position'), process.env.CARD_FULL_PAGE ? 'fixed' : 'static');
    for (const width of [320, 390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: false }); await sleep(120);
      assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true, 'no horizontal overflow ' + width);
      if (process.env.CARD_FULL_PAGE) {
        assert.equal(await ev('document.querySelector(".ust-page").scrollWidth <= document.querySelector(".ust-page").clientWidth'), true, 'pane no overflow ' + width);
        if (process.env.CARD_SCREENSHOT && [390, 1280].includes(width)) {
          for (const theme of ['light', 'dark']) {
            await ev(`document.body.toggleAttribute('data-ds-dark-theme', ${theme === 'dark'})`); await sleep(100);
            const shot = await send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(process.env.CARD_SCREENSHOT.replace(/\.png$/, `-${theme}-${width}.png`), Buffer.from(shot.data, 'base64'));
          }
        }
      }
    }
    for (const tier of ['N', 'R', 'SR', 'SSR', 'UR']) {
      await ev(`instance.destroy();instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'${tier}',usage:'12.34亿'})`); await sleep(150);
      assert.equal(await ev('document.querySelector(".card-size").dataset.displayTier'), tier);
      for (let i = 0; i < 100 && !(await ev('document.querySelector(".card-size").dataset.viewportRule')); i++) await sleep(40);
      assert.deepEqual(errors, []);
      assert.equal(await ev('document.querySelector(".card-size").dataset.viewportRule'), 'card-boundary', tier);
    }
    await ev('document.querySelector(".card-controller").click()'); await sleep(1800);
    assert.equal(await ev('document.querySelector(".card-size").dataset.presentZoom'), 'true');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }); await sleep(1600);
    assert.equal(await ev('Boolean(document.querySelector(".is-popover"))'), false);
    if (process.env.CARD_SCREENSHOT) {
      const shot = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.CARD_SCREENSHOT, Buffer.from(shot.data, 'base64'));
    }
    await ev('instance.destroy()'); await sleep(100);
    assert.equal(await ev('document.querySelectorAll(".ust-card-runtime").length'), 0);
    assert.deepEqual(errors, []);
    console.log('cards-browser: PASS (five tiers / 320–1280 / popover / Escape / scoped styles / cleanup)');
  } finally { socket?.close(); browser.kill(); server.close(); }
})().catch((error) => { console.error(error); server.close(); process.exitCode = 1; });
