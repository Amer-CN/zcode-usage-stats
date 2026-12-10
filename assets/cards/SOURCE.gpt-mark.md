# GPT / OpenAI 结绳标记审阅候选

日期：2026-12-07。已用于隔离设计 skill 的 GPT UR 审阅快照；未写入生产卡面、插件运行态、发布包或用户级 skill 安装。仅供本地视觉审阅，不表示已取得商标清权。

## 固定来源：图标代码

- 上游：LobeHub / `lobehub/lobe-icons`，可信开源品牌图标库，不是 OpenAI 官方素材包。
- 固定 commit：`5034719d101444e1e5931831bdc1a858c9111f8a`。
- 原始文件：`packages/static-svg/icons/openai.svg`。
- 固定文件页：https://github.com/lobehub/lobe-icons/blob/5034719d101444e1e5931831bdc1a858c9111f8a/packages/static-svg/icons/openai.svg
- 固定 SVG 原文：https://raw.githubusercontent.com/lobehub/lobe-icons/5034719d101444e1e5931831bdc1a858c9111f8a/packages/static-svg/icons/openai.svg
- Git blob：`78caf4fa20ffb0ae8ebefd74408871c11c1c7fd2`。
- 原文 1687 字节，SHA-256：`a595df6b423920c67a7f8f73c063e4bfb72d415948097b6cac063a2366bb5186`。
- 代码许可：MIT，`Copyright (c) 2023 LobeHub`。固定 LICENSE：https://github.com/lobehub/lobe-icons/blob/5034719d101444e1e5931831bdc1a858c9111f8a/LICENSE
- LICENSE Git blob：`1dd53d2a9d99e5f91113831a850276ef530cb9d2`。

上游单个 SVG 没有额外逐图标许可标记；仓库 LICENSE 与 README 声明项目为 MIT。本文件完整保留该 MIT 声明。它说明取得的**图标代码**许可，不证明 LobeHub 能转授 OpenAI 商标、商誉、角色或其他第三方权利，也不保证是 OpenAI 当前官方 logo 包的最新版。

## 输出与变动

### `gpt-openai-mark.svg`

- 原始 `path d` 逐字符复制；没有手绘近似、节点增删、路径简化或重新描摹。
- 保留 `viewBox="0 0 24 24"` 与 `fill-rule="evenodd"`，不旋转、不镜像、不拉伸。
- `fill="currentColor"` 改为白色 `#fff`，适配本次深紫色审阅候选；透明背景。
- `width` / `height` 从 `1em` 改为 `100` / `100`，删掉原本面向行内排版的 `style="flex:none;line-height:1"`。
- 没有路径位移或 transform；仅浏览器从 24 × 24 viewBox 等比映射到 100 × 100 输出。
- `title` 补充 review candidate 标识，未加入文字标、光效、描边或额外图形。

### `gpt-openai-mark-pattern.svg`

- 同一份完整且未改写的 `path d` 放入 `defs`，以本地 `use` 引用两次；没有网络或外部资源依赖。
- 透明瓦片：240 × 210，保留与现有审阅素材相近的瓦片节奏，但没有复制鲸鱼或其他角色元素。
- 第一枚：`translate(12 18) scale(3)`，即 72 × 72，范围 x=12…84 / y=18…90。
- 第二枚：`translate(150 126) scale(1.8)`，即 43.2 × 43.2，范围 x=150…193.2 / y=126…169.2。
- 都是等比缩放，无旋转、无镜像、无形变、无跨瓦片裁切；两个外接正方形占瓦片面积约 14%，不是密网。
- 白色填充与 `fill-opacity="0.12"` 已内置，作为低对比背景候选；调用方不应再套 0.12 的整层透明度，否则会过淡。图案不是可访问性信息载体。

## 使用边界与未闭合的许可

**MIT 不等于商标授权。** OpenAI 名称、OpenAI / ChatGPT / GPT 品牌及其标志属于 OpenAI。本候选不宣称由 OpenAI 制作、认可、赞助或官方联名。

品牌指南实查：https://openai.com/brand/ （2026-12-07）。该页面明确要求使用与 OpenAI 服务直接相关、遵守使用条款，并写明：

> Use the logo exactly as provided and acknowledge that it belongs to OpenAI.
>
> DON'T use the Blossom over a busy image.
>
> DON'T add any colors to the Blossom.
>
> Use the prescribed spacing to let the Blossom breathe.

页面还要求不暗示认可或赞助、不可把 logo 并入自己的品牌，并限制未经许可或条款外使用、修改以及用于实体周边等行为。完整条件以 OpenAI 实际发布条款为准，本文件不是法律意见。

**当前缺口：尚未取得 OpenAI 对收藏卡装饰性 pattern、低对比呈现、人物覆盖 / 裁切标记及相应卡面情境的独立许可确认。** 虽然图形路径没有改动，这类呈现仍可能不符合留白、清晰度或「busy image」等品牌要求。用户接受人物遮挡是视觉决定，不构成 OpenAI 的授权；本资源不能标为「商标已清权」或直接据此公开发版。

审阅阶段按已定视觉约束：GPT 家族只有一个白紫龙娘形象、一个 UR 首稿；本组文件只提供品牌标记，不生成角色，不新增鲸鱼等元素，不为了露出标记强行挪动角色或标记。生产发布前需单独确认品牌规则，必要时向页面给出的 `partnercomms@openai.com` 询问；若无法闭合，则生产稿移除装饰性品牌 pattern，而不是重绘一个近似结绳替代。

ZipZipPipe 角色原图的作者署名、转载 / 修改 / 商用或再分发许可不在这些 logo 代码许可内，须由角色素材的独立来源记录解决。

## MIT 原文（随图标代码保留）

```text
MIT License

Copyright (c) 2023 LobeHub

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
