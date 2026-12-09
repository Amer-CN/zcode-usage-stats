/* Keep 3D paint surfaces sharp without changing the shared plane geometry.
 * Size the pre-filtered canvas for the current presentation, not a hypothetical
 * popover. Keep a little extra detail for the small card's fine portrait lines. */
(() => {
  'use strict';
  const SMALL_CARD_HEADROOM=1.45, TILT_HEADROOM=1.15, STEP=64;
  // Successive halving with high-quality smoothing = a hand-built mip chain.
  function downsample(image,width,height){
    let src=image,w=image.naturalWidth,h=image.naturalHeight;
    while(w/2>=width){
      const next=document.createElement('canvas');
      next.width=Math.max(1,Math.round(w/2));next.height=Math.max(1,Math.round(h/2));
      const c=next.getContext('2d');
      c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
      c.drawImage(src,0,0,next.width,next.height);
      src=next;w=next.width;h=next.height;
    }
    return src;
  }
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
    const plane=image.closest('.character-plane');
    const canvas=document.createElement('canvas');
    canvas.className='character character-render';
    canvas.setAttribute('aria-hidden','true');
    image.after(canvas);
    function target(){
      const natural=image.naturalWidth;
      const layout=image.offsetWidth||art.offsetWidth||340;
      const base=Number(root.dataset.baseScale)||1;
      const present=Number(root.dataset.presentScale)||1;
      const rest=Number(plane?.style.getPropertyValue('--rest-scale'))||1;
      const dpr=window.devicePixelRatio||1;
      const headroom=present>1?TILT_HEADROOM:SMALL_CARD_HEADROOM;
      const px=Math.ceil(layout*base*present*rest*dpr*headroom/STEP)*STEP;
      return Math.min(natural,Math.max(STEP,px));
    }
    function paint() {
      if(!image.complete||!image.naturalWidth||root.dataset.live==='false')return;
      const pixels=target();
      const current=art.dataset.rasterReady==='true'?canvas.width:0;
      // Ignore tiny budget changes, but release popover-sized backing after returning.
      if(current&&pixels<=current&&current<pixels*1.25)return;
      const height=Math.round(pixels*image.naturalHeight/image.naturalWidth);
      const source=downsample(image,pixels,height);
      canvas.width=pixels;canvas.height=height;
      const context=canvas.getContext('2d');
      if(!context)return;
      context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';
      context.drawImage(source,0,0,pixels,height);
      image.classList.add('character-source');
      art.dataset.rasterReady='true';
      root.dataset.rasterPixels=String(pixels);
    }
    root.querySelector('.card-controller').addEventListener('cardGeometryChange',paint);
    window.addEventListener('resize',paint);
    // DPR changes (zoom, monitor switch, deviceScaleFactor) do not always fire resize.
    (function watchDpr(){
      if(!window.matchMedia)return;
      const query=window.matchMedia('(resolution: '+(window.devicePixelRatio||1)+'dppx)');
      query.addEventListener('change',()=>{if(root.isConnected){paint();watchDpr();}},{once:true});
    })();
    image.addEventListener('load',paint,{once:true});
    paint();
  }
  window.CardRaster=Object.freeze({attach});
})();
