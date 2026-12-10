/* 隔离的真实 React 预览。全部是合成数据，不读取日志、宿主 profile 或真实升级接口。
 * REACT_DIR 指向 React 18 UMD 目录，PORT 可指定本地端口。
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.join(__dirname, '..');
const dayKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function buildPreviewFixture() {
  const names = ['DeepSeek-V4', 'GLM-5.1', 'runcomputer/deepseek-v4.1-flash-1017', 'Kimi-K3', 'MiniMax-M3', '其他模型'];
  let seed = 2811;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 68 }, (_, index) => {
    const date = new Date(today); date.setDate(date.getDate() - 67 + index);
    const byModel = names.map((model, rank) => {
      const total = Math.round((index % 13 === 2 ? 0 : 18000000 + random() * 140000000) / (rank * .8 + 1));
      const input = Math.round(total * .18), output = Math.round(total * .07), cacheWrite = Math.round(total * .02);
      return { model, total, input, output, cacheWrite, cacheRead: total - input - output - cacheWrite };
    });
    const total = byModel.reduce((sum, item) => sum + item.total, 0);
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, total: total / 24, byModel: byModel.map((item) => ({ ...item, total: item.total / 24 })) }));
    return { date: dayKey(date), total, byModel, hours, turns: Math.round(random() * 100) };
  });
  const totals = names.map((model) => ({ model, total: days.reduce((sum, day) => sum + day.byModel.find((item) => item.model === model).total, 0) }));
  const totalTokens = totals.reduce((sum, item) => sum + item.total, 0);
  return { ok: true, generation: 'preview-1', generatedAt: today.getTime() + 9 * 3600000 + 42 * 60000,
    sessionCount: 1572, messageCount: 24386, dayCount: 62, grandTotal: totalTokens, totals, days, warnings: [],
    summary: { totalTokens, peakDayTokens: Math.max(...days.map((day) => day.total)), longestSessionMs: 5 * 3600000 + 26 * 60000, currentStreak: 8, longestStreak: 24 },
    topModel: { name: names[0] },
    cards: { revision: 0, base: 276000000, cards: [
      { key: 'deepseek', label: 'DeepSeek', artwork: true, tier: 'SR', total: totals[0].total, activeDays: 62, equivDays: 51.8, next: { tier: 'SSR', days: 40, equiv: 50, ready: true } },
      { key: 'glm', label: 'GLM', artwork: false, tier: 'R', total: totals[1].total, activeDays: 23, equivDays: 13.6, next: { tier: 'SR', days: 15, equiv: 15, ready: false } },
      { key: 'muse', label: 'muse', artwork: false, tier: 'N', total: totals[2].total, activeDays: 23, equivDays: 11.1, next: { tier: 'R', days: 7, equiv: 5, ready: true } },
    ] } };
}

function previewSessions(fixture) {
  const folders = ['plugins/zcode-usage-stats', 'alpha/shared-app', 'beta/shared-app', 'tools/data-inspector',
    'model-collection/design-system/very-long-folder-name-with-mobile-path', 'docs', 'workbench'];
  const labels = ['统计页布局与验收', '校对卡册成长规则', '核对模型与项目用量', '长路径与分页回归', '分组选择与键盘交互', '分析缓存命中率', '汇总本周工作记录'];
  const sessions = Array.from({ length: 14 }, (_, index) => ({
    id: `preview-session-${index + 1}`, label: `${labels[index % labels.length]} · ${Math.floor(index / 7) + 1}`,
    cwd: 'F:/Projects/' + folders[index % folders.length], last: 0, u: {},
  }));
  for (const row of sessions.slice(-2)) {
    row.key = 'anonymous-fixture:' + row.id;
    row.id = null;
    row.label = '旧记录同名会话';
  }
  fixture.days.forEach((day, dayIndex) => day.byModel.forEach((model, modelIndex) => {
    const session = sessions[(dayIndex + 3 * modelIndex) % sessions.length];
    (session.u[day.date] ??= {})[model.model] = [model.input, model.output, model.cacheRead, model.cacheWrite];
    session.last = Date.parse(day.date + 'T12:00:00');
  }));
  return sessions;
}

function createPreviewServer(reactDir) {
  const fixture = buildPreviewFixture();
  const sessions = previewSessions(fixture);
  fixture.sessionCount = sessions.length;
  const queries = import('../lib/usage-core.mjs');
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/usage-stats/detail') || url.pathname === '/api/usage-stats/insights') {
      const params = url.searchParams;
      res.setHeader('Content-Type', 'application/json');
      if (params.get('generation') !== fixture.generation) {
        res.statusCode = 409;
        return res.end(JSON.stringify({ ok: false, stale: true }));
      }
      const { distributionProjects, projectModels, sessionPage, rankedSessions } = await queries;
      const options = { from: params.get('from'), to: params.get('to'), model: params.get('model'),
        query: params.get('q'), projectKey: params.get('project'), offset: params.get('offset') };
      const view = url.pathname === '/api/usage-stats/detail' ? 'projects'
        : url.pathname === '/api/usage-stats/detail/sessions' ? 'detail-sessions' : params.get('view');
      let page;
      if (view === 'projects') page = { projects: distributionProjects(sessions, null, options) };
      else if (view === 'models') page = { models: projectModels(sessions, null, options) };
      else if (view === 'detail-sessions') page = sessionPage(sessions, options);
      else if (view === 'sessions') page = rankedSessions(sessions, options);
      else { res.statusCode = 400; return res.end(JSON.stringify({ ok: false, error: 'unknown view' })); }
      if (page.sessions) page.titles = Object.fromEntries(page.sessions.filter((row) => row.id).map((row) => [row.id, row.label]));
      return res.end(JSON.stringify({ ok: true, generation: fixture.generation, ...page }));
    }
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>使用统计 · 合成数据预览</title>
      <style>body{margin:0}#app{height:100vh;height:100dvh}.preview-label{position:fixed;right:12px;bottom:2px;z-index:10001;font:9px system-ui;color:#788277;pointer-events:none}</style>
      <div id="app"></div><div class="preview-label">预览 · 合成数据</div><script src="/react.js"></script><script src="/react-dom.js"></script><script>
      window.fixture=${JSON.stringify(fixture)};
      window.errors=[];window.addEventListener('error',event=>errors.push(event.message));
      document.body.toggleAttribute('data-ds-dark-theme',new URLSearchParams(location.search).get('theme')==='dark');
      localStorage.setItem('zcode-usage-stats:range:v1',JSON.stringify({id:'last30'}));
      window.upgradeFails=false;window.summaryEmpty=false;window.summaryCards=null;window.summaryReads=0;const localFetch=window.fetch.bind(window);
      window.fetch=async(url,options={})=>{
        let body,status=200;
        if(url.startsWith('/api/usage-stats/insights')||url.startsWith('/api/usage-stats/detail'))return localFetch(url,options);
        if(url.includes('/version'))body={ok:true,current:'0.3.0',updateAvailable:false};
        else if(url==='/api/usage-stats/cards/upgrade'){
          if(upgradeFails){status=500;body={ok:false,error:'write-failed'};}
          else{
            const request=JSON.parse(options.body),card=fixture.cards.cards.find(card=>card.key===request.family);
            if(!card)throw Error('Unknown manual upgrade');
            if(!card.artwork){status=409;body={ok:false,error:'artwork-not-ready',cards:fixture.cards};}
            else{
              if(!card.next||request.tier!==card.next.tier)throw Error('Invalid manual upgrade');
              card.tier=card.next.tier;const tierIndex=['N','R','SR','SSR','UR'].indexOf(card.tier);
              card.next=tierIndex===4?null:{tier:['N','R','SR','SSR','UR'][tierIndex+1],days:90,equiv:150,ready:true};
              fixture.cards.revision++;body={ok:true,cards:fixture.cards};
            }
          }
        }else{
          summaryReads++;
          body=summaryEmpty?{...fixture,days:[],totals:[],summary:{},cards:{...fixture.cards,cards:[]}}:summaryCards?{...fixture,cards:summaryCards}:fixture;
        }
        return {ok:status===200,status,json:async()=>structuredClone(body)};
      };
      window.reactRoot=ReactDOM.createRoot(document.querySelector('#app'));
      window.__ModuleLoader__={load({factory}){const plugin=factory(name=>{if(name==='react')return React;throw Error(name)});plugin.apply({effect(fn){fn()},slots:{inject(name,fn){fn()},register(config,Component){if(config.name==='main')reactRoot.render(React.createElement(React.StrictMode,null,React.createElement(Component)))}}});}};
      </script><script src="/client.js"></script></html>`);
    }
    let file;
    if (url.pathname === '/client.js') file = path.join(root, 'build/client.new.js');
    else if (url.pathname === '/react.js') file = path.join(reactDir, 'react.development.js');
    else if (url.pathname === '/react-dom.js') file = path.join(reactDir, 'react-dom.development.js');
    else if (url.pathname.startsWith('/api/usage-stats/card-assets/')) file = path.join(root, 'assets/cards', path.basename(url.pathname));
    if (!file || !fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
    const extension = path.extname(file);
    res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.md': 'text/plain; charset=utf-8' })[extension] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
}
module.exports = { createPreviewServer, buildPreviewFixture };
if (require.main === module) {
  if (!process.env.REACT_DIR) throw Error('Set REACT_DIR to a local React 18 UMD directory');
  const server = createPreviewServer(process.env.REACT_DIR);
  server.listen(Number(process.env.PORT || 4179), '127.0.0.1', () => console.log('Synthetic frontend preview: http://127.0.0.1:' + server.address().port));
}
