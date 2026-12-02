/* Shared card model for the local, nonproduction model-card demos.
 * One card markup, the tier table, pose-driven light variables and runtime
 * material masks. VanillaTilt still owns rotation; input lives in model-card-depth.js.
 * Full artwork attribution: ../THIRD_PARTY_NOTICES.md.
 */
(() => {
  'use strict';
  // Six tiers, low to high. N–SR share the window composition, SSR–UR the full
  // art one, and PR is the limited card above the standard ladder.
  const TIERS = [
    { code: 'N', name: '普通', comp: 'window', foot: 'MATTE', note: '哑光卡身，人物收在画窗内。' },
    { code: 'R', name: '稀有', comp: 'window', foot: 'HOLO', note: '画窗内单色全息膜与斜纹。' },
    { code: 'SR', name: '超稀有', comp: 'window', foot: 'DICHROIC', note: '双色镭射卡身，画窗紫色全息。' },
    { code: 'SSR', name: '史诗', comp: 'fullart', foot: 'GOLD FOIL', note: '全图背景，金箔光带与放射纹。' },
    { code: 'UR', name: '传说', comp: 'fullart', foot: 'STAR CROWN', note: '彩虹膜、星轨与王冠，常规最高档。' },
    { code: 'PR', name: '虹耀', comp: 'crossing', foot: 'PRISMATIC', note: '限定：人物越框，虹彩双环、鲸鱼标志箔纹与珍珠反光。' }
  ];
  // Plane depths in px at 1.0× strength. Window and full-art keep the character
  // behind its frame; only the crossing composition brings it in front.
  const DEPTHS = {
    window: { background: 0, distant: 0, foil: 1, backType: 0, frame: 7, serial: 7, subtitle: 9, character: 3, identity: 9, insignia: 11, ledger: 12 },
    fullart: { background: 0, distant: 3, foil: 4, backType: 6, frame: 13, serial: 14, subtitle: 16, character: 9, identity: 20, insignia: 22, ledger: 24 },
    crossing: { background: 0, distant: 4, foil: 6, backType: 10, frame: 14, serial: 18, subtitle: 20, character: 32, identity: 36, insignia: 40, ledger: 44 }
  };
  // Optical layers are never copied into thickness slices.
  const OPTICAL = '.optical,.holo-card__sparkle,.directional-sheen,.etched-foil';
  const tierOf = code => TIERS.find(tier => tier.code === code) || TIERS[TIERS.length - 1];
  const depthOf = (comp, plane) => {
    const table = DEPTHS[comp] || DEPTHS.crossing;
    return plane === 'front' ? table.ledger : table[plane] || 0;
  };

  function cardMarkup(main) {
    const id = name => (main ? ` id="${name}"` : '');
    // The face ellipse (normalized cx cy rx ry) belongs to this artwork; it keeps reflections off the face.
    const art = `<img class="character"${id('character')} src="deepseek-classic-cutout.png" width="1152" height="2048" alt="${main ? '经典蓝发鲸鱼娘：鳍耳、鲸尾和蓝白女仆长裙，一手提裙、一手摊开' : ''}" draggable="false" data-face="0.4896 0.1602 0.0817 0.0553">`;
    return `<span class="card-presenter"><span class="card-popover-rotation"><span class="card-scale"${id('cardScale')}><button class="card-controller"${id('card')} type="button" aria-describedby="cardHelp" aria-expanded="false"><span class="scene"${id('scene')}>`+
      '<span class="plane background-plane" data-plane="background" data-thickness="3.2"><span class="card-stock"></span><span class="world-clip"><span class="sea-world"></span><span class="distant-orb"></span><span class="sea-stars"></span><span class="background-finish optical" aria-hidden="true"><span class="holo-card__sparkle"></span><span class="directional-sheen"></span><span class="window-scan"></span></span></span></span>' +
      '<span class="plane distant-plane" data-plane="distant" data-thickness="0.5" aria-hidden="true"><span class="whale-relief optical"></span><span class="water-emboss optical"></span><span class="constellation"></span><span class="water-orbit orbit-one"></span><span class="water-orbit orbit-two"></span></span>' +
      '<span class="plane foil-plane" data-plane="foil" data-thickness="0.4" aria-hidden="true"><span class="foil-clip"><span class="etched-foil"></span><span class="laser-grating optical"></span><span class="foil-band optical"></span></span><span class="foil-glints optical"></span></span>' +
      '<span class="plane back-type-plane" data-plane="backType" data-thickness="0.7" aria-hidden="true"><span class="back-type">DEEP<br>SEEK</span></span>' +
      '<span class="plane frame-plane" data-plane="frame" data-thickness="1.8" aria-hidden="true"><span class="outer-frame"></span><span class="frame-finish optical"><span class="holo-card__sparkle"></span></span><span class="art-window"></span><span class="frame-notch notch-left"></span><span class="frame-notch notch-right"></span></span>' +
      '<span class="plane identity-plane" data-plane="identity" data-thickness="1.4"><span class="identity"><span class="brand-lockup"><span class="brand-icon" aria-hidden="true"></span><strong>DeepSeek</strong><span class="edition">MODEL COLLECTION</span></span><span class="model-tag">鲸鱼娘</span></span></span>' +
      `<span class="plane character-plane" data-plane="character" data-thickness="1.6"><span class="character-art">${art}<span class="character-finish optical" aria-hidden="true"><span class="holo-card__sparkle"></span><span class="directional-sheen"></span></span><span class="character-pearl optical" aria-hidden="true"></span><span class="character-gloss optical" aria-hidden="true"></span></span></span>` +
      '<span class="plane subtitle-plane" data-plane="subtitle" data-thickness="0.7" aria-hidden="true"><span class="signature">DeepSeek · CLASSIC</span></span>' +
      '<span class="plane insignia-plane" data-plane="insignia" data-thickness="1.6"><span class="rarity"><b></b><small></small></span></span>' +
      '<span class="plane ledger-plane" data-plane="ledger" data-thickness="2"><span class="ledger"><span class="ledger-total"><small>累计 TOKEN</small><strong>223.41<span>亿</span></strong></span><span class="ledger-meta"><span>示例用量</span><span class="ledger-note"></span></span></span></span>' +
      '<span class="plane serial-plane" data-plane="serial" data-thickness="0.6"><span class="serial"><span class="serial-mark">DS · 001</span><span class="serial-finish"></span></span></span>' +
      `<span class="depth-probe"${id('probeBack')} data-plane="background" aria-hidden="true"></span><span class="depth-probe"${id('probeFront')} data-plane="front" aria-hidden="true"></span>` +
      '</span></button></span></span></span>';
  }

  function buildThickness(scene) {
    scene.querySelectorAll('.plane[data-thickness]').forEach(plane => {
      const faces = Array.from(plane.children);
      const thickness = Number(plane.dataset.thickness);
      const count = thickness > 3 ? 4 : thickness >= 1 ? 2 : 1;
      for (let index = count; index >= 1; index -= 1) {
        const slice = document.createElement('span');
        slice.className = 'layer-slice';
        slice.setAttribute('aria-hidden', 'true');
        slice.inert = true;
        slice.style.setProperty('--slice-z', `${-thickness * index / count}px`);
        slice.style.setProperty('--slice-light', String(.54 + (1 - index / count) * .14));
        faces.forEach(face => {
          if (face.matches(OPTICAL)) return;
          const copy = face.cloneNode(true);
          copy.querySelectorAll(OPTICAL).forEach(effect => effect.remove());
          // The original face owns identity, labels and input. Copies are only
          // contour material, never extra accessible text or duplicate IDs.
          [copy, ...copy.querySelectorAll('*')].forEach(node => {
            ['id', 'data-plane', 'aria-label', 'aria-labelledby', 'aria-describedby', 'tabindex'].forEach(name => node.removeAttribute(name));
            if (node.tagName === 'IMG') node.alt = '';
          });
          slice.appendChild(copy);
        });
        plane.appendChild(slice);
      }
    });
  }

  // Tier text also lives in the thickness copies, so every match is updated.
  function applyTier(root, code) {
    const tier = tierOf(code);
    const each = (selector, write) => root.querySelectorAll(selector).forEach(write);
    root.dataset.tier = tier.code;
    root.dataset.comp = tier.comp;
    each('.rarity', node => { node.dataset.len = String(tier.code.length); });
    each('.rarity b', node => { node.textContent = tier.code; });
    each('.rarity small', node => { node.textContent = tier.name; });
    each('.ledger-note', node => { node.textContent = tier.code === 'PR' ? '未解锁试装' : '等级样张'; });
    each('.serial-finish', node => { node.textContent = `${tier.foot} / ${tier.code === 'PR' ? 'LIMITED' : tier.comp === 'window' ? 'WINDOW' : 'FULL ART'}`; });
    const state = tier.code === 'PR' ? 'PR 虹耀未解锁限定样张' : `${tier.code} ${tier.name}样张`;
    root.querySelector('.card-controller').setAttribute('aria-label', `DeepSeek 经典鲸鱼娘闪卡，${state}，可拖拽或用方向键改变视角，按 Escape 回正`);
    return tier;
  }

  function labelSample(root) {
    if (root.dataset.displayTier !== 'UR') return;
    const each = (selector, write) => root.querySelectorAll(selector).forEach(write);
    each('.rarity', node => { node.dataset.len = '2'; });
    each('.rarity b', node => { node.textContent = 'UR'; });
    each('.rarity small', node => { node.textContent = '传说'; });
    each('.ledger-note', node => { node.textContent = '材质对照'; });
    each('.serial-finish', node => { node.textContent = 'PRISMATIC / UR'; });
    root.querySelector('.card-controller').setAttribute('aria-label', 'DeepSeek 经典鲸鱼娘 UR 传说材质样张，可拖拽或用方向键改变视角，按 Escape 回正');
  }

  function addEnergy(root) {
    const foil = root.querySelector('.foil-plane');
    const distant = root.querySelector('.distant-plane');
    const energyField = document.createElement('span');
    energyField.className = 'energy-field optical';
    energyField.setAttribute('aria-hidden', 'true');
    foil.appendChild(energyField);
    ['energy-motes', 'energy-trail'].forEach(name => {
      const node = document.createElement('span');
      node.className = `${name} optical`;
      node.setAttribute('aria-hidden', 'true');
      energyField.appendChild(node);
    });
    const crest = document.createElement('span');
    crest.className = 'energy-crest optical';
    crest.setAttribute('aria-hidden', 'true');
    distant.appendChild(crest);
  }

  function mountCard(root, main = false) {
    root.innerHTML = cardMarkup(main);
    root.dataset.model ||= 'deepseek';
    applyTier(root, root.dataset.tier);
    labelSample(root);
    buildThickness(root.querySelector('.scene'));
    // Added after slices so the optional fantasy layer never becomes card thickness.
    if (root.dataset.finish === 'energy') addEnergy(root);
    return root;
  }

  // One light for every material: bands move against the pointer, the rim
  // light and glints sit on the pointer side and grow with the tilt.
  function writeLight(target, x, y) {
    const px = x - .5;
    const py = y - .5;
    const distance = Math.min(1, Math.hypot(px, py) * 2);
    const edge = Math.atan2(px, -py);
    const glint = phase => (Math.max(0, Math.cos(edge - phase)) ** 6 * distance).toFixed(3);
    const style = target.style;
    style.setProperty('--mx', `${(x * 100).toFixed(2)}%`);
    style.setProperty('--my', `${(y * 100).toFixed(2)}%`);
    style.setProperty('--px', px.toFixed(4));
    style.setProperty('--py', py.toFixed(4));
    style.setProperty('--distance', distance.toFixed(4));
    style.setProperty('--edge', `${(edge * 180 / Math.PI).toFixed(2)}deg`);
    style.setProperty('--g1', glint(-.6));
    style.setProperty('--g2', glint(1.5));
    style.setProperty('--g3', glint(3.6));
  }

  const smooth = (from, to, value) => {
    const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  // White lines become opaque mask pixels; black fill stays transparent.
  async function alphaUrl(context, canvas, image) {
    for (let index = 0; index < image.data.length; index += 4) {
      image.data[index + 3] = image.data[index];
      image.data[index] = image.data[index + 1] = image.data[index + 2] = 255;
    }
    context.putImageData(image, 0, 0);
    // Keep inherited CSS values short: data URLs make every light/clip update
    // carry hundreds of KB through style recalculation. The PNG pixels are identical.
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => {
      if (value) resolve(value);
      else reject(new Error('Cannot encode reflectance mask'));
    }, 'image/png'));
    return URL.createObjectURL(blob);
  }
  // Reflectance masks at the artwork's own aspect: pearl for white fabric,
  // gloss for blue hair and the dark dress. Skin and the face never reflect.
  async function reflectanceMasks(image) {
    const width = 360;
    const height = 640;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const source = context.getImageData(0, 0, width, height).data;
    const [faceX, faceY, faceRx, faceRy] = (image.dataset.face || '0 0 0 0').split(' ').map(Number);
    const pearl = context.createImageData(width, height);
    const gloss = context.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const alpha = source[index + 3] / 255;
        if (!alpha) continue;
        const r = source[index] / 255, g = source[index + 1] / 255, b = source[index + 2] / 255;
        const value = Math.max(r, g, b);
        const saturation = value ? (value - Math.min(r, g, b)) / value : 0;
        const skin = smooth(.03, .09, r - b) * smooth(.45, .62, value) * smooth(.04, .08, saturation) * (1 - smooth(.5, .62, saturation)) * (r >= g ? 1 : .3);
        const white = smooth(.7, .86, value) * (1 - smooth(.1, .22, saturation)) * (1 - skin);
        const blue = smooth(.02, .1, b - r) * (1 - white) * (1 - skin);
        const face = faceRx ? Math.hypot((x / width - faceX) / faceRx, (y / height - faceY) / faceRy) : 9;
        const keep = alpha * smooth(1, 1.3, face);
        pearl.data[index] = 255 * white * keep;
        // White folds take a little of the gloss band too, so satin and hair shine together.
        gloss.data[index] = 255 * Math.min(1, blue * (.25 + .75 * smooth(.3, .85, value)) + white * .45) * keep;
      }
    }
    const pearlUrl = await alphaUrl(context, canvas, pearl);
    try {
      return { pearl: pearlUrl, gloss: await alphaUrl(context, canvas, gloss) };
    } catch (error) {
      URL.revokeObjectURL(pearlUrl);
      throw error;
    }
  }
  // Masks are shared by every card on the page. A file:// page cannot read
  // the artwork's pixels, so it keeps the earlier character sheen instead.
  // Exact-model marks are local decorative assets. A missing model keeps the plain foil.
  const MODEL_MATERIALS = {
    deepseek: {
      mark: 'deepseek-fish-logo-pattern.svg',
      relief: 'deepseek-fish-logo.svg'
    }
  };
  let maskGeneration = 0, maskUrls = [], materialImage;
  function installMaterials() {
    const root = document.documentElement;
    const model = document.querySelector('[data-card-unit]')?.dataset.model || 'deepseek';
    const material = MODEL_MATERIALS[model];
    root.style.setProperty('--model-mark', material ? `url("${material.mark}")` : 'none');
    root.style.setProperty('--model-relief', material ? `url("${material.relief}")` : 'none');
    root.dataset.modelMark = material ? model : 'plain';
    const image = document.querySelector('img.character') || materialImage;
    if (!image) return;
    materialImage = image;
    const generation = ++maskGeneration;
    const build = async () => {
      try {
        const masks = await reflectanceMasks(image);
        const urls = [masks.pearl, masks.gloss];
        if (generation !== maskGeneration) {
          urls.forEach(url => URL.revokeObjectURL(url));
          return;
        }
        root.style.setProperty('--map-pearl', `url("${masks.pearl}")`);
        root.style.setProperty('--map-gloss', `url("${masks.gloss}")`);
        maskUrls.forEach(url => URL.revokeObjectURL(url));
        maskUrls = urls;
        root.dataset.reflect = 'ready';
      } catch (error) {
        if (generation !== maskGeneration) return;
        if (error.name !== 'SecurityError') throw error;
        root.dataset.reflect = 'unavailable';
      }
    };
    if (image.complete && image.naturalWidth) build();
    else image.addEventListener('load', build, { once: true });
  }

  window.ModelCard = { TIERS, DEPTHS, tierOf, depthOf, mountCard, applyTier, writeLight, installMaterials };
})();
