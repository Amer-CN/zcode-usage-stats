---
version: 1
slug: "build-body-js"
primary_target: "build/body.js"
related_targets: ["build/panel.css"]
---

# 使用统计与模型卡册

Mode: Operate（两个视图）。面向 DSH 使用者，本机会话统计和长期模型收藏。不得把任何模型的品牌作为插件设计方向；不改数据口径、宿主协议或定版卡面。

## Direction contract

THESIS: 用量工作台与收藏档案。一个稳定的模型中立外壳连接数据分析和卡册积累，拒绝同尺寸指标卡堆叠、任一模型独占产品品牌。

OWN-WORLD: 继承 DSH 原生蓝灰主题（宿主 layer 底色、标签灰阶、border-l2 边线、信息蓝），系统字体、细分隔线、单层分析模块、统一分段控件和等宽陈列位。卡面保留其独立的艺术风格。

STORY: 用户先看到全部历史，再用日期比较模型并追溯项目/会话；切到卡册看到每个家族的当前等级与下一步双条件，亲手逐级升级。

FIRST VIEWPORT: 左侧产品标题，右上角统计/卡册分段页签，页头不放徽标。统计先给历史总览（大读数 + 四项记录），下面是日期分段和窗口读数，然后趋势与模型用量各占整行上下堆叠，底部是从宿主快照 API 查询的用量分布与会话排行。卡册以卡面为主：一行轻计数条后直接是等权三列陈列，窄屏两列/一列；成长进度折叠，规则与许可收在底部。升级按钮手动逐级；升级动画另行设计。减少动态关闭非必要运动。

FORM: 工作记录与收藏目录，第 4 个自有方向；seed:6e297f4c51943271。实际执行遵守用户明确的模型中立约束，未采用任何外部模型品牌世界。

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

验收：不读取真实日志的 React 18 StrictMode 隔离浏览器，320/390/768/1280、明暗、键盘、数据表、下钻、升级失败/成功、放大/Escape、空态与卸载。已有卡面素材与许可不变；新工作不生成或替换任何出货位图。
