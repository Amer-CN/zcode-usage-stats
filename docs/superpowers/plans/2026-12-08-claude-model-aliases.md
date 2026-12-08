# Claude 模型系列别名识别实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将模型名中的 Opus、Sonnet、Haiku 系列别名归并到 Claude 卡片，并保留旧家族已获得的等级。

**Architecture:** 扩展 `lib/tier-core.mjs` 的本地家族词边界规则；历史迁移继续模拟改动前的 Claude 识别和未知首词回退。`familyMetrics` 继续按 family key 汇总，测试直接断言其可见结果。

**Tech Stack:** Node.js ESM，Node `assert/strict` 测试。

**Spec:** `docs/superpowers/specs/2026-12-08-claude-model-alias-design.md`

## Global Constraints

- 运行时代码/测试仅改 `lib/tier-core.mjs` 与 `tests/tier-core.cjs`；本设计文档和计划文档是额外新增文件。在隔离工作树实现，以精确补丁同步到已安装源码；保留既有未提交改动，不修改 DSH profile、不重启、不提交或发布。
- 不请求网络、不推断未知别名；匿名模型保持原有独立家族行为。
- 归并只改变卡册家族汇总，不改变精确模型数据、统计公式、等级门槛或卡面。
- 改分类后继承旧家族最高等级与升级历史，旧状态仍保留。

## Review Focus

- Unicode 中点、常见标点和后缀的确切示例要识别；测试精确输入 `Quick Opus 5.5 · quick2`。
- `opus`、`sonnet`、`haiku` 不区分大小写，且不能只因它们出现在其他单词内部就命中；测试独立系列词及 `octopus` / `sonnetary` 负例。
- 多个 Claude 别名在同一天和跨日都合并 token、模型清单与活跃日；测试实际 `familyMetrics` 输出。
- 旧未知首词（如 `quick`）或裸系列词家族的等级/历史迁到 Claude；测试最高级合并、历史排序和旧记录保留。
- 既有 Claude 精确名、供应商前缀与其他厂商规则保持工作；运行完整相关回归门禁。

---

### Task 1: 用回归测试锁定 Claude 别名与历史兼容行为

**Files:**
- Modify: `tests/tier-core.cjs`

**Interfaces:** 使用真实 `familyOf`、`familyMetrics`、`buildCards` 与 `preserveReclassifiedCardTiers`，不增加测试替身。

- [x] **Step 1: 更新家族识别断言并添加别名边界断言**
  - 将裸 `opus`、`sonnet`、`haiku` 的预期改为 `claude`。
  - 断言 `Quick Opus 5.5 · quick2`、Sonnet preview 名、Haiku 带 provider/后缀名、`anthropic.claude-opus-5-5` 均为 `claude`。
  - 断言 `octopus-bridge-v1` 和 `sonnetary-v1` 不为 Claude。
- [x] **Step 2: 添加家族用量与迁移行为断言**
  - 断言同日 Opus/Sonnet 与另一日 Haiku 形成一条 Claude family，`total === 200`、`activeDays === 2`、`models.length === 3`。
  - 用 `quick` 与 `sonnet` 两条旧家族卡状态构造含 Quick Opus/Sonnet 别名的数据；断言只显示一个 Claude 卡，继承最高 SR 级并合并历史，旧两条状态仍保留。
- [x] **Step 3: 运行并确认测试在旧实现上因别名未识别而失败**

Run: `node tests/tier-core.cjs`
Expected: FAIL，首先在 `Quick Opus 5.5 · quick2` 期望 `claude`、实际未知家族处失败；不得因语法或测试框架错误失败。

### Task 2: 增加词边界规则并复现旧家族分类

**Files:**
- Modify: `lib/tier-core.mjs`

**Interfaces:** `familyOf(model)` 保持 `{ key, label }` 接口；`familyMetrics` 和 `preserveReclassifiedCardTiers` 接口不变。

- [x] **Step 1: 扩展 Claude 系列识别**
  - 在 Claude 规则中匹配不区分大小写的完整词 `opus|sonnet|haiku`（以及既有 `claude`），边界为字符串开头/结尾或非 ASCII 字母。
  - 保留现有清理、规则优先次序和 family key `claude`。
- [x] **Step 2: 保持升级等级兼容**
  - `previousFamilyKeys` 对 Claude 仅使用旧规则 `/claude/i`，同时收集旧 raw/cleaned 并行规则和改动前 cleaned 优先规则的家族来源；迁移时取所有来源最高等级，去重合并历史。
  - 无旧规则命中时直接复现旧回退：取清理后第一个 `[a-z]+`，小写并截断 40 字符；没有字母则返回 `unknown`。不可调用新 `familyOf` 作为旧分类的回退。
  - Claude 已有同级或更高卡级时，保持等级且照常合并历史；重复迁移保持幂等。
- [x] **Step 3: 运行定向测试**

Run: `node tests/tier-core.cjs`
Expected: 所有断言通过，输出 `tier-core: ... checks passed`。

### Task 3: 运行插件回归并核对改动边界

**Files:**
- Verify: `lib/tier-core.mjs`, `tests/tier-core.cjs`

- [x] **Step 1: 运行宿主扫描与卡面模型同步测试**

Run: `node tests/host-scan.cjs` 和 `node tests/cards-model-sync.cjs`
Expected: 两个测试均 PASS；客户端生成物、卡面素材不需改变。

- [x] **Step 2: 运行仓库 acceptance 门禁（若当前环境有 Bash）**

Run: `bash tests/acceptance.sh`
Expected: 所有非环境限制项通过；若当前 Windows shell 无 Bash，记录不可用并运行本计划已列出的 Node 门禁。

- [x] **Step 3: 审查增量及部署边界**
  - 查看本任务 diff，确认只有计划目标源/测试文件变化（加上本计划/设计文档）。
  - 保持工作区原有卡面和其他未提交修改不动；不改两个 profile 链接，不重启、不提交、不发布。

## 实施与验证结果

- 用户示例先 RED：`Quick Opus 5.5 · quick2` 返回 `quick`，补系列词边界规则后 GREEN。
- 独立审查发现两代旧分类来源和目标等级已有更高时的历史合并边界，均先观察真实 RED 再修正。最终 `tier-core` 20/20，含迁移幂等与不修改调用者原状态。
- 在隔离工作树验证后，以 `git apply --check` 后的精确补丁同步实际插件源码；保留原有 GPT artwork 家族与其他未提交卡面修改。
- 实际插件 `cards-model-sync` PASS；Node 24 和 Electron 两套 `host-scan`、`cards-host` 均 PASS；语法及目标 diff 检查通过。
- 完整 acceptance 实跑结果 **33 PASS / 6 FAIL**：weekly 热力图 320/410/620/900/1280 五项命中面积检查，以及独立 Chromium 卡面检查失败；真实 React 检查未配置环境而跳过。上述前端文件不在本次改动中，隔离基线同样存在这六类失败，不声称全套通过。
- web/desktop 依赖清单、锁文件、node_modules junction 已一致指向同一已安装源码，workspace 清单无本插件专属路径项，无需改链接或安装依赖。
- 需重启对应 DSH 宿主加载新 ESM；未重启、提交、推送或发布。审查无遗留问题。
