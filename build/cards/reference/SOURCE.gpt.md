# GPT 白紫龙娘 · 本地 UR 审阅素材

- 作者：ZipZipPipe。角色昵称「龙娘」在本稿为副称试稿，不宣称社区热度排名。
- 图集：HABAI182/ai-girls-atlas，固定提交 `1d426a02df61cc2ae02725614e143704bdee229f`。
- 原图：[normal-zipzippipe-pixiv-148186519-p03.jpg](https://github.com/HABAI182/ai-girls-atlas/blob/1d426a02df61cc2ae02725614e143704bdee229f/assets/zipzippipe/gpt/normal-zipzippipe-pixiv-148186519-p03.jpg)。作者作品：[Pixiv 148186519](https://www.pixiv.net/artworks/148186519)。
- 原图：3072×5504 JPG，SHA-256 `c47948cd25efcf7ad4a5179288c8452445d57d6dfc379fb27ab6e809a6970157`。
- 审阅 PNG：`gpt-dragon-cutout.png`，3072×5504 RGBA，SHA-256 `bcbf1ede56df90f77f25e6abfc1c9530ca06a0e38acaeff887c4223533516327`。
- 处理：从原图删除背景并局部补回误删白发、清除用户标出的残白和地影；不生成、不重绘、不缩小人物。用户已确认这版透明立绘。处理脚本与逐像素回归证据保留于本机 `gpt-material-review/`，它不是图集上游提供的原生透明素材。
- face：原像素椭圆中心 `(1488,832)`、半径 `(205,218)`，手工语义标定，不含耳、头发与角；不是算法人脸分割或精确人体尺寸声明。

## 许可边界

图集逐图说明为作者开放分享及二创声明，未取得标准 CC 许可证或完整商业再分发授权。不套用 DeepSeek/Claude 图片的 CC BY-NC-SA 4.0，也不把本仓库 MIT 代码许可证扩展到人物素材。

2026-12-08 起另获用户本机插件面板接入授权，仅供本机使用与验证，不代表取得图片权利人的公开分发授权。未发布插件包或公共可携带 skill；正式公开分发前须核清作者转载、修改、再分发及商用许可，保留逐图署名和条件。

OpenAI 名称和结绳标志属于其权利人；图标代码与商标使用边界另见 `SOURCE.gpt-mark.md`。本卡是非官方角色二创展示，不表示 OpenAI 制作、认可或赞助。

## 副称字体

`noto-serif-sc-longniang-600.ttf` 来自 [Google Fonts「龙娘」子集请求](https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@600&text=%E9%BE%99%E5%A8%98)，使用该CSS响应指定的fonts.gstatic.com字体资源。Noto Serif SC SemiBold 600，版本2.003-H1；cmap仅空格、龙（U+9F99）、娘（U+5A18）；SHA-256 `11911bcec17af1b0f5f8ed7ca2580ff723f360d4f421d5000137528851183b27`。不以系统字体冒充已加载子集。

许可见 `LICENSE.NotoSerifSC-GPT.txt`：保留字体 nameID0 的原文 `(c) 2017-2024 Adobe (http://www.adobe.com/).`，并保留 [Google Fonts 随附的版权声明与完整 OFL 1.1](https://github.com/google/fonts/blob/main/ofl/notoserifsc/OFL.txt)（2026-12-07 获取）。字体 nameID14 指向 `https://openfontlicense.org`，没有 nameID13；不把不存在的完整许可文本说成字体内嵌内容。既有其他字体的许可文件未改。

## 运行态隔离

设计工作树保留 `gpt-card-comparison.js`、`gpt-card-raster.js`、`gpt-card-viewport.js` 与 `gpt-runtime.css` 独立审阅快照，复用项目 MIT 代码许可。本机插件没有整包覆盖共享运行态，而是在现役 `card-comparison.js` / `card-viewport.js` 中增量适配 GPT：静止与移动共用同一原尺寸 canvas 和连续 3D 投影；其他家族保留自己的静止投影及飞行副本规则。

GPT 的动态裁切在整批弹簧姿态写完后同帧批量读投影、再写人物叶节点裁切，并取消重复排队的裁切回调。立绘、材质与实际面板仍须分别验收，设计页报告不代替生产接入报告。
