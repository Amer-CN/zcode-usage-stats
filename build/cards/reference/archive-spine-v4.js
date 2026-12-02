/* A visible rainbow rim and a deliberately bounded foreground nameplate.
 * This supersedes the quiet silver rim and the rejected pseudo-integral foot. */
(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  function contours(plane, faces, thickness) {
    for (const portion of [1, .5]) {
      const slice = document.createElement('span');
      slice.className = 'layer-slice';
      slice.inert = true;
      slice.setAttribute('aria-hidden', 'true');
      slice.style.setProperty('--slice-z', `${-thickness * portion}px`);
      slice.style.setProperty('--slice-light', String(.64 + (1 - portion) * .1));
      faces.forEach(face => slice.appendChild(face.cloneNode(true)));
      plane.appendChild(slice);
    }
  }
  card.mountCard = (root, main) => {
    mount(root, main);
    root.classList.add('rainbow-study');
    const scene = root.querySelector('.scene');
    const frame = scene.querySelector('.frame-plane');
    frame.innerHTML = '<span class="ur-rim"></span><span class="ur-inner"></span><span class="ur-foil optical" aria-hidden="true"></span><span class="ur-rim-light optical" aria-hidden="true"></span>';
    contours(frame, [...frame.children].filter(node => !node.matches('.optical')), 1.4);
    const plaque = scene.querySelector('[data-plane="archiveLedge"]');
    plaque.classList.add('usage-plaque-plane');
    plaque.innerHTML = '<span class="usage-plaque"></span>';
    contours(plaque, [plaque.firstElementChild], 1.1);
    root.querySelector('.card-controller').setAttribute('aria-label', 'DeepSeek 鲸鱼娘 UR 收藏卡，累计 TOKEN 223.41 亿，示例用量。');
    root.dataset.collectibleReady = 'true';
    return root;
  };
  window.RainbowCollectible = Object.freeze({version:'ur-collectible-1',depth:1.2,cutY:448.444444,plaque:Object.freeze({left:22,right:318,top:392,bottom:462,radius:8,z:34})});
})();
