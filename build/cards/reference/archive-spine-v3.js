/* Extends the approved information study without another input controller. */
(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  const depthOf = card.depthOf;
  const depths = Object.freeze({ archiveLedge: 34, archiveReadout: 34.35, archiveFoot: 34.35 });
  const shape = '<span class="silver-ledge-face"><span class="silver-ledge-lip"></span></span><span class="silver-return-axis"><span class="silver-ledge-return"></span></span>';

  function addContours(plane, faces, thickness) {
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

  card.depthOf = (composition, plane) => depths[plane] ?? depthOf(composition, plane);
  card.mountCard = (root, main) => {
    mount(root, main);
    root.classList.add('silver-study');
    // The role name is expressive: foreground ink when flat, behind the art in 3D.
    root.querySelector('[data-critical="name"]').dataset.occlusion = 'intentional';
    root.querySelectorAll('.archive-grade>span').forEach(label => label.remove());
    const scene = root.querySelector('.scene');
    const frame = scene.querySelector('.frame-plane');
    frame.innerHTML = '<span class="silver-cut"></span><span class="silver-inner"></span><span class="silver-iris optical" aria-hidden="true"></span>';
    frame.dataset.thickness = '1.4';
    addContours(frame, [...frame.children].filter(face => !face.matches('.optical')), 1.4);

    const ledge = document.createElement('span');
    ledge.className = 'plane archive-ledge-plane';
    ledge.dataset.plane = 'archiveLedge';
    ledge.dataset.thickness = '1.1';
    ledge.setAttribute('aria-hidden', 'true');
    ledge.innerHTML = shape;
    addContours(ledge, [ledge.querySelector('.silver-ledge-face')], 1.1);
    // Equal-Z (flat) painting must still keep the ink on the foreground foot.
    scene.insertBefore(ledge, scene.querySelector('[data-plane="archiveReadout"]'));
    scene.insertBefore(scene.querySelector('[data-plane="archiveTrace"]'), scene.querySelector('.character-plane'));
    scene.querySelector('.archive-stock-shade')?.remove();
    root.querySelector('.card-controller').setAttribute('aria-label', '铂银切边与前景底沿设计稿：DeepSeek 鲸鱼娘，UR，223.41 亿累计 TOKEN 示例用量。平面时角色名位于人物前方，立体时人物局部遮挡角色名；人物下部延伸到实体卡底后方。拖拽或用方向键改变视角，Escape 回正。');
    root.dataset.silverReady = 'true';
    return root;
  };
  window.SilverLedge = Object.freeze({ version: 'silver-rim-foreground-1', depths, cutY: 448.444444, ledge: Object.freeze({left:9,right:331,top:393,bottom:461,z:34,returnY:469,returnZ:14}) });
})();
