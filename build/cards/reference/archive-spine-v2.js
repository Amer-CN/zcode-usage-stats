/* Isolated composition study. The existing adapter still owns every input,
 * animation, material response and pose. New labels join its plane table. */
(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  const depthOf = card.depthOf;
  const depths = Object.freeze({ archiveBrand: 20, archiveName: 20, archiveGrade: 36, archiveReadout: 18, archiveFoot: 18, archiveTrace: 12 });
  const logo = '<span class="archive-logo" aria-hidden="true"></span>';
  const tide = '<svg class="archive-tide" viewBox="0 0 23 18" aria-hidden="true"><path d="M2 6c5-5 10-5 15-1M3 12c5-4 10-4 15 0"/><circle cx="20" cy="3" r="1.3"/></svg>';
  const facesOf = material => [
    { key: 'archiveBrand', thickness: .3, html: `<span class="archive-brand" data-critical="brand">${logo}<span>${material.brand}</span></span>` },
    { key: 'archiveName', thickness: .35, html: `<span class="archive-name" data-critical="name" data-signature="${material.signature}">${material.nickname}</span>` },
    { key: 'archiveGrade', thickness: .65, html: '<span class="archive-grade" data-critical="grade"><b>UR</b><span>传说</span></span>' },
    { key: 'archiveReadout', thickness: .3, html: `<span class="archive-reading"><span class="archive-reading-label" data-critical="label">${tide}<span>累计 TOKEN</span></span><strong data-critical="value" aria-label="223.41 亿"><span class="archive-number" aria-hidden="true"><span class="archive-digit">2</span><span class="archive-digit">2</span><span class="archive-digit">3</span><span class="archive-decimal">.</span><span class="archive-digit">4</span><span class="archive-digit">1</span></span><span class="archive-unit" aria-hidden="true">亿</span></strong></span>` },
    { key: 'archiveFoot', thickness: .25, html: `<span class="archive-foot"><span data-critical="serial">${material.serial}</span><span data-critical="sample">示例用量</span></span>` },
    { key: 'archiveTrace', thickness: .2, html: '<span class="archive-trace" aria-hidden="true"><svg viewBox="0 0 42 91"><path d="M24 0v84m-3-5 3 5 3-5"/></svg></span>' }
  ];

  card.depthOf = (composition, plane) => plane === 'front' ? 36 : depths[plane] ?? depthOf(composition, plane);
  card.mountCard = (root, main) => {
    mount(root, main);
    const material = card.materialOf(root.dataset.model);
    const scene = root.querySelector('.scene');
    scene.querySelectorAll('.identity-plane,.subtitle-plane,.insignia-plane,.ledger-plane,.serial-plane,.back-type-plane').forEach(node => node.remove());
    facesOf(material).forEach(face => {
      const plane = document.createElement('span');
      plane.className = `plane archive-plane archive-${face.key}-plane`;
      plane.dataset.plane = face.key;
      plane.dataset.thickness = String(face.thickness);
      plane.innerHTML = face.html;
      const slice = document.createElement('span');
      slice.className = 'layer-slice';
      slice.inert = true;
      slice.setAttribute('aria-hidden', 'true');
      slice.style.setProperty('--slice-z', `${-face.thickness}px`);
      slice.style.setProperty('--slice-light', '.64');
      const contour = plane.firstElementChild.cloneNode(true);
      [contour, ...contour.querySelectorAll('*')].forEach(node => node.removeAttribute('data-critical'));
      slice.appendChild(contour);
      plane.appendChild(slice);
      scene.appendChild(plane);
    });
    const shade = document.createElement('span');
    shade.className = 'archive-stock-shade';
    shade.setAttribute('aria-hidden', 'true');
    scene.querySelector('.background-plane').appendChild(shade);
    root.querySelector('.card-controller').setAttribute('aria-label', `${material.brand} ${material.nickname}，UR 传说，223.41 亿累计 TOKEN，示例用量。`);
    root.dataset.archiveReady = 'true';
    return root;
  };
  window.ArchiveSpine = Object.freeze({ version: 'spatial-study-2', depths });
})();
