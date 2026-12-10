/* 真实生成客户端 + React 18 StrictMode 的重设计验收。
 * REACT_DIR=<React 18 UMD目录> node tests/frontend-browser.cjs
 * FRONTEND_DEBUG_PORT may set a fixed DevTools port when Edge does not publish DevToolsActivePort.
 * 浏览器使用独立临时 profile，只有合成数据；截图默认存 .impeccable/review。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFileSync } = require('node:child_process');
const { createPreviewServer } = require('./frontend-preview.cjs');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const root = path.join(__dirname, '..');
(async () => {
  const reactDir = process.env.REACT_DIR || process.env.CARD_REACT_DIR;
  assert.ok(reactDir, 'REACT_DIR points to a local React 18 UMD directory');
  execFileSync(process.execPath, [path.join(root, 'build/assemble.cjs')]);
  const output = process.env.FRONTEND_SCREENSHOTS || path.join(root, '.impeccable/review');
  fs.mkdirSync(output, { recursive: true });
  const server = createPreviewServer(reactDir);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-frontend-'));
  const debugPort = process.env.FRONTEND_DEBUG_PORT || '';
  const browser = spawn(process.env.CARD_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    '--headless', '--no-first-run', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=' + (debugPort || '0'), '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let port;
    for (let i = 0; i < 300 && !port; i++) {
      if (debugPort) { try { if ((await fetch('http://127.0.0.1:' + debugPort + '/json/version', { signal: AbortSignal.timeout(1000) })).ok) port = debugPort; } catch {} }
      else { try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
      await sleep(30);
    }
    assert.ok(port, 'browser started');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(10000) })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Timed out connecting to DevTools')), 10000);
      socket.onopen = () => { clearTimeout(timer); resolve(); };
      socket.onerror = () => { clearTimeout(timer); reject(Error('Could not connect to DevTools')); };
    });
    let id = 0; const calls = new Map(), errors = [];
    socket.onmessage = ({ data }) => {
      const packet = JSON.parse(data);
      if (packet.method === 'Runtime.exceptionThrown') errors.push(packet.params.exceptionDetails.exception?.description || packet.params.exceptionDetails.text);
      const call = calls.get(packet.id);
      if (call) {
        calls.delete(packet.id); clearTimeout(call.timer);
        packet.error ? call.reject(Error(JSON.stringify(packet.error))) : call.resolve(packet.result);
      }
    };
    socket.onclose = () => {
      for (const { reject, timer, method } of calls.values()) {
        clearTimeout(timer); reject(Error('DevTools connection closed during ' + method));
      }
      calls.clear();
    };
    // CDP 本身不承诺回复；浏览器停帧时不能让门禁永久等一张截图。
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) return reject(Error('DevTools not connected: ' + method));
      const key = ++id;
      const timer = setTimeout(() => {
        calls.delete(key); reject(Error('Timed out waiting for DevTools ' + method));
      }, 30000);
      calls.set(key, { resolve, reject, timer, method });
      socket.send(JSON.stringify({ id: key, method, params }));
    });
    const ev = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const until = async (expression, label) => {
      for (let i = 0; i < 250; i++) {
        assert.deepEqual(errors, [], label);
        if (await ev(expression)) return;
        // Headless 等待时主动请求合成帧，不修改动画时钟或完成状态。
        if (i % 10 === 0) {
          try { await send('Page.captureScreenshot', { format: 'jpeg', quality: 1 }); }
          catch (error) { throw Error(label + ': ' + error.message, { cause: error }); }
        }
        await sleep(40);
      }
      const state = await ev(`({visibility:document.visibilityState,focused:document.hasFocus(),active:document.activeElement?.className,
        flight:document.querySelector('.ust-flight')?.className,
        cards:[...document.querySelectorAll('.card-size')].map(node=>({className:node.className,data:{...node.dataset}})),
        animations:document.getAnimations().slice(0,40).map(animation=>({node:animation.effect?.target?.className,state:animation.playState,pending:animation.pending,time:animation.currentTime,end:animation.effect?.getComputedTiming().endTime}))})`);
      fs.writeFileSync(path.join(output, 'timeout-state.json'), JSON.stringify({ label, state, errors }, null, 2) + '\n');
      await capture('timeout');
      throw Error('Timeout: ' + label + '\n' + JSON.stringify(state));
    };
    const capture = async (name) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
    };
    const fit = async (label) => {
      const result = await ev(`(()=>{const pane=document.querySelector('.ust-page');return {document:document.documentElement.scrollWidth<=innerWidth,pane:pane.scrollWidth<=pane.clientWidth+1}})()`);
      assert.deepEqual(result, { document: true, pane: true }, label + ' no horizontal overflow');
    };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    await until('Boolean(document.querySelector(".ust-analysis-grid .ust-plot svg"))', 'stats mount');
    await send('Page.bringToFront');
    await until('document.visibilityState === "visible"', 'active isolated frontend page');
    assert.deepEqual(await ev('[...document.querySelectorAll(".ust-analysis-grid .ust-insight-tabs button")].map(node=>node.textContent)'), ['模型', '项目'], 'usage distribution switches between models and projects in the existing chart');
    for (const width of [1280, 768, 390, 320]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 560 });
      for (const theme of ['light', 'dark']) {
        await ev(`document.body.toggleAttribute('data-ds-dark-theme',${theme === 'dark'})`);
        await ev('document.querySelector("#ust-tab-stats").click();document.querySelector(".ust-page").scrollTop=0');
        await sleep(180); await fit('stats ' + width + ' ' + theme);
        assert.equal(await ev('Boolean(document.querySelector("header.ust-header .ust-page-tabs"))'), true, 'view tabs are in the top-right header');
        const headerWhitespace = await ev(`(() => {
          const pageTop = document.querySelector('.ust-page').getBoundingClientRect().top;
          const summaryTop = document.querySelector('.ust-summary').getBoundingClientRect().top;
          const tabsHeight = document.querySelector('.ust-page-tabs').getBoundingClientRect().height;
          return summaryTop - pageTop - tabsHeight;
        })()`);
        assert.ok(headerWhitespace <= (width <= 560 ? 38 : 46), `room above first metric at ${width}px: ${headerWhitespace}px around the tabs`);
        assert.equal(await ev('Boolean(document.querySelector(".ust-local"))'), false, 'privacy badge removed');
        assert.equal(await ev('(()=>{const [trend,models]=[...document.querySelector(".ust-analysis-grid").children].map(node=>node.getBoundingClientRect());return models.top>=trend.bottom-1 && Math.abs(models.width-trend.width)<2})()'), true, 'trend and model usage occupy separate full-width rows');
        await capture('stats-' + theme + '-' + width);
        await ev('document.querySelector(".ust-distribution").scrollIntoView({block:"start"})');
        await sleep(80); await fit('usage distribution and ranking ' + width + ' ' + theme);
        await capture('insights-' + theme + '-' + width);
        await ev('document.querySelector("#ust-tab-album").click();document.querySelector(".ust-page").scrollTop=0');
        await until('document.querySelector(".ust-card-runtime")?.dataset.reflect === "ready"', 'album mount');
        await sleep(120); await fit('album ' + width + ' ' + theme);
        assert.equal(await ev('document.querySelectorAll(".ust-album-item").length'), 3);
        assert.equal(await ev('document.querySelectorAll(".ust-card-runtime").length'), 1, 'StrictMode leaves one card');
        assert.ok(await ev('document.querySelector(".ust-card-display").getBoundingClientRect().top < 190'), 'cards lead the first viewport ' + width);
        assert.equal(await ev('document.querySelectorAll(".ust-card-growth[open]").length'), 0, 'growth details do not compete with the cards');
        const heights = await ev('[...document.querySelectorAll(".ust-card-display")].map(node=>node.getBoundingClientRect().height)');
        assert.ok(Math.max(...heights) - Math.min(...heights) < 4, 'all models have equal display space ' + width + ': ' + heights);
        await capture('album-' + theme + '-' + width);
      }
    }
    // 原生页签支持方向键与明确焦点；日期按钮可直接使用键盘。
    await ev('document.querySelector("#ust-tab-album").focus()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft' });
    await until('document.querySelector("#ust-tab-stats").getAttribute("aria-selected")==="true" && document.activeElement.id==="ust-tab-stats"', 'keyboard tabs');
    await ev('[...document.querySelectorAll(".ust-range-tabs button")].find(node=>node.textContent==="自定义").click()');
    assert.equal(await ev('Boolean(document.querySelector(".ust-custom"))'), true);
    await ev('document.querySelector(".ust-date").focus()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await until('!document.querySelector(".ust-custom")', 'close custom range with Escape');
    await ev('document.querySelector(".ust-data-table summary").click()');
    await until('Boolean(document.querySelector(".ust-data-table tbody tr"))', 'accessible usage data table');
    assert.equal(await ev('document.querySelectorAll(".ust-data-table tbody tr").length'), 30);
    await fit('open data table');
    await ev('document.querySelector(".ust-data-table summary").click()');
    const seriesBefore = await ev('document.querySelectorAll(".ust-bar-series").length');
    assert.equal(await ev('document.querySelector(".ust-legend-item").tagName'), 'BUTTON', 'legend uses native buttons');
    await ev('document.querySelector(".ust-legend-item").focus()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await until('document.querySelectorAll(".ust-bar-series").length===' + (seriesBefore - 1), 'keyboard legend toggles series');
    await ev('document.querySelector(".ust-legend-item").click()');
    for (const width of [1280, 768, 390, 320]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 560 });
      for (const theme of ['light', 'dark']) {
        const label = 'ranking ' + width + ' ' + theme;
        await ev(`document.body.toggleAttribute('data-ds-dark-theme',${theme === 'dark'});[...document.querySelectorAll('.ust-range-tabs button')].find(node=>node.textContent==='全部').click()`);
        await until('document.querySelectorAll(".ust-ranking-list .ust-sess").length===5', label + ' first five');
        await sleep(80);
        const measure = () => ev(`(()=>{const panel=document.querySelector('.ust-top-sessions'),list=panel.querySelector('.ust-ranking-list'),more=panel.querySelector('.ust-drill-more');return {panel:panel.getBoundingClientRect().height,list:list.getBoundingClientRect().height,buttonOffset:more.getBoundingClientRect().top-panel.getBoundingClientRect().top}})()`);
        const before = await measure();
        await ev('document.querySelector(".ust-drill-more").click()');
        await until('document.querySelectorAll(".ust-ranking-list .ust-sess").length===10', label + ' next five');
        const after = await measure();
        for (const part of ['panel', 'list', 'buttonOffset']) {
          assert.ok(Math.abs(after[part] - before[part]) <= 1, label + ' keeps ' + part + ' stable after loading more: ' + JSON.stringify({ before, after }));
        }
        assert.equal(await ev('(()=>{const list=document.querySelector(".ust-ranking-list");return list.scrollHeight>list.clientHeight})()'), true, label + ' additional rows scroll inside the list');
        await fit(label);
      }
    }
    await ev('[...document.querySelectorAll(".ust-range-tabs button")].find(node=>node.textContent==="全部").click()');
    await until('document.querySelectorAll(".ust-top-sessions .ust-sess").length === 5', 'global session ranking first page');
    await ev('void (window.rankingPanel=document.querySelector(".ust-top-sessions"))');
    await ev('void (window.rankingList=rankingPanel.querySelector(".ust-ranking-list"))');
    assert.equal(await ev('getComputedStyle(rankingList).overflowY'), 'auto', 'only the ranking list has an inner scroll area');
    assert.ok(await ev('rankingList.getBoundingClientRect().height<=innerHeight*.78+1'), 'ranking height stays within its viewport cap');
    await sleep(80);
    const firstPageListHeight = await ev('rankingList.getBoundingClientRect().height');
    const narrowRankingHeight = await ev('parseFloat(rankingList.style.getPropertyValue("--ust-ranking-height"))');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await until('parseFloat(rankingList.style.getPropertyValue("--ust-ranking-height")) < ' + narrowRankingHeight, 'ranking height remeasured after widening the viewport');
    const wideRankingHeight = await ev('parseFloat(rankingList.style.getPropertyValue("--ust-ranking-height"))');
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 1000, deviceScaleFactor: 1, mobile: true });
    await until('parseFloat(rankingList.style.getPropertyValue("--ust-ranking-height")) !== ' + wideRankingHeight, 'ranking height remeasured after narrowing the viewport');
    assert.ok(Math.abs(await ev('parseFloat(rankingList.style.getPropertyValue("--ust-ranking-height"))') - narrowRankingHeight) <= 1,
      'ranking height returns to its original value after the viewport narrows again');
    assert.equal(await ev('getComputedStyle(rankingList).scrollbarGutter'), 'stable', 'scrollbar space is reserved before additional ranking rows arrive');
    const sameRankingPanel = async (title) => {
      await until(`rankingPanel===document.querySelector('.ust-top-sessions') && rankingPanel.querySelector('h2')?.textContent===${JSON.stringify(title)}`, 'in-place panel ' + title);
    };
    await sameRankingPanel('消耗最高的会话');
    await ev('rankingPanel.querySelector(".ust-drill-more").focus();rankingPanel.querySelector(".ust-drill-more").click()');
    await until('document.activeElement===rankingList', 'loading more keeps keyboard focus in the scrollable ranking');
    await until('rankingPanel.querySelectorAll(".ust-sess").length === 10', 'next page of the global ranking');
    await ev('rankingPanel.querySelector(".ust-drill-more").focus();rankingPanel.querySelector(".ust-drill-more").click()');
    await until('rankingPanel.querySelectorAll(".ust-sess").length===14 && !rankingPanel.querySelector(".ust-drill-more") && document.activeElement===rankingList', 'last ranking page keeps focus in the list when the button disappears');
    assert.ok(Math.abs(await ev('rankingList.getBoundingClientRect().height') - firstPageListHeight) <= 1, 'last ranking page keeps the initial list height');
    await ev('void (window.anonymousRows=[...rankingPanel.querySelectorAll(".ust-sess")].filter(row=>row.querySelector(".ust-sess-label").textContent==="旧记录同名会话"))');
    assert.equal(await ev('anonymousRows.length'), 2, 'both same-label anonymous rows survive pagination');
    assert.equal(await ev('anonymousRows.some(row=>row.querySelector("button.ust-sess-label"))'), false, 'anonymous rows have no copy-ID button');
    const listHeightBeforeExpand = await ev('rankingList.getBoundingClientRect().height');
    await ev('anonymousRows[1].querySelector(".ust-sess-exp").click()');
    await until('anonymousRows[1].querySelectorAll(".ust-bucket").length===5 && !anonymousRows[0].querySelector(".ust-buckets")', 'only the selected anonymous row expands its buckets and cache hit rate');
    assert.ok(Math.abs(await ev('rankingList.getBoundingClientRect().height') - listHeightBeforeExpand) <= 1,
      'expanding bucket details keeps the ranking viewport height');
    assert.equal(await ev('rankingList.scrollHeight>rankingList.clientHeight'), true, 'long ranking content scrolls inside the result list');
    await ev('rankingList.scrollTop=rankingList.scrollHeight');
    assert.ok(await ev('rankingList.scrollTop>0'), 'ranking list can scroll independently');
    await ev('document.querySelector(".ust-model.is-pickable").click()');
    await sameRankingPanel('项目明细');
    await until('Boolean(document.querySelector(".ust-drill-row"))', 'project drilldown');
    await fit('long project path');
    await ev('document.querySelector(".ust-drill-row").click()');
    await sameRankingPanel('会话明细');
    await until('Boolean(document.querySelector(".ust-sess-exp"))', 'session drilldown');
    await ev('document.querySelector(".ust-sess-exp").click()');
    assert.equal(await ev('document.querySelectorAll(".ust-bucket").length'), 5);
    await fit('session buckets');
    await ev('rankingPanel.querySelector("[aria-label=返回项目列表]").click()');
    await sameRankingPanel('项目明细');
    await ev('rankingPanel.querySelector("[aria-label=返回排行榜]").click()');
    await sameRankingPanel('消耗最高的会话');
    await ev('[...document.querySelectorAll(".ust-insight-tabs button")].find(node=>node.textContent==="项目").click()');
    await until('Boolean(document.querySelector("[aria-label=项目用量刻度环]")) && Boolean(document.querySelector(".ust-distribution .is-fold"))', 'project distribution with selectable folded projects');
    await ev('document.querySelector(".ust-distribution .is-fold").focus()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await until('Boolean(document.querySelector(".ust-distribution .ust-model-child"))', 'keyboard reveals remaining projects');
    const sameName = await ev('[...document.querySelectorAll(".ust-distribution [role=button]")].filter(node=>node.getAttribute("aria-label")?.endsWith("/shared-app")).map(node=>node.textContent)');
    assert.ok(sameName.some(text=>text.includes('/alpha/shared-app')) && sameName.some(text=>text.includes('/beta/shared-app')), 'both same-name project paths are visible after expanding');
    await fit('project distribution with full paths');
    await ev('document.querySelector(".ust-distribution").scrollIntoView({block:"start"})');
    await capture('insights-projects-dark-320');
    await ev('document.querySelector(".ust-distribution .ust-model-child").click()');
    await sameRankingPanel('模型明细');
    await until('Boolean(rankingPanel.querySelector(".ust-drill-row"))', 'models within the selected project');
    await ev('rankingPanel.querySelector(".ust-drill-row").click()');
    await sameRankingPanel('会话明细');
    await until('Boolean(rankingPanel.querySelector(".ust-sess"))', 'project then model sessions');
    await ev('rankingPanel.querySelector("[aria-label=返回模型列表]").click()');
    await sameRankingPanel('模型明细');
    await ev('rankingPanel.querySelector(".ust-insight-clear").click()');
    await sameRankingPanel('消耗最高的会话');
    // 有用量但还没有正式卡面时，门槛达成也不能升级。
    await ev('document.querySelector("#ust-tab-album").click()');
    await until(`Boolean(document.querySelector('[aria-label="muse 收藏卡"] .ust-card-progress'))`, 'unfinished artwork family card');
    const museState = await ev(`(()=>{const card=document.querySelector('[aria-label="muse 收藏卡"]');const button=card.querySelector('.ust-card-action-row button');return {ready:card.classList.contains('is-ready'),disabled:button.disabled,label:button.textContent.trim(),status:card.querySelector('.ust-card-readiness').textContent}})()`);
    assert.deepEqual(museState, { ready: false, disabled: true, label: '暂不可升级', status: '卡面待制作' });
    await ev(`document.querySelector('[aria-label="muse 收藏卡"] .ust-card-action-row button').click()`);
    assert.equal(await ev('fixture.cards.revision'), 0, 'blocked placeholder never writes a tier');
    assert.equal(await ev('Boolean(document.querySelector(".ust-flight"))'), false, 'blocked placeholder never starts a flight');
    const albumScroll = await ev('document.querySelector(".ust-page").scrollTop');
    await ev(`document.querySelector('[aria-label="muse 收藏卡"]').scrollIntoView({block:'start'})`);
    await fit('unfinished artwork family card'); await capture('unfinished-card-muse-320');
    await ev(`document.querySelector('.ust-page').scrollTop=${albumScroll}`);
    // 错误不吞掉已制作卡面的升级入口；成功只升一级并保留另一张卡的进度。
    await ev('window.staleCards=structuredClone(fixture.cards);upgradeFails=true');
    await until('Boolean(document.querySelector(".ust-card-progress .ust-btn--primary"))', 'album upgrade control');
    await ev('document.querySelector(".ust-card-growth summary").click()');
    await until('Boolean(document.querySelector(".ust-card-growth[open]"))', 'reveal optional card progress');
    await fit('expanded card growth');
    await ev('document.querySelector(".ust-card-growth summary").click()');
    await ev('document.querySelector(".ust-card-progress .ust-btn--primary").click()');
    await until('!document.querySelector(".ust-flight") && document.querySelector(".ust-album-message").textContent.includes("升级未完成")', 'upgrade failure feedback');
    assert.equal(await ev('document.querySelector(".ust-card-progress .ust-btn--primary").disabled'), false);
    await ev('upgradeFails=false;document.querySelector(".ust-card-progress .ust-btn--primary").click()');
    await until('Boolean(document.querySelector(".ust-flight")) && getComputedStyle(document.querySelector(".ust-album-item.is-flying .ust-card-display")).visibility === "hidden"', 'upgrade flight lifts the card out of the grid');
    await until('!document.querySelector(".ust-flight") && document.querySelector(".card-size")?.dataset.displayTier === "SSR" && document.querySelector(".ust-card-runtime")?.dataset.reflect === "ready"', 'manual upgrade to SSR');
    assert.equal(await ev('fixture.cards.cards[1].tier'), 'R');
    // 升级后的旧 revision 汇总不能把 SSR 回退成 SR。
    const summaryReads = await ev('summaryReads');
    await ev('summaryCards=staleCards;document.querySelector(".ust-footer button").click()');
    await until(`summaryReads>${summaryReads}&&!document.querySelector('.ust-footer button').disabled`, 'stale card summary refresh completes');
    assert.equal(await ev('document.querySelector(".ust-card-runtime .card-size").dataset.displayTier'), 'SSR', 'older summary revision cannot roll back a completed upgrade');
    assert.ok((await ev('document.querySelector(".ust-card-progress .ust-btn--primary").textContent')).includes('升级至 UR'));
    await ev('summaryCards=null;document.querySelector(".ust-card-progress .ust-btn--primary").click()');
    await until('Boolean(document.querySelector(".ust-flight"))', 'UR flight starts');
    await ev('document.querySelector(".ust-flight").click()'); // 点击跳过
    await until('!document.querySelector(".ust-flight") && document.querySelector(".card-size")?.dataset.displayTier === "UR" && document.querySelector(".ust-card-runtime")?.dataset.reflect === "ready"', 'manual upgrade to UR');
    assert.equal(await ev('document.querySelectorAll(".ust-card-max").length'), 1);
    await ev('document.querySelector(".card-controller").click()');
    await until('document.querySelector(".card-size")?.dataset.presentZoom === "true"', 'card take-out');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await until('!document.querySelector(".is-popover")', 'card Escape');
    await ev('summaryEmpty=true;[...document.querySelectorAll(".ust-footer button")][0].click()');
    await until('Boolean(document.querySelector(".ust-album-empty"))', 'album empty state');
    await fit('album empty'); await capture('album-empty-320');
    await ev('document.querySelector("#ust-tab-stats").click()');
    await until('Boolean(document.querySelector(".ust-stats-empty"))', 'stats empty state');
    await fit('stats empty');
    assert.deepEqual(errors, []);
    assert.deepEqual(await ev('errors'), []);
    await ev('reactRoot.unmount()');
    assert.equal(await ev('document.querySelectorAll(".ust-card-runtime").length'), 0);
    console.log('frontend-browser: PASS (React 18 StrictMode / 320–1280 × light+dark / model and project distribution / in-place ranking and both drilldowns / anonymous identity / keyboard / dates / album upgrades / take-out / empty / cleanup)');
    console.log('Screenshots: ' + output);
  } finally { socket?.close(); browser.kill(); server.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
