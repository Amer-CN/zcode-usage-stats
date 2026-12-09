/* A card-local display window, not a destructive crop of the illustration.
 * Only the artwork leaf is clipped; no shared 3D ancestor is flattened. */
(() => {
  'use strict';
  // Crossing (UR): top and sides stay open for hair/tail bleed; only the actual
  // lower aperture closes the view. It follows the frame plane, never an image %.
  const OPEN_TOP=Object.freeze([{x:-340,y:-476},{x:680,y:-476},{x:680,y:467},{x:-340,y:467}]);
  function quarterCircle(centerX,centerY,radius,start,steps=4) {
    return Array.from({length:steps+1},(_,index)=>{
      const angle=(start+90*index/steps)*Math.PI/180;
      return{x:centerX+radius*Math.cos(angle),y:centerY+radius*Math.sin(angle)};
    });
  }
  // Only the left hem meets the printed frame; the hair remains open above it.
  const CLAUDE_UR_HEM=Object.freeze([
    ...OPEN_TOP.slice(0,3),...quarterCircle(19,459,8,90),{x:11,y:410},{x:-340,y:410}
  ]);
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
  const pending=new Set();let frame=null;
  function flush() {
    if(frame!==null)cancelAnimationFrame(frame);
    frame=null;
    const batch=[...pending];pending.clear();
    const updates=batch.map(read=>read());
    updates.forEach(write=>write?.());
  }
  function enqueue(read) {
    pending.add(read);
    if(frame===null)frame=requestAnimationFrame(flush);
  }
  function computedMatrix(element) {
    const transform=element.computedStyleMap?.().get('transform');
    return transform?.toMatrix?transform.toMatrix():new DOMMatrix(getComputedStyle(element).transform);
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
      if(root.dataset.live==='false'||!root.isConnected||document.hidden)return;
      if(!geometry){
        const style=getComputedStyle(root);
        const planeStyle=getComputedStyle(character),planeTransform=new DOMMatrix(planeStyle.transform);
        const resting=root.classList.contains('is-resting-projection');
        const planeZoom=parseFloat(planeStyle.zoom)||1;
        geometry={left:parseFloat(style.getPropertyValue('--art-left')),top:parseFloat(style.getPropertyValue('--art-top')),
          width:parseFloat(style.getPropertyValue('--art-width')),height:parseFloat(style.getPropertyValue('--art-height')),
          resting,z:resting?0:parseFloat(character.style.getPropertyValue('--z'))||0,
          rimZ:resting?0:parseFloat(rim.style.getPropertyValue('--z'))||0,
          rimScale:resting?Number(rim.style.getPropertyValue('--rest-scale')):1,
          scaleX:(planeTransform.m11||1)*planeZoom,scaleY:(planeTransform.m22||1)*planeZoom,
          turn:rotation?.getAnimations().find(animation=>animation.playState==='running')};
        leaves=[...root.querySelectorAll('.character,.character-finish,.character-pearl,.character-gloss')];
      }
      const {left,top,width,height,z,rimZ,rimScale,resting}=geometry;
      // The 2D layout zooms already contain the face-on perspective. In motion,
      // use the actual tilt matrix (only CSS transitions need a style flush).
      const local=resting?new DOMMatrix():transitions.has(card)?computedMatrix(card):new DOMMatrix(card.style.transform||undefined);
      // The popover rotates after the card's local perspective and responsive XY
      // scale. Translate/scale in the presenter is a common screen-space mapping;
      // the outer Y turn is not, so include it in both boundary and leaf rays.
      const turning=geometry.turn?.playState==='running'||transitions.has(rotation);
      // With no outer turn, the common zoom cancels from both projected rays.
      // Avoid a computed-style flush after every pointer-driven material update.
      let matrix=local;
      if(turning){
        const zoom=Number(root.dataset.baseScale||1)*Number(root.dataset.presentScale||1);
        matrix=computedMatrix(rotation).scale(zoom,zoom,zoom).multiply(local);
      }
      let edgeOn=false;
      const points=boundary.map(({x,y})=>{
        const screen=matrix.transformPoint(new DOMPoint((x-170)*rimScale,(y-238)*rimScale,rimZ));
        if(!Number.isFinite(screen.w)||Math.abs(screen.w)<1e-8){edgeOn=true;return '0% 0%';}
        const sx=screen.x/screen.w,sy=screen.y/screen.w;
        if(!Number.isFinite(sx)||!Number.isFinite(sy)){edgeOn=true;return '0% 0%';}
        const a=matrix.m11-sx*matrix.m14,b=matrix.m21-sx*matrix.m24;
        const c=sx*(matrix.m34*z+matrix.m44)-(matrix.m31*z+matrix.m41);
        const d=matrix.m12-sy*matrix.m14,e=matrix.m22-sy*matrix.m24;
        const f=sy*(matrix.m34*z+matrix.m44)-(matrix.m32*z+matrix.m42);
        const det=a*e-b*d;
        if(!Number.isFinite(det)||Math.abs(det)<.00001){edgeOn=true;return '0% 0%';}
        const localX=(c*e-b*f)/det+170,localY=(a*f-c*d)/det+238;
        if(!Number.isFinite(localX)||!Number.isFinite(localY)){edgeOn=true;return '0% 0%';}
        const artX=170+(localX-170)/geometry.scaleX,artY=238+(localY-238)/geometry.scaleY;
        if(!Number.isFinite(artX)||!Number.isFinite(artY)){edgeOn=true;return '0% 0%';}
        return `${((artX-left)/width*100).toFixed(4)}% ${((artY-top)/height*100).toFixed(4)}%`;
      });
      const clip=`polygon(${points.join(',')})`;
      return()=>{
        // Updating a root-level inherited variable invalidates the entire card.
        // Clip only the artwork leaves, and skip identical polygons (notably N).
        if(!edgeOn&&clip!==lastClip){leaves.forEach(leaf=>{leaf.style.clipPath=clip;});lastClip=clip;}
        if(!root.dataset.viewportRule)root.dataset.viewportRule='card-boundary';
        if((transitions.size||turning)&&!document.hidden)enqueue(read);
      };
    }
    function schedule(){enqueue(read);}
    function invalidate(){geometry=null;schedule();}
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
  window.CardViewport=Object.freeze({attach,flush,roundedBox,OPEN_TOP,CLAUDE_UR_HEM});
})();
