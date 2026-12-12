/* Real React + real mapping HTTP handlers, isolated synthetic sessions/profile only. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.join(__dirname, '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  const reactDir = process.env.REACT_DIR || process.env.CARD_REACT_DIR;
  assert.ok(reactDir, 'REACT_DIR points to existing React 18 UMD files');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mapping-browser-'));
  process.env.DSH_HOME = path.join(tmp, 'home');
  process.env.USAGE_STATS_CACHE_DIR = path.join(tmp, 'cache');
  const session = path.join(process.env.DSH_HOME, 'sessions', 'project', 'session');
  fs.mkdirSync(session, { recursive: true });
  const longName = 'relay/anonymous-' + 'very-long-model-name-'.repeat(9);
  const models = ['hungerg', 'HungerG', 'qwen-preview', longName];
  const events = [{ type: 'session', version: 4, id: 'browser-mapping', cwd: '/synthetic', createdAt: 1790000000000 },
    ...models.map((model, seq) => ({ type: 'assistant/message', seq, time: 1790000000000 + seq * 60000,
      data: { turn: seq, step: seq, message: { role: 'assistant', source: { provider: 'synthetic', model } }, usage: { inputTokens: (seq + 1) * 100 } } }))];
  fs.writeFileSync(path.join(session, 'session.v4.jsonl'), events.map(JSON.stringify).join('\n') + '\n');
  const routes = new Map();
  const plugin = await import(pathToFileURL(path.join(root, 'lib/index.mjs')).href);
  plugin.apply({ effect(acquire) { return acquire(); }, webServer: { register(route) { routes.set(route.path, route); } }, connection: { requestRejection() {} } });
  execFileSync(process.execPath, [path.join(root, 'build/assemble.cjs')], { stdio: 'ignore' });
  const server = http.createServer(async (req, res) => {
    try {
      const routePath = new URL(req.url, 'http://localhost').pathname;
      if (routePath === '/api/usage-stats/version') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ok: true, current: '0.3.0', updateAvailable: false })); }
      if (routes.has(routePath)) return await routes.get(routePath).handler(req, res);
      if (routePath === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>模型归属隔离验收</title><style>body{margin:0}#app{height:100vh}</style><div id="app"></div><script src="/react.js"></script><script src="/react-dom.js"></script><script>
          window.uiErrors=[];window.mappingRequests=[];window.addEventListener('error',e=>uiErrors.push(e.message));
          const originalFetch=window.fetch.bind(window);window.fetch=async(url,options={})=>{if(String(url).includes('/cards/model-family')){const response=await originalFetch(url,options);window.mappingRequests.push({url:String(url),status:response.status,body:await response.clone().text()});return response;}return originalFetch(url,options);};
          window.reactRoot=ReactDOM.createRoot(document.querySelector('#app'));
          window.__ModuleLoader__={load({factory}){factory(n=>{if(n==='react')return React;throw Error(n)}).apply({effect(fn){fn()},slots:{inject(n,fn){fn()},register(spec,Component){if(spec.name==='main')reactRoot.render(React.createElement(React.StrictMode,null,React.createElement(Component)))}}});}};
          </script><script src="/client.js"></script></html>`);
      }
      const files = { '/client.js': path.join(root, 'build/client.new.js'), '/react.js': path.join(reactDir, 'react.development.js'), '/react-dom.js': path.join(reactDir, 'react-dom.development.js') };
      if (files[routePath]) { res.setHeader('Content-Type', 'text/javascript'); return res.end(fs.readFileSync(files[routePath])); }
      res.statusCode = 404; res.end();
    } catch (error) { res.statusCode = 500; res.end(String(error)); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browserProfile = path.join(tmp, 'browser');
  const browser = spawn(process.env.CARD_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    '--headless', '--no-first-run', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--remote-debugging-port=0', '--user-data-dir=' + browserProfile, 'about:blank',
  ], { stdio: 'ignore' });
  let socket;
  try {
    let port;
    for (let i = 0; i < 150 && !port; i++) { try { port = fs.readFileSync(path.join(browserProfile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} await sleep(50); }
    assert.ok(port, 'browser publishes a debugging port');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0; const calls = new Map();
    socket.onmessage = ({ data }) => {
      const packet = JSON.parse(data), pending = calls.get(packet.id);
      if (!pending) return;
      calls.delete(packet.id); clearTimeout(pending.timer);
      packet.error ? pending.reject(Error(JSON.stringify(packet.error))) : pending.resolve(packet.result);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const key = ++id, timer = setTimeout(() => { calls.delete(key); reject(Error('CDP timeout: ' + method)); }, 20000);
      calls.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params }));
    });
    const ev = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const until = async (expression, label) => {
      for (let i = 0; i < 150; i++) { if (await ev(expression)) return; await sleep(40); }
      if (label === 'HTTP save succeeds') {
        const diagnostic = await ev(`({feedback:document.querySelector('.ust-mapping-feedback')?.textContent,select:document.querySelector('[aria-label="为 hungerg 选择厂商"]')?.value,
          disabled:document.querySelector('[aria-label="保存 hungerg 的归属"]')?.disabled,requests:window.mappingRequests,errors:window.uiErrors})`);
        throw Error('Timed out: ' + label + ' ' + JSON.stringify(diagnostic));
      }
      throw Error('Timed out: ' + label);
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    await until('Boolean(document.querySelector("#ust-tab-album"))', 'stats loaded');
    await ev('document.querySelector("#ust-tab-album").click()');
    await until('Boolean(document.querySelector(".ust-card-display"))', 'album cards mounted');
    assert.ok(await ev('document.querySelector(".ust-card-display").getBoundingClientRect().top < 190'), 'the cards lead the first viewport before attribution controls');
    await ev('(()=>{const panel=document.querySelector(".ust-model-mapping");panel.open=true;panel.scrollIntoView({block:"start"})})()');
    await until('Boolean(document.querySelector(".ust-model-mapping select"))', 'mapping mounted');
    assert.equal(await ev('document.querySelector(\'[aria-label="为 hungerg 选择厂商"]\').value'), '');
    assert.equal(await ev('document.querySelector(\'[aria-label="保存 hungerg 的归属"]\').disabled'), true);
    const output = process.env.MAPPING_SCREENSHOTS || path.join(root, '.superpowers/sdd/2026-12-09-manual-model-family-mapping/screenshots');
    fs.mkdirSync(output, { recursive: true });
    for (const width of [320, 390, 768, 1280]) {
      for (const dark of [false, true]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
        await ev(`document.body.toggleAttribute('data-ds-dark-theme',${dark})`);
        await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
        await ev('document.querySelector(".ust-model-mapping").scrollIntoView({block:"start"})');
        const geometry = await ev(`(()=>{const p=document.querySelector('.ust-page'),s=document.querySelector('[aria-label="为 hungerg 选择厂商"]');return {page:[p.clientWidth,p.scrollWidth],doc:[innerWidth,document.documentElement.scrollWidth],font:parseFloat(getComputedStyle(s).fontSize),height:s.getBoundingClientRect().height}})()`);
        assert.ok(geometry.page[1] <= geometry.page[0] + 1 && geometry.doc[1] <= geometry.doc[0] + 1, 'no horizontal overflow at ' + width);
        if (width < 621) { assert.ok(geometry.font >= 16); assert.ok(geometry.height >= 44); }
        const image = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(output, `mapping-${width}-${dark ? 'dark' : 'light'}.png`), Buffer.from(image.data, 'base64'));
      }
    }
    await ev(`(()=>{const s=document.querySelector('[aria-label="为 hungerg 选择厂商"]');s.focus();s.value='step';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await until('!document.querySelector(\'[aria-label="保存 hungerg 的归属"]\').disabled', 'explicit choice enables save');
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const focusedSave = await ev('document.activeElement.getAttribute("aria-label")');
    assert.equal(focusedSave, '保存 hungerg 的归属', 'keyboard order reaches save: ' + focusedSave);
    // DOM click exercises the same button callback after proving it is reachable by keyboard focus.
    await ev('document.activeElement.click()');
    await until('document.querySelector(".ust-mapping-feedback")?.textContent.includes("已归入 Step")', 'HTTP save succeeds');
    assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.USAGE_STATS_CACHE_DIR, 'usage-stats-cards.json'))).modelFamilies.hungerg, 'step');
    assert.equal(await ev('document.querySelector(\'[aria-label="为 HungerG 选择厂商"]\').value'), '');
    await send('Page.reload', { ignoreCache: true });
    await until('Boolean(document.querySelector("#ust-tab-album"))', 'reload stats');
    await ev('document.querySelector("#ust-tab-album").click()');
    await until('document.querySelector(\'[aria-label="为 hungerg 选择厂商"]\')?.value==="step"', 'saved mapping restored');
    await ev('document.querySelector(".ust-model-mapping").open=true;document.querySelector(\'[aria-label="移除 hungerg 的手动归属"]\').click()');
    await until('document.querySelector(\'[aria-label="为 hungerg 选择厂商"]\')?.value===""', 'remove explicit mapping');
    assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.USAGE_STATS_CACHE_DIR, 'usage-stats-cards.json'))).modelFamilies.hungerg, undefined);
    assert.deepEqual(await ev('window.uiErrors'), []);
    await ev('reactRoot.unmount()');
    assert.equal(await ev('document.querySelector(".ust-root")'), null);
    console.log('model-mapping-browser: PASS (real React StrictMode + HTTP mapping / keyboard / reload persistence / remove / exact-case isolation / long name / 8 responsive theme screenshots)');
    console.log('Screenshots: ' + output);
  } finally { socket?.close(); browser.kill(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
