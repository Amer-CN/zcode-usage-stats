# PR Review Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复 PR #1 的焦点、监听器与验证门禁缺陷，并准确澄清素材来源声明。

**Architecture:** 不增加运行依赖，在现有 React 卡册和原生媒体查询生命周期边界修复。测试门禁分离模式、先验证提交产物再生成，集成者统一合成发布客户端。

**Tech Stack:** Node 24、CommonJS 测试、React 18 客户端、原生 DOM、GitHub PR。

**Spec:** docs/superpowers/specs/2026-12-10-pr-review-fixes-design.md

## Global Constraints

- 不合并 main，不启动/重启 DSH、不读取真实日志、不发布版本、不修改凭据。
- 不直接编辑 lib/client.js；只由集成者 assemble 生成。
- 保留原 checkout 的 .work/ 和 rest-NEW-1-*.png，禁止宽泛 git add。
- 不修改素材本体、卡面外观、统计口径、等级规则和宿主协议。

## Review Focus

- N 卡只有关闭等少量控件时，Tab/Shift+Tab 仍不能逃离查看器。
- 等级切换、重播和 StrictMode 重挂载不能提前恢复背景或错误移动触发焦点。
- DPR 多次变化和卸载后异步回调不能重新注册监听器。
- CARD_REACT_DIR 与 REACT_DIR 的配置不得降低基础浏览器门禁覆盖。
- 干净仓库中资产缺失、字节过期、白名单过期必须在构建前报错，且保持原文件不变。

---

### Task 1: Historical viewer focus

**Files:** build/body.js; tests/tier-viewer.cjs; 如有必要新增独立 focus 回归测试。

**Interfaces:** 保持 TierViewer/CardAlbum 的业务 props 和升级 API 不变；焦点管理仅在模态生命周期生效。

- [ ] 写回归：打开查看器后限制 Tab/Shift+Tab，关闭恢复原触发点，等级切换与重播不提前恢复背景；以现有交互挂具可观察行为为准，必要时扩展测试工具，不加测试专用产品接口。
- [ ] 运行回归，确认因为现有缺陷失败。
- [ ] 最小实现焦点圈定、背景交互隔离与恢复。
- [ ] 运行 tier-viewer、cards-ui、frontend-ui 和相关回归，记录限制。

### Task 2: DPR listener lifecycle

**Files:** build/cards/runtime.js; tests/card-runtime-lifecycle.cjs（新增）。

**Interfaces:** mountCollectibleCard(host, options) 返回的 update/destroy 保持不变。

- [ ] 写回归，实际执行运行态注册媒体查询的路径，观察卸载后 listener 不平衡/仍能回调；覆盖 window 与局部 matchMedia。
- [ ] 运行回归确认失败原因。
- [ ] 将 window.matchMedia 接入同一清理边界，必要时防御卸载后的注册。
- [ ] 复跑回归及 cards/model sync 相关测试；不并行 assemble。

### Task 3: Browser modes and shipped-artifact gate

**Files:** tests/acceptance.sh; tests/cards-browser.cjs 或小型门禁调度器；tests/cards-model-sync.cjs; 新增门禁回归与只读产物核验器；build/cards/build.cjs 如需纯渲染接口。

**Interfaces:** 现有环境变量继续可用；基础/React 模式独立报告。只读产物核验返回非零退出码并指出不一致的文件，不产生复制或写入。

- [ ] 写调度回归：无 React、REACT_DIR、CARD_REACT_DIR 时都保留基础 suite；各分支失败正确传递。
- [ ] 写产物破坏回归：隔离副本删除或篡改 asset/allowlist/client，运行门禁应失败，破坏文件保持原状。
- [ ] 运行确认回归变红。
- [ ] 实现模式分离及构建前只读一致性检查，避免测试自修复提交产物。
- [ ] 运行新回归和现有 synthetic suite。

### Task 4: Provenance and integration

**Files:** build/cards/reference/SOURCE.gpt.md 与 assets/cards/SOURCE.gpt.md 仅在上游核验支持澄清时同步；PR 评论；生成客户端由集成者负责。

- [ ] 只读核对固定上游图集和作者声明，明确本仓库自述与上游原文的区别，保留真实出处、作者和修改记录。
- [ ] 独立复审所有修复的实际 diff 和回归证据。
- [ ] 集成者运行 assemble，更新生成客户端；核对素材/白名单一致性。
- [ ] 在隔离环境运行 acceptance（明确浏览器 SKIP）与 npm test/host-scan，并执行语法和 diff 检查。
- [ ] 显式暂存本次修改并提交；只使用非强制 push 推进 feat/claude-card-tiers-final，验证远端提交包含关系。
- [ ] 更新 PR 的修复和授权澄清；确认 PR open、未合并 main、原未跟踪文件仍在。
