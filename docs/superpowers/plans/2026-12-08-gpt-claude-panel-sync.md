# GPT 与 Claude 本机卡册同步

**目标：** 把已确认的 GPT 五级和刚矫正的 Claude 五级接入本机插件面板，不重新设计、提交、推送或发版。

**真源：** 设计工作树 `.claude/skills/model-collectible-cards/reference/` 的定稿素材；生产真源 `build/cards/reference/`，由 `build/cards/build.cjs` / `build/assemble.cjs` 合成。不得整包覆盖两套不同的运行态。

## 约束

- 保留所有既有未提交修改，不修改 DSH profile、不重启宿主。
- Claude 保留用户透明原图、大小姐、B 构图、仅 UR 羽化；追加 parity CSS/JS 与房间 mask。
- GPT 保留批准的 3072×5504 PNG、A 构图、quiet UR、深色小字及各级同级材质。
- 原图逐字节复制，不重新抠图、缩小、锐化；保留逐图来源与许可。
- GPT 当前仅本机使用；公开分发授权未闭合，本轮不生成发布包。
- 保留生产 DeepSeek/Claude 现有静止投影、飞行副本及同源 canvas；GPT 保留已审阅的持续 3D，精确裁切只作必要增量适配。
- 新家族与静态路由在宿主启动时加载；磁盘同步不等于已运行的 DSH 已更新。

## 实施

- [x] 记录 dirty 基线与相关文件 SHA；新增家族、原图、材质/资源 URL、挂载顺序契约，运行并观察失败。
- [x] 逐项同步 GPT/Claude 专属资源，补 GPT 材料与背景、UR quiet 属性；更新构建白名单/顺序及 `ARTWORK_FAMILIES`，不改等级门槛。
- [ ] 扩展宿主素材与 GPT 升级测试、生产浏览器五级混排测试；先定向检查再合成部署产物。
- [ ] 验证生产面板路径的两家族五级、高清投影、真实 React/卸载及完整 acceptance；宿主扫描按可用运行时核验。
- [ ] 独立审阅增量、核对原图/非目标文件与产物一致性，记录证据与需用户重启的边界。

## 检查重点

- GPT 多型号仍归同一家族；未制作家族继续禁止升级。
- Claude UR 的 rays 与新增 energy-motes/trail/crest 不重复挂载，N 保持哑光。
- GPT UR 大结绳保留、背景大字隐藏、无门框；低级全部在框后。
- 包装后的材质路径全部使用 `/api/usage-stats/card-assets/`，含 CSS SVG mask 和字体。
- DeepSeek 与 Claude 不继承 GPT 的反光、裁切或持续 3D 策略。

## 执行记录

- 2026-12-08：只读审计完成，基线位于本机会话 `panel-sync-2026-12-08/baseline-{hashes.json,status.txt}`。生产分支 `feat/claude-card-tiers-final` 已有未提交修改；无清理、提交或重启。
- 新契约已观察真实 RED（GPT 尚不在 artwork 家族），接入后 GREEN。保留生产反光组与所有非 GPT 静止投影；GPT 只排除静止切换，沿用同一原生分辨率 canvas。光栅语法纠正限定 Claude/GPT，不改变 DeepSeek 材质。
