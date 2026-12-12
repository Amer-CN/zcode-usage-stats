# 用量插件路由生命周期修复

日期：2026-12-12。基线：`main=2d9bbb1`；修复分支：`fix-route-lifecycle`。

## 根因与最小修复

已安装 DSH 0.3.0-rc.1 的运行时接口与源码均确认：`webServer.register(route)` 返回释放函数，重复 kind/path 会抛错。旧插件忽略返回值，所以 Cordis 卸载该插件时无法释放 API 与素材路由，之后重挂会报 `duplicate exact route`。

将六处注册边界统一改为 `registerRoute(route)`，内部使用 `ctx.effect(() => webServer.register(route))`。释放函数由插件 Fiber 持有，正常卸载及激活失败时都随之清理。没有改 handler、鉴权、统计口径、状态格式、原子写入、前端或卡面素材。现有测试的最小 Context fixture 增加即时 effect 执行能力；真正的卸载语义由新专项回归覆盖。

## 先失败、后通过

`tests/host-route-lifecycle.cjs` 直接加载真实插件入口，在临时 home/cache/sessions 下运行，不启动 HTTP server，也不触发用量扫描。

- 修复前：独立 effect harness 与已安装 Cordis Context 均有 2 项失败。正常卸载后路由表仍有 44 项（1 条外部路由 + 43 条遗留插件路由）；在 version 路由发生冲突的失败激活后仍有 39 项。
- 修复后：两种模式均 2/2 通过，覆盖三轮挂载/卸载、重复释放、全部公开 API/素材路径的鉴权不变，以及晚期注册冲突后的自动清理和再次激活。外部路由未被误删。
- 已安装 Cordis 模式通过 `CORDIS_TEST_ENTRY` 选择当前安装中的 Cordis 4.2.0，并用 DSH 自带 Electron 的 `ELECTRON_RUN_AS_NODE=1` 在独立进程运行。这不是向当前 Host 注入插件，也不访问真实 profile 数据。
- 默认 Node 模式不需要安装 Cordis；该回归已接入 `tests/acceptance.sh`，失败会传播。

## 验证

- `SKIP_BROWSER=1 bash tests/acceptance.sh`：47 PASS / 0 FAIL。
- `npm test` / host-scan：PASS。
- cards-host、model-mapping-host、version-cache-race、scan-stability：PASS。
- atomic-write、card-runtime-lifecycle、tier-viewer-focus：PASS。
- 基线与修复均验证素材只读检查；不改变前端生成物。构建造成的 SVG 行尾变化需先确认无内容差异再恢复。
- 独立只读复审范围 `2d9bbb1..5195d1a` 未发现 Critical、Important 或 Minor 代码问题，可以推送/合并。审阅者独立复跑了 Node effect harness 和已安装 Cordis 真实 Context 两种模式，均为 2/2 PASS；未复跑完整 acceptance，也未操作运行中的 DSH。

## 首次切换与验证边界

本次没有操作当前 Host 的热加载、启用开关或重启。当前实例仍来自未持有 disposer 的旧版本；不能靠向磁盘写入修复给那个已运行实例补回清理能力。部署后的第一次切换应正常退出并重开 DSH，之后新实例才具备正确的路由卸载行为。不要先触发旧实例热重载来“验证修复”。

回归证明插件路由在真实 Cordis Fiber 下正确释放；不等于已在用户正在使用的 Host 做过热重载演练。运行中的扫描/持久化任务取消属于其他生命周期边界，本次不改变其处理方式。真实 UI、统计页交互、其他 profile 进程和 TLC 未在本轮验收；未读取真实日志、修改收藏等级、安装依赖或发布版本。
