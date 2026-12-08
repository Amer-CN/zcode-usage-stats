# 升级扫光专项验收 · 2026-12-06

> 用户后续已明确验证原扫光修复，同时反馈动画中央的等级字母偏左。下文 112 条检查与第三轮 40/40 是扫光修复的历史验收快照；等级落印居中、历史卡面白板的后续改动与验证单独记录在文末，不把旧报告哈希当作更新后的客户端哈希。

## 范围与结论

本轮修复真实插件客户端的 `UpgradeFlight`，不是卡面悬停材质，也不重做人物、构图、层间景深或统计页面。真源为 `build/body.js`、`build/panel.css`；`lib/client.js` 仅由 assemble 产物复制生成。

独立专项 `tests/upgrade-sweep-browser.cjs` 第 6 轮先通过 109 条记录式检查；随后加入真实指针移动场景，复现并修复飞行卡自行倾斜后，`pointer-after-fix` 再次 **PASS，退出码 0**，112 条记录式检查无失败。六个冻结场景、两次完整自然 UR 播放、页面异常与未处理的动画 Promise rejection 检查均通过。第三轮完整 `acceptance` 已 **40 通过、0 失败，退出码 0**，所有浏览器项均启用；其中扫光专项仍为 112 条检查全部通过。该历史验收收尾时，报告记录的源码及生成客户端哈希与当时文件一致，`lib/client.js` 与生成客户端逐字节相同。前两轮全量失败记录保留在下文，不以独立专项结果替代全量结果。

## 修复内容

- **卡面下半部横向截断**：不再用起飞前陈列位的上下留白推测扫光高度。揭晓时测量目标卡 `.frame-plane` 的实际投影矩形，待制作卡使用 `.ust-card-back`，换算为飞行面内的局部位置与大小。
- **框边亮线**：独立扫光层使用与纸张投影一致的圆角和 `clip-path`。裁切不加到卡面共同 3D 祖先上，不改变原有人物越框设计。
- **鼠标移动时扫光框失配**：原有卡面控制器会覆盖祖先的 `pointer-events: none`，使飞行卡仍能倾斜。仅在飞行面的后代上强制禁止指针命中，避免纸张旋转到固定扫光框外；不修改正常卡册卡面的倾斜交互。
- **开始前露光与结束残光**：CSS 默认 opacity 为 0；动画活动时才显示，`fill: none` 结束后恢复隐藏。位移使用像素，计入 `skewX(-16deg)` 的横向延伸；UR 的光带宽度为卡框的 90%，不再误用光带自身百分比推算离框位置。
- **UR 第二遍未结束就回位**：每遍 760ms，UR 共 1520ms；等待扫光和 1100ms 落印的实际完成 Promise，不再使用独立的 1500ms 等待。
- **回位时落印闪现**：去掉回位阶段将落印 opacity 从 1 淡到 0 的重复动画。保存失败返回也不会凭空显示目标等级的扫光或落印。
- **减少动态**：历史重播按钮与调用入口都遵守 `prefers-reduced-motion`，不再与普通升级的行为相反。
- **卸载**：动画辅助函数拒绝在 effect 已清理后创建新的动画。

等级门槛、保存请求、宿主实现、卡面 reference、素材与许可证未修改。本轮没有同步或重做已收尾的 skill 包。

## 运行方法与证据

需要 Node 22+（本次 Node 24.22.1）、Chromium/Edge 和本地 React 18 UMD 文件：

```bash
node build/assemble.cjs
# 按项目流程将 build/client.new.js 复制至 lib/client.js；不要手工编辑生成客户端。
REACT_DIR="<React 18 UMD 目录>" \
UPGRADE_SWEEP_OUTPUT="<新的证据目录>" \
node tests/upgrade-sweep-browser.cjs

REACT_DIR="<React 18 UMD 目录>" \
CARD_REACT_DIR="<React 18 UMD 目录>" \
bash tests/acceptance.sh
```

`CARD_BROWSER` 可指定 Chromium/Edge 可执行文件。`REACT_DIR` 或 `CARD_REACT_DIR` 未设置时，acceptance 会跳过真实 React 前端项；设置 `SKIP_BROWSER` 还会跳过原有卡面浏览器项。**本轮全量验收同时设置两个 React 路径且未启用浏览器跳过。** 专项自身不 assemble，直接运行它之前必须先生成客户端。

本地证据位于工作区外层：

`archives/2026-12-06-upgrade-sweep-05hmezbe/`

- `before/`、`baseline.json`：修复前备份和哈希。
- `react-18.3.1/sources.json`：固定版本测试 UMD 来源与字节哈希；没有增加插件生产依赖。
- `repaired-sweep-6.log`、`repaired-sweep-6-exit.txt`、`repaired-sweep-6/upgrade-sweep-report.json`：独立专项通过记录与截图。
- `pointer-before-fix/`、`pointer-after-fix/` 及各自 log/exit：新增鼠标移动回归的失败与通过证据。三个桌面场景修复前的纸张/扫光框边界偏差分别约 13.261、10.647、9.863 CSS px；修复后均小于 1 CSS px。
- `deployment-sync.json`、`deployment-sync-pointer-fix.json`：两次同步前部署文件哈希、生成和复制后哈希，第二次还核对专项报告与当前源码/产物哈希；HEAD 保持 `bbb822d96084161231efe549b781325f69d4e928`。
- `final-acceptance.log`、`final-acceptance-exit.txt`、`final-acceptance-sweep/upgrade-sweep-report.json`：首次同步后完整验收为 **39 通过、1 失败，退出码 1**；扫光专项通过，原 `frontend-browser.cjs` 门禁失败。随后独立诊断曾停在 `card take-out`；另一轮 `manual upgrade to SSR` 超时捕获到页面 hidden。补活动页面设置后的 `frontend-active-verified` 独立运行通过，但不能据此宣称全量通过。
- `final-acceptance-2.log`、`final-acceptance-2-exit.txt`、`final-acceptance-2-frontend/timeout-state.json`：第二次全量仍为 **39 通过、1 失败，退出码 1**。页面 visible 且 focused，SSR 揭晓时扫光 running / pending / currentTime 0，落印只推进至约 733/1100ms；因此不能把全部停滞归因于 hidden。该轮扫光专项仍为 PASS、112 条检查无失败，报告源码哈希与部署产物一致。
- `frontend-frame-request-1.log`、`frontend-frame-request-1-exit.txt`：原前端测试等待期间增加定期截图请求后，独立运行 **PASS / 0**；不改自然 SSR 升级的时钟或完成状态。
- `final-acceptance-3.log`、`final-acceptance-3-exit.txt`、`final-acceptance-3-frontend/`、`final-acceptance-3-sweep/upgrade-sweep-report.json`：第三次完整验收 **40 通过、0 失败，退出码 0**，没有 SKIP；扫光专项 **PASS，112 条检查无失败**。DeepSeek、Claude 两次自然 UR 的回位记录均为 sweep finished、时间/终点 1520ms、扫光与落印 opacity 0。最终生成及部署客户端 SHA-256 均为 `9aac3952b721c94342bfbe41b7aec4aa7bb60f7befa0eae9ba9b7be146dde653`；报告的 body、CSS、客户端及专项脚本哈希均与实际文件一致。
- `final-verification.json`：最终门禁、源码/产物/测试/文档哈希、未改动范围及 Git 状态核验收据；不代表真实设备或用户视觉批准。

专项 JSON 绑定实际读取的 body、CSS、生成客户端及测试自身的 SHA-256，并记录浏览器版本。本次独立专项使用 Edge `158.0.4370.45`、React/ReactDOM `18.3.1` StrictMode。

## 浏览器工程覆盖

冻结场景矩阵（并非每个模型 × 每个等级 × 每个主题 × 每个宽度的全组合）：

| 家族 | 升级 | 宽度 | DPR | 主题 | 路径 |
| --- | --- | ---: | ---: | --- | --- |
| DeepSeek | SSR → UR | 1280 | 1 | 深 | 普通升级 |
| Claude | SR → SSR | 390 | 2 | 浅 | 普通升级 |
| DeepSeek | N → R | 320 | 1 | 浅 | 普通升级 |
| Claude | R → SR | 768 | 1 | 深 | 普通升级 |
| Claude | SSR → UR | 1280 | 2 | 浅 | 历史重播 |
| glm | SSR → UR | 390 | 1 | 深 | 待制作卡背 |

每个场景检查：

- 扫光创建前透明；普通升级一遍、UR 两遍。
- 每遍开头、接缝、末尾的光带完全移出卡框；活动中采样的裁切矩形与实际卡框四边偏差不超过 1 CSS px。三个桌面场景另通过 CDP 真实鼠标移动指向飞行卡的偏角位置，确认卡面不在扫光框下自行倾斜。
- 冻结中点，有/无扫光两张实际截图逐像素对照：RGB 任一通道差异大于 4 视为变化，边界容差 1 CSS px；框内变化像素大于 100，框外为 0。这里的“框外为 0”限于该阈值、容差及采样，不是数学意义上所有时刻、所有圆角像素均已证明。
- 暂停扫光超过旧等待时长（1550ms）后仍在揭晓阶段；扫光和落印完成后才开始回位，开始回位时二者 opacity 都为 0，落印仅播放一次。
- 冻结场景人为结束回位动画以释放测试，不把这些场景冒充完整自然播放。另有 DeepSeek、Claude 各一次 1280 / DPR 1 / 深色的 UR 全流程自然播放，不暂停或手工结束动画；回位时扫光状态为 finished、时间/终点均为 1520ms。
- 历史重播不增加 fixture revision；失败不改变源等级、不播放目标扫光或落印；减少动态时升级直接显示结果、历史重播禁用；Escape 能跳过已保存升级；React 根卸载后飞行卡和 runtime 释放、无 running/paused 遗留动画。

## 失败记录与测试工具纠正

早期运行结果没有覆盖或改写为成功：

- 旧实现基线退出 1，复现横向截断、提前露光、UR 尾端残留、暂停中仍提前回位和落印重亮；早期报告的所有 issue 数不能全部当作产品缺陷。
- 第 1–4 轮修复回归均退出 1，分别在占位卡或 Claude 重播的 spin/home 阶段超时。第 4 轮仍发现 Claude UR 重播上沿一行框外变化（436 个设备像素），随后补圆角 `clip-path`；未放宽像素阈值来隐藏它。
- 截图可能一张 RGB、另一张 RGBA；测试原先共用通道步长，产生大量伪差异，已改为分别读取。测量基准从包装容器改为实际 `.frame-plane`；冻结前等待 reveal 提交与两帧布局，不再暂停已经 finished 的旧动画。
- 第 5 轮六个冻结场景无 issue，但完整自然播放停在 lift，backdrop 动画时间为 0；仍是退出 1，不能当全套通过。
- 调查中曾看到 playState 为 finished 但两个独立 `.finished` 观察器都未回调，也看到新 home 动画长时间只推进约 392ms。这些证据不足以确定 Chromium 内部根因。曾尝试应用侧 rAF 状态轮询，但它不能解决无帧推进，**最终已移除**，不在生产代码保留测试环境兼容补丁。
- 隔离 headless 测试改为禁用 renderer/occluded-window 后台降速，每次导航后重新启用 focus emulation 并 `Page.bringToFront`。第 6 轮恢复原生动画完成机制后专项通过；但第二次完整 acceptance 证明这些设置不足以消除原前端长流程的停滞。
- 原前端测试的 `until` 另外每 10 轮请求一次低质量截图，让 headless 等待期间继续走截图渲染路径；`frontend-frame-request-1.log` 与对应 exit 文件记录独立 PASS / 0。该改动只在测试驱动内，不设置 `currentTime`、不调用 `finish()`、不修改生产 `.finished` 等待或放宽业务断言。SSR 自然升级与卡片取出仍须自己完成。这是本机 headless 测试的渲染调度措施，不是已确认 Chromium 内部根因，也不代表真实 DSH 窗口已验证。

## 验收边界

- **静态/业务检查**：由 acceptance 中既有语法、数据口径、快照、等级门槛、宿主合成 fixture、对比度等门禁覆盖，与扫光截图分别记录。
- **真实客户端的浏览器工程检查**：完整生成客户端 + 真实 React + 独立 Edge profile + 合成响应；不是仅测一个脱离插件的卡面 demo，也没有调用真实宿主升级接口或读取真实会话日志。
- **人工视觉与设备验收**：2026-12-06 用户明确反馈“扫光修复了，这个我验证了”，并附图指出中央等级字母偏左。该反馈确认此前的扫光修复，不代表后续等级落印居中已由用户验收，也不覆盖真实手机或不同 GPU。已查看工程截图不等于新的用户视觉批准。
- 本专项没有测量全部倾斜/飞行动画帧的清晰度，不能据此宣称“所有运动模糊”已修复。两帧等待不是资源 decode/readiness 屏障，冷资源情况另需验证。
- 未修改 `~/.dsh/**`，未重启 DSH，未提交、合并、推送、打 tag 或发版。前端生成文件已复制到仓库部署入口；刷新页面可加载，但本轮没有替用户刷新实际 DSH 窗口。

## 后续：升级中央等级落印居中 · 2026-12-06

用户已验证扫光修复，但提供的 SR 截图显示中央等级字母偏左。本次只校正落印定位，不改扫光路径、裁切、播放时长、Promise 完成机制、卡面素材或卡片右上角的固定等级徽标。

- **原因与修复**：卡面在 `zoom` 子树中放大，落印却是未放大舞台中的兄弟节点；原 `left: 50% / top: 50%` 对齐的是旧舞台，不是实际卡框。沿用揭晓时读取的纸张投影中心，换算回舞台局部坐标定位落印；100px 行盒的纵向负边距由 45px 校正为一半高度 50px。落印仍绕自身中心缩放与旋转。
- **回归**：原六场景中，每场景额外检查落印在 0、220、440、600、792、1099.9ms 的包围盒中心与实际卡框中心，横纵误差均须不超过 1 CSS px；另保存停留阶段的落印截图。冻结取证与自然 UR 播放继续分离。
- **修复前**：同一已验证的旧客户端运行扩展测试，148 条中 36 条新增居中检查失败；原扫光检查仍通过。三个桌面场景水平偏左约 41.789、37.586、30.062px，分别覆盖普通 UR、SR 与 UR 历史重播。
- **独立修复回归**：148 条全部通过，退出码 0；36 个定位采样的最大横向误差约 0.204px、纵向误差约 0.243px。已查看工程前后截图，不视为用户对本次居中修改的视觉验收。
- **完整验收**：`acceptance.log` / `acceptance-exit.txt` 记录 **40 通过、0 失败，退出码 0**，没有跳过浏览器项；其中 `acceptance-sweep/upgrade-sweep-report.json` 为 **148 条全部通过**，定位误差与独立结果一致。DeepSeek 与 Claude 的自然 UR 双遍及干净回位继续通过。报告源码哈希与实际文件一致，生成/部署客户端逐字节相同，SHA-256 为 `2b5666b9627af46ed10cdf42fea562132d003c82ed461bf53e298acad80cbb21`。
- **证据**：`archives/2026-12-06-upgrade-stamp-center-nyrDki/` 的 `baseline.json`、`before/`、`before-fix/`、`after-fix/`、各自日志/退出码及 `deployment-sync.json`；旧文件和失败证据均保留。生成客户端通过专项后才按字节复制到部署入口。

## 后续：历史卡面查看器白板 · 2026-12-06

用户反馈 DeepSeek 历史 SSR 卡面弹窗一片白，只剩底部阴影；背后的网格卡正常。隔离浏览器已复现同一现象。本次仅修复查看器的显示与只读交互，不改卡面素材、等级数据、升级保存、扫光或落印的几何与时序。

- **原因与最小修复**：`.card-controller` 不只是输入控制层，它包裹 `.scene`、`.frame-plane`、人物和文字。查看器专属规则 `.ust-tierview-stage .card-controller { display: none; }` 隐藏了整张卡；外层比例占位和阴影仍然存在，因而看起来是白板。删除这条隐藏规则，并在查看器展示区设置 `inert`，保留绘制但禁止嵌套取出、指针交互及卡内聚焦。等级、关闭和重播按钮位于该展示区外，仍可操作；重播时原有 `is-flying` 让位规则保留。
- **旧门禁漏检与新增检查**：DOM 已挂载、`reflect="ready"` 并不能证明卡面可见。专项新增实际 `.frame-plane` 的 `checkVisibility`（包含 opacity 与 CSS visibility）和真实矩形检查，要求宽度大于 100px、高度大于 140px，且没有残留 `is-flying`。另检查键盘切级、Escape 关闭、不保存等级、真实 CDP 点击不触发嵌套取出、卡内不能聚焦，以及重播完成后查看器卡面恢复。
- **查看器矩阵**：DeepSeek / 390px / DPR 1 / 浅色与 Claude / 390px / DPR 2 / 浅色分别检查 N–SSR；DeepSeek / 1280px / DPR 1 / 深色与 Claude / 1280px / DPR 2 / 深色分别检查 N–UR。共四个场景、18 个等级显示状态，不是所有尺寸、DPR 与主题的全组合。
- **修复前**：扩展测试为 **175 条、23 条失败，退出码 1**；失败均为 18 个等级显示、四个键盘切级显示和一个重播后恢复检查，其余检查通过。就绪卡面实测 `controllerDisplay="none"`、纸张矩形为零。失败报告、截图和与报告哈希一致的 `before-fix-test.cjs` 均保留。之后额外加入四个只读交互断言，总检查数成为 179，没有删除原失败断言或放宽可见性阈值。
- **修复后**：独立专项 **179/179 通过，退出码 0**。本轮完整 `acceptance.log` / `acceptance-exit.txt` 确认 **40 通过、0 失败，退出码 0**，没有跳过浏览器项；其中 `acceptance-sweep/upgrade-sweep-report.json` 同样 **179/179 通过**。18 个等级状态均可见、尺寸非零且展示区只读；既有 36 个落印中心采样、两家族完整自然 UR 双遍及干净回位继续通过。
- **产物与范围**：生成客户端通过独立专项后，核对 HEAD、旧部署哈希与报告源码哈希，再按字节复制到部署入口；完整验收后再次核对，`build/client.new.js` 与 `lib/client.js` 逐字节相同，SHA-256 均为 `5a5c9340f55fec3c999792d7377fba78a96c1695bea3f2149c7f09ab397c27b5`。上文 `9aac…` 与 `2b5666…` 仅对应各自历史快照，不是本次产物。卡面 reference/runtime、素材、许可证、宿主与等级门槛未改动。
- **证据**：`archives/2026-12-06-history-card-blank-D0ayjS/` 内的 `baseline.json`、`before/`、`before-fix/`、`before-fix-test.cjs`、`after-fix/`、各自日志/退出码、`deployment-sync.json`、`acceptance.log`、`acceptance-exit.txt`、`acceptance-frontend/`、`acceptance-sweep/` 与 `final-verification.json`。原失败记录和前两轮修复的历史收据不覆盖。
- **验收边界**：这是生成客户端、真实 React 与隔离 Edge profile 配合合成响应的浏览器工程验证，已查看修复前后工程截图，但不等于用户对本次白板修复的实窗视觉批准。历史重播恢复来自冻结取证后的回位检查，不冒充一次独立的自然历史重播验收；也不证明所有运动帧清晰。未读取真实日志、调用真实升级、修改 `~/.dsh/**` 或重启 DSH；没有提交、合并、推送、打 tag 或发版。实际 DSH 窗口未代为刷新，刷新页面即可加载前端修复。

## 后续：未制作正式卡面不得升级 · 2026-12-07

用户指出 Muse 明明显示「卡面待制作」，用量达标后却仍可点「升级至 R」。原实现把 `next.ready` 的用量达标直接当成可升级，没有独立检查正式卡面；本次补上产品门槛，不改 adaptive-v1 的 B/d/e 计算。

- **前端与宿主双重校验**：只有 `artwork === true` 且 `next.ready` 的家族才显示可操作的升级按钮、计入「可升级」数并启动升级。其他家族显示「卡面待制作 / 暂不可升级」，保留真实用量和成长进度。宿主 `POST /api/usage-stats/cards/upgrade` 对未制作家族返回 **409 / `artwork-not-ready`**，不写入等级或 revision；不能绕过 UI 伪造升级。
- **数据不回退**：未完成卡面的家族继续积累历史用量；卡面完成后可按这些历史用量逐级升级。已有已保存等级不清零、不回退，也不修改门槛算法。
- **测试分工**：宿主合成日志让 Muse 达到 R 的两个用量条件，仍要求接口拒绝；轻量假 React harness 检查待制作按钮禁用且不发请求。实际卡面成功升级、失败重试与旧 revision 汇总不回退等级由完整生成客户端 + 真实 React 测试覆盖，不让假 DOM 冒充真实卡面挂载。
- **扫光矩阵变更**：上文 GLM 待制作卡背的升级场景仅是当时的历史验收记录，已被本次策略取代；当前专项将该格替换为 **DeepSeek / SSR → UR / 390px / DPR 1 / 深色**，其他场景和既有几何、像素、落印、自然双遍及查看器断言保留。未制作卡面的正确路径是拒绝升级，不再测试它成功播放升级动画。
- **早期测试失败保留**：`archives/2026-12-07-artwork-upgrade-gate-v1/` 中前端浏览器测试曾因新增 Muse 选择器表达式引号错误失败；修正测试字符串后再跑，不把该测试驱动语法错误记成生产页面异常，也不覆盖原失败日志。

### Claude 小破图的独立排查边界

截图位置对应 `.folio-clawd` 的 **`claude-code-mascot.svg`**（36×24 的 Clawd 装饰图），不是人物立绘。真源、生成同源 URL、素材白名单和 SVG MIME 一致；SVG 不依赖外部图片、脚本或字体。本次给真实 React 卡册测试增加立绘与 Clawd 两张图的 `complete / naturalWidth` 检查。

- 曾对本机端口 **127.0.0.1:2386** 发起只读资产探测；当时 Clawd SVG、Claude PNG 与 mark SVG 返回 **200**、正确 MIME 和与仓库一致的 SHA-256。但后续查进程时该端口已不再监听，**响应所属进程/profile 未确认**，不能将其当作已确认的 DSH web profile，更不能据此证明截图来源正常。
- DSH 桌面宿主监听端口 **3444**（PID 23344，桌面 profile host）对无凭据 SVG 请求返回 **403**，随即停止探测；这是访问栅栏拒绝，不是文件不存在的证据，没有尝试绕过或放宽鉴权。
- 旧宿主未重载确实可能缺少新增 exact route，但 Claude 立绘和 Clawd 在同一次集成中加入白名单，不能仅凭立绘可见就断言「只差重启」。实际截图文档的 origin、失败请求及 CSP 尚未取得，**未确认实际 DSH 窗口的破图根因，也未宣称已修复**。没有为了隐藏错误删图、换素材或修改卡面 reference。

本轮证据目录：`archives/2026-12-07-artwork-upgrade-gate-v2-6N4kVF/`；`live-asset-probe.json` 保留本机素材响应状态与哈希。所有升级测试均使用合成 fixtures，没有操作真实收藏等级。
