(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  const selector = '[data-model="gpt"][data-gpt-finish="aligned"][data-display-tier="UR"]';

  function decoration(parent, className) {
    const element = document.createElement('span');
    element.className = `${className} optical`;
    element.setAttribute('aria-hidden', 'true');
    parent.appendChild(element);
    return element;
  }

  card.mountCard = (root, main) => {
    const result = mount(root, main);
    delete root.dataset.alignedReady;
    if (!root.matches(selector)) return result;
    const wordmark = root.querySelector('.background-wordmark');
    const lines = ['Chat', 'GPT'].map(text => {
      const line = document.createElement('span');
      line.textContent = text;
      return line;
    });
    wordmark.replaceChildren(...lines);
    decoration(root.querySelector('.dragon-world'), 'gpt-scale-press');
    const energy = root.querySelector('.energy-field');
    energy.replaceChildren();
    decoration(energy, 'energy-motes');
    decoration(energy, 'energy-trail');
    decoration(root.querySelector('.distant-plane'), 'energy-crest');
    root.dataset.alignedReady = 'true';
    return result;
  };
})();
