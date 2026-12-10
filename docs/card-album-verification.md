# 卡册集成验证

## 2026-12-02：真实插件点击卡册白屏

用户重启 DSH 后，统计页正常，点击「卡册」导致整个插件白屏。

### 根因与修复

插件客户端 factory 内有 `const CSS = <样式字符串>`。卡面 `springEasing()` 引用 `CSS.supports()`，拼接进客户端后引用到了外层样式字符串，而非浏览器的 CSS API；在 React effect 挂载时抛 `TypeError: CSS.supports is not a function`。

在 `build/cards/runtime.js` 显式绑定 `const CSS = ownerWindow.CSS`，隔离原生 API 与插件的样式变量。由 assemble 重新生成 `lib/client.js`，没有改宿主代码、卡面视觉或等级数据。

### 为何旧检查漏掉

原 `cards-browser.cjs` 独立调用运行时；整页截图模式也只是从假 React 输出静态 HTML 再手动挂卡，不执行真实插件 factory。它们没有外层 CSS 字符串，无法检出词法作用域冲突。

现在默认浏览器测试显式加上同名 CSS 字符串，修复前稳定复现上述异常，修复后通过。另新增实际生成客户端 + React 18 + ReactDOM StrictMode 测试模式，不用手工替换卡背来冒充完整集成。

### 已跑检查

- `bash tests/acceptance.sh`：34/34 PASS。
- 默认 `node tests/cards-browser.cjs`：包含 CSS 同名字符串回归；五级、320–1280、放大/Escape、卸载 PASS。
- `CARD_REACT_DIR=<临时React目录> node tests/cards-browser.cjs`：完整生成客户端通过真实 ModuleLoader factory、slots 和 ReactDOM 挂载。初始统计页 → 卡册 → 统计连续切换三次；StrictMode 不留下重复卡片；显示真实用量；手动 N→R→SR→SSR→UR；放大、Escape、根组件卸载；页面异常 0。
- `git diff --check`：PASS。

真实 React 模式要求目录内有同版本的 `react.development.js` 与 `react-dom.development.js`（UMD）。本次用临时目录中的 React/ReactDOM 18.3.1，来源分别是 `https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.development.js`、`https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.development.js`。它们仅为本地测试提供，不入库、不加入插件依赖；浏览器从测试本地 HTTP 服务加载，测试不读写 DSH profile、不调用真实升级接口。

边界：这是独立无头 Edge 中的真实 React 集成测试，不是用户实际 DSH 窗口的复验。前端修复已重新合成到部署目录；用户刷新 DSH 页面即可加载，不需要再重启宿主。
