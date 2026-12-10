# Claude Code 的 Clawd

`claude-code-mascot.svg` 用于「大小姐」独立审阅样卡。Anthropic 在 Claude Code 2.1.236 的发布记录中称这个角色为 Clawd，记录了它的双眼与脚在 iTerm2 中的渲染修正。Anthropic 服务器提供的 `Clawd-Laptop` 动画从同一正面站姿开始。[Claude Code 2.1.236 发布记录](https://github.com/anthropics/claude-code/releases/tag/v2.1.236) · [Anthropic 原始动画 JSON](https://assets-proxy.anthropic.com/claude-ai/v2/assets/v1/c838f53ee-DqwARLA7.json)

静态参考图是 `Clawd-Still.png`。2026-12-04 从当前网络访问产品图片地址时跳转到了地区提示页，因此取固定提交中的 PNG 副本进行取色，并用官方动画首帧交叉核对造型。PNG 的 SHA-256 为 `595609a13c6ff6b16bac4f10bd10f46b6a437a0dde0fd3a30e202b5dc2ba59dc`。[Claude 产品图片地址](https://claude.ai/images/clawd/core/Clawd-Still.png) · [固定版本的 PNG 副本](https://github.com/yucapro/clawdmeter-codex/blob/4dbf371bb12eda79f7b1f6a5820bf0ea9a9cd815/research/clawd-official/Clawd-Still.png)

原图画布为 2750 × 1850 像素。可见区域的左上角为 `(736, 1050)`，宽 1200、高 800 像素。SVG 去掉透明留白，将每 100 × 100 像素折合为一格，得到 12 × 8 网格。主体为 `#D97757`，两只眼睛为不透明的 `#000000`，底色透明。四条腿各宽一格、高两格。显示宽度为 36 像素时，每格恰好占 3 × 3 像素。
