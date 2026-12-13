// 定版卡面在独立容器运行；所有全局监听器、计时器和 Blob 随 React 卸载释放。
function mountCollectibleCard(host, options) {
  const scope = host.ownerDocument.createElement("div");
  scope.className = "ust-card-runtime";
  const stage = host.ownerDocument.createElement("div");
  stage.className = "archive-stage surface-study";
  const root = host.ownerDocument.createElement("div");
  root.className = "card-size";
  root.dataset.cardUnit = options.family;
  root.dataset.model = options.family;
  root.dataset.displayTier = options.tier;
  root.dataset.tier = options.tier === "UR" ? "PR" : options.tier;
  if (options.tier === "UR") root.dataset.finish = "energy";
  if (options.family === "gpt" && options.tier === "UR") {
    root.dataset.gptFinish = "aligned";
    root.dataset.gptHierarchy = "quiet";
  }
  stage.appendChild(root);
  scope.appendChild(stage);
  host.appendChild(scope);
  const ownerDocument = host.ownerDocument, ownerWindow = ownerDocument.defaultView;
  // 宿主客户端的 CSS 是样式字符串；卡面必须使用浏览器原生 CSS API。
  const CSS = ownerWindow.CSS;
  const page = host.closest(".ust-page");
  const cleanups = [], timers = new Set(), frames = new Set(), blobs = new Set();
  let disposed = false;
  let materialsDisposed = false;
  function listen(target) {
    return (type, callback, config) => {
      if (disposed) return;
      target.addEventListener(type, callback, config);
      cleanups.push(() => target.removeEventListener(type, callback, config));
    };
  }
  const setTimeout = (callback, delay) => {
    const id = ownerWindow.setTimeout(() => { timers.delete(id); if (!disposed) callback(); }, delay);
    timers.add(id); return id;
  };
  const clearTimeout = (id) => { timers.delete(id); ownerWindow.clearTimeout(id); };
  const requestAnimationFrame = (callback) => {
    if (disposed) return null;
    const id = ownerWindow.requestAnimationFrame((now) => { frames.delete(id); if (!disposed) callback(now); });
    frames.add(id); return id;
  };
  const cancelAnimationFrame = (id) => { frames.delete(id); ownerWindow.cancelAnimationFrame(id); };
  const matchMedia = (query) => {
    const media = ownerWindow.matchMedia(query);
    return new Proxy(media, { get(target, key) {
      if (key === "addEventListener") return listen(target);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  };
  const observer = (Constructor) => class {
    constructor(callback, config) {
      const instance = new Constructor((...args) => { if (!disposed) callback(...args); }, config);
      cleanups.push(() => instance.disconnect());
      return instance;
    }
  };
  const ResizeObserver = observer(ownerWindow.ResizeObserver);
  const MutationObserver = observer(ownerWindow.MutationObserver);
  const IntersectionObserver = observer(ownerWindow.IntersectionObserver);
  const URL = { createObjectURL(blob) {
    const url = ownerWindow.URL.createObjectURL(blob);
    if (disposed) ownerWindow.URL.revokeObjectURL(url); else blobs.add(url);
    return url;
  }, revokeObjectURL(url) { blobs.delete(url); ownerWindow.URL.revokeObjectURL(url); } };
  const document = new Proxy(ownerDocument, { get(target, key) {
    if (key === "body" || key === "documentElement") return scope;
    if (key === "querySelector" || key === "querySelectorAll") return scope[key].bind(scope);
    if (key === "addEventListener") return listen(target);
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
  const locals = {};
  const window = new Proxy(ownerWindow, {
    get(target, key) {
      if (key in locals) return locals[key];
      if (key === "matchMedia") return matchMedia;
      if (key === "addEventListener") return (type, callback, config) => {
        listen(target)(type, callback, config);
        if (type === "scroll" && page) listen(page)(type, callback, config);
      };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" && !/^[A-Z]/.test(String(key)) ? value.bind(target) : value;
    },
    set(target, key, value) { locals[key] = value; return true; },
  });
  // __CARD_SOURCES__
  function update(next) {
    const text = next.usage;
    const material = window.ModelCard.materialOf(next.family || root.dataset.model);
    root.querySelectorAll(".archive-reading>strong").forEach((node) => {
      node.setAttribute("aria-label", text);
      const number = ownerDocument.createElement("span");
      number.className = "archive-number";
      const unit = ownerDocument.createElement("span");
      unit.className = "archive-unit";
      const parts = /^(.*?)(万亿|亿|万)$/.exec(text);
      number.textContent = parts ? parts[1] : text;
      unit.textContent = parts ? parts[2] : "";
      node.replaceChildren(number, unit);
    });
    root.querySelectorAll('.archive-foot [data-critical="sample"],.archive-foot span:last-child').forEach((node) => { node.textContent = "累计用量"; });
    root.querySelectorAll('.archive-foot [data-critical="serial"],.archive-foot span:first-child').forEach((node) => { node.textContent = material.serial; });
    root.querySelector(".card-controller").setAttribute("aria-label",
      material.brand + " " + material.nickname + " " + next.tier + " 收藏卡，累计 Token " + text + "。悬停或方向键倾斜，点击或 Enter 取出，Escape 收回。");
  }
  update(options);
  return { update, destroy() {
    if (disposed) return;
    disposed = true;
    if (!materialsDisposed) {
      materialsDisposed = true;
      window.ModelCard.disposeMaterials?.();
    }
    root.dataset.live = "false";
    root.querySelectorAll(".card-controller").forEach((node) => node.vanillaTilt?.destroy());
    scope.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
    timers.forEach((id) => ownerWindow.clearTimeout(id));
    frames.forEach((id) => ownerWindow.cancelAnimationFrame(id));
    cleanups.reverse().forEach((cleanup) => cleanup());
    blobs.forEach((url) => ownerWindow.URL.revokeObjectURL(url));
    scope.remove();
  } };
}
