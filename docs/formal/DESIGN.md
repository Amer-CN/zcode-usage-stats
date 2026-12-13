# zcode-usage-stats：隐式状态机审计与 TLA+ 验证设计

状态：本文保留 2026-12-07 的历史审计设计。独立审计实现保留在 `review/tla-state-audit`，不作为现役代码已经完成 TLC 验证的证明。随后选择性修复的证据见 [A 范围验收](../tla-stability-verification.md)及[四项稳定性专项](../stability-completion-verification.md)；以各报告的实际执行结果和边界为准。

## 目标与证明边界

对本仓库现役代码枚举会跨指令、事件、请求、异步回调或落盘过程保留的状态。为每项登记状态、触发事件、合法转移、保证和依赖的环境假设；以 Leslie Lamport 的 TLA+ 描述，使用 TLC 对明确的有限实例完整探索安全性和有条件活性。模型不等于任意 JavaScript 的自动证明；“没有发现反例”仅适用于列明的模型、常量边界和性质，不承诺所有真实系统潜在漏洞都已消除。

范围：`lib/` 宿主真源、`build/body.js`、`build/cards/` 自有运行时以及现役发布脚本。`lib/client.js` 是生成产物，只做构建一致性验证。归档、忽略目录里的旧原型、第三方 vendor 实现及另一个 agent 的设计工作不作现役源码；清单明确记录该排除。纯聚合/格式函数作为状态机动作的确定性边界，用已有单测验证，不为每个函数虚构状态机。

## 方法与取舍

选择模块化可组合模型，按接口共享契约，避免一个全局模型的笛卡尔积和无界计数器导致状态爆炸。统一全量模型被排除；只写 Mermaid 图而不执行 TLC 也不满足需求。

每个有限模型必须：
1. 指向实际源码函数和对应真实事件；拆分只在实际 await/回调边界，不能任意打断同步原子代码。
2. 用 `TypeOK` 与业务不变量约束状态，用环境公平性声明活性前提；不假设网络、磁盘或动画事件必然成功。
3. 无无界序号、时钟、历史列表。采用有限请求槽、局部代次/相等关系、饱和计数或明示有界会话；不能靠截断掉失败路径来变绿。
4. 运行成功必须有 TLC “complete/no error” 与状态统计；超时、内存耗尽、被中断、只跑模拟均不能记作通过。
5. 候选反例必须在生产函数/路由/真实客户端 harness 中复现为失败测试；模型自身错误、环境不可能交错不能算产品 bug。

## 交付结构

- `docs/formal/STATE-MACHINES.md`：全量现役状态机清单，含每项状态、事件、动作、源码/测试映射、模型映射、未覆盖范围。
- `docs/formal/tla/*.tla` 与 `*.cfg`：按子域建模；每项证实缺陷保留 before/fixed 检查配置或显式缺陷开关（只存在模型中，生产无测试开关）。
- `scripts/check-formal.cjs`：统一调用 TLC（通过 `JAVA` 与 `TLA2TOOLS_JAR`/本地 scratch 工具定位），每模型设时限，输出结构化退出状态与 TLC 统计；模型检查不使用自写 JS 遍历器冒充 TLC。
- `tests/formal-regressions.cjs`：对真实宿主/客户端函数的确定性调度或 IO 故障注入回归；必要时扩展已有测试。不读取或修改用户真实 profile/日志。
- `docs/formal/VERIFICATION.md`：每个模型的有限范围、检查性质、状态数、结果、产品反例→测试→修复映射与剩余风险。

## 隐式状态机盘点（只读审计）

现役状态不是单一显式 reducer，而是分散在闭包变量、promise、定时器、DOM class/dataset、WAAPI 动画和持久文件之间。审计覆盖 `lib/index.mjs`、`usage-core.mjs`、`tier-core.mjs`、`version-core.mjs`、`scan-core.mjs`、`scan-worker.mjs`、`build/body.js`、`build/cards/{runtime.js,reference/*}` 及 acceptance/browser/host 测试。

| 子系统 | 隐式状态与输入 | 状态存放位置 | 形式化策略 |
|---|---|---|---|
| 初次启动/快照恢复/v3→v4 迁移 | snapshot/state/cache 存在组合、startup ready、migration pending、timeout、restart | `index.mjs` apply 闭包 + 两个持久文件 | TLC 模型覆盖关键文件状态组合、timeout 和重启；生产函数测试对应模型动作 |
| 扫描/单飞/checkpoint | idle/inflight、进度、文件已 stat/复用/解析/失败/超时，stateWrite 串行 | `index.mjs` `inflight/progress/stateDirty/stateWrite` | 有界 session 集、每文件有限状态；soft-deadline 不取消已开始工作 |
| immutable snapshot / generation / SWR | 指针代次、扫描尝试、summary 的 captured snapshot；GET 可能触发扫描 | `index.mjs` `published/lastAttempt` | generation 使用有限抽象 token；明细响应携带捕获代，不混用当前指针 |
| 用量账本/规范身份/legacy | 稳定 id 与匿名键、canonical 副本、源移动/删除、residual、v3 修复 | `usage-core.mjs` 纯转移 + persisted ledger | 小型 session/source 集穷举键冲突和路径变更；结果对账为整数不变量 |
| worker pool / parser | slot idle/busy/failed/closed、request id；header/currentModel/lastTurn/carry、zstd frame/line boundaries | `index.mjs` pool、`scan-core.mjs`、`scan-worker.mjs` | worker 生命周期按消息成功/失败/exit/close 建模；解析器输入事件/帧有界并枚举关键边界，纯值仍保留单测 |
| 卡册升级 / 版本查询 | cardsReady、串行 write promise、eligibility、atomic write、revision；versionLoaded/inflight/TTL/API/Atom/落盘 | `index.mjs` 与 `tier-core.mjs/version-core.mjs` | 将 file/fetch 结果建成 nondeterministic 外部动作，检查单步/写失败/并发/初始化交错 |
| 页面 summary / 409 恢复 / 下钻分页 / 用户筛选偏好 | request seq、abort、loading owner、published generation、scope/key/offset/cache、recovery promise、tab/range/dimension/detail level、localStorage 日期范围及卡册排序 | `build/body.js` React hooks 与组件闭包 | 有限请求标签和过滤项，显式建 Abort 与乱序 completion；storage 读写失败及非法存值是环境输入 |
| 更新提示/复制反馈 | clipboard promise 成功/失败及页面可见 `copied` | `build/body.js` UpdateBar | 至少两个异步复制允许乱序返回；检查旧 completion 不覆盖新操作 |
| 卡片姿态/投影/画源 | tilt springs/continuous bearing、rest projection、raster source、turn、open/closing/returnGeneration、pointer/keyboard/reduced motion/scroll/resize | `card-comparison.js/card-viewport.js/card-raster.js` 与 DOM | 离散姿态/动画相位枚举 + 浏览器几何/模式测试；不将整个 CSS 合成器伪装为可穷举 |
| 升级 flight / 历史 replay / runtime lifecycle | saving 与动画并行、phase、skip/waiters、replay、不挂载卡片实例注册表、dispose | `build/body.js/runtime.js` | 有限 flight-phase 模型检查早期 resolve/reject/skip/unmount；外部动画和服务端响应保持非确定 |

## 经代码核实的候选反例

以下是审计候选，不等同“已修复”：

1. **无快照时首轮扫描失败/timeout 会被每次 summary 轮询立即重新触发**：路由 await startupReady 后仍执行 `if (!published || refresh || age > CACHE_TTL) ensureScan()`，接着检查 startupError。无已发布快照且上次尝试失败的情形，`ensureScan` 先把 `progress.running` 置 true，可能使后面的 `startupError && !progress.running` 500 分支不可达；永久故障会在每个客户端 poll 间隔重复扫描/重复 pending。宿主模型需反例并加路由级 call-count 回归，再按明确冷却/强制刷新语义修复。
2. **有效但过时的 v4 state + 新 snapshot 组合**：state checkpoint 写失败被吞，而 candidate snapshot 持久化成功时，可能出现 snapshot 新于磁盘 state。重启路径优先发布 snapshot，但只在 `!hasV4` 时从有明细快照恢复 state。其数据丢失后果依赖源随后被删除/归档；必须对写失败与 restart 注入测试才能确认，不直接以静态推理改 ledger 口径。
3. **UpdateBar.copy 的旧 clipboard completion 可覆盖新复制反馈**：异步 `clipboard.writeText` 结束后无 request sequence；较早失败完成可在较新成功后调用 `setCopied(false)`。应由控制 promise 次序的真实 React 测试确认。
4. **versionLoaded 布尔位不是共享加载 promise**：初次磁盘 read await 期间并发调用会看到 `versionLoaded=true` 而继续刷新；若网络结果先写入，再由初始磁盘 read 覆盖，可能重复 fetch 或短暂回退。需延迟读盘/网络的确定性 host 测试后定级。
5. **ID-less v3 migration createdAt 单候选碰撞与 canonical 副本降量**：需要定义历史键冲突、duplicate logs 是否可不同内容的输入假设；保留为待验证的身份/口径风险，不用 max() 暴力掩盖。
6. **触摸 pointerdown/move/up/click 与 pointercancel 的浏览器序列**：可能存在未提交水平拖动却由 click 打开的条件路径；需要实机/受控浏览器事件验证，作为显式输入，不假设所有引擎一致。

## 模型组与主要性质

| 组 | 覆盖状态机 | 重点性质 |
|---|---|---|
| 宿主快照与扫描 | startup readiness、恢复/迁移、单飞扫描、软超时、SWR、无快照失败/重试、state/snapshot持久化与重启 | 路由先启动就绪；迁移超时不覆盖磁盘；超时不发布半快照；失败不导致每次轮询重扫；已捕获完整快照同代；源删除不能抹掉已持久保存的贡献 |
| 版本缓存 | 初次读盘、共享加载、TTL、并发网络刷新、API/Atom fallback、写失败 | 所有 consumer 等同一次初始化；旧读盘不能覆盖已完成的新网络值；单飞与可重试 |
| 卡册持久化 | cardsReady、串行升级队列、资格检查、落盘/内存发布、revision、重启 | 一次升一级、不跳级/降级；失败不改变内存；成功必已提交；并发同目标不会重复升级 |
| 客户端数据 | summary请求序号/强制加载、poll/abort、卡册revision、409 recovery、scope/generation/分页缓存、下钻/返回/筛选 | 旧响应不能覆盖新响应；取消后不写；只显示当前scope/generation；只追加同代同列表，不重复；强制loading所有权正确 |
| 卡册交互与升级动画 | 保存/flight并行、lift/charge/spin/reveal/home、失败、skip、replay、unmount | 锁不能永久占用；完成最多一次；replay不发升级；卸载后不生成动画/更新状态；活性明确依赖完成事件/可取消环境 |
| 卡面生命周期 | active/open/closing、returnGeneration、turn/move完成、scroll/resize、pointer/keyboard/cancel、隐藏/reduce/dispose、投影/画源模式 | 最多一张active；旧完成不结束新收回；dispose后不写DOM；projection/raster模式合法；触摸移动/取消不误触取出 |
| 辅助异步流程 | worker池、材质mask/Blob/密度/裁切rAF、复制反馈、测量与版本consumer、发布脚本 | pending调用能终结、销毁可释放；只允许最新复制反馈；资源不被旧generation释放；工具发布不出现假成功 |

辅助项是否与主组共享模型由接口决定；每项必须在清单中标为“模型覆盖 / 实测覆盖 / 明确未形式化”，不能悄悄遗漏。

## 已校正的前序误报

旧 `StartupScan.tla` 把预期的 migration timeout 内存 v3 状态当作违规，并允许从不存在的调用入口在 startupReady 前启动扫描；这不符合实际代码。其无界 `publishedGen + 1` 产生无限状态，跑了约 30 分钟并未完成验证。该旧模型会被真实实现的有限模型替换；此前输出不当作漏洞或修复证明。

## 候选缺陷与修复准则

目前只读候选：无已发布快照时失败状态被自动重扫遮蔽；state落盘失败但snapshot成功后重启可能恢复有效但过时的账本；初次版本加载布尔标志导致读盘/网络回包竞争；更新条复制的旧失败覆盖新成功；移动触摸后合成click可能误开。是否成立以真实回归测试为准。

迁移 createdAt 碰撞、旧 canonical 副本回退、文件同revision内容变化属身份/日志修订策略问题：先把产品已声明的保留/去重口径写清，不能为了形式化变绿盲目将所有计数按max合并（会重复计或掩盖合法修正）。无法客观判定时报告为假设风险，不擅改数据口径。

只做最小修复，不为本任务整体改写为新框架或移除已批准的3D交互。保留其他已存在改动；不stash、不提交、不推送、不发版、不改宿主profile、不重启DSH。工具下载保留在工作区scratch且不入库；模型检查临时状态放scratch，不污染开源模型目录。

## 验收

- 清单中每个现役状态机均有来源、转移和覆盖状态；没有“全部已数学证明”的夸张结论。
- TLC固定模型全部完成，零违反；确认的before版本按预期产生对应反例；保存可复现运行命令和统计。
- 每个真实bug都有RED→GREEN回归；运行 `npm test`、相关前后端测试及完整 `tests/acceptance.sh`，任何已存在或新增失败都要具名报告。
- 最终独立复核源代码与模型的对应，避免用模型证明与生产不同的程序。
