# 人工模型家族归属 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 用户能在卡册中为一个精确模型名保存、修改和撤销家族归属，未知匿名名称默认不猜测。

**Architecture:** 在卡册状态添加 `modelFamilies` 精确映射和 `mappedModels` 首次归属记录；纯核心解析当前归属与变更后的卡片。Host 将归属操作与升级共享串行写队列和 revision，UI 在卡册内折叠区逐行选择。原始模型统计不改。

**Tech Stack:** Node ESM、React 18 自包含 IIFE、现有主题 CSS、Node assert 回归。

**Spec:** `docs/superpowers/specs/2026-12-09-manual-model-family-mapping-design.md`（用户已批准，独立实现者检查无关键缺项）。

## Global Constraints

- 匿名模型不推断，无内置 hungerg 别名或默认预选。
- 完整原始 model ID 区分大小写，人工映射优先，仅允许现有家族 key。
- 保留精确模型明细、统计账本、算法和卡面；保留已有 dirty 卡面工作。
- 首次归属仅迁移单模型来源家族的等级与历史；后续改配/撤销不搬动共享卡级。
- 不提交、发布、重装依赖或重启宿主。

## Review Focus

- `hungerg` 映射不影响 `HungerG`、`hungerg-preview`，未选目标不可保存。
- 撤销后再添加不能绕过首次卡级迁移限制；映射记录在升级保存与重启后仍保留。
- 目标家族可尚无任何模型或卡面（Step）；无卡面仍禁止升级。
- 并发升级/归属、旧 revision 轮询、写失败不丢映射、不回退 UI。
- 极长名称、原型名、错误请求、未知目标、存储损坏以及键盘/窄屏必须有明确结果。

---

### Task 1: 纯归属与卡级兼容

**Files:** Modify `lib/tier-core.mjs`; Create `tests/model-mapping-core.cjs`.

**Interfaces:**
- `FAMILY_OPTIONS`: `{key,label}[]`，现有支持的全部家族。
- `familyOf(model, modelFamilies?)` 保持 `{key,label}`；`familyMetrics(days, modelFamilies?)` 按精确映射汇总。
- `setModelFamily(days, state, model, family|null)` 返回 `{ok,state}` 或 `{ok:false,error}`，只支持观察过或已有映射的模型，最长模型 ID 512 字符；首次迁移与 revision 在这里计算，无 I/O。
- `buildCards` 增加 `mapping: {families, models}`；model 行为 `{model,total,automatic:{key,label,known},family:{key,label},manual:boolean}`，包含全部观察过 ID 和已保存映射 ID。

- [x] 写回归：未映射 hungerg 独立；映射后只有精确 ID 计入 Step，反例保持；归并同日活跃日只加一次。
- [x] 写回归：首次单模型来源迁移历史；共享来源不迁移；目标更高不降；改配/撤销/再次添加不搬旧目标等级；原状态不变。
- [x] 运行 `node tests/model-mapping-core.cjs`，观察真实 RED。
- [x] 实现状态规整、映射变更及视图；旧自动规则迁移仍使用无手动映射的原始模型家族，不能把人工目标当旧自动家族。
- [x] 运行 `node tests/model-mapping-core.cjs` 与 `node tests/tier-core.cjs`，均 PASS。

### Task 2: Host 持久化接口

**Files:** Modify `lib/index.mjs`; Create `tests/model-mapping-host.cjs`.

**Interfaces:** `POST /api/usage-stats/cards/model-family` JSON `{model:string,family:string|null,revision:number}`；成功 `{ok:true,cards}`，冲突 409 带最新 cards；校验方法/JSON/4096字节/模型与目标/快照/状态错误。复用 `cardWrite`，仅原子写成功后改内存。

- [x] 写真实临时 profile 回归：路由注册、未手动指定前无 Step、保存后 Step 精确累计、源 totals 不变、重启和升级保存映射不丢、改配/撤销。
- [x] 写边界回归：405、415、413、400、unknown model/family、陈旧 revision、trust fence、并发写与写失败不改状态。
- [x] 运行测试确认 RED，再实现路由。
- [x] 运行 `node tests/model-mapping-host.cjs`、`node tests/host-scan.cjs`、`node tests/cards-host.cjs`，均 PASS；Electron 同跑关键 Host 回归。

### Task 3: 卡册逐项操作与最终集成

**Files:** Modify `build/body.js`, `build/panel.css`; Create `tests/model-mapping-ui.cjs`; generate `lib/client.js`；在已有 `tests/acceptance.sh` 上追加人工归属门禁，保留其余 dirty 行。

**Interfaces:** `ModelFamilyMapping({value,onChange,disabled})` 使用 `value.mapping`；精确模型 ID、目标选择、保存/移除、搜索与“全部模型”模式；本地 draft 不因轮询丢失；保存请求带当前 revision；pending 锁与 Upgrade 共用禁用条件；onChange 接入已有 revision 防旧轮询逻辑。

- [x] 写行为回归：未知列表默认可见、无预选/自动请求、选 Step 并保存发正确 JSON、立即显示成功、可改配/撤销、失败保留选择且可重试、旧宿主无 mapping 提示、筛选不丢草稿。
- [x] 运行 UI 回归观察 RED，再编辑真源和主题 CSS；原厂商卡面不改。
- [x] 合成并验证源/产物一致；跑三项新回归、旧卡册/宿主/统计回归和完整 acceptance，逐项记录真实失败与基线区别。
- [x] 独立代码审查与渲染检查 320/390/768/1280 深浅、长名/键盘/错误状态；修复实际发现。
- [x] 将精确源码补丁同步主检出，保留卡面 dirty 工作；重新合成当前卡面版本的客户端，不复制隔离工作树旧卡面产物。
- [x] 核对两个 profile 链接无需重装；说明 Host 重启后可在卡册里由用户保存 `hungerg → Step`。不绕过当前页面鉴权直接改真实 profile 文件。

## 执行结果

- 核心归属测试 11 checks、既有 tier-core 20 checks、Host mapping、Node host-scan、cards-host、UI mapping 与 cards-ui 全通过；Electron mapping-host、host-scan 均 PASS。
- 真实 React StrictMode + 临时会话与隔离 profile 的 mapping 浏览器测试 PASS：完整名称精确保存，HungerG 不受影响，重启宿主注册后恢复映射，撤销生效；320/390/768/1280 深浅 8 张截图无横向溢出，窄屏控件字体 ≥16px、触控高度 ≥44px，键盘焦点到保存控件。
- `lib/client.js` 已从当前插件卡面版本的 build/body.js、panel.css、cards/build.cjs 重合成；与 build/client.new.js SHA 一致，产物包含新归属 UI；没有从隔离旧卡面覆盖现役客户端。
- 独立 reviewer mapping-review 最终无 Critical/Important。依其指出删除 Windows rename 失败后的原地覆盖降级，并加入 `tests/atomic-write.cjs` RED→GREEN；失败保留旧文件，临时候选留存，成功 rename 替换。
- 主检出实际插件已包含修改；两个 profile 的 package.json / pnpm-lock / node_modules junction 已核对同一链接；无重装或写 profile 操作。Host 代码需 DSH 重启后加载；默认没有对 hungerg 预设映射，用户需在新功能中亲自选 Step 并保存。
- 实际静态 acceptance 42 PASS / 1 FAIL。该次只有既有 `cards-model-sync.cjs` 中 `gpt-tiers.css` 哈希不匹配：当前未提交 GPT 卡面素材 hash `7f063d…` 与测试锁定 hash `67042c…` 不同。随后完整实际 acceptance 46 PASS / 1 FAIL；唯一失败为既有 `upgrade-sweep-browser.cjs` 门禁，其他模型归属、Host、静态、浏览器与真实 React 检查均 PASS。隔离工作树中观察到该门禁的升级扫光像素越界断言失败；实际源码单独重跑升级扫光浏览器测试为 PASS，根因尚未定位，不能据单独通过声称完整套件全绿。实际源码的映射专属浏览器测试 PASS，独立截图及隔离测试日志留在 `.agents/worktrees/manual-model-families/.superpowers/sdd/2026-12-09-manual-model-family-mapping/`，为 git-ignore scratch。
- 实际 web/desktop 包清单、锁文件、链接均指向同一个插件源码。已生成的实际客户端包含模型归属面板；没有动真实 profile 的 `usage-stats-cards.json`，因此 Hungerg 尚无预设映射。用户需进入卡册打开“模型归属”，亲自将 `hungerg` 选为 Step 并保存；其他匿名名称不受影响。
- Host 代码已同步到实际插件目录，需在 DSH 下一次重启时加载；当前会话不重启宿主、不直接经不授权的 API 写入 profile 映射。
