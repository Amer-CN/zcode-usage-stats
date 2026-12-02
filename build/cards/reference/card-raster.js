/* Keep 3D paint surfaces sharp without changing the shared plane geometry.
 * The bitmap is prepared on load / density changes, never on pointer frames. */
(() => {
  'use strict';
  function attach(root) {
    const scene=root.querySelector('.scene');
    scene.querySelectorAll('.frame-plane,.archive-plane').forEach(plane=>{
      const face=document.createElement('span');
      face.className='raster-face';
      for(const child of [...plane.children])if(!child.classList.contains('layer-slice'))face.appendChild(child);
      plane.prepend(face);
    });
    const image=scene.querySelector('.character-plane>.character-art>img');
    const art=image.parentElement;
    const canvas=document.createElement('canvas');
    canvas.className='character character-render';
    canvas.setAttribute('aria-hidden','true');
    image.after(canvas);
    function paint() {
      if(!image.complete||!image.naturalWidth||root.dataset.live==='false')return;
      const width=parseFloat(getComputedStyle(root).getPropertyValue('--art-width'));
      const display=Math.max(1,Number(root.dataset.baseScale||1)*Number(root.dataset.presentScale||1));
      // About one texel per device pixel. The compositor shrinks textures with plain
      // bilinear sampling (no mipmaps): an oversampled bitmap is fine at rest but
      // aliases into jagged, shimmering edges as soon as the card tilts. 1.08 covers
      // the near-plane perspective magnification (850 / (850 - Z)).
      const density=(window.devicePixelRatio||1)*display;
      const pixels=Math.min(image.naturalWidth,Math.ceil(width*density*1.08));
      if(canvas.width===pixels&&art.dataset.rasterReady==='true')return;
      canvas.width=pixels;
      canvas.height=Math.round(pixels*image.naturalHeight/image.naturalWidth);
      const context=canvas.getContext('2d');
      if(!context)return;
      context.imageSmoothingEnabled=true;
      context.imageSmoothingQuality='high';
      context.drawImage(image,0,0,canvas.width,canvas.height);
      image.classList.add('character-source');
      art.dataset.rasterReady='true';
      root.dataset.rasterPixels=String(pixels);
    }
    function watchDensity() {
      const query=matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      query.addEventListener('change',()=>{paint();watchDensity();},{once:true});
    }
    root.querySelector('.card-controller').addEventListener('cardGeometryChange',paint);
    image.addEventListener('load',paint,{once:true});
    window.addEventListener('resize',paint);
    watchDensity();paint();
  }
  window.CardRaster=Object.freeze({attach});
})();
