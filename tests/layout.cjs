/* 预览页与几何断言共用的宽度换算。
 * .ust-page 的 padding / max-width 决定了图表真正能用的宽度，
 * 两处必须用同一个公式，否则预览看着没事、断言却在量错的盒子。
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
