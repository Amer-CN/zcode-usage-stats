# 卡册卡面渲染稳定性实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 修复卡册静止与放大状态下的立绘清晰度、悬停/取出动画帧率及动画落稳时的视觉跳变，同时保留现有完整 3D 卡面交互。

**Architecture:** 扩展现有 Chromium/CDP 卡片浏览器测试，直接挂载真实卡面 runtime，记录 canvas 像素预算、同一卡片的布局几何和裁切更新节奏。先确认失败，再按职责修复 `card-raster` 的像素预算、`card-comparison` 的 transform→zoom 交接，以及 `card-viewport` 的逐帧边界同步；避免无证据地增大位图或在转动中反复重绘。

**Tech Stack:** Node.js、现有 `tests/cards-browser.cjs` Chromium/CDP harness、Canvas 2D、CSS 3D transforms/zoom、Web Animations。

**Spec:** `docs/superpowers/specs/2026-12-04-card-rendering-stability-design.md`

## Global Constraints

- 卡片前端真源在 `build/cards/reference/`，最终通过 `node build/assemble.cjs` 合成；禁止直接编辑 `lib/client.js`。
- 保留现有卡面素材、3D 深度、悬停/拖动回正、首次取出翻转及键盘关闭行为；不改等级、用量或升级协议。
- 不增加第三方依赖，不以任意倍率或无测量的 `will-change` 作为修复。
- 部署一致性要求 `build/client.new.js` 与 `lib/client.js` 相同；完整验收跑 `bash tests/acceptance.sh`，并运行 `node tests/host-scan.cjs`。
- 当前 DSH Web 在 Tabbit 返回 401；独立浏览器测试不能冒充真实运行页视觉验收，最终如无授权页面须明确报告并请用户在已登录 DSH 中刷新确认。

## Review Focus

1. **DPR 与实际展示尺寸：** DPR 1/2、原始尺寸/小卡/1.75 倍弹出下，canvas backing width 必须覆盖实际呈现像素，且不得超过立绘 `naturalWidth`。
2. **动画期间的绘制：** 悬停、拖动或首次翻转每帧不得重置 canvas width/height；像素变化仅能发生在目标显示尺寸、图片或 DPR 确实改变时。
3. **变换交接：** transform→zoom 落稳与 zoom→transform 关闭前后，同一卡片 bounding box 的位置/大小差异不得超过 1 CSS px。
4. **裁切同步与帧率：** 活动 tilt/turn 的 clip 更新不能被固定 32ms 节流限制；更新应每个可用 animation frame 最多批量一次，并继续在空闲/隐藏时停止。
5. **中断与响应式状态：** Escape/关闭、`prefers-reduced-motion`、窗口尺寸改变或滚动重新居中都必须回到原卡位，无残留动画、过期裁切或控制台异常。

---

### Task 1: 为分辨率与变换连续性建立红灯浏览器测试

**Files:**
- Modify: `tests/cards-browser.cjs`

**Interfaces:**
- 复用脚本已有的 `send(method, params)` CDP 调用与 `ev(expression)` 页面求值，不新增浏览器依赖。
- 浏览器页从 `buildCards()` 和现有真实卡面素材构造；DPR、窗口尺寸由 `Emulation.setDeviceMetricsOverride` 控制。

- [x] **Step 1: 加入卡片状态采样器**

  让 `ev()` 返回当前 `.card-size` 与 `canvas.character-render` 的 `getBoundingClientRect()`、`canvas.width/height`、`image.naturalWidth`、`--art-width`、`devicePixelRatio`、`data-base-scale`、`data-present-scale`、`data-present-zoom`，以及人物叶子的 clip-path。采样只用于断言与输出，不修改 runtime。

- [x] **Step 2: 加入放大卡片栅格预算断言**

  在 900×900、DPR 2 下打开卡片并等待 `.dataset.presentZoom === 'true'`。断言 canvas 宽度至少为：
  `min(image.naturalWidth, ceil(artWidth * devicePixelRatio * max(1, baseScale * presentScale) * 1.08))`。
  在 hover/翻转期间逐 rAF 采集 canvas.width/height；`baseScale` 与 `presentScale` 不变的一段动画内画布尺寸不得变化，落稳交接不得再次重绘为另一尺寸。

- [x] **Step 3: 加入悬停回正及开合几何断言**

  以 CDP 鼠标事件触发一次离轴倾斜、移出后等待卡片回正；断言相同卡片回到初始位置/尺寸（容差 1 CSS px），且 tilt 过程中 canvas 尺寸不变。首次取出并落稳后，断言卡片宽高等于打开前尺寸乘 `presentScale`、中心对齐视口（容差 1 CSS px）；在弹出状态改窗口宽度再还原，确认仍居中；随后 Escape 关闭，再断言回到当前网格位的 bounding box。最后启用 `prefers-reduced-motion: reduce` 再开合一次，确认无残留动画且交互可结束。

- [x] **Step 4: 采集裁切更新帧间隔并验证红灯**

  通过 `MutationObserver` 记录 `.character` 叶子的 clip-path 更新时间，同时记录浏览器原生 rAF 间隔；在 hover reset 与首次 flip 时输出两组 p50/p95，并断言可见运动阶段的 clip 更新 p50 不超过原生 rAF p50 的 1.5 倍。该相对门槛捕捉额外的 32ms 节流，同时避免把低刷新/繁忙机器误判为产品回归。运行 `node tests/cards-browser.cjs`，确认像素预算与裁切更新断言在当前代码按预期失败。

### Task 2: 修正画布像素预算并防止重复光栅化

**Files:**
- Modify: `build/cards/reference/card-raster.js`
- Test: `tests/cards-browser.cjs`

**Interfaces:**
- `CardRaster.attach(root)` 保持现有公开接口与 `cardGeometryChange` 事件契约。
- Task 1 的页面状态采样器与像素预算断言是本任务验收接口。

- [x] **Step 1: 运行 Task 1 的测试并记录 RED**

  运行 `node tests/cards-browser.cjs`，确认 DPR 2 的弹出卡因当前源码的 `baseScale * 1.5` 公式未计入 `presentScale` 而低于预算；若失败来自测试时序而非预算，先修测试时序，直到得到预期失败。

- [x] **Step 2: 用完整目标像素尺寸去重**

  在 `card-raster.js` 中计算 `targetPixels = min(image.naturalWidth, ceil(artWidth * DPR * max(1, baseScale * presentScale) * 1.08))`；把 `lastBaseScale` 早退改为按 `targetPixels` 和 ready 状态去重。Canvas 仅在实际目标像素、DPR、素材状态变化时重绘；不要监听/处理 pointer 的逐帧事件。

- [x] **Step 3: 验证预算与尺寸稳定性**

  运行 `CARD_TEST_FOCUS=raster node tests/cards-browser.cjs`。预期弹出状态满足 backing-store 预算，hover/flip 每帧不重置 canvas，图像 naturalWidth cap 生效，运行无异常。完整测试会继续验证 Task 3 的几何与裁切帧同步。

### Task 3: 保持缩放交接连续并移除 32ms 裁切节流

**Files:**
- Modify: `build/cards/reference/card-comparison.js`
- Modify: `build/cards/reference/card-viewport.js`
- Test: `tests/cards-browser.cjs`

**Interfaces:**
- `CardPresentation` 的 mount/close/keyboard 行为保持现有事件与数据属性契约。
- `CardViewport.attach(root, boundary)` 保持接口，继续使用“先批量读、再批量写”的更新结构；动画结束或 inactive 时停止排帧。

- [x] **Step 1: 运行 Task 1 的几何测试并记录 RED/GREEN**

  运行 `node tests/cards-browser.cjs` 检查 opened/closed 的目标 rect 断言。若当前交接已在容差内，记录为已满足并保留测试，不为通过测试改无关数学；若超差，确认断言针对实际手势终态后再实施最小交接修复。

- [x] **Step 2: 修正实测不连续的交接路径**

  如 Task 1/本任务采样显示交接前后超差，在 `zoomIn()` 内同一 JS task 中先保存目标 rect、应用 zoom 与平移、强制读取实际 rect，并在浏览器下一次绘制前校正平移（必要时校正 zoom）；逆向关闭沿用相同几何目标。确保校正不引入额外 canvas redraw。

- [x] **Step 3: 以每个可用 animation frame 同步 clip 几何**

  删除 `CardViewport.flush()` 中 `timestamp - lastUpdate < 32` 的固定节流，保留一个 rAF 内对 pending read 的去重、批量读取和集中写入。若基线表明逐帧 clip write 导致 p95 明显恶化，则用实际测量结果改成不改变卡面语义的更轻裁切路径，并在同一测试中证明没有 32ms stale clip 跳变。

- [x] **Step 4: 验证两种动作及中断路径**

  先运行 `CARD_TEST_FOCUS=geometry node tests/cards-browser.cjs`，再运行 `CARD_TEST_FOCUS=viewport node tests/cards-browser.cjs`，各自验证对应 RED→GREEN；最后运行不设 focus 的 `node tests/cards-browser.cjs`，比较 hover/flip clip 更新样本与 p50/p95，确认预算、几何连续、resize、Escape、reduced-motion 与 console exception 全部通过。

### Task 4: 保持单一 3D 画源并修正反光层导致的模糊

**Files:**
- Modify: `build/cards/reference/model-card-core.js`
- Modify: `build/cards/reference/model-card-materials.css`
- Test: `tests/cards-browser.cjs`

**Interfaces:**
- 非 flat 卡从静止、倾斜、拖动到取出弹窗始终使用同一张自然分辨率 canvas；保留完整 3D 深度和变换链，不以静止 2D 投影或图像源切换换取锐度。
- `.character-reflect` 是与 artwork 同尺寸的定位组，只收纳 gloss / pearl 两个反光叶节点；遮罩、混合模式、交互变量和逐叶裁切仍照常工作。

- [x] **Step 1: 复现静止 3D 画面的锐度损失**

  等待卡面及反光遮罩就绪后，在 DPR 1/2 下对同一张卡、同一脸部 ROI 比较静止 3D 与强制 2D。未分组时 DeepSeek/Claude 的 DPR 1 比值分别约 0.496/0.487；只隐藏两个反光叶节点后分别回升到 0.963/0.947，说明自然分辨率 canvas 本身不是根因，直接 blend 子节点会改变其 preserve-3d 绘制组的锐度。

- [x] **Step 2: 分组反光叶节点，不改卡面设计**

  在卡面模板中用 `.character-reflect` 包住 `.character-pearl` 与 `.character-gloss`，并设 `position:absolute; inset:0`。两个叶节点继续使用原背景、mask、mix-blend-mode 和不透明度；容器只建立同尺寸绘制分组，不改变人物素材、景深、裁切或互动状态。

- [x] **Step 3: 增加结构回归断言**

  浏览器测试确认两个反光节点都留在 artwork 子树、共同位于单一组内，组的矩形与 artwork 对齐；同时保留静止/运动 canvas 一致、canvas 尺寸稳定及 3D 深度断言。

- [x] **Step 4: 用生产卡册 fixture 重跑锐度门禁**

  DPR 1/2、DeepSeek/Claude 四项静止态对强制 2D 的 Laplacian 比值为 0.962、0.947、0.916、0.923，全部达到 0.9 门槛。另以同一源图基线抽样静止、悬停、倾斜及弹窗，未观察到画源切换；该附加测量是隔离 Chromium fixture，不冒充用户登录页的实机验收。

### Task 5: 组装、部署并完成验收

**Files:**
- Generated: `build/client.new.js`
- Deploy: `lib/client.js`

**Interfaces:**
- 使用项目既有 `build/assemble.cjs` 与 `tests/acceptance.sh`；不直接编辑生成文件。

- [x] **Step 1: 构建客户端并部署**

  运行 `node build/assemble.cjs`，成功后复制 `build/client.new.js` 覆盖 `lib/client.js`。

- [x] **Step 2: 验证组装一致性与卡片浏览器测试**

  运行 `node tests/cards-browser.cjs`，并确认 `build/client.new.js` 与 `lib/client.js` 完全一致。

- [x] **Step 3: 运行完整项目门禁**

  `node tests/cards-browser.cjs`、`node tests/host-scan.cjs` 与 `bash tests/acceptance.sh` 均通过；完整验收为 37 通过 / 0 失败。真实 React 浏览器集成因未设置 `REACT_DIR` 或 `CARD_REACT_DIR` 而按既有约定跳过，不能报告为已验证。

- [x] **Step 4: 运行 DSH 插件 UX 专家复核并说明真实运行页限制**

  由一个独立 reviewer 检查用户目标、卡册主流程、状态反馈与宿主视觉一致性；如果 DSH Web 仍返回 401，明确说明未能做已登录运行页目测，不能宣称真实页面画面已确认。

## 最终验收（本机隔离 Chromium）

- 源画布从静止到悬停、倾斜及弹窗保持同一张自然分辨率 bitmap；浏览器交互测试覆盖静止与运动期间的画源一致、canvas 尺寸不重建、3D 深度、裁切、开合连续性、resize、Escape 与 reduced-motion。
- 锐度门禁在两模型 × DPR 1/2 共四项通过：DeepSeek 0.962 / 0.916，Claude 0.947 / 0.923（静止 3D / 强制 2D）。原因是两个直接混合进 preserve-3d artwork 的反光叶节点改变了 portrait 绘制分组；将原 gloss / pearl 节点包在同尺寸 `.character-reflect` 中，保留材质效果和交互，同时恢复清晰度。未切到静止 PNG，也未压平整张卡。
- 补充源图对照抽样覆盖 DeepSeek 与 Claude 的 DPR 1/2 静止、hover、倾斜、弹窗状态；没有发现画源切换导致的锐度跳变。它是本机隔离 headless Chromium 指标，不是用户 DSH GPU 的实机测量。
- `node tests/cards-browser.cjs` PASS；`node tests/host-scan.cjs` PASS；`bash tests/acceptance.sh` 为 37 PASS / 0 FAIL。验收按既有设置跳过未提供 React 依赖路径的真实 React 浏览器集成。
- `build/client.new.js` 与 `lib/client.js` SHA-256 一致（`7ba9c16f8b3119d448fa2f40a7f955d7ba8043c224feea4e6e30a933e1aef35c`）。本次未提交、推送或操作 `~/.dsh/**`；没有在已登录 DSH 页面做目测确认。
