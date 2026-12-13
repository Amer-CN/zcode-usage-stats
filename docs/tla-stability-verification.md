# TLA 审计 A 范围稳定性修复验收

日期：2026-12-11。基线为已合并 PR #1 的 `5966826`；实现分支为 `integrate-tla-findings`。这是从旧 `review/tla-state-audit` 中按当前主线重新复现、局部实现的修复，不是旧提交整包合并。

## 范围与证据

| 范围 | 修复前观察到的真实失败 | 修复后验证 |
|---|---|---|
| 更新栏复制反馈 | 较早失败覆盖较新成功；较早成功覆盖较新失败；卸载后 resolve/reject 仍调用 setter | `node tests/update-bar-copy.cjs` 6/6；额外保留无 clipboard fallback 和 effect setup/cleanup 重放 |
| 版本缓存初始化 | 并发请求在旧磁盘 load 未完成前提前 fetch | `node tests/version-cache-race.cjs`：一次磁盘 load、一次联网 refresh；并发和后续缓存返回 9.9.9；坏/缺失缓存与网络失败均能结束 |
| 目录发现不完整 | 隐藏 v4 canonical 后可见旧副本将总量 23 改成 5；无关目录失败仍发布健康追加；失败迁移覆盖 schema-3 输入 | `node tests/scan-stability.cjs`：最后完整快照及 ledger/source revisions 不变；恢复后正确对账，重复刷新幂等 |
| 无快照扫描失败冷却 | 超时/写快照失败后，三次普通轮询把实际扫描数从 1 推至 4；目录失败还会发布空快照 | 同一扫描回归：普通请求 60 秒内不重扫，force 绕过冷却，与 inflight 共享，受控时钟过期后自动重试；目录 ENOENT 正常处理 |

扫描回归合计 7/7 个独立 Node 子进程用例。目录枚举失败时整轮保守放弃，不提交已解析文件的新 revision；这刻意避免旧审计补丁中“保留旧贡献但标新 revision”造成的恢复后漏计。历史迁移规则、state/snapshot schema、既有单文件读取失败行为、原子写入保护没有变更。

## 当时执行结果（2026-12-11）

在本机 Node v24.21.0、Git Bash、隔离工作树执行：

- `SKIP_BROWSER=1 bash tests/acceptance.sh`：46 PASS / 0 FAIL，退出码 0；新增三个回归已接入门禁。
- `npm test`（host-scan）：PASS。
- `node tests/atomic-write.cjs`、`node tests/model-mapping-host.cjs`、`node tests/cards-host.cjs`：PASS。
- `node build/cards/check.cjs`、`node tests/cards-client-sync.cjs`：PASS，均为只读检查。
- `node build/assemble.cjs` 后生成客户端与 `lib/client.js` 同步；仅接受 UpdateBar 对应的生成变动。构建导致的 SVG 行尾差异已在证明无内容差异后恢复。
- 三个新增回归不调用 assemble，不在测试前修复产物。扫描与版本测试只操作自己创建的临时 home/cache/sessions，不请求真实更新服务或启动 HTTP server。

## 独立复审

独立审阅完整范围 `5966826..d04a16b`，未报告 Critical 或 Important 项；审阅者复跑了三个新增回归与 host-scan、atomic-write、cards-host、model-mapping-host，均通过。没有新增阻塞修复。

当时保留 1 项 Minor：`UpdateBar` 的 mounted ref 初值为 false，若复制事件及其 Promise 完成早于首次被动 effect，复制本身可以完成，但反馈可能不更新。当时 VM 测试在点击前运行 effect，未覆盖该极短时序；按 A 范围约定未增加修复。2026-12-13 后续专项已补齐提交期回归及最小修复，见[专项验证](stability-completion-verification.md)。

当时复审未对下列三组作结论，以下记录 A 范围的历史边界；后续实现、复审和运行状态统一见[专项验证](stability-completion-verification.md)：

- 快照/账本恢复协议未在 A 范围修改，避免引入未审查的持久化迁移。
- ID-less 历史身份未在 A 范围修改，当时尚未决定歧义记录的保留或折叠。
- 卡面 dispose/ownership 等未在 A 范围修改，材质、触摸和动画交由后续专项处理。

## 未验证与后续待审

- 本轮没有运行真实 React/Chromium/DSH UI，也没有运行 TLC；VM/hooks 和合成 handler 回归不是原生浏览器验收或形式化证明。
- 快照/账本提交恢复协议、ID-less 历史按创建时间折叠的口径、卡面材质 dispose/共享 owner/触摸/投影与动画均不在 A 范围。旧审计材料仍保留，不将其已通过的记录套用到当前实现。
- 上述是当时隔离实现与验收的边界；之后用户授权经 PR #2 合并部署，并非当前仍停在 `main=5966826`。PR #3/#4 又修复路由释放和认证兼容，2026-12-13 用户正常重启后确认统计页不再报错；这不补足当时未做的 TLC/完整交互验收。后续证据分别见[路由生命周期](route-lifecycle-verification.md)及[认证兼容](auth-compat-verification.md)。
