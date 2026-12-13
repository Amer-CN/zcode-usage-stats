# 用量插件遗留稳定性实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development 或 executing-plans。步骤用 checkbox 跟踪；独立模块可在明确写入范围内并行，整合者统一生成产物、提交和运行总门禁。

**Goal:** 完成复制反馈、崩溃恢复、无ID历史迁移、卡册生命周期四类遗留项并留下可复查回归，再集成归档。

**Architecture:** 保留现有 Node ESM 宿主、React18客户端及每实例卡面运行时。以已发布snapshot为提交点，为旧格式引入冲突保护；只按可证明身份归并历史。所有确证缺陷先RED再GREEN，生成客户端统一处理。

**Tech Stack:** Node>=20（本机24）、Node test/assert、React18、原生DOM/WAAPI、Cordis Host。

**Spec:** ../specs/2026-12-13-stability-completion-design.md

## Global Constraints

- 基线3769630；只改本隔离工作树，保留主目录Muse及vendor并行工作。不安装依赖，不读真实日志/状态，不重启DSH、不改profile。
- 不改四桶定义、API认证/路由、版本、卡面素材或视觉参数。普通提交/PR/合并/源码部署已获整体授权，不发版或打tag。
- 各实施者只写自己的范围，不运行assemble、format全树或acceptance、不提交；整合者统一执行这些操作。
- 只在生产函数、I/O或DOM边界控制外部输入；不能复制生产逻辑计算期待值，不能仅grep源码当行为回归。
- 失败退出、超时、SKIP须分别记录；使用当前DSH_NODE_EXECUTABLE及DSH_INSTALL_DIR强制安装版兼容门禁。

## Review Focus

- 旧markerless账本/快照内容不一致、空行full/legacy-only：不猜先后、不覆盖冲突原件；任务2用文件hash/路由partial/卡册写入拒绝检查。
- 账本写入失败与snapshot失败的相反次序：只发布成功提交代，删除合成源和重启后不损已发布贡献；任务2故障注入。
- 删除canonical后只剩旧副本与同源合法修订：前者保留历史，后者允许真实更新；任务2对照测试，不用token max。
- 首次layout/passive effect与StrictMode卸载重挂：仅存活最新复制能更新提示；任务1确定性hook调度。
- toBlob成功/失败晚于destroy、触摸兼容click与旧动画完成：无卸载后写入，无误开，不释放别卡资源；任务4受控调度。

---

### Task 1: 复制反馈提交期生命周期

**Files:** Modify build/body.js（仅UpdateBar/SessionName）；tests/update-bar-copy.cjs、tests/client-harness.cjs（若需要layout hook支持）、tests/drilldown-ui.cjs（同缺口回归）。

**Interfaces:** 消费现有copySeq/mounted与copyText；保留onClick Promise和可见反馈，不改变复制内容或按钮文案。用layout effect或等价提交机制在可交互前设live、卸载时立刻失效。

- [ ] 写并运行提交后passive effect前clipboard成功/失败/fallback回归，确认旧实现丢反馈而RED；覆盖卸载后完成、StrictMode cleanup/replay和乱序。
- [ ] 最小修复真实组件的生命周期guard；同类SessionName证实后按同原则处理，不修改其它UI。
- [ ] 运行node tests/update-bar-copy.cjs与node tests/drilldown-ui.cjs，记录GREEN和边界；把未生成客户端明确交整合者。

### Task 2: 账本提交恢复与canonical保留

**Files:** Modify lib/index.mjs；Create lib/recovery-core.mjs（如需要纯恢复决策）；Create tests/persistence-recovery.cjs、tests/canonical-retention.cjs；必要时只改tests/host-scan.cjs中因确定协议改变的期待值。

**Interfaces:** 现有stateFromSnapshot(snapshot)来自usage-core，scan返回新state后须显式赋予提交元信息，不依赖pure scan函数保留标记。Task3产出`identityWarningsOf(state): string[]`，最终在snapshotOf中与现有warnings合并。现有鉴权/ctx.effect注册不变。Task3先于本任务完成；任务2独占`lib/index.mjs`和host测试范围。

- [ ] 临时home/cache+真实apply/handlers先复现state写失败→snapshot成功→删源→重启→刷新回退，以及有效markerless冲突。所有patch在finally恢复，子进程隔离全局builtin注入。
- [ ] 固定state候选原子成功才写snapshot；snapshot成功才publish；保留dirty/可观察失败；用ledgerGeneration/snapshotGeneration/ledgerComplete或等价明确标记表示关系。snapshotKind明确full/legacy-only。
- [ ] 旧内容规范化一致则可建立标记；两个有效旧文件实际贡献冲突、关系不明则保留原件、显示旧snapshot并partial/warning、禁止普通/强制刷新覆盖和依赖资格的升级。无snapshot且完整ledger可重建；重建失败后的timeout不能覆盖唯一完整ledger。
- [ ] 对两种write失败次序、rename失败、二次重启、删源后刷新、full空行legacy、legacy-only v3、markerless一致/冲突/对象顺序/缺key、仅单文件有效写行为测试。
- [ ] 先复现高ver canonical删除后第二次刷新降量，再把保留记录作为有来源证据的历史候选；同一路径实际修订仍更新，same ID不相加，不按token max。
- [ ] 运行新聚焦测试、node tests/host-scan.cjs、node tests/scan-stability.cjs和node tests/atomic-write.cjs，记录RED/GREEN。生产启动恢复步骤由正常重启触发，本次不操作真实用户文件。

### Task 3: 无ID旧记录迁移与披露

**Files:** Modify lib/usage-core.mjs、tests/usage-core.cjs；Create tests/legacy-identity.cjs（若便于隔离）。不得改lib/index.mjs或host-scan.cjs。

**Interfaces:** migrateV3State继续返回schema4 sources/sessions/legacy；取消createdAt身份折叠。新增export identityWarningsOf(state): string[]，只读取state.sessions中的无稳定ID历史，返回面向用户的可能重复/无法可靠去重说明，宿主Task2消费。不新增真实数据写入。

本任务先于Task2执行，避免两名实现者同时修改宿主与迁移接口。

- [ ] 写1旧→1live、2旧→1live、1旧→2不同ID、1旧→2同ID副本、无时间、同稳定ID、同路径ID补全回归；期待用手算数字，先记录旧实现丢旧贡献的RED。
- [ ] 删除时间戳折叠；保持path键独立及id/cwd诚实为空，保留stable ID canonical和同路径重映射；旧聚合残差不重复消费。
- [ ] 实现identityWarningsOf，覆盖有/无稳定ID数据及无贡献空行；不把内部路径泄露到公开warning。
- [ ] 运行node tests/usage-core.cjs及新聚焦测试，记录GREEN；向宿主实施者发送helper接口完成通知。

### Task 4: 卡册材质销毁、触摸和动画回调

**Files:** Modify build/cards/runtime.js、build/cards/reference/model-card-core.js、build/cards/reference/card-comparison.js；Modify/Create tests/card-runtime-lifecycle.cjs、tests/card-material-lifecycle.cjs、tests/card-touch-lifecycle.cjs。若需要测试工具可加tests/card-lifecycle-harness.cjs，不改其它生产范围。

**Interfaces:** 每挂载独立materials Map/Blob；ModelCard导出生产销毁入口disposeMaterials()，runtime.destroy()调用；不依赖全局共享owner。保留当前6px/1.2方向阈值、400ms兼容click抑制窗口和returnGeneration护栏。

- [ ] 对真实runtime/core控制toBlob与load完成：destroy后resolve/reject不能写style/dataset，迟到URL释放，destroy重复不影响存活兄弟。先观察旧实现RED。
- [ ] 增加每实例disposer和存活/代次检查，清未触发load listener和本实例mask；destroy幂等，避免晚到reject变成unhandled。
- [ ] 执行真实comparison的down→move(dx4,dy10)→up→click，先RED，再抑制moved&&!committed的兼容click；tap一次切换、水平拖动、cancel、mouse/keyboard仍正常。
- [ ] 控制WAAPI finished与resize：旧return完成晚于新return不提前close；动画中destroy无后续DOM写。保留已有guard，不重写动画或视觉。
- [ ] 运行新增聚焦回归及既有card-runtime-lifecycle；不执行buildCards/assemble/浏览器shell启动。浏览器/真机未执行时明确边界。

### Task 5: 统一产物、门禁、复审与归档

**Files:** tests/acceptance.sh、README.md、docs/tla-stability-verification.md、docs/stability-completion-verification.md、按构建真源生成lib/client.js与既有素材映射；外层AGENTS.md与归档README在交付时同步。

**Interfaces:** 消费四项已审差异，统一生成产物，禁止其它实施者同时assemble。新测试接入普通门禁，正式宿主强制兼容不被SKIP_BROWSER绕过。

- [ ] 独立逐模块复审，修复确证问题；整合者检查范围，按构建清单同步引用文本/hash与产物，先检查后构建。
- [ ] 执行新聚焦回归、host/core、npm test、卡面只读检查、生成/部署客户端一致性、完整DSH_COMPAT_REQUIRED=1验收；浏览器按现有可用正式工具核验变化，不假称实体触屏通过。
- [ ] 独立全分支审查并处理问题，保存执行证据；旧格式冲突保护提供备份/对账/明确选择权威源后恢复的文档步骤，不让后台自动猜。
- [ ] 仅提交本轮文件，推送PR、合并和源码部署；重查main并行修改避免覆盖，记录宿主需用户正常重启加载。
- [ ] 更新交接入口和四类待办状态，备份本轮分支/忽略产物后正常退休本轮工作树；最后timeline_pull确认无本轮剩余。
