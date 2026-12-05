# zcode-usage-stats

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

DeepSeek Harness 用户，在本机查看模型使用量、追溯项目和会话，并积累模型收藏卡。

## Product Purpose

把本机会话日志转为可理解的 Token 统计及长期使用记录。统计与卡册是同一插件的两个视图。

## Operating Context

嵌入 DSH 的 main 面板，通过侧栏「使用统计」进入。跟随宿主明暗主题；需要在 320px 窄屏到桌面宽屏中使用。

## Capabilities and Constraints

- 全历史汇总、日期筛选、活跃分布、模型趋势、模型占比，模型 → 项目 → 会话下钻。
- 不可变快照和保留式账本；不因源日志移动、归档、删除扣减已记用量。
- 模型家族收藏卡，adaptive-v1 双门槛、逐级手动升级、已获等级不回退。
- 卡册始终按全部历史计算，与统计日期筛选独立。
- React 18 自包含客户端、手写 SVG、无图表库，不增加外部字体或网络依赖。
- 前端真源为 build/body.js、build/panel.css；合成后部署 lib/client.js。
- 本轮为前端全面重设计；现有宿主协议、数据口径和定版五级卡面保留。
- 用户明确要求模型中立：DeepSeek 只是收藏中的一个模型家族，不能作为插件整体视觉方向。所有模型家族同等陈列。

## Evidence on Hand

build/cards/reference 为定版卡面；assets/cards 为部署素材。其他模型暂用待制作卡背，不能伪造已有卡面。

## Product Principles

- 数据口径清楚，始终区分全部历史和所选日期。
- 数据只来自本机会话日志，不上传。
- 收藏进度服务于长期使用，不自动替用户升级。
- 实际功能、空态、失败态和键盘操作都属于交付。

## Design Delegation

2026-12-02 用户要求全面焕新统计和卡册页面，并明确将审美与实现交由本轮自行决定。设计细节不再逐项询问；现有产品事实以代码和工作区说明为据。
