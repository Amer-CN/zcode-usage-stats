#!/bin/bash
# 验收脚本：一条命令跑完所有检查
cd "$(dirname "$0")/.." || exit 1
node build/assemble.cjs >/dev/null 2>&1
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
node tests/drilldown-ui.cjs >/dev/null 2>&1; chk $? "模型下钻 / 四桶 / 分页 / 快照与逐级返回"
node tests/session-title-core.cjs >/dev/null 2>&1; chk $? "宿主会话标题提取 / 回退 / 安全路径 / 去重 / 容错"

echo "=== 9. Token 显示格式 ==="
node tests/token-format.cjs >/dev/null 2>&1; chk $? "紧凑 Token 格式与显示调用点审计"

echo "=== 10. 模型卡册 ==="
node tests/cards-model-sync.cjs >/dev/null 2>&1; chk $? "GPT 与新版 Claude 接入 / 原图 / 材质顺序 / 素材路由"
node tests/claude-five-tier.cjs >/dev/null 2>&1; chk $? "Claude 五级定稿 / B 构图 / 素材校验 / 低级留框与 UR 羽化"
node tests/card-viewport-core.cjs >/dev/null 2>&1; chk $? "卡面投影拒绝无效齐次坐标并保留有效裁切"
node tests/tier-core.cjs >/dev/null 2>&1; chk $? "等级门槛 adaptive-v1（归并 / B·d·e / 逐级手动 / 只升不降）"
node tests/cards-host.cjs >/dev/null 2>&1; chk $? "宿主升级接口 / 并发 / 重启持久化 / 素材白名单 / 信任栅栏"
node tests/cards-ui.cjs >/dev/null 2>&1; chk $? "卡册页签 / 待制作卡面禁止升级 / 空态 / 旧宿主"
node tests/model-mapping-core.cjs >/dev/null 2>&1; chk $? "匿名模型按精确 ID 独立 / 手动归属 / 卡级迁移"
node tests/model-mapping-host.cjs >/dev/null 2>&1; chk $? "模型归属接口 / 校验 / 持久化 / 撤销 / 信任栅栏"
node tests/atomic-write.cjs >/dev/null 2>&1; chk $? "状态文件 rename 失败不覆盖旧副本"
node tests/model-mapping-ui.cjs >/dev/null 2>&1; chk $? "卡册手动选择 / 无推断 / 搜索 / 保存撤销 / 失败重试"
if [ -n "$SKIP_BROWSER" ]; then echo "  SKIP 卡面浏览器验证（SKIP_BROWSER）"; else
node tests/cards-browser.cjs >/dev/null 2>&1; chk $? "卡面五级 / 320–1280 / 取出与 Escape / 样式隔离 / 卸载释放（Chromium）"; fi

echo "=== 11. 前端界面与真实 React 验收 ==="
node tests/frontend-ui.cjs >/dev/null 2>&1; chk $? "右上角维度切换 / 真实会话排行 / 双向原位下钻 / 快照换代"
if [ -n "$REACT_DIR" ] || [ -n "$CARD_REACT_DIR" ]; then
  node tests/frontend-browser.cjs >/dev/null 2>&1; chk $? "统计与卡册 320–1280 明暗 / 键盘 / 数据表 / 下钻 / 升级 / 空态"
  node tests/upgrade-sweep-browser.cjs >/dev/null 2>&1; chk $? "升级扫光实际边界 / 像素裁切 / UR 双遍 / 回位 / 重播 / 减少动态"
  node tests/model-mapping-browser.cjs >/dev/null 2>&1; chk $? "人工模型归属 / 键盘 / 保存重载 / 撤销 / 明暗与 320–1280"
else
  echo "  SKIP 前端真实 React 验收（设置 REACT_DIR 或 CARD_REACT_DIR 启用）"
fi

# 收尾：把预览恢复成默认（有新版本）状态，避免验收跑完留下 NO_UPDATE 的产物
W=410 node tests/harness.cjs >/dev/null 2>&1

echo
echo "总计: $pass 通过, $fail 失败"
[ $fail -eq 0 ] && echo "验收通过" || echo "验收失败"
exit $fail
