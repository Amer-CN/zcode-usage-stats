/* 独立 Chromium 验证真实卡面，不读取宿主 profile。CARD_BROWSER 可指定 Chromium。 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { decodePng, laplacianStd } = require('./card-sharpness.cjs');
const { spawn } = require('node:child_process');
const { buildCards } = require('../build/cards/build.cjs');
const { css, runtime } = buildCards();
const viewportContext = { window: {} };
require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../build/cards/reference/card-viewport.js'), 'utf8'), viewportContext);
const claudeHem = Array.from(viewportContext.window.CardViewport.CLAUDE_UR_HEM, ({ x, y }) => ({ x, y }));
function readPortraitProjection(boundary) {
  const root = document.querySelector('.card-size[data-model="claude"]');
  const card = root.querySelector('.card-controller'), plane = root.querySelector('.character-plane');
  const rim = root.querySelector('.frame-plane'), art = plane.querySelector('.character-art>.character');
  const style = getComputedStyle(root), planeStyle = getComputedStyle(plane), planeMatrix = new DOMMatrix(planeStyle.transform);
  const planeZoom = parseFloat(planeStyle.zoom) || 1;
  const local = new DOMMatrix(getComputedStyle(card).transform);
  const zoom = Number(root.dataset.baseScale || 1) * Number(root.dataset.presentScale || 1);
  const matrix = new DOMMatrix(getComputedStyle(root.querySelector('.card-popover-rotation')).transform)
    .scale(zoom, zoom, zoom).multiply(local);
  const points = (art.style.clipPath.match(/-?[\d.]+%\s+-?[\d.]+%/g) || [])
    .map(pair => pair.match(/-?[\d.]+/g).map(Number));
  const left = parseFloat(style.getPropertyValue('--art-left')), top = parseFloat(style.getPropertyValue('--art-top'));
  const width = parseFloat(style.getPropertyValue('--art-width')), height = parseFloat(style.getPropertyValue('--art-height'));
  const z = parseFloat(plane.style.getPropertyValue('--z')), rimZ = parseFloat(rim.style.getPropertyValue('--z'));
  let error = 0;
  for (let i = 0; i < Math.min(points.length, boundary.length); i++) {
    const x = left + points[i][0] * width / 100, y = top + points[i][1] * height / 100;
    const portrait = matrix.transformPoint(new DOMPoint((x - 170) * planeMatrix.m11 * planeZoom, (y - 238) * planeMatrix.m22 * planeZoom, z));
    const frame = matrix.transformPoint(new DOMPoint(boundary[i].x - 170, boundary[i].y - 238, rimZ));
    error = Math.max(error, Math.abs(portrait.x / portrait.w - frame.x / frame.w), Math.abs(portrait.y / portrait.w - frame.y / frame.w));
  }
  return { points: points.length, expected: boundary.length, error, z, actualZ: planeMatrix.m43 * planeZoom, scaleZ: planeMatrix.m33,
    scaleX: planeMatrix.m11 * planeZoom, scaleY: planeMatrix.m22 * planeZoom, restScale: parseFloat(plane.style.getPropertyValue('--rest-scale')) };
}

const root = path.join(__dirname, '..');
let html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#eee;color:#111}.ust-page{height:100vh;overflow:auto;padding:20px;box-sizing:border-box}.face{width:280px;max-width:100%;margin:60px auto}.ust-card-runtime{width:100%}</style><style>${css}</style><button id="outside">Outside</button><div class="ust-page"><div class="face"></div><div style="height:900px"></div></div><script>const CSS = 'plugin stylesheet';\n${runtime}\nwindow.instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'UR',usage:'398.69亿'});</script>`;
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(html); }
  if (process.env.CARD_REACT_DIR && req.url === '/react.js') {
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(fs.readFileSync(path.join(process.env.CARD_REACT_DIR, 'react.development.js')));
  }
  if (process.env.CARD_REACT_DIR && req.url === '/react-dom.js') {
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(fs.readFileSync(path.join(process.env.CARD_REACT_DIR, 'react-dom.development.js')));
  }
  if (req.url === '/client.js') {
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(fs.readFileSync(path.join(root, 'build/client.new.js')));
  }
  const name = req.url.split('/').pop();
  const file = path.join(root, 'assets/cards', name);
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', name.endsWith('.svg') ? 'image/svg+xml' : name.endsWith('.png') ? 'image/png' : 'font/ttf');
  res.end(fs.readFileSync(file));
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (values, q) => {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))];
};
const intervals = (times) => times.slice(1).map((time, index) => time - times[index]);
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
    html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}#outside{position:fixed;left:-1000px}.ust-page{height:100vh}</style><style>${fs.readFileSync(path.join(root, 'build/panel.css'), 'utf8')}\n${css}</style><body><button id="outside">Outside</button>${markup}<script>const CSS = 'plugin stylesheet';\n${runtime}\nwindow.instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'N',usage:'398.69亿'});</script>`;
  }
  if (process.env.CARD_REACT_DIR) {
    const { execFileSync } = require('node:child_process');
    execFileSync(process.execPath, [path.join(root, 'build/assemble.cjs')]);
    const fixture = require('./client-harness.cjs').buildFixtures().summary;
    fixture.cards = { revision: 0, base: 100, cards: [
      { key: 'claude', label: 'Claude', tier: 'N', artwork: true, total: 1234000000, activeDays: 150, equivDays: 150,
        next: { tier: 'R', days: 7, equiv: 5, ready: true } },
      { key: 'deepseek', label: 'DeepSeek', tier: 'SR', artwork: true, total: 39869000000, activeDays: 150, equivDays: 150,
        next: { tier: 'SSR', days: 40, equiv: 50, ready: false } },
      { key: 'glm', label: 'GLM', tier: 'N', artwork: false, total: 100, activeDays: 1, equivDays: 1,
        next: { tier: 'R', days: 7, equiv: 5, ready: false } },
    ] };
    html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}#app{height:100vh}</style>
      <button id="outside" hidden>Outside</button><div id="app"></div>
      <script src="/react.js"></script><script src="/react-dom.js"></script><script>
      window.fixture=${JSON.stringify(fixture)};window.tiers=['N','R','SR','SSR','UR'];
      window.fetch=async (url,options={})=>{
        let body;
        if(url.startsWith('/api/usage-stats/version')) body={ok:true,current:'0.3.0',updateAvailable:false};
        else if(url==='/api/usage-stats/cards/upgrade'){
          const request=JSON.parse(options.body),card=fixture.cards.cards.find(card=>card.key===request.family),index=tiers.indexOf(card.tier)+1;
          if(request.tier!==tiers[index])throw Error('invalid tier');
          card.tier=tiers[index];card.next=index<4?{tier:tiers[index+1],days:90,equiv:150,ready:true}:null;
          fixture.cards.revision++;body={ok:true,cards:fixture.cards};
        }else body=fixture;
        return {ok:true,status:200,json:async()=>structuredClone(body)};
      };
      window.reactRoot=ReactDOM.createRoot(document.querySelector('#app'));
      window.__ModuleLoader__={load({factory}){
        const plugin=factory(name=>{if(name==='react')return React;throw Error(name)});
        plugin.apply({effect(fn){fn()},slots:{inject(name,fn){fn()},register(config,Component){
          if(config.name==='main')reactRoot.render(React.createElement(React.StrictMode,null,React.createElement(Component)));
        }}});
      }};
      </script><script src="/client.js"></script>`;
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
    const capturePortrait = async (model) => {
      const geo = await ev(`(()=>{const root=[...document.querySelectorAll('.card-size')].find(card=>card.dataset.model===${JSON.stringify(model)}&&card.dataset.displayTier==='UR'&&card.getClientRects().length);
        const image=root?.querySelector('.character-plane>.character-art>img');if(!image)return null;const rect=image.getBoundingClientRect();
        const face=(image.dataset.face||'').trim().split(/[ ]+/).map(Number),[cx,cy,rx,ry]=face.length===4?face:[.5,.2,.12,.12];
        return {roi:{x:scrollX+rect.x+(cx-rx*1.4)*rect.width,y:scrollY+rect.y+(cy-ry*1.4)*rect.height,w:rx*2.8*rect.width,h:ry*2.8*rect.height},
          rect:{x:rect.x,y:rect.y,w:rect.width,h:rect.height},dpr:devicePixelRatio};})()`);
      assert.ok(geo && geo.roi.w > 2 && geo.roi.h > 2, model + ' UR portrait ROI exists');
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
        clip: { x: geo.roi.x, y: geo.roi.y, width: geo.roi.w, height: geo.roi.h, scale: geo.dpr } });
      return { ...geo, sharpness: laplacianStd(decodePng(Buffer.from(screenshot.data, 'base64'))) };
    };
    const measurePortraitSharpness = async (model) => {
      const rest = await capturePortrait(model);
      await ev(`(()=>{
        window.__sharpnessSaved=[...document.querySelectorAll('.scene>.plane')].map(plane=>[plane,plane.getAttribute('style')]);
        const style=document.createElement('style');style.id='sharpness-flat';
        style.textContent=':root .original-scale-study .card-controller{transform:none!important}.scene>.plane,.depth-probe,.card-scale{transform:none!important}';
        document.querySelectorAll('.scene>.plane').forEach(plane=>{const scale=Number(plane.style.getPropertyValue('--rest-scale'))||1;
          Object.assign(plane.style,{inset:'auto',width:'340px',height:'476px',left:(170/scale-170)+'px',top:(238/scale-238)+'px',zoom:String(scale)});});
        document.head.appendChild(style);
      })()`);
      await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      let flat;
      try { flat = await capturePortrait(model); }
      finally {
        await ev(`(()=>{document.getElementById('sharpness-flat')?.remove();for(const [plane,style] of window.__sharpnessSaved||[]){
          if(style===null)plane.removeAttribute('style');else plane.setAttribute('style',style);}delete window.__sharpnessSaved;})()`);
        await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      }
      const geometryError = Math.max(...['x','y','w','h'].map((key)=>Math.abs(rest.rect[key]-flat.rect[key])),
        ...['x','y','w','h'].map((key)=>Math.abs(rest.roi[key]-flat.roi[key])));
      const ratio = rest.sharpness / flat.sharpness;
      assert.ok(geometryError < .25, model + ' sharpness baseline uses the identical B artwork ROI: ' + geometryError.toFixed(3) + 'px');
      assert.ok(ratio >= .9, model + ' UR rest sharpness ' + rest.sharpness.toFixed(2) + ' / 2D baseline ' + flat.sharpness.toFixed(2) + ' = ' + ratio.toFixed(3));
      console.log('cards-browser sharpness:', JSON.stringify({ model, dpr: rest.dpr, rest: Number(rest.sharpness.toFixed(2)), flat: Number(flat.sharpness.toFixed(2)), ratio: Number(ratio.toFixed(3)) }));
    };
    const waitForNoOverflow = async (width) => {
      let stable = 0;
      for (let attempt = 0; attempt < 40; attempt++) {
        const noOverflow = await ev(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(
          document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.ust-page').scrollWidth<=document.querySelector('.ust-page').clientWidth))))`);
        stable = noOverflow ? stable + 1 : 0;
        if (stable >= 3) return;
        await sleep(12);
      }
      const detail = await ev(`(()=>{const page=document.querySelector('.ust-page');return {viewport:innerWidth,document:document.documentElement.scrollWidth,page:[page.clientWidth,page.scrollWidth]}})()`);
      throw Error('horizontal overflow did not settle at ' + width + 'px: ' + JSON.stringify(detail));
    };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 2, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    if (process.env.CARD_REACT_DIR) {
      const until = async (expression, label) => {
        for (let i = 0; i < 200; i++) {
          assert.deepEqual(errors, [], label);
          if (await ev(expression)) return;
          await sleep(40);
        }
        throw Error('Timeout: ' + label);
      };
      await until('Boolean(document.querySelector("#ust-tab-album"))', 'real React stats mount');
      assert.equal(await ev('Boolean(document.querySelector(".ust-card-runtime"))'), false);
      for (let i = 0; i < 3; i++) {
        await ev('document.querySelector("#ust-tab-album").click()');
        await until('document.querySelectorAll(".ust-card-runtime").length === 2 && [...document.querySelectorAll(".ust-card-runtime")].every(scope=>scope.dataset.reflect === "ready")', 'real React album mount');
        assert.equal(await ev('document.querySelectorAll(".ust-card-runtime").length'), 2, 'StrictMode did not leave duplicate cards');
        assert.deepEqual(await ev(`[...document.querySelectorAll('.card-size')].map(el=>[el.dataset.model,el.querySelector('.archive-number').textContent])`),
          [['deepseek','398.69'],['claude','12.34']], 'default usage sort keeps each amount on its own print');
        assert.equal(await ev('document.querySelectorAll(".ust-card-back").length'), 1, '其他模型保留待制作卡背');
        assert.deepEqual(await ev(`[...document.querySelectorAll('.character-plane>.character-art>img')].map(image=>({src:image.getAttribute('src').split('/').pop(),alt:image.alt.includes(image.closest('.card-size').dataset.model==='claude'?'Claude':'鲸鱼娘')}))`), [
          { src: 'deepseek-classic-cutout.png', alt: true }, { src: 'claude-apprentice-cutout.png', alt: true },
        ], '真实入口同时挂载两种完整人物');
        await ev('document.querySelector("#ust-tab-stats").click()');
        await until('!document.querySelector(".ust-card-runtime")', 'real React album unmount');
      }
      await ev('document.querySelector("#ust-tab-album").click()');
      await until('Boolean(document.querySelector(".card-controller"))', 'album reopen');
      for (const tier of ['R', 'SR', 'SSR', 'UR']) {
        await ev(`document.querySelector('[aria-label="Claude 收藏卡"] .ust-card-action-row button').click()`);
        await until(`!document.querySelector('.ust-flight') && document.querySelector('.card-size[data-model="claude"]')?.dataset.displayTier === '${tier}' && document.querySelector('[aria-label="Claude 收藏卡"] .ust-card-runtime')?.dataset.reflect === 'ready'`, 'React upgrade ' + tier);
        assert.equal(await ev('fixture.cards.cards[1].tier'), 'SR', 'Claude 升级不改变 DeepSeek 等级');
        assert.equal(await ev(`document.querySelector('[aria-label="DeepSeek 收藏卡"] .archive-number').textContent`), '398.69', 'Claude 升级不改变 DeepSeek 用量');
      }
      await ev(`document.querySelector('[aria-label="查看 Claude 历史卡面，当前 UR"]').click()`);
      await until('document.querySelector(".ust-tierview .card-size")?.dataset.displayTier === "UR" && document.querySelector(".ust-tierview .ust-card-runtime")?.dataset.reflect === "ready"', 'Claude history view');
      await ev(`document.querySelector('[aria-label="查看 R 卡面"]').click()`);
      await until('document.querySelector(".ust-tierview .card-size")?.dataset.displayTier === "R" && document.querySelector(".ust-tierview .ust-card-runtime")?.dataset.reflect === "ready"', 'Claude history R');
      assert.equal(await ev('document.querySelector(".ust-tierview .archive-brand").textContent'), 'Claude');
      assert.equal(await ev('document.querySelector(".ust-tierview .archive-name").textContent'), '大小姐');
      assert.equal(await ev('document.querySelector(".ust-tierview .character-plane>.character-art>img").getAttribute("src").split("/").pop()'), 'claude-apprentice-cutout.png');
      assert.equal(await ev('document.querySelector(".ust-tierview .archive-number").textContent'), '12.34');
      assert.equal(await ev('fixture.cards.cards[0].tier'), 'UR', '回看历史不改变当前等级');
      await ev('document.querySelector(".ust-tierview-replay").click()');
      await until('Boolean(document.querySelector(".ust-flight"))', 'Claude history replay');
      assert.deepEqual(await ev(`[...document.querySelectorAll('.ust-flight .card-size')].map(card=>[card.dataset.model,card.querySelector('.archive-brand').textContent,card.querySelector('.character-plane>.character-art>img').getAttribute('src').split('/').pop()])`), [
        ['claude', 'Claude', 'claude-apprentice-cutout.png'], ['claude', 'Claude', 'claude-apprentice-cutout.png'],
      ], '重播两面都使用 Claude 素材');
      await ev('document.querySelector(".ust-flight").click()');
      await until('!document.querySelector(".ust-flight")', 'skip Claude history replay');
      await ev('document.querySelector(".ust-tierview-close").click()');
      await until('!document.querySelector(".ust-tierview")', 'close Claude history');
      await ev('document.querySelector(".card-controller").click()');
      await until('document.querySelector(".card-size")?.dataset.presentZoom === "true"', 'React popover');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await until('!document.querySelector(".is-popover")', 'React Escape');
      await ev('reactRoot.unmount()');
      await sleep(150);
      assert.equal(await ev('document.querySelectorAll(".ust-card-runtime").length'), 0);
      assert.deepEqual(errors, []);
      console.log('cards-browser: PASS (assembled plugin + React 18 StrictMode / Claude + DeepSeek / repeated mount / manual N→UR / history + replay / popover / cleanup)');
      return;
    }
    for (let i = 0; i < 200; i++) { if (await ev('document.querySelector(".ust-card-runtime")?.dataset.reflect === "ready"')) break; await sleep(40); }
    assert.deepEqual(errors, [], 'mount must not throw in the plugin CSS scope');
    assert.equal(await ev('document.querySelector(".ust-card-runtime")?.dataset.reflect'), 'ready');
    assert.equal(await ev('document.querySelector(".archive-number").textContent'), '398.69');
    if (!process.env.CARD_FULL_PAGE) {
      const idleRender=await ev(`(()=>{const root=document.querySelector('.card-size'),scene=root.querySelector('.scene'),img=root.querySelector('.character-source'),canvas=root.querySelector('.character-render');
        return {source:img&&getComputedStyle(img).opacity,canvas:canvas&&getComputedStyle(canvas).display,flat:scene.classList.contains('is-flat'),
          naturalWidth:img?.naturalWidth,planeZ:parseFloat(root.querySelector('.character-plane').style.getPropertyValue('--z')),
          resting:root.classList.contains('is-resting-projection'),cardTransform:getComputedStyle(root.querySelector('.card-controller')).transform};})()`);
      assert.equal(idleRender.source,'0','static artwork is presented from the motion canvas so rest and hover share one bitmap');
      assert.equal(idleRender.canvas,'block','static card presents the same canvas the pointer will tilt');
      assert.equal(idleRender.flat,false,'high-resolution rest artwork must retain the original 3D plane stack');
      assert.ok(idleRender.naturalWidth>=900&&idleRender.planeZ>0,'source art retains natural pixels and 3D placement');
      assert.equal(idleRender.resting,false,'rest keeps the promoted 3D layer instead of demoting to a flat projection');
      assert.ok(idleRender.cardTransform!=='none','resting card keeps its perspective transform, so no demote/re-promote at hover');
      const reflectGroup=await ev(`(()=>{const art=document.querySelector('.character-art'),group=art?.querySelector(':scope > .character-reflect'),effects=[...art.querySelectorAll('.character-pearl,.character-gloss')],a=art?.getBoundingClientRect(),g=group?.getBoundingClientRect();return {count:group?.childElementCount||0,effects:effects.map(node=>node.parentElement===group),rectDelta:a&&g?Math.max(Math.abs(a.left-g.left),Math.abs(a.top-g.top),Math.abs(a.width-g.width),Math.abs(a.height-g.height)):Infinity}})()`);
      assert.equal(reflectGroup.count,2,'gloss and pearl stay in one positioned paint group');
      assert.deepEqual(reflectGroup.effects,[true,true],'both reflective layers share the group without leaving the artwork subtree');
      assert.ok(reflectGroup.rectDelta<.1,'reflectance group overlays the portrait at the same geometry');
      if(process.env.CARD_COMPARE_SCREENSHOTS){
        const shot=await send('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(process.env.CARD_COMPARE_SCREENSHOTS+'-rest.png',Buffer.from(shot.data,'base64'));
      }
      const rasterBacking=await ev(`(()=>{const root=document.querySelector('.card-size'),scene=root.querySelector('.scene'),canvas=root.querySelector('.character-render'),img=root.querySelector('.character-source');
        const need=img.naturalWidth;
        return {width:canvas.width,natural:img.naturalWidth,need,rasterActive:scene.classList.contains('is-raster-active'),pixels:Number(root.dataset.rasterPixels)};})()`);
      assert.equal(rasterBacking.rasterActive,true,'rest keeps the raster canvas active so no element swap happens at hover');
      assert.equal(rasterBacking.width,rasterBacking.need,'rest canvas uses the source artwork pixel width; got '+rasterBacking.width+' of '+rasterBacking.need);
      assert.ok(rasterBacking.width<=rasterBacking.natural,'canvas never claims more pixels than the source art');
      assert.equal(rasterBacking.pixels,rasterBacking.width,'rasterPixels records the live backing width');
      const clipProjection=await ev(`(async()=>{const root=document.querySelector('.card-size'),controller=root.querySelector('.card-controller'),portrait=root.querySelector('.character-plane>.character-art>.character');
        const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const points=text=>(text.match(/-?[\\d.]+%\\s+-?[\\d.]+%/g)||[]).map(pair=>pair.match(/-?[\\d.]+/g).map(Number));
        const settled=points(portrait.style.clipPath);controller.dispatchEvent(new Event('cardGeometryChange'));await frame();
        const again=points(portrait.style.clipPath);
        const errors=settled.flatMap((point,i)=>point.map((value,j)=>Math.abs(value-(again[i]?.[j]??NaN))));
        return {settled,error:settled.length&&settled.length===again.length&&errors.every(Number.isFinite)?Math.max(...errors):Infinity};})()`);
      assert.ok(clipProjection.settled.length>0&&clipProjection.error<.1,'artwork aperture stays put across geometry notifications; got '+clipProjection.error+'pp error');
    }
    assert.equal(await ev('getComputedStyle(document.querySelector("#outside")).position'), process.env.CARD_FULL_PAGE ? 'fixed' : 'static');
    for (const width of [320, 390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: false });
      await waitForNoOverflow(width);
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
       const clips=await ev(`(async()=>{const root=document.querySelector('.card-size'),controller=root.querySelector('.card-controller'),art=controller.querySelector('.character-plane>.character-art>.character'),scene=controller.querySelector('.scene');
         const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
         const points=text=>(text.match(/-?[\\d.]+%\\s+-?[\\d.]+%/g)||[]).map(pair=>pair.match(/-?[\\d.]+/g).map(Number));
         const projection=art.style.clipPath;controller.dispatchEvent(new Event('cardGeometryChange'));await frame();const again=art.style.clipPath;
         const a=points(projection),b=points(again),delta=a.flatMap((point,i)=>point.map((value,j)=>Math.abs(value-(b[i]?.[j]??NaN))));
         return {projection:a.length,depth:b.length,flat:scene.classList.contains('is-flat'),rasterActive:scene.classList.contains('is-raster-active'),error:a.length&&a.length===b.length&&delta.every(Number.isFinite)?Math.max(...delta):Infinity};})()`);
       assert.ok(clips.projection>0&&clips.error<.1,`${tier} aperture stays fixed while the raster canvas is always active: ${JSON.stringify(clips)}`);
       assert.equal(clips.rasterActive,!clips.flat,`${tier} keeps the raster canvas active at rest when it uses 3D`);
    }
    if (!process.env.CARD_FULL_PAGE) {
      for (const dpr of [1, 2]) {
        await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: dpr, mobile: false });
        await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
        assert.equal(await ev('devicePixelRatio'), dpr, 'DeepSeek sharpness test uses DPR ' + dpr);
        await measurePortraitSharpness('deepseek');
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 2, mobile: false });
      await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      for (const tier of ['N', 'R', 'SR', 'SSR', 'UR']) {
        await ev(`instance.destroy();instance=mountCollectibleCard(document.querySelector('.face'),{family:'claude',tier:'${tier}',usage:'12.34亿'})`);
        for (let index = 0; index < 100 && !(await ev('document.querySelector(".ust-card-runtime")?.dataset.reflect === "ready"')); index++) await sleep(40);
        assert.deepEqual(errors, [], 'Claude ' + tier);
        assert.deepEqual(await ev(`(()=>{const scope=document.querySelector('.ust-card-runtime'),card=scope.querySelector('.card-size'),image=card.querySelector('.character-plane>.character-art>img');return {
          model:card.dataset.model,tier:card.dataset.displayTier,brand:card.querySelector('.archive-brand').textContent,
          name:card.querySelector('.archive-name').textContent,serial:card.querySelector('[data-critical="serial"]').textContent,
          art:image.getAttribute('src').split('/').pop(),alt:image.alt.includes('Claude'),loaded:image.naturalWidth>0,
          mark:getComputedStyle(card).getPropertyValue('--model-mark').includes('claude-mark-pattern.svg'),
          relief:getComputedStyle(card).getPropertyValue('--model-relief').includes('claude-mark.svg'),
          label:card.querySelector('.card-controller').getAttribute('aria-label').includes('Claude 大小姐 ${tier} 收藏卡'),
          leaked:/DeepSeek|鲸鱼娘|DS · 001/.test(card.textContent)
        }})()`), { model: 'claude', tier, brand: 'Claude', name: '大小姐', serial: 'CL · 002', art: 'claude-apprentice-cutout.png',
          alt: true, loaded: true, mark: true, relief: true, label: true, leaked: false }, 'Claude 家族完整卡面 ' + tier);
        if (tier === 'UR') {
          const projection = await ev('(' + readPortraitProjection.toString() + ')(' + JSON.stringify(claudeHem) + ')');
          assert.ok(projection.z > 0 && Math.abs(projection.actualZ - projection.z) < .001 && Math.abs(projection.scaleZ - 1) < .001, 'Claude UR keeps its authored forward 3D depth');
          assert.ok(Math.abs(projection.scaleX - 1) < .001 && Math.abs(projection.scaleY - 1) < .001, 'Claude UR preserves the approved B artwork geometry after raster compensation');
          assert.equal(projection.points, projection.expected, 'Claude UR hem keeps every frame boundary point');
          assert.ok(projection.error < .25, 'Claude UR clip follows the frame hem after compensation: ' + projection.error.toFixed(3) + 'px');
        }
        for (const width of [320, 390, 768, 1280]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: false });
          await waitForNoOverflow(width);
          assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true, 'Claude ' + tier + ' no document overflow ' + width);
          assert.equal(await ev('document.querySelector(".ust-page").scrollWidth <= document.querySelector(".ust-page").clientWidth'), true, 'Claude ' + tier + ' no pane overflow ' + width);
        }
      }
      for (const dpr of [1, 2]) {
        await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: dpr, mobile: false });
        await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
        assert.equal(await ev('devicePixelRatio'), dpr, 'Claude sharpness test uses DPR ' + dpr);
        await measurePortraitSharpness('claude');
      }
      await ev(`instance.destroy();window.multiHosts=Array.from({length:2},()=>{const host=document.createElement('div');host.className='face';document.querySelector('.ust-page').appendChild(host);return host});
        window.claudeFirst=mountCollectibleCard(document.querySelector('.face'),{family:'claude',tier:'UR',usage:'11万'});
        window.deepseekSecond=mountCollectibleCard(multiHosts[0],{family:'deepseek',tier:'SR',usage:'22万'});
        window.claudeThird=mountCollectibleCard(multiHosts[1],{family:'claude',tier:'R',usage:'33万'});`);
      for (let index = 0; index < 100 && !(await ev('[...document.querySelectorAll(".ust-card-runtime")].every(scope=>scope.dataset.reflect==="ready")')); index++) await sleep(40);
      assert.deepEqual(await ev(`(()=>{const cards=[...document.querySelectorAll('.card-size')];return cards.map(card=>({model:card.dataset.model,
        art:card.querySelector('.character-plane>.character-art>img').getAttribute('src').split('/').pop(),
        brand:card.querySelector('.archive-brand').textContent,value:card.querySelector('.archive-number').textContent,
        mark:getComputedStyle(card).getPropertyValue('--model-mark').includes(card.dataset.model==='claude'?'claude-mark-pattern.svg':'deepseek-fish-logo-pattern.svg')
      }))})()`), [
        { model: 'claude', art: 'claude-apprentice-cutout.png', brand: 'Claude', value: '11', mark: true },
        { model: 'deepseek', art: 'deepseek-classic-cutout.png', brand: 'DeepSeek', value: '22', mark: true },
        { model: 'claude', art: 'claude-apprentice-cutout.png', brand: 'Claude', value: '33', mark: true },
      ], '首张 Claude 不会把人物、品牌、材质或用量泄露到其他实例');
      assert.equal(await ev(`(()=>{const masks=[...document.querySelectorAll('.card-size')].map(card=>getComputedStyle(card).getPropertyValue('--map-gloss'));return masks.every(mask=>mask.includes('blob:'))&&masks[0]!==masks[1]&&masks[1]!==masks[2]})()`), true, '不同人物绑定不同反光遮罩');
      await ev(`claudeFirst.destroy();deepseekSecond.update({family:'deepseek',tier:'SR',usage:'44万'})`);
      assert.equal(await ev(`document.querySelector('.archive-number').textContent`), '44', '卸载其他模型不影响存活实例更新');
      assert.deepEqual(await ev(`Promise.all([...document.querySelectorAll('.card-size')].map(async card=>{const mask=getComputedStyle(card).getPropertyValue('--map-gloss'),url=mask.match(/blob:[^"')]+/)[0];return (await fetch(url)).ok}))`), [true, true], '卸载首张不释放同家族或其他家族存活实例的遮罩');
      await ev(`deepseekSecond.destroy();claudeThird.destroy();multiHosts.forEach(host=>host.remove());window.instance=mountCollectibleCard(document.querySelector('.face'),{family:'claude',tier:'UR',usage:'12.34亿'})`);
      await sleep(150);
    }
    if (!process.env.CARD_FULL_PAGE) {
      await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 2, mobile: false });
      await sleep(180);
      const waitFor = async (expression, label, attempts = 100) => {
        for (let index = 0; index < attempts; index++) {
          assert.deepEqual(errors, [], label);
          if (await ev(expression)) return;
          await sleep(35);
        }
        throw Error('Timeout: ' + label);
      };
      await ev(`window.__cardDiagnostics=(()=>{
        const root=document.querySelector('.card-size'),card=root.querySelector('.card-controller'),canvas=root.querySelector('canvas.character-render');
        const image=root.querySelector('.character-plane>.character-art>img'),scene=root.querySelector('.scene');
        const state={active:false,raf:[],clips:[],lights:[],modes:[],sizeWrites:0,scrolls:0};
        const observer=new MutationObserver(records=>{
          if(!state.active)return;
          if(records.some(record=>record.attributeName==='style'))state.clips.push(performance.now());
          state.sizeWrites+=records.filter(record=>record.attributeName!=='style').length;
        });
        observer.observe(canvas,{attributes:true,attributeFilter:['style','width','height']});
        const read=()=>{const r=card.getBoundingClientRect(),pane=document.querySelector('.ust-page'),p=pane.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height,
          paneCenterX:p.left+p.width/2,paneCenterY:p.top+p.height/2,
          canvasWidth:canvas.width,canvasHeight:canvas.height,naturalWidth:image.naturalWidth,
          artWidth:parseFloat(getComputedStyle(root).getPropertyValue('--art-width')),dpr:devicePixelRatio,
          baseScale:Number(root.dataset.baseScale||1),presentScale:Number(root.dataset.presentScale||1),
          presentZoom:root.dataset.presentZoom==='true',sourceOpacity:getComputedStyle(image).opacity,
          canvasDisplay:getComputedStyle(canvas).display,rasterActive:scene.classList.contains('is-raster-active'),flat:scene.classList.contains('is-flat'),
          portraitZ:parseFloat(root.querySelector('.character-plane').style.getPropertyValue('--z')),
          resting:root.classList.contains('is-resting-projection'),cardTransform:getComputedStyle(card).transform,
          presenterScale:Math.hypot(...(()=>{const m=new DOMMatrix(getComputedStyle(root.querySelector('.card-presenter')).transform);return [m.m11,m.m12];})()),
          pageScrollTop:pane.scrollTop,pageScrollHeight:pane.scrollHeight,pageClientHeight:pane.clientHeight,scrolls:state.scrolls,
          clip:card.querySelector('.character-plane .character').style.clipPath};};
        let frameId;
        const frame=now=>{if(!state.active)return;state.raf.push(now);
          state.lights.push([Number(root.style.getPropertyValue('--distance')),parseFloat(root.style.getPropertyValue('--edge'))]);
          state.modes.push(read());
          frameId=requestAnimationFrame(frame);};
        document.querySelector('.ust-page').addEventListener('scroll',()=>state.scrolls++);
        return {read,start(){state.active=true;state.raf=[];state.clips=[];state.lights=[];state.modes=[];state.sizeWrites=0;state.scrolls=0;frameId=requestAnimationFrame(frame);},
          stop(){state.active=false;cancelAnimationFrame(frameId);return {raf:state.raf,clips:state.clips,lights:state.lights,modes:state.modes,sizeWrites:state.sizeWrites};},
          sample(ms){return new Promise(resolve=>{const frames=[],start=performance.now();const tick=now=>{
            const s=read();frames.push({at:now,left:s.left,top:s.top,width:s.width,height:s.height,settled:s.presentZoom,presenterScale:s.presenterScale,canvasWidth:s.canvasWidth,canvasHeight:s.canvasHeight,baseScale:s.baseScale,presentScale:s.presentScale,
              sourceOpacity:s.sourceOpacity,canvasDisplay:s.canvasDisplay,rasterActive:s.rasterActive,flat:s.flat,portraitZ:s.portraitZ,
              zoom:Number(getComputedStyle(root.querySelector('.card-scale')).zoom)});
            if(now-start>=ms)resolve(frames);else requestAnimationFrame(tick);};requestAnimationFrame(tick);})}};
      })()`);
      const beforeHover = await ev('window.__cardDiagnostics.read()');
      if(!process.env.CARD_FULL_PAGE){
        assert.equal(beforeHover.sourceOpacity,'0','idle artwork is the same canvas the pointer will tilt');
        assert.equal(beforeHover.canvasDisplay,'block','idle card presents the motion canvas, not the raw image');
        assert.equal(beforeHover.flat,false,'idle artwork keeps the same 3D plane stack');
        assert.ok(beforeHover.portraitZ>0,'idle character remains at its designed 3D depth');
        assert.equal(beforeHover.resting,false,'idle card keeps its 3D projection instead of switching at hover');
      }
      await ev('window.__cardDiagnostics.start()');
      const hoverTarget = await ev(`(()=>{const r=document.querySelector('.card-controller').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
      for (let index = 0; index < 14; index++) {
        const t = index / 13;
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverTarget.x + (t - .5) * beforeHover.width * .64,
          y: hoverTarget.y + Math.sin(t * Math.PI * 2) * beforeHover.height * .12 });
        await sleep(20);
      }
      if(process.env.CARD_COMPARE_SCREENSHOTS){
        await sleep(180);
        const shot=await send('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(process.env.CARD_COMPARE_SCREENSHOTS+'-motion.png',Buffer.from(shot.data,'base64'));
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await sleep(1450);
      const hoverTrace = await ev('window.__cardDiagnostics.stop()');
      const motionStats = trace => ({rafP50:percentile(intervals(trace.raf),.5),rafP95:percentile(intervals(trace.raf),.95),
        clipP50:percentile(intervals(trace.clips),.5),clipP95:percentile(intervals(trace.clips),.95),clipCount:trace.clips.length,sizeWrites:trace.sizeWrites});
      const hoverMotion = motionStats(hoverTrace);
      const tiltRasterShown=hoverTrace.modes.some(mode=>mode.rasterActive&&mode.sourceOpacity==='0'&&mode.canvasDisplay==='block'&&!mode.flat);
      const nearRestJumps = hoverTrace.lights.slice(1).map(([distance,angle],i)=>{
        const [lastDistance,lastAngle]=hoverTrace.lights[i];
        return Math.max(distance,lastDistance)<.015 ? Math.abs((angle-lastAngle+540)%360-180) : 0;
      });
      const rimJump = Math.max(0,...nearRestJumps);
      const afterHover = await ev('window.__cardDiagnostics.read()');
      const returnedProjection = await ev('(' + readPortraitProjection.toString() + ')(' + JSON.stringify(claudeHem) + ')');
      assert.equal(returnedProjection.points, returnedProjection.expected, 'return retains the full Claude UR hem boundary');
      assert.ok(returnedProjection.error < .25, 'return keeps the compensated portrait on the frame aperture: ' + returnedProjection.error.toFixed(3) + 'px');
      assert.equal(tiltRasterShown,true,'tilted card keeps the artwork canvas that was already shown at rest');
      assert.equal(afterHover.sourceOpacity,'0','settled grid card keeps the artwork canvas after the pointer leaves');
      assert.equal(afterHover.canvasDisplay,'block','settled grid card never swaps back to the source image');
      assert.equal(afterHover.flat,false,'raster source switch must not flatten the card scene');
      assert.equal(afterHover.resting,false,'after tilt the card keeps the same 3D projection');
      assert.equal(afterHover.canvasWidth,beforeHover.canvasWidth,'pointer motion never re-allocates the canvas backing');
      const hoverGeometryError = Math.max(Math.abs(afterHover.left - beforeHover.left), Math.abs(afterHover.top - beforeHover.top),
        Math.abs(afterHover.width - beforeHover.width), Math.abs(afterHover.height - beforeHover.height));
      console.log('cards-browser hover:', JSON.stringify({ hoverMotion, hoverGeometryError, rimJump,
        beforeHover: { baseScale: beforeHover.baseScale, canvasWidth: beforeHover.canvasWidth }, afterHover: { canvasWidth: afterHover.canvasWidth } }));

      const beforeOpen = await ev('window.__cardDiagnostics.read()');
      // Opening while focus is elsewhere must not cancel the scheduled return
      // from a pointer pose. Real clicks can focus the card during takeout.
      await ev(`document.querySelector('#outside').focus()`);
      const point={x:beforeOpen.left+beforeOpen.width*.65,y:beforeOpen.top+beforeOpen.height*.4};
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
      await sleep(200);
      await ev('window.__cardDiagnostics.start()');
      const openingFrames = ev('window.__cardDiagnostics.sample(2000)');
      await ev('document.querySelector(".card-controller").click()');
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});
      await waitFor('document.querySelector(".card-size")?.dataset.presentZoom === "true"', 'popover zoom settlement', 100);
      await sleep(400);
      const afterOpen = await ev('window.__cardDiagnostics.read()');
      const openProjection = await ev('(' + readPortraitProjection.toString() + ')(' + JSON.stringify(claudeHem) + ')');
      assert.equal(openProjection.points, openProjection.expected, 'popover retains the full Claude UR hem boundary');
      assert.ok(openProjection.error < .25, 'popover keeps the compensated portrait on the frame aperture: ' + openProjection.error.toFixed(3) + 'px');
      const canvasFrames = await openingFrames;
      const flipTrace=await ev('window.__cardDiagnostics.stop()');
      const flipMotion = motionStats(flipTrace);
      const flipRasterShown=flipTrace.modes.some(mode=>mode.rasterActive&&mode.sourceOpacity==='0'&&mode.canvasDisplay==='block'&&!mode.flat);
      assert.equal(flipRasterShown,true,'animated flip uses the motion canvas without flattening scene depth');
      assert.equal(afterOpen.sourceOpacity,'0','settled enlarged card keeps the same artwork canvas');
      assert.equal(afterOpen.canvasDisplay,'block','settled enlarged card presents the canvas, not the source image');
      assert.equal(afterOpen.flat,false,'expanded idle artwork retains 3D plane stacking');
      assert.equal(afterOpen.resting,false,'expanded settled card keeps the same 3D projection');
      const expectedPixels = afterOpen.naturalWidth;
      const stableScaleFrames = canvasFrames.filter(frame => Math.abs(frame.baseScale - afterOpen.baseScale) < .001 && Math.abs(frame.presentScale - afterOpen.presentScale) < .001);
      const layoutZooms = [...new Set(stableScaleFrames.map(frame=>frame.zoom))];
      const rectDelta=(a,b)=>Math.max(...['left','top','width','height'].map(key=>Math.abs(a[key]-b[key])));
      const landing=canvasFrames.findIndex((frame,i)=>i>0 && frame.settled && !canvasFrames[i-1].settled);
      assert.ok(landing>0 && rectDelta(canvasFrames[landing],canvasFrames[landing-1])<=1,'first flip lands without an end-of-animation geometry swap');
      const repeatedPaints = stableScaleFrames.slice(1).filter((frame, index) => frame.canvasWidth !== stableScaleFrames[index].canvasWidth || frame.canvasHeight !== stableScaleFrames[index].canvasHeight);
      const expectedGeometry = {
        width: beforeOpen.width * afterOpen.presentScale, height: beforeOpen.height * afterOpen.presentScale,
        left: afterOpen.paneCenterX - beforeOpen.width * afterOpen.presentScale / 2,
        top: afterOpen.paneCenterY - beforeOpen.height * afterOpen.presentScale / 2,
      };
      const openGeometryError = Math.max(Math.abs(afterOpen.left - expectedGeometry.left), Math.abs(afterOpen.top - expectedGeometry.top),
        Math.abs(afterOpen.width - expectedGeometry.width), Math.abs(afterOpen.height - expectedGeometry.height));
      console.log('cards-browser open raster/geometry:', JSON.stringify({ expectedPixels, actualPixels: afterOpen.canvasWidth,
        before: { left: beforeOpen.left, top: beforeOpen.top, width: beforeOpen.width, height: beforeOpen.height },
        after: { left: afterOpen.left, top: afterOpen.top, width: afterOpen.width, height: afterOpen.height },
        paneCenter: { x: afterOpen.paneCenterX, y: afterOpen.paneCenterY }, expectedGeometry,
        openGeometryError, layoutZooms, flipMotion, repeatedPaints: repeatedPaints.length, stableScaleFrames: stableScaleFrames.length }));
      const focus = process.env.CARD_TEST_FOCUS || 'all';
      if (focus === 'all' || focus === 'raster') {
        assert.ok(afterOpen.canvasWidth >= expectedPixels, `popover artwork backing width ${afterOpen.canvasWidth} < display budget ${expectedPixels} (base=${afterOpen.baseScale}, present=${afterOpen.presentScale}, dpr=${afterOpen.dpr})`);
        assert.ok(afterOpen.canvasWidth <= afterOpen.naturalWidth,'do not allocate more pixels than the source art');
        assert.equal(hoverMotion.sizeWrites,0,'tilt and return never clear the backing store');
        assert.ok(flipMotion.sizeWrites<=2,'at most one new backing store (width + height) during takeoff, flip and settlement');
        assert.equal(repeatedPaints.length, 0, 'canvas backing dimensions stay stable while baseScale and presentScale are stable');
      }
      if (focus === 'all' || focus === 'geometry') {
        assert.ok(stableScaleFrames.length>1 && layoutZooms.every(z=>Math.abs(z-afterOpen.baseScale*afterOpen.presentScale)<.001),
          'the moving print and the settled print must have the same layout resolution: '+layoutZooms.join(' -> '));
        assert.ok(hoverGeometryError <= 1, `hover reset returned with a ${hoverGeometryError.toFixed(2)} CSS px geometry drift`);
        assert.ok(openGeometryError <= 1, `popover transform→zoom geometry jumped ${openGeometryError.toFixed(2)} CSS px`);
      }

      await send('Emulation.setDeviceMetricsOverride', { width: 850, height: 900, deviceScaleFactor: 2, mobile: false });
      const centered=`(()=>{const r=window.__cardDiagnostics.read();return r.presentZoom&&Math.abs(r.left+r.width/2-r.paneCenterX)<=1&&Math.abs(r.top+r.height/2-r.paneCenterY)<=1;})()`;
      await waitFor(centered, 'popover recenter at 850px');
      await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 2, mobile: false });
      await waitFor(centered, 'popover recenter at 900px');
      // Observe the visible print, not its grid placeholder. A small scroll
      // while open may translate the card, but must never replay its takeoff.
      await ev(`window.__scrollFrames=window.__cardDiagnostics.sample(1650);document.querySelector('.ust-page').scrollTop=32`);
      await sleep(40);
      console.log('cards-browser scroll diagnostic:',await ev('window.__cardDiagnostics.read()'));
      await waitFor('document.querySelector(".ust-page").scrollTop>0 && window.__cardDiagnostics.read().scrolls>0','synthetic pane scroll delivered');
      await ev('window.dispatchEvent(new Event("scroll"))');
      await waitFor(centered, 'scroll re-centers the open card');
      const scrollStats=await ev('window.__scrollFrames.then(frames=>({minWidth:Math.min(...frames.map(frame=>frame.width)),minScale:Math.min(...frames.map(frame=>frame.presenterScale)),scaleFrames:frames.filter(frame=>frame.presenterScale<.995).length}))');
      const minScrollWidth=scrollStats.minWidth,minPresenterScale=scrollStats.minScale;
      await ev(`document.querySelector('.ust-page').scrollTop=0`);
      await waitFor(centered, 'restore original scroll position');
      // Change the slot itself while the return is underway. Measure the two
      // adjacent displayed rectangles across removal of the popover layout.
      await ev(`window.__returnFrames=window.__cardDiagnostics.sample(2700);void 0`);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await waitFor(`Boolean(document.querySelector('.is-closing'))`, 'return is running');
      await ev(`document.querySelector('.face').style.width='236px'`);
      await waitFor('!document.querySelector(".is-popover")', 'close popover with Escape');
      const returning=await ev('window.__returnFrames');
      const returned=returning.findIndex((s,i)=>i>0 && s.presentScale===1 && returning[i-1].presentScale>1);
      assert.ok(returned>0,'sampled both sides of responsive return');
      const returnJump=rectDelta(returning[returned-1],returning[returned]);
      console.log('cards-browser retarget:',JSON.stringify({openWidth:afterOpen.width,minScrollWidth,minPresenterScale,scrollStats,returnJump}));
      assert.ok(Math.abs(returning[returned].width-beforeOpen.width)>30,'test changed the actual card slot width');
      assert.ok(minPresenterScale>=.995,'scroll-to-center replayed takeoff from the grid scale ('+minPresenterScale.toFixed(3)+')');
      assert.ok(returnJump<=1,`responsive return jumped ${returnJump.toFixed(1)}px on the final frame`);
      await ev(`document.querySelector('.face').style.removeProperty('width')`);
      await waitFor(`Math.abs(window.__cardDiagnostics.read().width-${beforeOpen.width})<=1`, 'restore slot before checking the return position');
      const afterClose = await ev('window.__cardDiagnostics.read()');
      const closeGeometryError = Math.max(Math.abs(afterClose.left - beforeOpen.left), Math.abs(afterClose.top - beforeOpen.top),
        Math.abs(afterClose.width - beforeOpen.width), Math.abs(afterClose.height - beforeOpen.height));
      if (focus === 'all' || focus === 'geometry') assert.ok(closeGeometryError <= 1, `popover zoom→transform return jumped ${closeGeometryError.toFixed(2)} CSS px`);

      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await ev('document.querySelector(".card-controller").click()');
      await waitFor('document.querySelector(".card-size")?.dataset.presentZoom === "true"', 'reduced-motion popover');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await waitFor('!document.querySelector(".is-popover")', 'reduced-motion close');
      assert.equal(await ev('document.querySelectorAll(".card-size").length'), 1, 'no extra card nodes after reduced-motion open/close');
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      // Switching the OS preference while already moving must stop both outer
      // animations, not just the local tilt. Use a fresh card for its first turn.
      await ev(`instance.destroy();instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'UR',usage:'12.34亿'})`);
      await waitFor('document.querySelector(".card-size")?.dataset.viewportRule === "card-boundary"', 'fresh card geometry');
      await ev('document.querySelector(".card-controller").click()');
      const moving = `document.querySelector('.card-presenter').getAnimations({subtree:true}).filter(a=>[document.querySelector('.card-presenter'),document.querySelector('.card-popover-rotation')].includes(a.effect.target)&&a.playState==='running').length`;
      await waitFor(moving+' > 0','first turn starts');
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      const remainingMotion=await ev(moving);
      if(focus==='all'||focus==='geometry')assert.equal(remainingMotion,0,'reduced motion enabled mid-turn stops both travel and rotation');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await waitFor('!document.querySelector(".is-popover")', 'reduced-motion interrupted popover closes');
      // CDP changes DPR silently when CSS dimensions are identical. Exercise a
      // real resize as well, as on a window moved between unlike displays.
      await send('Emulation.setDeviceMetricsOverride', { width: 899, height: 900, deviceScaleFactor: 1, mobile: false });
      await waitFor(`devicePixelRatio===1 && document.querySelector('canvas.character-render').width===document.querySelector('.character-source').naturalWidth`, 'source-resolution canvas remains intact at 1x DPR');
      const painted=await ev(`(()=>{const c=document.querySelector('canvas.character-render'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        for(let i=3;i<data.length;i+=4*79)if(data[i]===255)return true;return false;})()`);
      assert.equal(painted,true,'real artwork contributes opaque pixels to the backing store');
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await ev(`instance.destroy();instance=mountCollectibleCard(document.querySelector('.face'),{family:'claude',tier:'UR',usage:'12.34亿'})`);
      await waitFor('document.querySelector(".card-size")?.dataset.viewportRule === "card-boundary"', 'interruption card ready');
      const interruptedHome=await ev(`document.querySelector('.card-controller').getBoundingClientRect().toJSON()`);
      await ev('document.querySelector(".card-controller").click()');
      await sleep(120);
      const interrupted=await ev(`(()=>{
        const rotation=document.querySelector('.card-popover-rotation'),before=new DOMMatrix(getComputedStyle(rotation).transform);
        document.querySelector('.card-controller').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        const after=new DOMMatrix(getComputedStyle(rotation).transform);
        return {before:before.toFloat64Array().toString(),after:after.toFloat64Array().toString()};
      })()`);
      assert.equal(interrupted.after,interrupted.before,'Escape reverses the current flip without first snapping its rotation to the front');
      await waitFor('!document.querySelector(".is-popover")','Escape during first flip returns to album');
      const interruptedReturn=await ev(`document.querySelector('.card-controller').getBoundingClientRect().toJSON()`);
      for(const key of ['left','top','width','height'])assert.ok(Math.abs(interruptedReturn[key]-interruptedHome[key])<=1,'interrupted return '+key);
      // Unmount a moving card; the sandbox must cancel its animations/frames.
      await ev('document.querySelector(".card-controller").click()');
      await sleep(80);
      await ev(`instance.destroy()`);
      await sleep(60);
      assert.equal(await ev(`document.querySelectorAll('.ust-card-runtime').length`),0,'unmount while moving removes the persistent 3D surface');
      await ev(`instance=mountCollectibleCard(document.querySelector('.face'),{family:'deepseek',tier:'UR',usage:'12.34亿'})`);
      await waitFor('document.querySelector(".card-size")?.dataset.viewportRule === "card-boundary"','final card remount');
      const timingRatio = hoverMotion.clipP50 && hoverMotion.rafP50 ? hoverMotion.clipP50 / hoverMotion.rafP50 : Infinity;
      console.log('cards-browser clip sync ratio:', timingRatio.toFixed(2), '(clip/rAF p50)');
      if (focus === 'all' || focus === 'viewport') {
        assert.ok(rimJump<45,'visible rim direction snapped '+rimJump.toFixed(1)+' degrees despite near-zero tilt');
        assert.ok(hoverMotion.clipCount >= 4, `hover tilt/reset should update artwork clipping; got ${hoverMotion.clipCount} mutations`);
        assert.ok(timingRatio <= 1.5, `artwork clipping is throttled beyond frame cadence: clip p50 ${hoverMotion.clipP50}ms vs rAF p50 ${hoverMotion.rafP50}ms (ratio ${timingRatio.toFixed(2)})`);
        assert.ok(flipMotion.clipCount>=4 && flipMotion.clipP50<=1.5*flipMotion.rafP50,'first turn updates the projected aperture at frame cadence');
      }
    } else {
      await ev('document.querySelector(".card-controller").click()'); await sleep(1800);
      assert.equal(await ev('document.querySelector(".card-size").dataset.presentZoom'), 'true');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }); await sleep(1600);
      assert.equal(await ev('Boolean(document.querySelector(".is-popover"))'), false);
    }
    if (process.env.CARD_SCREENSHOT) {
      const shot = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.CARD_SCREENSHOT, Buffer.from(shot.data, 'base64'));
    }
    await ev('instance.destroy()'); await sleep(100);
    assert.equal(await ev('document.querySelectorAll(".ust-card-runtime").length'), 0);
    assert.deepEqual(errors, []);
    console.log('cards-browser: PASS (DeepSeek + Claude five tiers / 320–1280 / raster budget / frame cadence / stable light + zoom / interrupt + reduced motion / scoped cleanup)');
  } finally { socket?.close(); browser.kill(); server.close(); }
})().catch((error) => { console.error(error); server.close(); process.exitCode = 1; });
