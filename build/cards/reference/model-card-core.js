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

  const MODEL_MATERIALS = {
    deepseek: {
      brand: 'DeepSeek', nickname: '鲸鱼娘', serial: 'DS · 001', signature: 'DeepSeek · CLASSIC',
      art: 'deepseek-classic-cutout.png', width: 1152, height: 2048, face: '0.4896 0.1602 0.0817 0.0553',
      alt: 'DeepSeek 鲸鱼娘模型角色立绘，蓝发、蓝白长裙与鲸尾',
      mark: 'deepseek-fish-logo-pattern.svg', relief: 'deepseek-fish-logo.svg', wordmark: ['DEEP', 'SEEK']
    },
    claude: {
      brand: 'Claude', nickname: '大小姐', serial: 'CL · 002', signature: 'CLAUDE',
      art: 'claude-apprentice-cutout.png', width: 941, height: 1672, face: '0.50584485 0.11901914 0.05844846 0.03588517',
      alt: 'Claude 大小姐，橙色长发簪着花，身穿米白橙黑长裙，手捧摊开的书，指尖旁漂浮着纸页',
      mark: 'claude-mark-pattern.svg', relief: 'claude-mark.svg', wordmark: [], setting: 'scriptorium'
    },
    gpt: {
      brand: 'GPT', nickname: '龙娘', serial: 'GPT · 003', signature: 'GPT',
      art: 'gpt-dragon-cutout.png', width: 3072, height: 5504, face: '0.48437500 0.15116279 0.06673177 0.03960756',
      alt: 'GPT 白紫龙娘，银白长发与紫色眼睛，龙角、龙翼与鳞尾，身穿结绳纹样白裙',
      mark: 'gpt-openai-mark-pattern.svg', relief: 'gpt-openai-mark.svg', wordmark: ['GPT'], setting: 'dragon'
    }
  };
  const plain = { brand: '模型', nickname: '收藏卡', serial: '', signature: '', width: 340, height: 476, face: '', alt: '', wordmark: [] };
  const materialOf = model => Object.hasOwn(MODEL_MATERIALS, model) ? MODEL_MATERIALS[model] : plain;

  const readingRoom = `<svg class="reading-room" viewBox="0 0 340 476" fill="none" stroke="currentColor" aria-hidden="true">
    <g class="reading-window"><path d="M37 346V155a133 133 0 0 1 266 0v191M43 344V155a127 127 0 0 1 254 0v189M51 342V155a119 119 0 0 1 238 0v187"/>
    <path d="M51 155h238M58 148h224M170 36v119M170 155l-84-84m84 84 84-84m-84 84-109-46m109 46 109-46m-109 46-45-110m45 110 45-110"/>
    <path d="M57 159v180m6-180v179m214-179v179m6-179v180M33 340h38m198 0h38"/></g>
    <g class="reading-shelves"><path d="M20 224h57m-57 3h57m-57 49h57m-57 3h57m186-55h57m-57 3h57m-57 49h57m-57 3h57"/>
    <path d="M23 222v-31h5v31m3 0v-39h6v39m4 0-4-31 4-1 5 32m3 0v-43h7v43m3 0v-34h5v34m5 0v-26h5v26M23 274v-34h7v34m4 0v-42h5v42m4 0v-30h6v30m5 0-3-37 6-1 4 37m5 1v-40h5v40"/>
    <path d="M266 222v-34h6v34m3 0v-42h7v42m6 0-4-30 5-1 5 31m4 0v-39h6v39m4 0v-31h6v31m-49 52v-41h6v41m4 0v-35h5v35m5 0v-43h7v43m7 0-5-30 5-1 6 31m4 0v-37h5v37"/></g>
    <path class="reading-sill" d="M264 155h54m-54 2h54"/>
  </svg>
  <span class="folio-stamp optical" aria-hidden="true"></span>
  <img class="folio-clawd optical" src="claude-code-mascot.svg" alt="" width="36" height="24" draggable="false">`;

  function cardMarkup(main, material) {
    const id = name => (main ? ` id="${name}"` : '');
    const art = `<img class="character"${id('character')}${material.art ? ` src="${material.art}"` : ''} width="${material.width}" height="${material.height}" alt="${main ? material.alt : ''}" draggable="false" data-face="${material.face}">`;
    const manuscript = material.setting === 'scriptorium';
    const dragon = material.setting === 'dragon';
    const world = manuscript ? '<span class="manuscript-world"></span>' : dragon ? '<span class="dragon-world"></span>' : '<span class="sea-world"></span><span class="distant-orb"></span><span class="sea-stars"></span>';
    const distant = manuscript ? readingRoom : dragon ? '<span class="dragon-crest optical"></span><svg class="dragon-orbits" viewBox="0 0 340 476" fill="none" aria-hidden="true"><circle cx="170" cy="193" r="126"/><circle cx="170" cy="193" r="132"/><path d="M38 193h12m240 0h12M170 61v12m0 240v12M77 100l8 8m170 170 8 8M77 286l8-8m170-170 8-8"/></svg>' : '<span class="whale-relief optical"></span><span class="water-emboss optical"></span><span class="constellation"></span><span class="water-orbit orbit-one"></span><span class="water-orbit orbit-two"></span>';
    return `<span class="card-presenter"><span class="card-popover-rotation"><span class="card-scale"${id('cardScale')}><button class="card-controller"${id('card')} type="button" aria-describedby="cardHelp" aria-expanded="false"><span class="scene"${id('scene')}>`+
      `<span class="plane background-plane" data-plane="background" data-thickness="3.2"><span class="card-stock"></span><span class="world-clip">${world}<span class="background-finish optical" aria-hidden="true"><span class="holo-card__sparkle"></span><span class="directional-sheen"></span><span class="window-scan"></span></span></span></span>` +
      `<span class="plane distant-plane" data-plane="distant" data-thickness="0.5" aria-hidden="true">${distant}</span>` +
      '<span class="plane foil-plane" data-plane="foil" data-thickness="0.4" aria-hidden="true"><span class="foil-clip"><span class="etched-foil"></span><span class="laser-grating optical"></span><span class="foil-band optical"></span></span><span class="foil-glints optical"></span></span>' +
      `<span class="plane back-type-plane" data-plane="backType" data-thickness="0.7" aria-hidden="true"><span class="back-type">${material.wordmark.join('<br>')}</span></span>` +
      '<span class="plane frame-plane" data-plane="frame" data-thickness="1.8" aria-hidden="true"><span class="outer-frame"></span><span class="frame-finish optical"><span class="holo-card__sparkle"></span></span><span class="art-window"></span><span class="frame-notch notch-left"></span><span class="frame-notch notch-right"></span></span>' +
      `<span class="plane identity-plane" data-plane="identity" data-thickness="1.4"><span class="identity"><span class="brand-lockup"><span class="brand-icon" aria-hidden="true"></span><strong>${material.brand}</strong><span class="edition">MODEL COLLECTION</span></span><span class="model-tag">${material.nickname}</span></span></span>` +
      `<span class="plane character-plane" data-plane="character" data-thickness="1.6"><span class="character-art">${art}<span class="character-finish optical" aria-hidden="true"><span class="holo-card__sparkle"></span><span class="directional-sheen"></span></span><span class="character-reflect"><span class="character-pearl optical" aria-hidden="true"></span><span class="character-gloss optical" aria-hidden="true"></span></span></span></span>` +
      `<span class="plane subtitle-plane" data-plane="subtitle" data-thickness="0.7" aria-hidden="true"><span class="signature">${material.signature}</span></span>` +
      '<span class="plane insignia-plane" data-plane="insignia" data-thickness="1.6"><span class="rarity"><b></b><small></small></span></span>' +
      '<span class="plane ledger-plane" data-plane="ledger" data-thickness="2"><span class="ledger"><span class="ledger-total"><small>累计 TOKEN</small><strong>223.41<span>亿</span></strong></span><span class="ledger-meta"><span>示例用量</span><span class="ledger-note"></span></span></span></span>' +
      `<span class="plane serial-plane" data-plane="serial" data-thickness="0.6"><span class="serial"><span class="serial-mark">${material.serial}</span><span class="serial-finish"></span></span></span>` +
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
    const material = materialOf(root.dataset.model);
    root.querySelector('.card-controller').setAttribute('aria-label', `${material.brand} ${material.nickname}闪卡，${state}，可拖拽或用方向键改变视角，按 Escape 回正`);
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
    const material = materialOf(root.dataset.model);
    root.querySelector('.card-controller').setAttribute('aria-label', `${material.brand} ${material.nickname} UR 传说材质样张，可拖拽或用方向键改变视角，按 Escape 回正`);
  }

  function addEnergy(root) {
    const foil = root.querySelector('.foil-plane');
    const distant = root.querySelector('.distant-plane');
    const energyField = document.createElement('span');
    energyField.className = 'energy-field optical';
    energyField.setAttribute('aria-hidden', 'true');
    foil.appendChild(energyField);
    if (materialOf(root.dataset.model).setting === 'scriptorium') {
      const rays = document.createElement('span');
      rays.className = 'folio-rays optical';
      energyField.appendChild(rays);
      return;
    }
    if (materialOf(root.dataset.model).setting === 'dragon') {
      const glints = document.createElement('span');
      glints.className = 'dragon-glints optical';
      energyField.appendChild(glints);
      return;
    }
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
    root.dataset.model ||= 'deepseek';
    const material = materialOf(root.dataset.model);
    root.style.setProperty('--art-alpha', material.art ? `url("${material.art}")` : 'none');
    root.style.setProperty('--model-mark', material.mark ? `url("${material.mark}")` : 'none');
    root.style.setProperty('--model-relief', material.relief ? `url("${material.relief}")` : 'none');
    root.dataset.modelMark = material.mark ? root.dataset.model : 'plain';
    root.innerHTML = cardMarkup(main, material);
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
  async function alphaUrl(context, canvas, image, isLive) {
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
    if (!isLive()) throw new Error('Card material generation expired');
    return URL.createObjectURL(blob);
  }
  async function reflectanceMasks(image, material, isLive) {
    const width = 360;
    const height = Math.round(width * image.naturalHeight / image.naturalWidth);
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
        const enamel = material.setting === 'scriptorium'
          ? smooth(.17, .32, r - b) * smooth(.35, .66, saturation) * (1 - smooth(.66, .90, g))
          : smooth(.02, .1, b - r);
        const glossColor = enamel * (1 - white) * (1 - skin);
        const face = faceRx ? Math.hypot((x / width - faceX) / faceRx, (y / height - faceY) / faceRy) : 9;
        const keep = alpha * smooth(1, 1.3, face);
        pearl.data[index] = 255 * white * keep;
        // White folds take a little of the gloss band too, so satin and hair shine together.
        gloss.data[index] = 255 * Math.min(1, glossColor * (.25 + .75 * smooth(.3, .85, value)) + white * .45) * keep;
      }
    }
    const pearlUrl = await alphaUrl(context, canvas, pearl, isLive);
    try {
      return { pearl: pearlUrl, gloss: await alphaUrl(context, canvas, gloss, isLive) };
    } catch (error) {
      URL.revokeObjectURL(pearlUrl);
      throw error;
    }
  }
  let maskGeneration = 0;
  let materialsDisposed = false;
  const masksByModel = new Map();
  const loadListeners = new Map();
  const targetsByModel = new Map();
  const release = masks => { if (masks) Object.values(masks).forEach(url => URL.revokeObjectURL(url)); };
  function installMaterials() {
    const scope = document.documentElement;
    const groups = new Map();
    for (const root of document.querySelectorAll('[data-card-unit]')) {
      const model = root.dataset.model;
      if (!groups.has(model)) groups.set(model, []);
      groups.get(model).push(root);
    }
    const generation = ++maskGeneration;
    for (const [model, masks] of masksByModel) {
      if (!groups.has(model)) { release(masks); masksByModel.delete(model); }
    }
    if (groups.size !== 1) {
      delete scope.dataset.reflect;
      scope.style.removeProperty('--map-pearl');
      scope.style.removeProperty('--map-gloss');
    }
    for (const [model, roots] of groups) {
      const image = roots[0].querySelector('.character-plane > .character-art > img');
      const material = materialOf(model);
      if (!material.art || !image) continue;
      const targets = groups.size === 1 ? [...roots, scope] : roots;
      targetsByModel.set(model, targets);
      const live = () => !materialsDisposed && generation === maskGeneration;
      const build = async () => {
        if (!live()) return;
        try {
          const masks = await reflectanceMasks(image, material, live);
          if (!live()) { release(masks); return; }
          for (const target of targets) {
            target.style.setProperty('--map-pearl', `url("${masks.pearl}")`);
            target.style.setProperty('--map-gloss', `url("${masks.gloss}")`);
            target.dataset.reflect = 'ready';
          }
          release(masksByModel.get(model));
          masksByModel.set(model, masks);
        } catch (error) {
          if (!live()) return;
          targets.forEach(target => { target.dataset.reflect = 'unavailable'; });
          if (error.name !== 'SecurityError') console.error(error);
        }
      };
      if (image.complete && image.naturalWidth) build();
      else {
        const onLoad = () => { loadListeners.delete(image); build(); };
        loadListeners.set(image, onLoad);
        image.addEventListener('load', onLoad, { once: true });
      }
    }
  }

  function disposeMaterials() {
    if (materialsDisposed) return;
    materialsDisposed = true;
    maskGeneration++;
    loadListeners.forEach((callback, image) => image.removeEventListener('load', callback));
    loadListeners.clear();
    masksByModel.forEach(release);
    masksByModel.clear();
    targetsByModel.forEach(targets => targets.forEach(target => {
      delete target.dataset.reflect;
      target.style.removeProperty('--map-pearl');
      target.style.removeProperty('--map-gloss');
    }));
    targetsByModel.clear();
  }

  window.ModelCard = { TIERS, DEPTHS, tierOf, depthOf, materialOf, mountCard, applyTier, writeLight, installMaterials, disposeMaterials };
})();
