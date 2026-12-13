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

- [x] 写并运行提交后passive effect前clipboard成功/失败/fallback回归，确认旧实现丢反馈而RED；覆盖卸载后完成、StrictMode cleanup/replay和乱序。
- [x] 最小修复真实组件的生命周期guard；同类SessionName证实后按同原则处理，不修改其它UI。
- [x] 运行node tests/update-bar-copy.cjs与node tests/drilldown-ui.cjs，记录GREEN和边界；把未生成客户端明确交整合者。e11c877，15/15及53/53，独立复审通过。

### Task 2: 账本提交恢复与canonical保留

**Files:** Modify lib/index.mjs；Create lib/recovery-core.mjs（如需要纯恢复决策）；Create tests/persistence-recovery.cjs、tests/canonical-retention.cjs；必要时只改tests/host-scan.cjs中因确定协议改变的期待值。复审授权增加lib/usage-core.mjs中stateFromSnapshot恢复来源证据的必要目标修改，不改身份helper或迁移口径，不公开扫描内部路径。

**Interfaces:** 现有stateFromSnapshot(snapshot)来自usage-core，scan返回新state后须显式赋予提交元信息，不依赖pure scan函数保留标记。Task3产出`identityWarningsOf(state): string[]`，最终在snapshotOf中与现有warnings合并。现有鉴权/ctx.effect注册不变。Task3先于本任务完成；任务2独占`lib/index.mjs`和host测试范围。

- [x] 临时home/cache+真实apply/handlers先复现state写失败→snapshot成功→删源→重启→刷新回退，以及有效markerless冲突。所有patch在finally恢复，子进程隔离全局builtin注入。
- [x] 固定state候选原子成功才写snapshot；snapshot成功才publish；保留dirty/可观察失败；用ledgerGeneration/snapshotGeneration/ledgerComplete明确标记关系，snapshotKind区分full/legacy-only。
- [x] 旧贡献规范化一致则建立标记，实际冲突保留原件并保护；唯一完整ledger与恢复失败后的timeout、跨5秒checkpoint均覆盖。
- [x] 覆盖write/rename双向故障、迁移失败重试、二次重启、删源、full空行legacy、旧无kind/v3缓存证据、markerless等价与冲突和单文件恢复。
- [x] canonical按完整版本/大小/精确mtime/path保留历史，私有证据跨快照恢复；合法同路径修订允许下降，不按token max或副本相加。
- [x] 最终41/41持久化、9/9canonical、host-scan、scan-stability7/7、atomic-write、usage-core25及legacy12通过，独立复核全部关闭。提交6aa6520及f39c993；未操作真实用户文件。

### Task 3: 无ID旧记录迁移与披露

**Files:** Modify lib/usage-core.mjs、tests/usage-core.cjs；Create tests/legacy-identity.cjs（若便于隔离）。不得改lib/index.mjs或host-scan.cjs。

**Interfaces:** migrateV3State继续返回schema4 sources/sessions/legacy；取消createdAt身份折叠。新增export identityWarningsOf(state): string[]，只读取state.sessions中的无稳定ID历史，返回面向用户的可能重复/无法可靠去重说明，宿主Task2消费。不新增真实数据写入。

本任务先于Task2执行，避免两名实现者同时修改宿主与迁移接口。

- [x] 写1旧→1live、2旧→1live、1旧→2不同ID、1旧→2同ID副本、无时间、同稳定ID、同路径ID补全回归；期待用手算数字，先记录旧实现丢旧贡献的RED。
- [x] 删除时间戳折叠；保持path键独立及id/cwd诚实为空，保留stable ID canonical和同路径重映射；旧聚合残差不重复消费。
- [x] 实现identityWarningsOf，覆盖有/无稳定ID数据及无贡献空行；不把内部路径泄露到公开warning。
- [x] 运行node tests/usage-core.cjs及新聚焦测试，记录GREEN；向宿主实施者发送helper接口完成通知。692078f，12/12及25/25，独立复审通过。

### Task 4: 卡册材质销毁、触摸和动画回调

**Files:** Modify build/cards/runtime.js、build/cards/reference/model-card-core.js、build/cards/reference/card-comparison.js；Modify/Create tests/card-runtime-lifecycle.cjs、tests/card-material-lifecycle.cjs、tests/card-touch-lifecycle.cjs。若需要测试工具可加tests/card-lifecycle-harness.cjs，不改其它生产范围。

**Interfaces:** 每挂载独立materials Map/Blob；ModelCard导出生产销毁入口disposeMaterials()，runtime.destroy()调用；不依赖全局共享owner。保留当前6px/1.2方向阈值、400ms兼容click抑制窗口和returnGeneration护栏。

- [x] 对真实runtime/core控制toBlob与load完成：destroy后resolve/reject不能写style/dataset，迟到URL释放，destroy重复不影响存活兄弟。先观察旧实现RED。
- [x] 增加每实例disposer和存活/代次检查，清未触发load listener和本实例mask；destroy幂等，避免晚到reject变成unhandled。
- [x] 执行真实comparison的down→move(dx4,dy10)→up→click，先RED，再抑制moved&&!committed的兼容click；tap一次切换、水平拖动、cancel、mouse/keyboard仍正常。
- [x] 控制WAAPI finished与resize：旧return完成晚于新return不提前close；动画中destroy无后续DOM写。保留已有guard，不重写动画或视觉。
- [x] 运行新增聚焦回归及既有card-runtime-lifecycle；实施者不执行buildCards/assemble/浏览器shell启动。21e64fe及789faa4，21/21聚焦通过；独立复审及诊断补修复核通过。真实浏览器另由整合验收记录，真机未验收。

### Task 5: 统一产物、门禁、复审与归档

**Files:** tests/acceptance.sh、README.md、docs/tla-stability-verification.md、docs/stability-completion-verification.md、按构建真源生成lib/client.js与既有素材映射；外层AGENTS.md与归档README在交付时同步。

**Interfaces:** 消费四项已审差异，统一生成产物，禁止其它实施者同时assemble。新测试接入普通门禁，正式宿主强制兼容不被SKIP_BROWSER绕过。

- [x] 独立逐模块复审通过，全部确证问题补回归并关闭；整合者审查、同步两项清单hash及生成客户端，先检查后构建。
- [x] 新专项及既有回归、npm test、两项只读产物检查通过；强制安装版完整验收54/54通过，正式Tabbit真实DOM受控验收通过；真机与TLC未验证。
- [x] 独立全分支审查通过，无遗留finding；旧格式冲突提供备份/对账/明确选择权威源后的人工恢复步骤。
- [x] PR #6常规合并为aaf9d2b，正式源码已更新并保留并行Muse/vendor/Kimi工作；组合候选55/55和部署后的host/compat/产物检查通过，宿主正常重启由用户执行。
- [x] 对齐交接入口及四类事项状态，完整历史与507份忽略产物已备份核验；本轮工作树实际退休、恢复及最终Timeline状态由外层2026-12-14专项归档记录。
