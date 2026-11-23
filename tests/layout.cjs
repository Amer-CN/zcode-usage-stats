/* 预览页与几何断言共用的宽度换算。
 * .ust-page 用「版心 1184 + 两侧 max(28px, (100% - 1184px) / 2)」实现居中，
 * 等价于内容列封顶 1240（含 padding 56）；两处必须用同一个公式，
 * 否则预览看着没事、断言却在量错的盒子。
 */
const PAGE_MAX = 1240;
const PAGE_PAD_X = 28;

function pageWidth(width) {
  return Math.min(width, PAGE_MAX);
}

function contentWidth(width) {
  return pageWidth(width) - PAGE_PAD_X * 2;
}

module.exports = { PAGE_MAX, PAGE_PAD_X, pageWidth, contentWidth };
