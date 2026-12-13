#!/bin/bash
# 验收脚本：一条命令跑完所有检查
cd "$(dirname "$0")/.." || exit 1
node build/cards/check.cjs || exit $?
node build/assemble.cjs >/dev/null 2>&1
node tests/cards-client-sync.cjs || exit $?
pass=0; fail=0
chk() { if [ "$1" = "0" ]; then echo "  PASS $2"; pass=$((pass+1)); else echo "  FAIL $2"; fail=$((fail+1)); fi }

echo "=== 1. 语法 ==="
node --check lib/client.js >/dev/null 2>&1; chk $? "client.js 语法"
node --check lib/index.mjs >/dev/null 2>&1; chk $? "index.mjs 语法"

echo "=== 2. 部署一致性 ==="
diff -q build/client.new.js lib/client.js >/dev/null 2>&1; chk $? "工作区源 = 部署文件"

echo "=== 3. 几何断言（热力图三档 × 多宽度，含整页宽屏）==="
for m in daily weekly cumulative; do
  for w in 320 410 620 900 1280; do
    W=$w HEAT_MODE=$m node tests/assert.cjs >/dev/null 2>&1
    chk $? "热力图 $m @ ${w}px"
  done
done

echo "=== 4. WCAG 对比度 ==="
node tests/contrast.cjs >/dev/null 2>&1; chk $? "明暗两套文字对比度"
node tests/preset-conformance.cjs >/dev/null 2>&1; chk $? "custom 多彩色板（对比度+可分辨度+INK_BOOST）"

echo "=== 5. 彩色断言 ==="
W=410 node tests/assert.cjs 2>&1 | grep -qE "PASS 每个模型的柱段只用一种类目色" && W=410 node tests/assert.cjs 2>&1 | grep -qE "全部几何断言通过"
chk $? "类目色接入三图 + 全部几何断言"
node tests/model-colors.cjs >/dev/null 2>&1; chk $? "同屏 ≤4 色相 + 灰色其他 / 色槽跟模型 / 三处同色 / 图例聚焦"
node tests/tier-viewer.cjs >/dev/null 2>&1; chk $? "历史卡面查看器 / 已获得等级切换 / 重播入口"

echo "=== 6. 侧栏入口与更新检查契约 ==="
node tests/slots.cjs >/dev/null 2>&1; chk $? "侧栏入口 / main 整页 / 不再占用设置页"
node tests/version-core.cjs >/dev/null 2>&1; chk $? "版本比较与更新判定"
node tests/version-cache-race.cjs; chk $? "版本缓存并发初始化 / 坏缓存与网络失败"
node tests/update-bar-copy.cjs; chk $? "更新指令复制反馈 / 最新请求 / 卸载保护"

echo "=== 7. 整页渲染（版本号 / 更新条 / 宽屏环图）==="
W=1280 node tests/harness.cjs >/dev/null 2>&1
grep -q 'ust-donut-wrap is-wide' tests/preview-dark-1280.html; chk $? "宽屏：环图与模型清单并排"

W=410 node tests/harness.cjs >/dev/null 2>&1
grep -q 'class="ust-ver"' tests/preview-dark-410.html && grep -q 'class="ust-update"' tests/preview-dark-410.html
chk $? "页脚版本号 + 更新条"

NO_UPDATE=1 W=410 node tests/harness.cjs >/dev/null 2>&1
if grep -q 'class="ust-update"' tests/preview-dark-410.html; then chk 1 "已是最新时不显示更新条"; else chk 0 "已是最新时不显示更新条"; fi

echo "=== 8. 纯函数口径与下钻交互 ==="
node tests/usage-core.cjs >/dev/null 2>&1; chk $? "纯函数 usage-core（解析 / 账本 / 迁移 / 分页）"
node --test tests/legacy-identity.cjs; chk $? "无ID历史独立保留 / 同路径身份升级 / 重复历史告警"
node tests/drilldown-ui.cjs >/dev/null 2>&1; chk $? "模型下钻 / 四桶 / 分页 / 快照与逐级返回"
node tests/session-title-core.cjs >/dev/null 2>&1; chk $? "宿主会话标题提取 / 回退 / 安全路径 / 去重 / 容错"
node tests/scan-stability.cjs; chk $? "目录发现失败保留 / 恢复 / 无快照扫描冷却"
node --test tests/persistence-recovery.cjs; chk $? "账本快照提交点 / 写盘故障 / 重启恢复 / 旧格式冲突保护"
node --test tests/canonical-retention.cjs; chk $? "权威源删后历史保留 / 同源修订 / 路径身份重映射"
node tests/host-route-lifecycle.cjs; chk $? "宿主路由卸载释放 / 重挂 / 注册失败清理"
node tests/host-auth-compat.cjs; chk $? "新版Peer认证兼容 / owner权限 / 旧信任栅栏"
node tests/dsh-compat-gate-regression.cjs; chk $? "安装版兼容门禁调度 / 缺失配置 / 失败传播"
node tests/dsh-compat-gate.cjs; chk $? "安装版DSH认证与路由生命周期（无运行时显式跳过）"

echo "=== 9. Token 显示格式 ==="
node tests/token-format.cjs >/dev/null 2>&1; chk $? "紧凑 Token 格式与显示调用点审计"

echo "=== 10. 模型卡册 ==="
node tests/cards-gate-scheduler.cjs; chk $? "卡面基础门禁 + 独立 React 门禁"
node tests/claude-five-tier.cjs >/dev/null 2>&1; chk $? "Claude 五级定稿 / B 构图 / 素材校验 / 低级留框与 UR 羽化"
node tests/card-viewport-core.cjs >/dev/null 2>&1; chk $? "卡面投影拒绝无效齐次坐标并保留有效裁切"
node --test tests/card-runtime-lifecycle.cjs tests/card-material-lifecycle.cjs tests/card-touch-lifecycle.cjs; chk $? "卡面材质销毁 / 迟到结果 / 触摸兼容点击 / 动画生命周期"
node tests/tier-core.cjs >/dev/null 2>&1; chk $? "等级门槛 adaptive-v1（归并 / B·d·e / 逐级手动 / 只升不降）"
node tests/cards-host.cjs >/dev/null 2>&1; chk $? "宿主升级接口 / 并发 / 重启持久化 / 素材白名单 / 信任栅栏"
node tests/cards-ui.cjs >/dev/null 2>&1; chk $? "卡册页签 / 待制作卡面禁止升级 / 空态 / 旧宿主"
node tests/model-mapping-core.cjs >/dev/null 2>&1; chk $? "匿名模型按精确 ID 独立 / 手动归属 / 卡级迁移"
node tests/model-mapping-host.cjs >/dev/null 2>&1; chk $? "模型归属接口 / 校验 / 持久化 / 撤销 / 信任栅栏"
node tests/atomic-write.cjs >/dev/null 2>&1; chk $? "状态文件 rename 失败不覆盖旧副本"
node tests/model-mapping-ui.cjs >/dev/null 2>&1; chk $? "卡册手动选择 / 无推断 / 搜索 / 保存撤销 / 失败重试"
# 卡面浏览器模式由 cards-gate-scheduler.cjs 调度；React 配置不减少基础套件。

echo "=== 11. 前端界面与真实 React 验收 ==="
node tests/frontend-ui.cjs >/dev/null 2>&1; chk $? "右上角维度切换 / 真实会话排行 / 双向原位下钻 / 快照换代"
# Real React suites are included in cards-gate-scheduler.cjs when configured; its failures propagate.

# 收尾：把预览恢复成默认（有新版本）状态，避免验收跑完留下 NO_UPDATE 的产物
W=410 node tests/harness.cjs >/dev/null 2>&1

echo
echo "总计: $pass 通过, $fail 失败"
[ $fail -eq 0 ] && echo "验收通过" || echo "验收失败"
exit $fail
