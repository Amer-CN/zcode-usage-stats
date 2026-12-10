# zcode-usage-stats TLA+ 状态机审计实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 分任务执行。所有步骤均用 checkbox 跟踪。

**Goal:** 为插件跨请求、事件、异步回调、扫描/持久化与用户操作保留的全部现役状态机建立可复现的 TLA+/TLC 有限模型；只修能从真实实现复现的缺陷。

**Architecture:** 用模块化模型分别覆盖宿主恢复/扫描、版本与卡册写队列、客户端数据请求/分页、卡面/升级 flight、worker 与日志解析；共享行为通过 generation、持久值、完成/取消结果等边界契约关联，不建无限大小的巨型笛卡尔积。模型 checker 使用本地 TLC 2.19 与 JDK 21，经显式 runner 调用；工具和状态目录留在系统临时 scratch，不入库。

**Tech Stack:** TLA+, TLC 2.19, OpenJDK 21, Node.js 24, 当前 fake host/React Chromium tests。

**Spec:** `docs/formal/DESIGN.md`

## Global Constraints

- 现役真源：`lib/*.mjs`、`build/body.js`、`build/cards/`；`lib/client.js` 只允许由 `node build/assemble.cjs` 生成。
- TLA 模型严格映射真实同步原子区和真实 await/callback 边界；Fetch、文件系统、worker、计时器、rAF、WAAPI 等外部完成结果是显式非确定输入。
- TLC safety 检查必须完整到状态空间队列清空；“states generated”、命令 exit 0、跑到 timeout 都不算验证通过。
- 每个声称发现的 bug 必须有 TLC 反例、精确源码路径和一条真实实现 RED→GREEN 测试；抽象造成的反例须先修模型，不能改生产代码迎合模型。
- migration timeout 时内存暂存 v3 合法；规格只禁止将 v3 暂存写入 v4 持久账本或将半扫描发布。不同年代的账本和快照必须区分持久状态/运行内存/已发布状态。
- 纯函数按现有 host/core 测试验证；只有真正跨事件存活的 parser/worker 状态才建 FSM，不把每个确定性 helper 人为包装成状态机。
- 不操作 `~/.dsh/**`、不安装插件、不重启 DSH、不改版本、市场索引或依赖，不 stash/提交/推送/合并。
- 当前 checkout 有其他工作树遗留的脏/未跟踪文件；只改本计划列出的目标文件，保留其它修改。TLA JRE/jar 已移到 `E:/Temp/dsh-usage-stats-tla-tools`（本机 scratch，不分发）。
- 当前发现的 host/frontend 候选见 `docs/formal/DESIGN.md`；疑似 durable-state mismatch、ID-less createdAt 碰撞、不同内容的 duplicate canonical 副本等，须先注入复现，不得按 max/相加擅改用量口径。

## Review Focus

1. **Initialization / migration:** 路由是否 wait startupReady；snapshot/state 不一致和 crash boundary；timeout 不清 pending legacy、不写半迁移 state、不变 generation。
2. **Single-flight / retry:** cold-start 无快照且扫描失败/超时时，轮询间隔能否重复排起工作；force refresh 是否有意外绕过重试策略。
3. **Durability:** `persistScanState` 失败、`persistSnapshot` 成功/失败、原子替代写失败与 restart 交错时，published generation 关联的数据是否能恢复、会否丢失已承诺贡献。
4. **Async response ownership:** summary request seq、Abort、409 recovery、version read/network、clipboard 的旧 promise 是否会覆盖当前 owner 状态。
5. **Liveness / cleanup:** worker job、cardWrite 队列、upgrade/replay flight、pointer capture、rAF、observer、timers、Blob 在所有 success/error/abort/dispose 下最终终结且不重复提交。
6. **Formal honesty:** 有限 domain 的上界是否显式；环境公平性是否只施加在对应活性性质，而不用于掩盖永久失败/取消；property 是否依赖相同生产函数计算两侧期望。

---

## Planned file structure

- `docs/formal/STATE-MACHINES.md` — 现役 FSM 清单、状态/触发/动作/不变量、源码及测试证据、TLA 映射/边界。
- `docs/formal/tla/*.tla`, `*.cfg` — 每个 FSM 域的规格与有限检查配置；buggy variant 只在确有实现反例时保留。
- `scripts/check-formal.cjs` — allow-listed runner；读取 `JAVA` 和 `TLA2TOOLS_JAR`，为每一运行分配临时 TLC `-metadir`，限制 wall-clock，检查 TLC 完整完成标记，原样打印日志统计。
- `tests/formal-runner.cjs` — runner 约束测试：用真实 TLC 检查合法小模型 PASS、反例夹具按预期 invariant fail、未知模型名非零、scratch cleanup。故意永不终止的测试以隔离的 fake Java launcher 验 hard timeout，避免测试依赖任意慢速大模型。
- `tests/formal-regressions.cjs` — 确定性 state-machine orchestration 回归；必要时并入既有 host/browser suite，避免和旧 tests 中所有的其他 worktree 变更冲突。
- `docs/formal/VERIFICATION.md` — 工具版本/hash、命令、抽象范围、每个配置状态统计、counterexample→真实测试→修复、剩余假设。

### Task 1: 修正扫描模型、限定 TLC 运行器并产出 FSM 清单

**Files:**
- Modify: `docs/formal/tla/StartupScan.tla` 与其 `.cfg`
- Create: `tests/fixtures/formal/RunnerPass.tla`, `RunnerPass.cfg`, `RunnerCounterexample.tla`, `RunnerCounterexample.cfg`
- Create/modify: `scripts/check-formal.cjs`, `tests/formal-runner.cjs`, `docs/formal/STATE-MACHINES.md`

- [ ] **Step 1: 盘点真实 source state 与 event boundaries**

  按 `DESIGN.md` 的状态表逐项标记源码函数、测试、外部输入、模型变量和排除项。重点从上一版 `StartupScan.tla` 删除两个已知误假设：stateShape 恒为 v4、扫描可在 startupReady 前开始；migration timeout 时允许 memory v3 但禁止 persistence/publish。补上 bounded domain 注释。

- [ ] **Step 2: 先给 runner 写失败约束测试**

  TLA checker runner 仅接受仓库 manifest 中的 model/config；无 `JAVA` 或 `TLA2TOOLS_JAR` 给操作指引，不隐式联网。用一个合法 toy module、一个有确定 invariant counterexample 的 toy module、一个超时/无效名字 fixture 验证三种 runner 退出类别；生成的 state store 不进入仓库。

- [ ] **Step 3: 实现 runner 并运行校验模型**

  `scripts/check-formal.cjs` 使用 Node `spawn` 调 `java -cp <jar> tlc2.TLC -config <cfg> -workers <bounded>`；用唯一临时目录给 TLC `-metadir`，100–180s 可配默认上限；清理只允许删脚本创建的带随机 ID 临时目录。只有成功配置必须匹配 TLC 完整完成字样，否则失败。

- [ ] **Step 4: 通过 TLC 检查真实 startup/migration trace**

  修复 `StartupScan.tla` 的无界 generation；模型区分 `diskStateSchema`, `memoryStateSchema`, `pendingV3`, `startupReady`, `snapshotGeneration`, `inflight`, 有界 requests/scans。`buggy` config 至少以“no snapshot + scan timeout 后普通轮询立即再次 start scan”产生 trace；fixed config 要完整检查 startup/read/restore/migrate timeout/migrate success/restart interleavings。

### Task 2: Host snapshot/retry 与 durable state FSM + 真实回归

**Files:**
- Create: `docs/formal/tla/PersistenceRecovery.tla`, `NoSnapshotRetry.tla`（或清晰拆分的同类模型）与 configs
- Modify (仅在测试 RED 后): `lib/index.mjs`
- Modify: `tests/host-scan.cjs`

- [ ] **Step 1: 先运行 `NoSnapshotRetry` buggy model 捕捉重复轮询 trace**

  模型包含 cold empty published pointer、摘要请求、scan running/done/timeout/error、force flag、`lastScanFinishedAt` 的有限 cooldown classes；正常轮询在 scan complete-but-not-published window 不得重新启动 scan，force refresh 可显式重试。

- [ ] **Step 2: 增加实际 host handler 的 RED 回归**

  用临时 cache/profile + 一个可读 session + `USAGE_STATS_SCAN_TIMEOUT_MS=0`：首次 GET 回 `pending=true, refreshing=true`；等待 scan settle；cooldown 内普通 GET 回 `pending=true, refreshing=false, retryAfterMs>0`，且 scan-start 计数不变；`?refresh=1` 回 `refreshing=true` 并把 scan-start 计数加一。只用临时 sessions，不读真实 profile/logs。对照现有 timeout snapshot tests。

- [ ] **Step 3: 以 TLC 属性决定并修 no-snapshot scan cooldown**

  生产修复必须保持第一次 cold scan 立即启动、force refresh 明确能重试、已有 snapshot 的 SWR/TTL 语义不变；启动失败不能因调用 `ensureScan()` 把 500 的 `!progress.running` 判定永远遮蔽。RED→GREEN 后运行 host-scan。

- [ ] **Step 4: 用 `PersistenceRecovery` 枚举磁盘提交顺序和 crash/restart**

  分开建模 `diskLedger`, `diskSnapshot`, `memLedger`, `publishedSnapshot`; 对 checkpoint write / snapshot write 的任何成败顺序以及源删除作 finite 交错。覆盖 state-success/snapshot-fail、state-fail/snapshot-success、两者完成后 crash。若 TLC 反例显示已发布 generation 中 contribution 可恢复失败，再构造对应有效旧 v4 状态+较新快照+缺失源 fixture；先测试 RED，再做最小修复并 fixed TLC 完整通过。若实测/反例证明无缺陷，写入 verification 为未确认风险，不写生产补丁。

### Task 3: Version init/cache 和 persistent card-write FSM

**Files:**
- Create: `docs/formal/tla/VersionCache.tla`, `CardUpgrade.tla` 与 configs
- Modify (仅真实 RED): `lib/index.mjs`, `tests/host-scan.cjs`, `tests/cards-host.cjs`

- [ ] **Step 1: 形式化 version `loadVersionState` 的首次 load interleaving**

  用两个调用、旧 disk version、新网络 version 和可乱序 deferred `readDone/fetchDone/persistDone`。Buggy variant 应捕捉：调用 A 把 `versionLoaded=true` 后读盘挂起；调用 B 看见 true 而 fetch 成功更新；A 的旧读盘后来回写内存状态。检查“不允许已提交的新结果在内存被较旧持久值回退”。

- [ ] **Step 2: 为真实 `versionRoute` 写 deferred I/O RED**

  动态导入一个隔离 module instance、使用临时 `USAGE_STATS_CACHE_DIR`；stub Node fs-promise read 和 `fetch` 为手工可控 promise，排列 read pending → API/Atom fetch 完成 → 旧 read 完成；检查随后 cached reply 是否保持新 latest/source。不得 sleep 竞争；用明确 deferred gates。若在 ES module builtin named export 处无法可靠注入，改把 tiny version-cache owner 提取为 injected pure-service，避免 flaky process monkey-patch。

- [ ] **Step 3: 修正共享初始化或 version state ownership**

  TLC 与真实 RED 一致后，为版本状态增加共享 load promise/generation guard，使所有并发 requester 等同一个 load 再启动网络，且晚到的旧盘读不能覆盖已由新 network commit 的 state。保留 API→Atom fallback/TTL/retry semantics。

- [ ] **Step 4: 建模 cardWrite 以及 generation/upgrade 交错**

  有限请求队列、qualification snapshot、disk card record、memory state、revision；扫描 publish 可与一次持久 upgrade 的 await 交错。检查 serial order、只有 atomic write success 才更新 memory/回 200、重复升级被后序重校验拒绝、restart 与 disk 持久等级一致。若结果合法（按接受时 generation 校验）就记录，而不是添加无要求的 stale rejection。

### Task 4: Client summary/detail/page cache FSM 与 UpdateBar clipboard bug

**Files:**
- Create: `docs/formal/tla/ClientRequests.tla`, `UpdateBarCopy.tla` 与 configs
- Modify (仅 TLC+RED 后): `build/body.js`
- Test: `tests/frontend-browser.cjs` 或新增专门的 `tests/formal-regressions.cjs`

- [ ] **Step 1: TLC 有限枚举 summary request / pending poll / abort / 409 recovery**

  用两个 scope、两个代次、有限 req IDs/offset；外部响应可以逆序。属性：published request seq 不回退；旧 summary/detail 结果不可覆盖当前 view；append 只合并同 scope/generation；Abort 后 promise 无 DOM/state commit；same-generation 409 最多恢复一次；新 generation 清 paging/sessions selection。

- [ ] **Step 2: 写 UpdateBar 复制反馈 RED**

  以真实 React UI 和 deferred `navigator.clipboard.writeText` 复现 A(pending)→B(success)→A(failure)：复制按钮最后应反映最新用户动作，不被旧 promise 改为失败。失败回退 execCommand 也需要按操作 ID拥有反馈；组件卸载后不写状态。

- [ ] **Step 3: 给复制异步操作加 request sequence / mounted owner**

  最小修复只保护反馈状态，不改变复制内容或禁用用户多次点击；真实 RED 必须转绿。运行 frontend UI/browser 对应主题与页面 teardown case。

- [ ] **Step 4: 写客户端模型与真实测试的 coverage matrix**

  对 detail cache / polling 若没有 TLC counterexample 仍运行已有 `frontend-ui`, `drilldown-ui`, `frontend-browser`，在 inventory 标为 model+test 或 test-only；明确 localStorage 日期范围和卡册排序坏值/读写拒绝回落默认值。

### Task 5: Card/runtime lifecycle、触摸序列、worker/payload parser FSM

**Files:**
- Create: `docs/formal/tla/CardLifecycle.tla`, `WorkerPool.tla`, `SessionParser.tla` 与 configs
- Modify (只有真实 defect): `build/cards/reference/card-comparison.js`, `card-viewport.js`, `lib/scan-core.mjs`, `lib/index.mjs`
- Tests: `tests/cards-browser.cjs`, `tests/usage-core.cjs`, `tests/host-scan.cjs`

- [ ] **Step 1: TLC 验 card lifecycle 与卡源/正面投影 invariant**

  有限输入为 rest/tilt/drag/turn/present/closing/hidden/reduced/disposed；source/render 只能合法组合；最多一张 active；`returnGeneration` stale completion 不 close 新 cycle；dispose 后无状态更新；所有 plane Z/裁切模型持续一致。覆盖 upgrade flight portal 执行 `syncRestProjection` 的显式 DOM 环境分类，避免 flight 被误判静止。

- [ ] **Step 2: 对触屏 pointerdown→move→up/cancel→click 交错做模型+Chromium harness**

  只有模型 trace 可由支持的真实浏览器事件序列复现，才更改触摸行为；明确浏览器是否发 `pointercancel` 的差异作为 environment input。目标 invariant 为意图仅翻卡时不会因轻微已移动 tap 意外触发打开/关闭。

- [ ] **Step 3: 检查 WorkerPool await/fail/close 与 parser carry FSM**

  pool workers/jobs finite；任一 job 只返回一个 terminal result；worker fail 能向等待者/队列送达结果；close 不留 unresolved waiter。Parser model 枚举 `header/currentModel/lastTurn/carry`、usage/context/message/end/malformed events，以及行被拆到相邻 zstd frames；与 `parseSessionLine/parseSessionBuffer` 的 golden tests 对照，不把 `zstdDecompressSync` 算作已形式化。

### Task 6: inventory、可重现 verification record 与最终全套门禁

**Files:**
- Create/modify: `docs/formal/STATE-MACHINES.md`, `docs/formal/VERIFICATION.md`
- Modify: `scripts/check-formal.cjs`, `tests/acceptance.sh`（formal 为 opt-in）
- Generated/deploy only if production source fix: `build/client.new.js`, `lib/client.js`

- [ ] **Step 1: TLC runner 对所有最终模型做完整固定配置检查**

  每项模型日志必须能解析出 spec/config、TLC 版本、complete/no-error 或预期 buggy counterexample、generated/distinct states；全部 scratch state dir 位于系统 temp 并在 finally cleanup。跑之前确认 FreeDiskSpace 足以运行模型；限时耗尽即失败报告，不留 3GB graph。

- [ ] **Step 2: 最终 FSM inventory 将每条状态机分类**

  每行必须链接到实现入口/状态变量/动作/主要不变量/模型配置/对应测试，并使用 `TLC+real regression`, `real regression only`, `environmental assumption`, `pure function unit tests` 四类之一。若实现路径未经阅读，标为未覆盖，不能称穷尽。

- [ ] **Step 3: 只在源真源构建后验证所有部署产物**

  `node build/assemble.cjs`；有前端源变化时复制 build/client.new.js 到 lib/client.js；hash/diff 校验。host changes 跑 `npm test`; card/frontend changes 跑对应 `tests/cards-browser.cjs`、`tests/frontend-browser.cjs`; 最后 `bash tests/acceptance.sh`。

- [ ] **Step 4: 总结形式化范围与模型确认的修复**

  `docs/formal/VERIFICATION.md` 不写“数学证明整个任意运行系统正确”；按模型版本/常量空间/状态数/检查的 invariants/Liveness fairness 列明边界，保存每个实现缺陷对应的 TLC trace 摘要与真实 RED→GREEN 命令；将未复现候选与外部环境限定显式列出。

- [ ] **Step 5: 独立审核模型是否忠于实现**

  独立 reviewer 逐项对照 action/variable/next-state updates 与源函数，重点检查假不变量、把弱公平误作环境必然、请求局部 captured state 被合并、bounded variables 静默删掉失败路径、fixed config 不检查对应安全性质。Critical/Important 修正并重跑两侧验证。
