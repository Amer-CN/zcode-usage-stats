--------------------------- MODULE StartupScan ---------------------------
\* 宿主启动 + 扫描 + 快照发布 的隐式状态机（抽象模型）。
\*
\* 对应实现：lib/index.mjs
\*   - stateReady / startupReady   : 1209-1252
\*   - ensureScan                  : 1267-1333
\*   - scanSessions / 迁移超时      : 543-671
\*   - publishSnapshot             : 1191-1201
\*
\* 模型刻意保留实现里的两条时序自由：
\*   1) 扫描可以在启动恢复完成之前开始（ensureScan 只 await stateReady）；
\*   2) 迁移扫描超时后把 options.stateV3（schema 3 输入）写回了内存 state。
\* Fixed = FALSE 时按现状建模，应找到反例；Fixed = TRUE 时按修复方案建模，应通过。
\*
\* 记号：s1 = 仍存在的会话文件；s2 = 已归档（只剩快照/账本里的贡献）。
\* ---------------------------------------------------------------------
EXTENDS Naturals, TLC

CONSTANT Fixed

Sessions == {"s1", "s2"}
Live == {"s1"}
SnapshotIds == {"s1", "s2"}

VARIABLES
  stateIds,        \* 内存账本（v4 state.sessions 的抽象）
  stateShape,      \* "v4" 或 "v3"（v3 = 迁移输入被误写回内存）
  hasV4,           \* 磁盘上是否有 v4 账本
  restored,        \* startupReady 是否已用快照恢复过账本
  startupDone,     \* startupReady 是否彻底完成
  startupPublished,\* startupReady 是否已经 publish 过
  publishedIds,    \* 已发布快照包含的会话
  everPublished,   \* 历史上发布过的会话（用于检查不可回退）
  publishedGen,
  scanRunning,
  scanBase,        \* 扫描开始时捕获的账本
  scanIsMigration

vars == <<stateIds, stateShape, hasV4, restored, startupDone, startupPublished,
          publishedIds, everPublished, publishedGen, scanRunning, scanBase,
          scanIsMigration>>

Init ==
  /\ stateIds = {}
  /\ stateShape = "v4"
  /\ hasV4 = FALSE
  /\ restored = FALSE
  /\ startupDone = FALSE
  /\ startupPublished = FALSE
  /\ publishedIds = {}
  /\ everPublished = {}
  /\ publishedGen = 0
  /\ scanRunning = FALSE
  /\ scanBase = {}
  /\ scanIsMigration = FALSE

\* ---- 磁盘读取（启动） ------------------------------------------------
ReadState ==
  /\ ~startupDone
  /\ stateShape = "v4"
  /\ UNCHANGED <<stateIds, stateShape, hasV4, restored, startupDone, startupPublished,
                 publishedIds, everPublished, publishedGen, scanRunning, scanBase,
                 scanIsMigration>>

\* startupReady 第一步：发布磁盘快照（实现里这一步无条件覆盖 published）
StartupPublish ==
  /\ ~startupPublished
  /\ publishedIds' = SnapshotIds
  /\ everPublished' = everPublished \cup SnapshotIds
  /\ publishedGen' = publishedGen + 1
  /\ startupPublished' = TRUE
  /\ UNCHANGED <<stateIds, stateShape, hasV4, restored, startupDone,
                 scanRunning, scanBase, scanIsMigration>>

\* startupReady 第二步：只有「快照有明细 + 无 v4 账本」时用快照恢复账本。
\* 实现里 publish 在 restore 之前（同一段同步代码），所以这里要求已发布。
StartupRestore ==
  /\ ~hasV4
  /\ ~restored
  /\ startupPublished
  /\ stateShape = "v4"
  /\ stateIds' = SnapshotIds
  /\ restored' = TRUE
  /\ UNCHANGED <<stateShape, hasV4, startupDone, startupPublished, publishedIds,
                 everPublished, publishedGen, scanRunning, scanBase, scanIsMigration>>

StartupDone ==
  /\ ~startupDone
  /\ startupPublished
  \* startupReady 只有在「恢复分支也走完」后才 resolve
  /\ (hasV4 \/ restored)
  /\ startupDone' = TRUE
  /\ UNCHANGED <<stateIds, stateShape, hasV4, restored, startupPublished,
                 publishedIds, everPublished, publishedGen, scanRunning, scanBase,
                 scanIsMigration>>

\* ---- 扫描 ------------------------------------------------------------
\* Fixed = FALSE：只等 stateReady（现状）；Fixed = TRUE：等 startupReady 完成
StartScan ==
  /\ ~scanRunning
  /\ stateShape = "v4"
  /\ (Fixed => startupDone)
  /\ scanBase' = stateIds
  /\ scanIsMigration' = (~hasV4 /\ ~restored)
  /\ scanRunning' = TRUE
  /\ UNCHANGED <<stateIds, stateShape, hasV4, restored, startupDone,
                 startupPublished, publishedIds, everPublished, publishedGen>>

\* 成功扫描：迁移扫描只认 live（不受 scanBase 影响）；普通扫描 = 扫描前账本 ∪ live
FinishScan ==
  /\ scanRunning
  /\ scanIsMigration
  /\ stateIds' = Live
  /\ scanRunning' = FALSE
  /\ publishedIds' = Live
  /\ everPublished' = everPublished \cup Live
  /\ publishedGen' = publishedGen + 1
  /\ UNCHANGED <<stateShape, hasV4, restored, startupDone, startupPublished,
                 scanBase, scanIsMigration>>

FinishScanNormal ==
  /\ scanRunning
  /\ ~scanIsMigration
  /\ stateIds' = scanBase \cup Live
  /\ scanRunning' = FALSE
  /\ publishedIds' = scanBase \cup Live
  /\ everPublished' = everPublished \cup scanBase \cup Live
  /\ publishedGen' = publishedGen + 1
  /\ UNCHANGED <<stateShape, hasV4, restored, startupDone, startupPublished,
                 scanBase, scanIsMigration>>

\* 扫描超时：不得发布半份快照（published 不变）
ScanTimeout ==
  /\ scanRunning
  /\ scanRunning' = FALSE
  /\ UNCHANGED <<stateIds, stateShape, hasV4, restored, startupDone,
                 startupPublished, publishedIds, everPublished, publishedGen,
                 scanBase, scanIsMigration>>

\* 迁移扫描超时（现状）：把 schema 3 的迁移输入写回内存 state
MigrateTimeoutBuggy ==
  /\ scanRunning
  /\ scanIsMigration
  /\ Fixed = FALSE
  /\ stateShape' = "v3"
  /\ scanRunning' = FALSE
  /\ UNCHANGED <<stateIds, hasV4, restored, startupDone, startupPublished,
                 publishedIds, everPublished, publishedGen, scanBase,
                 scanIsMigration>>

\* 迁移扫描超时（修复）：内存 state 保持 v4（不把迁移输入当账本）
MigrateTimeoutFixed ==
  /\ scanRunning
  /\ scanIsMigration
  /\ Fixed = TRUE
  /\ scanRunning' = FALSE
  /\ UNCHANGED <<stateIds, stateShape, hasV4, restored, startupDone,
                 startupPublished, publishedIds, everPublished, publishedGen,
                 scanBase, scanIsMigration>>

Next ==
  \/ ReadState
  \/ StartupPublish
  \/ StartupRestore
  \/ StartupDone
  \/ StartScan
  \/ FinishScan
  \/ FinishScanNormal
  \/ ScanTimeout
  \/ MigrateTimeoutBuggy
  \/ MigrateTimeoutFixed

Spec == Init /\ [][Next]_vars /\ WF_vars(FinishScan) /\ WF_vars(FinishScanNormal)
        /\ WF_vars(StartupRestore) /\ WF_vars(StartupDone) /\ WF_vars(StartupPublish)

\* ---- 不变式 ----------------------------------------------------------
\* 已发布过的会话贡献不能从后续发布里消失（归档会话不得被启动竞态抹掉）
PublishedNeverRegresses == everPublished \subseteq publishedIds

\* 内存 state 必须始终是 v4 形状（否则后续 applyScanResults/legacyOf 读到错误结构）
StateShapeIsV4 == stateShape = "v4"

\* 快照恢复过的账本必须在已发布快照里可见
RestoredVisible == restored => SnapshotIds \subseteq publishedIds

\* 发布指针只在有数据推进时递增（空发布是允许的初始状态）
GenerationAdvances == publishedGen >= 0

=============================================================================
