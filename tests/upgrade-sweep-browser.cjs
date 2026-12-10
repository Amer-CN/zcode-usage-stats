/* 升级扫光的真实客户端回归；只有合成数据和隔离浏览器，不调用宿主升级接口。
 * REACT_DIR=<React 18 UMD目录> node tests/upgrade-sweep-browser.cjs
 * UPGRADE_SWEEP_OUTPUT 可保留截图/JSON；未指定时写本次独立临时目录。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createPreviewServer } = require('./frontend-preview.cjs');
const { decodePng } = require('./card-sharpness.cjs');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  const reactDir = process.env.REACT_DIR || process.env.CARD_REACT_DIR;
  assert.ok(reactDir, 'REACT_DIR points to local React 18 UMD files');
  const output = process.env.UPGRADE_SWEEP_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-sweep-evidence-'));
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-sweep-browser-'));
  const sourceRoot = path.resolve(__dirname, '..');
  const digest = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const report = {
    status: 'INCOMPLETE',
    kind: 'actual generated client with synthetic upgrade responses; not user visual approval',
    source: {
      body: digest(path.join(sourceRoot, 'build/body.js')),
      css: digest(path.join(sourceRoot, 'build/panel.css')),
      client: digest(path.join(sourceRoot, 'build/client.new.js')),
      test: digest(__filename),
    },
    cases: [],
    checks: [],
    issues: [],
  };
  const server = createPreviewServer(reactDir);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = spawn(process.env.CARD_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    '--headless', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  let socket;
  try {
    let port;
    for (let i = 0; i < 300 && !port; i++) {
      try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {}
      await sleep(30);
    }
    assert.ok(port, 'isolated browser started');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => { socket.onopen = resolve; });
    let id = 0;
    const calls = new Map(), errors = [];
    socket.onmessage = ({ data }) => {
      const packet = JSON.parse(data);
      if (packet.method === 'Runtime.exceptionThrown') errors.push(packet.params.exceptionDetails.exception?.description || packet.params.exceptionDetails.text);
      const call = calls.get(packet.id);
      if (call) { calls.delete(packet.id); packet.error ? call.reject(Error(JSON.stringify(packet.error))) : call.resolve(packet.result); }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const key = ++id; calls.set(key, { resolve, reject }); socket.send(JSON.stringify({ id: key, method, params }));
    });
    const ev = async (expression) => {
      const value = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (value.exceptionDetails) throw Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
      return value.result.value;
    };
    const until = async (expression, label) => {
      for (let i = 0; i < 300; i++) {
        assert.deepEqual(errors, [], label + ' has no page exceptions');
        if (await ev(expression)) return;
        await sleep(30);
      }
      report.lastTimeout = { label, state: await ev(`({phase:document.querySelector('.ust-flight')?.className,freeze:window.freezeUpgrade,unhandled:window.upgradeUnhandled,animations:(window.flightLog||[]).map(item=>({node:item.node.className,time:item.animation.currentTime,state:item.animation.playState,end:item.animation.effect.getComputedTiming().endTime,resolved:item.resolved,cancelled:item.cancelled}))})`) };
      throw Error('Timeout: ' + label);
    };
    const check = (condition, label, detail) => {
      report.checks.push({ label, passed: Boolean(condition), detail });
      if (!condition) report.issues.push({ label, detail });
    };
    const capture = async (name) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const bytes = Buffer.from(shot.data, 'base64');
      fs.writeFileSync(path.join(output, name + '.png'), bytes);
      return decodePng(bytes);
    };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    report.browser = await send('Browser.getVersion');
    // 只控制本次测试的动画时钟，不改客户端关键帧或其结束 Promise。
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.flightLog=[];window.homeSamples=[];window.freezeUpgrade=true;window.upgradeUnhandled=[];
      window.addEventListener('unhandledrejection',event=>upgradeUnhandled.push(String(event.reason?.stack||event.reason)));
      const nativeAnimate=Element.prototype.animate;
      Element.prototype.animate=function(frames,options){
        const flight=this.closest('.ust-flight');
        if(flight&&this.matches('.ust-flight-shine i'))window.beforeSweepOpacity=Number(getComputedStyle(this).opacity);
        const animation=nativeAnimate.call(this,frames,options);
        if(flight){
          const entry={node:this,animation,frames,options};flightLog.push(entry);
          animation.finished.then(()=>{entry.resolved=true},()=>{entry.cancelled=true});
          if(this.matches('.ust-flight-shine i')){window.sweep=animation;if(freezeUpgrade){animation.pause();animation.currentTime=0;}}
          if(this.matches('.ust-flight-stamp')){window.stamp=animation;if(freezeUpgrade){animation.pause();animation.currentTime=0;}}
          if(this.matches('.ust-flight-stage')&&window.sweep)homeSamples.push({
            sweepState:sweep.playState,sweepTime:sweep.currentTime,sweepEnd:sweep.effect.getComputedTiming().endTime,
            shineOpacity:Number(getComputedStyle(flight.querySelector('.ust-flight-shine i')).opacity),
            stampOpacity:Number(getComputedStyle(flight.querySelector('.ust-flight-stamp')).opacity)
          });
        }
        return animation;
      };
    ` });
    const start = async ({ family, from, to, width, dpr, theme, freeze = true, fail = false, replay = false, historyOnly = false }) => {
      assert.ok(family === 'deepseek' || family === 'claude', 'upgrade flow requires a completed card family');
      assert.deepEqual(await ev('window.upgradeUnhandled || []'), [], 'previous page has no unhandled flight rejections');
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: dpr, mobile: width < 560 });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?theme=${theme}` });
      await send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await until('Boolean(document.querySelector(".ust-summary"))', 'synthetic summary mounted');
      await send('Page.bringToFront');
      await until('document.visibilityState === "visible"', 'active isolated sweep page');
      await ev(`freezeUpgrade=${freeze};fixture.cards.cards=[{...fixture.cards.cards[0],key:${JSON.stringify(family)},label:${JSON.stringify(family)},artwork:true,tier:${JSON.stringify(replay || historyOnly ? to : from)},next:${replay || historyOnly ? 'null' : `{tier:${JSON.stringify(to)},days:7,equiv:5,ready:true}`}}];document.querySelector('.ust-footer button').click()`);
      await ev('document.querySelector("#ust-tab-album").click()');
      await until(`document.querySelector('.ust-card-tier')?.textContent===${JSON.stringify(replay || historyOnly ? to : from)}`, 'fixture card tier');
      await ev('document.fonts.ready');
      await until('[...document.querySelectorAll(".ust-card-runtime")].every(root=>root.dataset.reflect==="ready")', 'card materials ready');
      if (replay || historyOnly) {
        await ev('document.querySelector(".ust-card-tier").click()');
        await until('Boolean(document.querySelector(".ust-tierview-replay"))', 'history viewer');
        if (historyOnly) return;
        await ev('document.querySelector(".ust-tierview-replay").click()');
      } else await ev(`upgradeFails=${fail};document.querySelector('.ust-card-progress .ust-btn--primary').click()`);
      await until('Boolean(document.querySelector(".ust-flight"))', 'flight starts');
    };
    const historyState = () => ev(`(()=>{
      const viewer=document.querySelector('.ust-tierview'),root=viewer?.querySelector('.ust-card-runtime');
      const card=root?.querySelector('.card-size'),plane=root?.querySelector('.frame-plane'),bounds=plane?.getBoundingClientRect();
      return {tier:card?.dataset.displayTier,reflect:root?.dataset.reflect,
        visible:!!plane?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}),
        width:bounds?.width||0,height:bounds?.height||0,
        flying:!!viewer?.querySelector('.ust-tierview-stage.is-flying'),
        passive:viewer?.querySelector('.ust-tierview-stage')?.inert===true,
        controllerDisplay:root?.querySelector('.card-controller')?getComputedStyle(root.querySelector('.card-controller')).display:null};
    })()`);
    for (const config of [
      { family: 'deepseek', from: 'SR', to: 'SSR', width: 390, dpr: 1, theme: 'light' },
      { family: 'claude', from: 'SR', to: 'SSR', width: 390, dpr: 2, theme: 'light' },
      { family: 'deepseek', from: 'SSR', to: 'UR', width: 1280, dpr: 1, theme: 'dark' },
      { family: 'claude', from: 'SSR', to: 'UR', width: 1280, dpr: 2, theme: 'dark' },
    ]) {
      const label = `${config.family}-history-${config.width}-dpr${config.dpr}`;
      await start({ ...config, historyOnly: true });
      const record = { ...config, kind: 'history viewer', tiers: [] };
      report.cases.push(record);
      const tiers = ['N', 'R', 'SR', 'SSR', 'UR'];
      for (const tier of tiers.slice(0, tiers.indexOf(config.to) + 1)) {
        await ev(`[...document.querySelectorAll('.ust-tierview button')].find(node=>node.textContent===${JSON.stringify(tier)}).click()`);
        await until(`document.querySelector('.ust-tierview .card-size')?.dataset.displayTier===${JSON.stringify(tier)} && document.querySelector('.ust-tierview .ust-card-runtime')?.dataset.reflect==='ready'`, label + ' material ' + tier);
        const state = await historyState();
        record.tiers.push(state);
        check(state.visible && state.width > 100 && state.height > 140 && !state.flying, label + ' actually displays ' + tier, state);
        await capture(label + '-' + tier);
      }
      const point = await ev(`(()=>{const node=document.querySelector('.ust-tierview .card-controller');node.focus();const bounds=node.getBoundingClientRect();return {x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2,focused:document.activeElement===node}})()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: point.x, y: point.y });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: point.x, y: point.y });
      await sleep(120);
      const passive = await historyState();
      check(passive.passive && passive.visible && !point.focused && !await ev('Boolean(document.querySelector(".ust-tierview .is-popover"))'), label + ' shows a passive card without nesting take-out', { point, passive });
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft' });
      const previous = tiers[tiers.indexOf(config.to) - 1];
      await until(`document.querySelector('.ust-tierview .card-size')?.dataset.displayTier===${JSON.stringify(previous)} && document.querySelector('.ust-tierview .ust-card-runtime')?.dataset.reflect==='ready'`, label + ' keyboard history tier');
      const keyboard = await historyState();
      check(keyboard.visible && keyboard.width > 100, label + ' keyboard tier stays visible', keyboard);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await until('!document.querySelector(".ust-tierview")', label + ' closes');
      check(await ev('fixture.cards.revision') === 0, label + ' never saves an upgrade');
    }
    const sample = (time) => ev(`(async()=>{
      sweep.currentTime=${time};await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const node=sweep.effect.target,clip=node.parentElement,flight=node.closest('.ust-flight');
      const rect=n=>{const r=n.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
      return {phase:flight.className,opacity:Number(getComputedStyle(node).opacity),band:rect(node),clip:rect(clip),
        card:rect(flight.querySelector('.is-back .frame-plane')||flight.querySelector('.is-back .ust-card-back'))};
    })()`);
    const cases = [
      { family: 'deepseek', from: 'SSR', to: 'UR', width: 1280, dpr: 1, theme: 'dark' },
      { family: 'claude', from: 'SR', to: 'SSR', width: 390, dpr: 2, theme: 'light' },
      { family: 'deepseek', from: 'N', to: 'R', width: 320, dpr: 1, theme: 'light' },
      { family: 'claude', from: 'R', to: 'SR', width: 768, dpr: 1, theme: 'dark' },
      { family: 'claude', from: 'SSR', to: 'UR', width: 1280, dpr: 2, theme: 'light', replay: true },
      { family: 'deepseek', from: 'SSR', to: 'UR', width: 390, dpr: 1, theme: 'dark' },
    ];
    for (const config of cases) {
      const label = `${config.family}-${config.to}-${config.width}-dpr${config.dpr}${config.replay ? '-replay' : ''}`;
      await start(config);
      await until('Boolean(window.sweep&&window.stamp&&document.querySelector(".ust-flight.is-reveal"))', label + ' sweep created');
      // Let the flip and its phase render settle before freezing only the captured sweep/stamp.
      await ev('(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));document.getAnimations().forEach(animation=>{if(animation!==sweep && animation!==stamp && animation.playState!=="finished")animation.pause()});sweep.pause();stamp.pause()})()');
      // 揭晓时即使卡身已转正，飞行副本也不能切到卡册的静止投影。
      const record = {
        ...config, beforeSweepOpacity: await ev('beforeSweepOpacity'), samples: [],
        flightProjection: await ev(`Array.from(document.querySelectorAll('.ust-flight [data-card-unit]'), root => ({
          tier: root.dataset.displayTier,
          resting: root.classList.contains('is-resting-projection'),
          perspective: new DOMMatrix(getComputedStyle(root.querySelector('.card-controller')).transform).m34,
          characterZ: new DOMMatrix(getComputedStyle(root.querySelector('.character-plane')).transform).m43,
        }))`),
      };
      report.cases.push(record);
      const flightTiers = [config.from, config.to];
      check(record.flightProjection.length === flightTiers.length && record.flightProjection.every((face, index) =>
        face.tier === flightTiers[index] && !face.resting && face.perspective < 0
        && (face.tier === 'N' ? face.characterZ === 0 : face.characterZ > 0)
      ), label + ' both flight faces retain their 3D projection', record.flightProjection);
      if (config.width >= 768) {
        const before = await sample(0);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.card.left + before.card.width * .8, y: before.card.top + before.card.height * .2, pointerType: 'mouse' });
        await sleep(220);
        const hovered = await sample(0);
        const error = Math.max(...['left', 'top', 'right', 'bottom'].map(side => Math.abs(hovered.card[side] - hovered.clip[side])));
        record.pointer = { before, hovered, error };
        check(error <= 1, label + ' pointer cannot tilt the card underneath its sweep', record.pointer);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1, pointerType: 'mouse' });
        await sleep(1000);
      }
      check(record.beforeSweepOpacity === 0, label + ' hidden before reveal', record.beforeSweepOpacity);
      const duration = await ev('sweep.effect.getTiming().duration'), iterations = await ev('sweep.effect.getTiming().iterations');
      check(iterations === (config.to === 'UR' ? 2 : 1), label + ' exact sweep count', iterations);
      for (const time of [0, duration * .25, duration * .5, duration - .1, ...(iterations === 2 ? [duration, duration * 1.5, duration * 2 - .1] : [])]) {
        const frame = await sample(time); record.samples.push({ time, ...frame });
        if (time === 0 || time === duration || time % duration > duration - 1) {
          const overlap = Math.min(frame.band.right, frame.clip.right) - Math.max(frame.band.left, frame.clip.left);
          check(frame.opacity === 0 || overlap <= .5, label + ' sweep fully parked at ' + time, { overlap, frame });
        }
        const error = Math.max(...['left', 'top', 'right', 'bottom'].map(side => Math.abs(frame.card[side] - frame.clip[side])));
        check(error <= 1, label + ' sweep matches actual card bounds', { time, error, frame });
      }
      await sample(duration * .5);
      await ev('sweep.effect.target.style.setProperty("opacity","0","important")');
      const plain = await capture(label + '-without-sweep');
      await ev('sweep.effect.target.style.removeProperty("opacity")');
      const lit = await capture(label + '-sweep-midpoint');
      assert.equal(plain.width, lit.width); assert.equal(plain.height, lit.height);
      const clip = record.samples[0].clip;
      let inside = 0, outside = 0;
      for (let y = 0; y < lit.height; y++) for (let x = 0; x < lit.width; x++) {
        // Chromium 的两次截图可能分别是 RGB / RGBA，不能共用字节步长。
        const p = (y * lit.width + x) * lit.channels, q = (y * plain.width + x) * plain.channels;
        const dr = Math.abs(lit.data[p] - plain.data[q]);
        const dg = Math.abs(lit.data[p + 1] - plain.data[q + 1]);
        const db = Math.abs(lit.data[p + 2] - plain.data[q + 2]);
        if (dr <= 4 && dg <= 4 && db <= 4) continue;
        const px=(x+.5)/config.dpr,py=(y+.5)/config.dpr;
        if (px >= clip.left - 1 && px <= clip.right + 1 && py >= clip.top - 1 && py <= clip.bottom + 1) inside++; else outside++;
      }
      record.pixelDifference = { inside, outside };
      check(inside > 100, label + ' visible sweep pixels over actual artwork', { inside, outside });
      check(outside === 0, label + ' no sweep pixels outside the card', { inside, outside });
      record.stampSamples = [];
      for (const time of [0, 220, 440, 600, 792, 1099.9]) {
        const alignment = await ev(`(async()=>{
          stamp.currentTime=${time};await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const card=document.querySelector('.ust-flight .is-back .frame-plane')||document.querySelector('.ust-flight .is-back .ust-card-back');
          const paper=card.getBoundingClientRect(),node=stamp.effect.target,bounds=node.getBoundingClientRect();
          return {time:${time},opacity:Number(getComputedStyle(node).opacity),
            cardCenter:{x:paper.left+paper.width/2,y:paper.top+paper.height/2},
            stampCenter:{x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2},
            dx:bounds.left+bounds.width/2-paper.left-paper.width/2,
            dy:bounds.top+bounds.height/2-paper.top-paper.height/2};
        })()`);
        record.stampSamples.push(alignment);
        check(Math.abs(alignment.dx) <= 1 && Math.abs(alignment.dy) <= 1, label + ' rank stamp centered on actual card at ' + time, alignment);
      }
      await ev('stamp.currentTime=550');
      await capture(label + '-rank-stamp');
      // 暂停扫光超过旧定时器：不能提前飞回，必须等实际动画结束。
      await sleep(1550);
      check(await ev('Boolean(document.querySelector(".ust-flight.is-reveal"))'), label + ' waits for actual sweep completion');
      await ev('sweep.finish();stamp.finish()');
      await until('document.querySelector(".ust-flight.is-home") && flightLog.filter(item=>item.node.matches(".ust-flight-stage")).length>1', label + ' starts return');
      await ev('flightLog.filter(item=>item.node.matches(".ust-flight-stage")).at(-1).animation.finish()');
      await until('!document.querySelector(".ust-flight")', label + ' returns');
      record.home = await ev('homeSamples');
      check(record.home.length === 1 && record.home[0].sweepState === 'finished', label + ' sweep finishes before return', record.home);
      check(record.home.every(frame => frame.shineOpacity === 0 && frame.stampOpacity === 0), label + ' no sweep or rank stamp resurrects on return', record.home);
      check(await ev('flightLog.filter(item=>item.node.matches(".ust-flight-stamp")).length') === 1, label + ' stamp only plays once');
      if (config.replay) {
        check(await ev('fixture.cards.revision') === 0, label + ' replay does not save an upgrade');
        const restored = await historyState();
        check(restored.visible && restored.width > 100 && !restored.flying, label + ' history card is visible again after replay', restored);
        await capture(label + '-history-restored');
      }
      console.log('upgrade-sweep checked:', label);
    }
    // 不冻结的完整播放，补上旧门禁一开始就跳过的 UR 双遍。
    for (const family of ['deepseek', 'claude']) {
      await start({ family, from: 'SSR', to: 'UR', width: 1280, dpr: 1, theme: 'dark', freeze: false });
      await until('!document.querySelector(".ust-flight")', family + ' full natural UR playback');
      const home = await ev('homeSamples');
      report.cases.push({ family, kind: 'natural full UR playback', home });
      check(home.length === 1 && home[0].sweepState === 'finished' && home[0].shineOpacity === 0 && home[0].stampOpacity === 0, family + ' clean natural return', home);
    }
    await start({ family: 'deepseek', from: 'SR', to: 'SSR', width: 390, dpr: 1, theme: 'dark', freeze: false, fail: true });
    await until('!document.querySelector(".ust-flight")', 'failed save returns');
    check(await ev('flightLog.filter(item=>item.node.matches(".ust-flight-shine i,.ust-flight-stamp")).length') === 0, 'failed save never plays target-rank sweep or stamp');
    check(await ev('document.querySelector(".ust-card-tier").textContent') === 'SR', 'failed save preserves source tier');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await ev('upgradeFails=false;document.querySelector(".ust-card-progress .ust-btn--primary").click()');
    await until('document.querySelector(".ust-card-tier")?.textContent==="SSR" && !document.querySelector(".ust-flight")', 'reduced motion upgrades without a flight');
    await ev('document.querySelector(".ust-card-tier").click()');
    await until('Boolean(document.querySelector(".ust-tierview-replay"))', 'reduced motion history viewer');
    check(await ev('document.querySelector(".ust-tierview-replay").disabled'), 'reduced motion disables animation replay');
    await ev('document.querySelector(".ust-tierview-replay").click()');
    check(await ev('!document.querySelector(".ust-flight")'), 'reduced motion never starts a replay sweep');
    await start({ family: 'claude', from: 'SSR', to: 'UR', width: 390, dpr: 1, theme: 'dark' });
    await until('Boolean(window.sweep)', 'skip during a held reveal');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await until('!document.querySelector(".ust-flight")', 'Escape completes the held reveal');
    check(await ev('document.querySelector(".ust-card-tier").textContent') === 'UR', 'skip preserves the saved tier');
    await start({ family: 'claude', from: 'SR', to: 'SSR', width: 1280, dpr: 1, theme: 'dark' });
    await until('Boolean(window.sweep&&document.querySelector(".ust-flight.is-reveal"))', 'unmount during a held reveal');
    await ev('reactRoot.unmount()');
    await sleep(100);
    check(await ev('document.querySelectorAll(".ust-flight,.ust-card-runtime").length') === 0, 'unmount releases flight and card runtimes');
    check(await ev('flightLog.every(item=>!["running","paused"].includes(item.animation.playState))'), 'unmount cancels pending flight animations');
    assert.deepEqual(errors, []);
    assert.deepEqual(await ev('upgradeUnhandled'), [], 'no unhandled flight promise rejections');
    report.status = report.issues.length ? 'FAIL' : 'PASS';
    assert.deepEqual(report.issues, [], 'upgrade sweep regression');
    console.log('upgrade-sweep-browser: PASS (DeepSeek+Claude card art / DPR1+2 / bounded sweep pixels / UR double pass / completion / failure / replay / cleanup)');
  } finally {
    fs.writeFileSync(path.join(output, 'upgrade-sweep-report.json'), JSON.stringify(report, null, 2) + '\n');
    socket?.close(); browser.kill(); server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
