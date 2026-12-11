# TLA Stability Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use executing-plans for native execution. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将用户批准的 A 范围修复增量适配到当前 main，不改变统计身份口径或持久化 schema。

**Architecture:** 在隔离分支 `integrate-tla-findings` 基于 `5966826` 工作。每组先运行真实回归观察 RED，再做最小源修改；客户端仅重建一次。宿主测试调用注册的 handler，临时文件和明确故障门闩控制异步边界，不启动服务器。

**Tech Stack:** Node 24 ESM/CJS、node:assert、VM hooks、临时文件系统、现有 assemble/acceptance。

**Spec:** `docs/superpowers/specs/2026-12-11-tla-stability-fixes-design.md`（用户已批准）

## Global Constraints

- 不改历史统计口径、磁盘 schema 或卡面逻辑，也不合并到 main。
- 不读取真实日志或改真实数据，不重启 DSH，不安装依赖，不发布。
- 保留主线 atomicWrite、焦点、DPR、素材来源和同步门禁。
- 不使用旧审计报告替代当前代码上的回归结果。

## Review Focus

- clipboard 较早成功/失败晚到、卸载和 fallback 路径：Task 1。
- 版本磁盘 load 无文件/坏文件及网络失败，所有并发消费者必须完成：Task 2。
- 无关目录失败时健康 canonical 追加后恢复，不得记入新 rev 却丢追加：Task 3。
- 首次 v3 迁移时枚举失败不得消耗迁移输入，ENOENT 不应当作权限失败：Task 3。
- 冷启动扫描失败、时钟跨越 60 秒、force 与既有 inflight 并发：Task 3。

### Task 1: 更新栏复制反馈所有权

**Files:** Create `tests/update-bar-copy.cjs`; Modify `build/body.js` 的 UpdateBar；最终生成 `lib/client.js`。

**Interfaces:** VM 执行实际 UpdateBar，注入 deferred clipboard、最小 hook 和 element，直接调用返回树中的按钮事件。

- [x] 写测试：A pending/B success/A failure 保留 B；相反顺序也由最新请求决定；卸载后 resolve/reject 不调用 setter；无 clipboard 的 fallback 仍执行复制。
- [x] 运行 `node tests/update-bar-copy.cjs`，确认当前 main 因反馈被过期请求覆盖/卸载 setter 调用而 RED。
- [x] 加入递增 sequence 和 mounted cleanup，保持现有复制接口和按钮文案。
- [x] 重跑全部复制回归并确认 GREEN。

### Task 2: 版本磁盘初始化单飞

**Files:** Create `tests/version-cache-race.cjs`; Modify `lib/index.mjs` 的 loadVersionState。

**Interfaces:** 直接调用 `/api/usage-stats/version` handler，deferred 磁盘加载和 fetch/write gates，所有 HOME/cache/session-root 指向临时目录。

- [x] 写测试：释放 load 前不得联网；并发响应和后续缓存均为 `9.9.9`，load=1、fetch=1；失败/损坏缓存不会使请求悬挂。
- [x] 运行 `node tests/version-cache-race.cjs`，确认当前 main 在磁盘结果和并发请求交错处 RED。
- [x] 用共享 Promise 包裹一次磁盘初始化；保留 versionInflight、TTL、响应和 atomicWrite 行为。
- [x] 重跑版本回归和 `node tests/host-scan.cjs`，确认 GREEN。

### Task 3: 目录失败保留完整结果与冷启动冷却

**Files:** Create `tests/scan-stability.cjs`; Modify `lib/index.mjs` 的 listSessionFiles、scanSessions、ensureScan 和 summary handler。

**Interfaces:** 枚举返回 `{ files, failures }`，失败项包含路径/错误码/说明；summary 沿用 `partial/warnings/scan`，`scan.directoryFailures` 为显式计数。不增加 pending payload 字段，不改磁盘 schema。

- [x] 写目录测试：隐藏 v4 canonical 后可见低版本不能降低既有总量；partial/warning 可观察；disk state/snapshot 和源 revision 不变；恢复后总量正确且重复扫描幂等。
- [x] 写追加测试：无关目录拒绝时健康源 10→20，失败轮不推进源 rev；恢复且文件不再变化时最终必须为 20。
- [x] 写初始迁移与 ENOENT 测试，分别证明失败保留 schema-3 输入、目录不存在仍可完成扫描。
- [x] 写冷却测试：确定失败后普通轮询不新增 readdir；force 新增一次；受控 Date.now 超过 60 秒再自动新增一次；并发请求共享 inflight。
- [x] 运行 `node tests/scan-stability.cjs`，分别观察目录和冷却用例在未修源码上真实 RED。
- [x] 非 ENOENT 枚举失败时，在读取/合并/更新源 revision 前返回旧 state；ensureScan 记录 partial/warnings 而不持久化或发布，保留 pendingV3。
- [x] 使用最近扫描完成时间控制无 published 时普通重试，保持现有 pending/error payload 与 force 行为。
- [x] 重跑目录/冷却回归及现有 host-scan/atomic-write/model-mapping-host。

### Task 4: 接入门禁与最终复审

**Files:** Modify `tests/acceptance.sh`; Generate `lib/client.js`; 更新本计划及验证结果。

- [x] 将三个新回归接入 acceptance 对应分组，失败传播；不让它们 assemble 修复产物。
- [x] 用 `node build/assemble.cjs` 生成客户端并更新 `lib/client.js`；只接受与真源对应的生成差异。
- [x] 运行 `node build/cards/check.cjs`、`node tests/cards-client-sync.cjs`、三个新回归、`npm test` 和 `SKIP_BROWSER=1 bash tests/acceptance.sh`。
- [x] 检查 diff，真实统计口径、持久化 schema、卡面 reference 不得改动；根部署工作区与基线比较内容不变。
- [x] 独立审阅完整差异，修复确认的阻塞项并补充回归；记录当前测试边界和仍待审 TLA 项。无 Critical/Important；1 项 Minor 按流程记录待办，见 `docs/tla-stability-verification.md`。
- [x] 向用户汇报隔离分支结果；本设计不授权合并、部署或发版。
