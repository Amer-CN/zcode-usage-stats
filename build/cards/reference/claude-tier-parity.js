(() => {
  const baseMount = window.ModelCard.mountCard;
  const appendLeaf = (parent, name) => {
    if (!parent) return;
    const leaf = document.createElement('span');
    leaf.className = `${name} optical`;
    leaf.setAttribute('aria-hidden', 'true');
    parent.appendChild(leaf);
  };
  window.ModelCard.mountCard = function(root, main = false) {
    const result = baseMount(root, main);
    delete root.dataset.claudeParityReady;
    if (root.dataset.model !== 'claude') return result;
    const tier = root.dataset.displayTier;
    const distant = root.querySelector('.distant-plane');
    if (['R', 'SR', 'UR'].includes(tier)) appendLeaf(distant, 'folio-room-press');
    if (tier === 'UR' && root.dataset.finish === 'energy') {
      const field = root.querySelector('.energy-field');
      appendLeaf(field, 'energy-motes');
      appendLeaf(field, 'energy-trail');
      appendLeaf(distant, 'energy-crest');
    }
    root.dataset.claudeParityReady = 'true';
    return result;
  };
})();
