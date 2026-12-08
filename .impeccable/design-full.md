---
name: zcode-usage-stats
description: 模型中立的用量工作台与收藏档案
colors:
  canvas: "#FFFFFF"
  surface: "#FFFFFF"
  ink: "#0F1115"
  muted: "#61666B"
  faint: "#61666B"
  rule: "#E3E5E8"
  well: "#F5F6F7"
  accent: "#4176E6"
  action-fill: "#3D6FD8"
  accent-soft: "#E4EDFD"
  dark-canvas: "#232324"
  dark-surface: "#2C2C2E"
  dark-ink: "#F9FAFB"
  dark-muted: "#CFD3D6"
  dark-faint: "#ADB2B8"
  dark-rule: "#46474A"
  dark-well: "#353638"
  dark-accent: "#7AAAFF"
  dark-accent-soft: "#34415B"
typography:
  headline:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
    fontSize: "23px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  figure:
    fontSize: "49px"
    fontWeight: 550
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontSize: "16px"
    fontWeight: 650
    lineHeight: 1.4
  body:
    fontSize: "13px"
    lineHeight: 1.5
  label:
    fontSize: "11.5px"
    fontWeight: 500
rounded:
  control: "7px"
  segment: "9px"
  input: "8px"
  chart: "14px"
  summary: "14px"
spacing:
  small: "8px"
  medium: "16px"
  section: "24px"
  gallery: "28px"
components:
  button-primary:
    backgroundColor: "{colors.action-fill}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "7px 13px"
    height: "36px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "7px 13px"
  summary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.summary}"
    padding: "22px 28px 26px"
---

# Design System: zcode-usage-stats

## Overview

**Creative North Star: "用量工作台与收藏档案"**

界面服务于所有模型家族，外壳直接继承 DeepSeek Harness 的原生蓝灰主题：宿主的层级底色、标签灰阶、边线与信息蓝。插件看起来是宿主的一部分，不另立品牌色。彩色只在数据与卡面身份中展开。明暗主题跟随 DSH（`body[data-ds-dark-theme]`），不从某个模型的卡面颜色推导页面主题。

统计是读数、比较、追溯；卡册是陈列、积累、升级。二者共享导航、排版、间距与操作反馈，卡面则保留独立的艺术风格。

**Key Characteristics:**

- 模型中立，所有家族等权陈列。
- 大数字与紧凑读数形成明确层级。
- 以背景层次和细分隔线组织信息。
- 动态只解释操作和卡面材质。

## Colors

颜色的运行时真源是 `build/panel.css` 顶部两套 `.ust-root` 变量，文档记录当前实现。

每个令牌优先读取宿主变量 `--dsw-alias-*`，回退值取自 `@deepseek-ai/dsh-client-ui-theme@0.2.2-rc.5` 的 `design-platform.css`，独立预览与测试使用同一组回退值：

| 令牌 | 宿主变量 | 浅色 / 深色回退 |
|---|---|---|
| `--bg` | `bg-layer-1` | #FFFFFF / #232324 |
| `--surface` `--card` | `bg-layer-2` | #FFFFFF / #2C2C2E |
| `--ink` | `label-primary` | #0F1115 / #F9FAFB |
| `--muted` | `label-secondary` | #61666B / #CFD3D6 |
| `--faint` | 浅色用 `label-secondary`，深色用 `label-tertiary` | #61666B / #ADB2B8 |
| `--rule` | `border-l2` | #E3E5E8 / #46474A |
| `--well` | `bg-module-platform` | #F5F6F7 / #353638 |
| `--accent` | `button-info-fill` | #4176E6 / #7AAAFF |
| `--accent-soft` | `state-business-tertiary` | #E4EDFD / #34415B |

浅色宿主的 tertiary 灰在小字号下不足 4.5:1，因此浅色 `--faint` 退回 secondary。宿主信息蓝 #4176E6 承载白字只有 4.23:1，所以实心按钮与选中分段文字使用加深一档的 `--action-fill: #3D6FD8`（深色直接用 `--accent`，配深色字 `--accent-ink`）。`--accent` 用于焦点、进度、占比条和同步状态。错误反馈有单独的 `--error-ink` / `--error-bg`，不把模型系列色当作状态色。

类目色以 `--c0` 至 `--c5` 表达模型数据（同一明度/彩度带的蓝、陶土、紫、赭、青、橄榄），同屏最多 4 个模型占色相，其余并入中性灰 `--c-other`「其他」；色槽按全部历史用量排名固定给模型，切换日期不换色，趋势、刻度环与模型列表同一模型同色，悬停/聚焦图例只突出该模型，蓝色的 `--q1` 至 `--q4` 表达用量顺序。类目色必须同时配模型名，不能只凭颜色识别；趋势提供图例与数据表。

用量趋势是按模型堆叠的柱状图：一根柱 = 一天（或一小时），柱高即当日合计，Y 轴按合计定标，只给峰值柱标数。段与段之间用 1px `--card` 描边留缝，最上段 3px 圆角，悬停时其余柱子降到 38% 不透明度。图例色块为 9px 圆角方块，与柱段形状一致。不要退回多条折线：五六条交叉折线在 390px 与 30 天下无法阅读。重新配色后运行 `node tests/contrast.cjs` 与 `node tests/preset-conformance.cjs`，两者都从实际 CSS 解析令牌。

## Typography

使用宿主系统字体，不从远端加载字体。页面标题 23px，模块标题 16px，正文 13px，辅助标注 11–12px，最小 10.5px（等级标记、预览徽标、单位等），不再使用 9px。历史累计主读数为 49px，移动端 40px，字距不小于 -0.035em。

独立的大读数使用比例数字。对比列表、进度、表格和坐标采用等宽数字。模型名和路径必须支持截断或折行；不能为了适配长内容而缩小全部文字。

## Layout

页面内容最大宽度 1200px，桌面外侧至少 28px，区块间距 20px；560px 以下采用 16px 区块间距。面板独立纵向滚动，根节点使用 border-box，不允许外层高度被 padding 撑高造成双滚动条。

页头左侧是产品标题（随视图显示「使用统计」或「模型卡册」），右上角是统计/卡册分段页签。页头不放隐私或数据来源徽标。

统计页自上而下：精简的历史总览（累计 Token 主读数 + 四项长期记录；数值字号与标签间距不压缩，日期范围只作用于后续用量分析）→ 用量分析标题与日期分段 → 窗口读数 → 用量趋势 → 模型用量 → 下钻 → 活跃分布 → 用量分布 → 消耗最高的会话。趋势和模型用量始终各占整行，不再并排：模型行用同一基线的占比条，便于纵向比较。

卡册页先给卡面：一行很轻的计数条（家族数、可升级数、「全部历史收藏」），然后是陈列网格，默认三列、1040px 以下两列、560px 以下一列。每格卡面在上，名称/等级/累计用量和升级按钮在下，成长进度默认折叠。规则与许可收进页面底部的「收藏说明」折叠块，不占首屏。卡册内容不满一屏时页脚紧跟收藏说明，不被推到视口底部。陈列位尺寸统一，新增模型不会改变既有家族的地位。

所有内容在 320px 下可读，图表与数据表只在自身容器内必要时横向滚动。

## Elevation & Depth

普通模块使用单层边界或有色表面。阴影只用于浮出的日期控件、提示框、刷新反馈和真实卡面；卡册外围不叠加第二套卡面材质。

控件变化通常为 160ms；按下只移动 1px。保留卡面已有的倾斜与取出交互。`prefers-reduced-motion` 停止界面非必要运动。

## Shapes

控件 7px、分段轨道 9px、输入 8px、分析模块与历史总览 14px 圆角。等级标记是紧凑矩形。不要把所有东西都放进独立圆角卡片。

## Components

所有分段控件（视图页签、日期、活跃分布模式、用量分布维度）共用一种样式：`--seg-track` 灰色轨道、选中片浮起为 `--seg-pill` 并用 `--action-fill` 文字。

主按钮使用 `--action-fill`；不可用升级按钮用低对比背景，并说明「尚未达标」或「卡面待制作」。只有已有正式卡面的家族才开放手动升级，前端与宿主接口都校验此条件。每个可操作控件有可见焦点。

统计/卡册页签支持左右方向键、Home/End。日期、分布模式、图例为原生按钮。自定义日期可 Escape 关闭，趋势的数据表可以不依赖鼠标读取。

每个模型藏品由名称与当前等级、统一陈列位、累计用量、五级轨道与双条件进度组成。待制作卡背是「未揭晓卡」：与成品卡同比例同圆角，菱格细纹底、四角定位标、编号 No.00x、中央家族首字封印，等级色只走边框、角标与封印（N 中性灰，R 蓝、SR 紫、SSR 金、UR 封印为全息渐变环），明确写出「卡面待制作」并展示持续累积的真实用量；正式卡面完成前等级保持当前值，不开放升级。卡背不借用任何模型的品牌元素。正式卡面家族达到双条件后才可手动升一级，满级显示完成状态，升级错误显示可重试反馈。

升级过渡（`UpgradeFlight`）：点击升级后卡从网格飞到屏幕中央并放大，背景压暗；等待保存结果时等级色光晕呼吸、卡身轻颤（至少 0.45s）；保存成功后卡绕竖轴转身（R/SR 1.5 圈、SSR/UR 2.5 圈），侧面朝前时闪白，背面即新等级卡；随后等级色扫光（UR 为两遍全息）、等级字落印后淡出、光点迸开，最后飞回原格。保存失败则抖动后原样飞回并给出可重试提示。点击或 Esc / Enter / 空格跳过；`prefers-reduced-motion` 时不播放，直接显示结果。动画只用 CSS 3D 与 Web Animations，不引第三方库。

扫光边界与结束：揭晓时读取目标卡 `.frame-plane`（待制作卡使用 `.ust-card-back`）的实际投影矩形，换算到飞行面的局部坐标；扫光叶层使用同一圆角裁切，不改变卡面自身的 3D 祖先。中央等级落印按同一实际卡框中心换算到舞台坐标，不以未放大的舞台 50% 定位；缩放与旋转仍绕落印自身中心进行。飞行副本的卡面后代统一禁用指针命中，避免内层控制器恢复鼠标倾斜、偏离已测定的扫光框；点击仍交给飞行外壳跳过。光带默认透明，仅动画活动时显示，斜切后的首尾位置完全移出卡框；UR 两遍各 760ms。等待扫光与落印的实际完成 Promise 后才回位，不用独立定时器抢跑；回位不重新点亮落印，保存失败不播放目标等级的扫光或落印。

栅格与开销控制：目标放大尺寸用 `zoom` 参与排版，起飞和回位仍保留等价的 transform 缩放与位移，转身使用 CSS 3D；不能仅凭这些实现就保证所有运动帧高清。遮罩不用 `backdrop-filter`，光晕用多段径向渐变代替大半径 blur，光点 18 颗。起飞前等待两次 requestAnimationFrame 仅为挂载与布局留出时间，不是图片 `decode()` 或材质就绪屏障；冷素材加载仍需独立验证。

历史卡面（`TierViewer`）：等级只升不降，但点卡名旁的等级角标或成长轨道里已获得的等级，可回看 N 起每一级卡面（未获得的等级不出现），左右方向键切换、Esc 关闭。展示区使用 `inert` 保持只读，禁止嵌套取出和卡内聚焦；不能对包裹整张卡的 `.card-controller` 使用 `display: none`，否则只剩外层阴影。非 N 等级提供「重播 X → Y 动画」：只在前端重演，不发请求、不改等级；重播时查看器内的卡面让位给飞行卡，结束后放回。`prefers-reduced-motion` 时重播按钮禁用，调用入口也拒绝启动动画。

「用量分布」与「消耗最高的会话」读取宿主同源 `/api/usage-stats/insights` 接口，按已发布快照代次查询项目、模型与会话排行；项目/会话四桶明细使用 `/api/usage-stats/detail` 接口，遇到 409 stale 时重取汇总并重试。筛选与分页参数由客户端提交，展示数据来自本机账本，不是前端示例；浏览器验收仍使用合成 fixture，不读取真实日志。

项目、会话、四桶明细共享对齐线与原有下钻契约。路径使用次级色，不喧宾夺主。刷新保留当前快照并显示非阻塞反馈。

## Do's and Don'ts

- Do 先区分「全部历史」和「所选日期」再组织数据。
- Do 为每个家族使用相同的陈列空间和信息结构。
- Do 在明暗两套主题及 320–1280 宽度验收实际渲染。
- Do 编辑真源，再 assemble 并部署生成文件。
- Do 优先使用宿主 `--dsw-alias-*` 变量，只在对比度不够时加深并写明原因。
- Don't 使用 DeepSeek 或任何单一模型的 Logo、专属配色作为整个插件品牌。
- Don't 引入宿主主题之外的品牌强调色（例如绿色系）。
- Don't 修改定版卡面来补偿外围布局问题。
- Don't 添加随机动画、虚假数据、未经实现的导航或自动升级行为。
- Don't 直接编辑 `lib/client.js`。
