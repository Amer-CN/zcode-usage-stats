# TLA 审计稳定性修复设计

## 意图

从待审 TLA 分支中挑出可在当前 `main` 独立复现、且不改变历史统计口径或持久化 schema 的稳定性修复；避免将旧分支整文件覆盖到已更新的正式代码。

## 已确认的复现范围

当前 `main` 为 `5966826`。复核发现：

- `UpdateBar` 并发复制时较早的失败结果能覆盖较新的成功反馈；组件卸载后异步 clipboard 结果仍调用状态 setter。
- 版本缓存设置 `versionLoaded = true` 后即等待磁盘读取；并发请求可能启动另一次 load/refresh，较晚完成的旧磁盘值可覆盖新网络值。
- 冷启动没有可服务快照且扫描失败后，普通轮询仍因 `!published` 反复启动扫描；`refresh=1` 应继续可立即重试。
- 会话目录 `readdir` 错误被静默当成空目录。扫描会将不完整发现当完整结果发布，可能报告成功或减少已知用量。

## 设计

1. **复制反馈请求归属**：`UpdateBar` 对每次复制分配递增序号；仅最新请求可更新成功/失败反馈。effect cleanup 标记组件已卸载并使已在途请求失效。保留现有 clipboard、fallback 和按钮文案。
2. **版本状态单飞初始化**：缓存文件加载使用共享 Promise；所有并发请求先等待相同 load，再进入现有 `versionInflight` 网络单飞。持久化仍走当前 `atomicWrite`，不改变缓存格式、TTL、响应结构或来源优先级。
3. **目录枚举失败显式化且保守**：枚举返回发现文件与失败记录。`ENOENT` 仍按目录消失处理；其他错误形成 warning 和 `directoryFailures`。只要目录发现不完整，本轮不提交部分扫描状态/快照，也不推进源 revision 或消费 v3 迁移输入；保留当前状态/已发布快照并标记 partial。恢复访问后的完整扫描再统一处理可见文件。保留现有单文件读取失败、超时和主线原子写语义，不搬运旧的全局冻结补丁。
4. **冷启动扫描冷却**：无已发布快照时，首次请求发起扫描；失败/超时后普通请求在 60 秒内不重复发起扫描，继续使用当前 pending 或错误响应。`refresh=1` 绕过冷却，inflight 仍共享；冷却后普通轮询自动重试。客户端和 API payload 不新增字段。

## 验收

- 通过 VM + deferred clipboard 真实执行 `UpdateBar`：A pending、B 成功、A 后失败时保留 B；卸载后完成不得调用 setter。
- 版本 handler 的磁盘 read 与写入用 deferred gates：并发请求共享一次磁盘 load 和一次 fetch，晚到旧缓存不得覆盖新值；后续请求仍返回缓存的新值。
- 合成会话目录中注入 EACCES：结果保留上次完整总量，响应明确 partial/warning，不因可见的低版本副本覆盖隐藏 canonical 记录或推进失败轮次的 revision；恢复后 complete scan 正确对账并可重复刷新。
- 冷启动注入确定失败/超时：普通连续轮询只有一次实际扫描；force 立即发起一次；受控时钟越过 60 秒后普通请求再发起一次。测试以 handler/文件操作计数断言，不靠真实一分钟 sleep。
- 运行聚焦 host/client 回归、`npm test`、只读素材/客户端同步和 `SKIP_BROWSER=1` acceptance。真实浏览器/React、TLC 未运行就如实标记，不能沿用旧分支验收结果。

## 不在本设计范围

- 快照/账本 generation、完整性 marker 和启动恢复协议（持久化迁移需单独设计及故障注入审查）。
- ID-less 历史按 `createdAt` 是否可折叠的统计口径决策。
- 卡片材质 dispose、跨实例 ownership、触摸手势和动画/投影/raster 变更。
- 合并、发布、宿主重启、修改 profile 或真实会话数据。
