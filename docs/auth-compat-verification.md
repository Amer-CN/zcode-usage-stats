# DSH 0.3.0-rc.1 HTTP 503 认证兼容修复

日期：2026-12-12；基线 `main=9a5c2f1`。运行 DSH 0.3.0-rc.1 时，面板把 summary 接口的 `HTTP 503` 显示为加载失败。

## 根因

插件在所有 API 和素材 handler 中调用 `connection.requestRejection(req)`；当方法不存在时自设 503。升级指南 `docs/upgrade-guide/v0.2.2-rc.2/connection-page-peer/guide.zh.md` 明确移除了 `requestRejection`，改为 WebServer `auth` 准入和 handler 传入 Peer。当前 WebServer 的 `auth` 默认为 `required`；当前 Connection 在 `webserver/authorize` 校验 Host/Origin 和凭据，并返回 owner Peer。旧代码没有使用 route auth/Peer，故即使正确认证也因缺少旧方法拒绝。

## 修复

- 所有插件路由显式标记 `auth: "required"`。
- 包一层统一 request owner guard：新版若收到 WebServer 准入的 Peer，只接受未撤销的 `principal.kind === "owner"`，不做第二次认证，也不借用 `browserPeer`。这涵盖每个 API 与 36 个白名单素材路由。
- 对较早仍提供 `requestRejection`、但不提供 handler Peer 的宿主保留兼容路径；明确拒绝沿用原 401/403/503。无 Peer 且无旧栅栏仍返回 503，fail closed。
- 未改 Host/Origin 或凭据提供者逻辑、数据扫描/统计、写操作内容验证、快照/缓存 schema、卡面/前端、依赖或版本。

## RED/GREEN 与验证

- 新增 host-auth-compat：修复前 3/4 失败，包括合法模拟 owner 卡册 API 返回 503（预期到 handler 的 405）、没有 route `auth: required`、有已认证非 owner 时错误地再次调用旧 requestRejection；旧拒绝保留用例通过。修复后 4/4 通过。
- host-auth-integration 使用 DSH 自带 Electron ASAR-aware Node、安装版 WebServer/Connection、Cordis Context、临时 snapshot/cache/profile、自有随机临时凭据和本地 loopback HTTP server。修复前合法 owner summary 为 503；修复后 owner 对 stats/version/detail/asset 能到达预期 handler 状态；匿名为401、外部 Origin/Host 为403、认证非 owner为403、撤销 peer后401；route unload后404；写入仍先执行原 JSON content-type guard。
- `SKIP_BROWSER=1 bash tests/acceptance.sh`：48 PASS / 0 FAIL。
- `npm test` / host-scan、atomic-write、卡册 host、模型映射 host、版本缓存竞态、目录 partial/cooldown、路由生命周期通过。
- 独立复审对 `9a5c2f1..1867b69` 未发现 Critical/Important/Minor；复审独立复跑 auth-compat 4/4、安装版 HTTP 集成、host-scan、cards-host、model-mapping-host、atomic-write 和 route-lifecycle 2/2 均 PASS。复审指出：安装版集成凭据由自有合成 Provider 提供，未演练真实用户 Token 登录；revoked 测试在插件卸载后的 Connection 栅栏上验证，插件自身 Peer 撤销检查另由兼容回归覆盖。二者是测试边界，不构成已知缺陷。
- 全流程只读素材/client同步PASS。完整真实 UI 未在此隔离验收中运行。
- 不导入 profile 私有 Cookie/Token、不读真实会话/卡册 JSON、不触碰当前 Host、不重启/热加载。

## 切换边界

修复在当前已运行 DSH 上尚未加载；当前旧实例会继续返回旧行为。首次采用该修复需正常重启 DSH。后续若认证 Provider 缺失或自身失败，WebServer 仍会按安全策略返回 401/503；只有认证通过的 owner 能访问。修复未把 503 一概改为200，也不设匿名 fallback。
