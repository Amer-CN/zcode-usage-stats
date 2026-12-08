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

<!-- impeccable:design-map -->
Name: zcode-usage-stats
Colors: primary: accent #4176E6; neutral: canvas #FFFFFF; primary: action-fill #3D6FD8; neutral: dark-canvas #232324
Fonts: -apple-system (headline)
Spacing: small 8px, medium 16px, section 24px, gallery 28px
Radius: control 7px, segment 9px, input 8px, chart 14px, summary 14px
North Star: "用量工作台与收藏档案"
Don't:
- Don't 使用 DeepSeek 或任何单一模型的 Logo、专属配色作为整个插件品牌。
- Don't 引入宿主主题之外的品牌强调色（例如绿色系）。
- Don't 修改定版卡面来补偿外围布局问题。
- Don't 添加随机动画、虚假数据、未经实现的导航或自动升级行为。
- Don't 直接编辑 `lib/client.js`。
Do:
- Do 先区分「全部历史」和「所选日期」再组织数据。
- Do 为每个家族使用相同的陈列空间和信息结构。
- Do 在明暗两套主题及 320–1280 宽度验收实际渲染。
- Do 编辑真源，再 assemble 并部署生成文件。
- Do 优先使用宿主 `--dsw-alias-*` 变量，只在对比度不够时加深并写明原因。
Map: build/panel.css
Map: lib/client.js
Full: .impeccable/design-full.md (read a section when you need its detail)
