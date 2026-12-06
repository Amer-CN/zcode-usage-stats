# 前端焕新验收 · 2026-12-03

> 此页保留 2026-12-03 的历史范围与测试结果，不代表后续扫光修复的验收。2026-12-06 的边界、时序与完整自然播放回归见 [升级扫光专项验收](upgrade-sweep-verification.md)。历史实现只等两帧，并未调用图片 `decode()`；`zoom` 也不能单独证明所有运动帧高清，下文相关描述已据此纠正。

## 本轮范围

- 模型中立的统计工作台与卡册页面，不以 DeepSeek 或其他单一家族作为插件品牌；外壳继承 DSH 原生蓝灰主题。
- 第二轮反馈：页签移到右上角、去掉本机数据徽标、趋势与模型用量上下堆叠、卡册以卡面为主、统计页底部新增两个仅前端的示例面板。升级动画不在本轮。
- 第三轮自查：趋势改为堆叠柱、未揭晓卡背、卡册页脚贴近内容、9px 小字提到 10.5–11px。
- 第四轮：升级过渡动画；随后按反馈改为 `zoom` 参与目标尺寸排版（不等于所有运动帧清晰度已通过），去掉 `backdrop-filter` 与大半径 blur、减少光点，起飞前等两帧挂载/布局（非图片解码保证）；新增历史卡面查看器与「重播升级动画」（纯前端，不改等级）。
- 真源改动：`build/body.js`、`build/panel.css`，assemble 后复制 `build/client.new.js` 到 `lib/client.js`。
- 原有数据口径、快照、项目/会话下钻、逐级手动升级与定版卡面未改。
- 既有未提交的 `build/cards/runtime.js` 原生 CSS API 隔离修复及 `tests/cards-browser.cjs` 集成回归保留，没有覆盖。
- 未改宿主 profile、未提交、未推送、未发版。

## 自动验收

```bash
REACT_DIR=<本地 React 18 UMD 目录> bash tests/acceptance.sh
```

结果：**38/38 PASS**（含 `tests/tier-viewer.cjs`：只列已获得等级、切换、重播入口、关闭、成长轨道入口）。未提供 `REACT_DIR` / `CARD_REACT_DIR` 时跳过真实浏览器的前端项。

额外运行 `node tests/host-scan.cjs`：**PASS（Node 24.22.1）**。宿主实现本轮没有变化；没有额外启动 Electron 宿主或修改/重启用户的 DSH。

`node tests/contrast.cjs` 现在从实际 CSS 提取明暗令牌，核算普通文本、弱化文本、提示框与错误反馈，而不是检查脱离真源的硬编码色板。令牌按宿主变量的回退值解析。所有相关文字与表面组合达到 4.5:1，包括选中分段文字（浅 4.70 / 深 5.20）与未选分段文字（浅 5.36 / 深 11.43），数据色阶门禁通过。

Impeccable mechanical detector：`[]`。`git diff --check`：PASS。`build/client.new.js` 与 `lib/client.js` 字节相同。

## 隔离浏览器证据

`tests/frontend-preview.cjs` 只使用确定性合成数据，不读取真实会话日志，不访问用户 profile，不调用实际升级接口。

`tests/frontend-browser.cjs` 使用完整生成客户端、真实 React/ReactDOM 18.3.1 UMD、StrictMode 和独立临时 Edge profile，覆盖：

- 320 / 390 / 768 / 1280 × 明暗主题，统计与卡册均无文档或面板横向溢出。
- 所有模型家族展示位等高，StrictMode 不留下重复卡片。
- 页签方向键与焦点、原生日期按钮、自定义日期 Escape、趋势数据表、图例键盘切换。
- 长路径项目与会话下钻、四桶与缓存命中显示。
- 升级失败反馈与重试、逐级成功、其他家族等级不受影响、满级状态。
- 升级飞行期间原格卡面隐藏、点击跳过、飞行结束后卡面就绪。
- 卡面取出/Escape、空态、React 根卸载与卡面释放。

另用临时 CDP 脚本在 1280 深色与 390 浅色下截取历史卡面与重播帧（0.25–3s）：放大中卡面文字清晰，结束后卡回到查看器，卡册原格不被隐藏。

截图保存在 `.impeccable/review/`，文件名是 `<stats|insights|album>-<light|dark>-<宽度>.png`。它们是合成数据的真实渲染，不是用户实际 DSH 窗口的复验，也不是新制作的出货素材。

测试用 UMD 依赖仅下载到本地临时目录，不入库、不添加插件运行时依赖：

- https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.development.js
- https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.development.js

## 延续设计

- `DESIGN.md`：实际实现的配色、排版、布局、组件和模型中立约束。
- `PRODUCT.md`：产品事实与本轮边界。
- `.impeccable/design.json`：设计令牌之外的组件与状态样例。
- `.impeccable/surfaces/build-body-js.md`：统计/卡册共用的页面方向。
- `docs/frontend-refresh-design.md`：本轮设计与实现范围。

前端已合成至部署目录，刷新 DSH 页面即可加载本轮界面；真实宿主上的最终视觉与交互仍需在用户窗口确认。
