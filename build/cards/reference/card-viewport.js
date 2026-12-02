/* A card-local display window, not a destructive crop of the illustration.
 * Only the artwork leaf is clipped; no shared 3D ancestor is flattened. */
(() => {
  'use strict';
  // Crossing (UR): top and sides stay open for hair/tail bleed; only the actual
  // lower aperture closes the view. It follows the frame plane, never an image %.
  const OPEN_TOP=Object.freeze([{x:-340,y:-476},{x:680,y:-476},{x:680,y:467},{x:-340,y:467}]);
  // Contained tiers close on a rounded box on all four sides. `radius` is one value
  // or [topLeft, topRight, bottomRight, bottomLeft], as in CSS border-radius.
  function roundedBox(left,top,right,bottom,radius,steps=4) {
    const [tl,tr,br,bl]=Array.isArray(radius)?radius:[radius,radius,radius,radius];
    const corners=[[right-tr,top+tr,tr,-90],[right-br,bottom-br,br,0],[left+bl,bottom-bl,bl,90],[left+tl,top+tl,tl,180]];
    return Object.freeze(corners.flatMap(([cx,cy,r,start])=>Array.from({length:steps+1},(_,i)=>{
      const angle=(start+90*i/steps)*Math.PI/180;
      return{x:cx+r*Math.cos(angle),y:cy+r*Math.sin(angle)};
    })));
  }
  // All cards read before any card writes, including during the return transition.
  const pending=new Set();let frame=null,lastUpdate=0;
  function flush(timestamp) {
    if(timestamp-lastUpdate<32){frame=requestAnimationFrame(flush);return;}
    lastUpdate=timestamp;frame=null;
    const batch=[...pending];pending.clear();
    const updates=batch.map(read=>read());
    updates.forEach(write=>write?.());
  }
  function enqueue(read) {
    pending.add(read);
    if(frame===null)frame=requestAnimationFrame(flush);
  }
  function attach(root,boundary=OPEN_TOP) {
    const card=root.querySelector('.card-controller');
    const scene=root.querySelector('.scene');
    const character=scene.querySelector('.character-plane');
    const rim=scene.querySelector('.frame-plane');
    const rotation=root.querySelector('.card-popover-rotation');
    const transitions=new Set();
    let geometry=null,leaves=[],lastClip='';
    function read() {
      if(root.dataset.live==='false'||!root.isConnected)return;
      if(!geometry){
        const style=getComputedStyle(root);
        geometry={left:parseFloat(style.getPropertyValue('--art-left')),top:parseFloat(style.getPropertyValue('--art-top')),
          width:parseFloat(style.getPropertyValue('--art-width')),height:parseFloat(style.getPropertyValue('--art-height')),
          z:new DOMMatrix(getComputedStyle(character).transform).m43,rimZ:new DOMMatrix(getComputedStyle(rim).transform).m43};
        leaves=[...root.querySelectorAll('.character,.character-finish,.character-pearl,.character-gloss')];
      }
      const {left,top,width,height,z,rimZ}=geometry;
      // VanillaTilt writes the final matrix inline. Only an active CSS transition
      // needs the interpolated computed matrix (and a style flush).
      const local=new DOMMatrix(transitions.has(card)?getComputedStyle(card).transform:card.style.transform||undefined);
      // The popover rotates after the card's local perspective and responsive XY
      // scale. Translate/scale in the presenter is a common screen-space mapping;
      // the outer Y turn is not, so include it in both boundary and leaf rays.
      const turn=new DOMMatrix(rotation?getComputedStyle(rotation).transform:undefined);
      const base=Number(root.dataset.baseScale||1);
      const matrix=turn.multiply(new DOMMatrix().scale(base,base,1)).multiply(local);
      let edgeOn=false;
      const points=boundary.map(({x,y})=>{
        const screen=matrix.transformPoint(new DOMPoint(x-170,y-238,rimZ));
        const sx=screen.x/screen.w,sy=screen.y/screen.w;
        const a=matrix.m11-sx*matrix.m14,b=matrix.m21-sx*matrix.m24;
        const c=sx*(matrix.m34*z+matrix.m44)-(matrix.m31*z+matrix.m41);
        const d=matrix.m12-sy*matrix.m14,e=matrix.m22-sy*matrix.m24;
        const f=sy*(matrix.m34*z+matrix.m44)-(matrix.m32*z+matrix.m42);
        const det=a*e-b*d;
        if(Math.abs(det)<.00001){edgeOn=true;return '0% 0%';}
        const localX=(c*e-b*f)/det+170,localY=(a*f-c*d)/det+238;
        return `${((localX-left)/width*100).toFixed(4)}% ${((localY-top)/height*100).toFixed(4)}%`;
      });
      const clip=`polygon(${points.join(',')})`;
      return()=>{
        // Updating a root-level inherited variable invalidates the entire card.
        // Clip only the artwork leaves, and skip identical polygons (notably N).
        if(!edgeOn&&clip!==lastClip){leaves.forEach(leaf=>{leaf.style.clipPath=clip;});lastClip=clip;}
        root.dataset.viewportRule='card-boundary';
          // The first-open turn is a Web Animation, which fires no transition events.
        const turning=rotation?.getAnimations().some(animation=>animation.playState==='running');
        if((transitions.size||turning)&&!document.hidden)enqueue(read);
      };
    }
    function schedule(){enqueue(read);}
    function invalidate(){geometry=null;lastClip='';schedule();}
    card.addEventListener('tiltChange',()=>{if(!scene.classList.contains('is-flat'))schedule();});
    card.addEventListener('cardGeometryChange',()=>{if(root.dataset.live==='false'){pending.delete(read);transitions.clear();}else invalidate();});
    for(const target of [card,rotation].filter(Boolean)){
      target.addEventListener('transitionrun',event=>{if(event.target===target&&event.propertyName==='transform'){transitions.add(target);schedule();}});
      for(const type of ['transitionend','transitioncancel'])target.addEventListener(type,event=>{if(event.target===target&&event.propertyName==='transform'){transitions.delete(target);schedule();}});
    }
    new ResizeObserver(invalidate).observe(root);
    new MutationObserver(invalidate).observe(scene,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',()=>{if(document.hidden){transitions.clear();pending.delete(read);}else invalidate();});
    schedule();
  }
  window.CardViewport=Object.freeze({attach,roundedBox,OPEN_TOP});
})();
