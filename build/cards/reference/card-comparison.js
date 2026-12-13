/* One artwork surface per card, with an independent popover transform.
 * VanillaTilt owns local tilt; no artwork is redrawn by pointer or scroll events.
 * Motion follows pokemon-cards-css (Svelte springs): tilt and light run a per-frame
 * spring; the popover uses the same spring curves as CSS linear() easings, so
 * translate / scale / turn stay compositor animations. */
(() => {
  'use strict';
  const {mountCard,depthOf,writeLight,installMaterials}=window.ModelCard;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const PERSPECTIVE=850;
  const REST=`perspective(${PERSPECTIVE}px) rotateX(0deg) rotateY(0deg) scale3d(1,1,1)`;
  // Spring settings from pokemon-cards-css Card.svelte, in Svelte's per-60fps-frame units.
  // SNAP / POPOVER are tightened from the reference (.01/.06 and .033/.45) after user
  // review: the return read as too slow and wobbly. 90% of the return now takes ~0.6s.
  const INTERACT={stiffness:.066,damping:.25},SNAP={stiffness:.025,damping:.16},POPOVER={stiffness:.04,damping:.45};
  const REST_DELAY=250;
  // A 0→1 spring sampled per frame as a CSS linear() easing, with its settle time.
  function springEasing(opts,soft=0){
    let x=0,v=0,mass=soft?0:1;const values=[0];
    while(values.length<600){
      mass=Math.min(1,mass+(soft?1/(soft*60):0));
      v+=(opts.stiffness*(1-x)-opts.damping*v)*mass;x+=v;values.push(x);
      if(Math.abs(1-x)<.001&&Math.abs(v)<.001)break;
    }
    values[values.length-1]=1;
    const duration=Math.round((values.length-1)*1000/60);
    if(!CSS.supports('transition-timing-function','linear(0,1)'))return{duration:Math.min(duration,900),easing:'cubic-bezier(.2,.8,.2,1)'};
    return{duration,easing:`linear(${values.map(value=>+value.toFixed(4)).join(',')})`};
  }
  // Svelte `soft: true` ramps the mass in over 0.5s for the retreat.
  const presentMotion=springEasing(POPOVER),retreatMotion=springEasing(POPOVER,.35);
  const units=[...document.querySelectorAll('[data-card-unit]')].map((root,index)=>{
    mountCard(root,index===0);
    const q=selector=>root.querySelector(selector);
    const unit={root,card:q('.card-controller'),scene:q('.scene'),presenter:q('.card-presenter'),
      rotation:q('.card-popover-rotation'),scale:q('.card-scale'),surface:root.parentElement,
      figure:root.closest('.surface-study')||root.parentElement,pose:{x:.5,y:.5},inView:true,
      spring:{x:.5,y:.5,tx:.5,ty:.5,vx:0,vy:0,bearing:.5,targetBearing:.5,vb:0,opts:INTERACT,mass:1,recovery:0},
      live:true,flight:Boolean(root.closest('.ust-flight')),firstPopover:true,closing:false,opened:false,turning:false,
      suppressUntil:0,present:null,move:null,turn:null,returnGeneration:0};
    const flat=root.dataset.flat==='true',strength=flat?0:1.2;
    unit.scene.classList.toggle('is-flat',flat);
    unit.scene.style.setProperty('--depth-scale',String(strength));
    const depth=plane=>depthOf(root.dataset.depthKey||root.dataset.comp,plane.dataset.plane);
    unit.scene.querySelectorAll('[data-plane]').forEach(plane=>{
      const z=depth(plane)*strength;
      plane.style.setProperty('--z',`${z}px`);
      plane.style.setProperty('--rest-scale',String(PERSPECTIVE/(PERSPECTIVE-z)));
    });
    [...unit.scene.querySelectorAll(':scope>.plane')].sort((a,b)=>depth(a)-depth(b)).forEach(plane=>unit.scene.appendChild(plane));
    unit.card.setAttribute('aria-label',`${unit.card.getAttribute('aria-label')} 点击或 Enter 取出，再次操作或 Escape 收回。`);
    root.dataset.live='true';
    unit.card.style.transform=REST;
    syncRaster(unit);
    syncRestProjection(unit,true);
    return unit;
  });
  let active=null,hovered=null,drag=null,springFrame=null,lastTick=0,scrollFrame=null,centerTimer=null;
  const springing=new Set();
  // First-open turn with a real vanishing point. Perspective peaks mid-turn and
  // fades to effectively none at both ends, so the settled card keeps only its
  // own perspective(850px). Dense frames make the curve independent of how the
  // engine interpolates perspective().
  const flipFrames=Array.from({length:17},(_,i)=>{
    const p=i/16,strength=Math.sin(Math.PI*p)/1400+1e-5;
    return{offset:p,transform:`perspective(${(1/strength).toFixed(1)}px) rotateY(${360*p}deg)`};
  });
  const clamp=value=>Math.max(0,Math.min(1,value));
  const motion=()=>!reduced.matches&&!document.hidden;
  const allowed=unit=>motion()&&unit.live&&(unit.inView||active===unit)&&(!active||active===unit);
  function status(){document.body.dataset.vendoredReady=String(units.some(unit=>Boolean(unit.card.vanillaTilt)));}
  // Keep the same canvas in both projection modes. At rest each Z layer is
  // equivalent 2D zoom around the card center; pointer motion restores 3D.
  function syncRestProjection(unit,faceOn){
    const resting=unit.root.dataset.model!=='gpt'&&faceOn&&!unit.turning&&!unit.opened&&!unit.flight;
    if(unit.root.classList.contains('is-resting-projection')===resting)return;
    unit.root.classList.toggle('is-resting-projection',resting);
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
  }
  function syncRaster(unit){
    const active=unit.flight||!unit.scene.classList.contains('is-flat');
    const changed=unit.scene.classList.contains('is-raster-active')!==active;
    unit.scene.classList.toggle('is-raster-active',active);
    if(changed)unit.card.dispatchEvent(new Event('cardGeometryChange'));
  }
  function stopSprings(unit){if(unit)springing.delete(unit);else springing.clear();}
  function applyPose(unit,x,y){
    const tilt=unit.card.vanillaTilt;
    if(!tilt||!allowed(unit))return;
    if(tilt.updateCall!==null)cancelAnimationFrame(tilt.updateCall);
    tilt.updateCall=null;
    tilt.event={clientX:tilt.left+tilt.width*x,clientY:tilt.top+tilt.height*y};
    tilt.update();
    syncRestProjection(unit,x===.5&&y===.5);
    if(unit.root.dataset.flat!=='true'){
      writeLight(unit.root,clamp(x),clamp(y));
      // atan2 of the last few subpixel pose samples can flip by half a turn.
      // The still-visible foil follows its own continuous heading instead.
      unit.root.style.setProperty('--edge',`${(((unit.spring.bearing%1+1)%1)*360).toFixed(2)}deg`);
    }
    syncRaster(unit);
  }
  function aim(unit,x,y,opts=INTERACT,soft=0){
    const s=unit.spring;
    if(opts!==SNAP)clearTimeout(unit.restTimer);
    s.tx=clamp(x);s.ty=clamp(y);s.opts=opts;
    const bearing=s.tx===.5&&s.ty===.5?.5:Math.atan2(s.tx-.5,.5-s.ty)/(2*Math.PI);
    s.targetBearing=bearing+Math.round(s.bearing-bearing);
    if(soft){s.mass=0;s.recovery=1/(soft*60);}
    unit.pose={x:s.tx,y:s.ty};
    springing.add(unit);
    if(springFrame===null){lastTick=performance.now();springFrame=requestAnimationFrame(stepSprings);}
  }
  // Svelte's integrator (v += accel; x += v per frame), sub-stepped so the feel
  // does not change with the display refresh rate.
  function stepSprings(now){
    springFrame=null;
    const frames=Math.min(6,Math.max(0,(now-lastTick)*60/1000));lastTick=now;
    springing.forEach(unit=>{
      const s=unit.spring;
      if(!unit.card.vanillaTilt||!allowed(unit)){springing.delete(unit);return;}
      for(let left=frames;left>0;left-=1){
        const step=Math.min(1,left);
        s.mass=Math.min(1,s.mass+s.recovery*step);
        s.vx+=(s.opts.stiffness*(s.tx-s.x)-s.opts.damping*s.vx)*s.mass*step;s.x+=s.vx*step;
        s.vy+=(s.opts.stiffness*(s.ty-s.y)-s.opts.damping*s.vy)*s.mass*step;s.y+=s.vy*step;
        s.vb+=(s.opts.stiffness*(s.targetBearing-s.bearing)-s.opts.damping*s.vb)*s.mass*step;s.bearing+=s.vb*step;
      }
      const settled=Math.max(Math.abs(s.tx-s.x),Math.abs(s.ty-s.y),Math.abs(s.targetBearing-s.bearing),Math.abs(s.vx),Math.abs(s.vy),Math.abs(s.vb))<.0005;
      if(settled){s.x=s.tx;s.y=s.ty;s.bearing=s.targetBearing;s.vx=s.vy=s.vb=0;springing.delete(unit);}
      applyPose(unit,s.x,s.y);
      if(settled&&s.tx===.5&&s.ty===.5)suspend(unit);
    });
    window.CardViewport.flush();
    if(springing.size)springFrame=requestAnimationFrame(stepSprings);
  }
  function setPose(unit,x,y){if(allowed(unit))aim(unit,x,y);}
  function centerSpring(unit){
    stopSprings(unit);clearTimeout(unit.restTimer);
    Object.assign(unit.spring,{x:.5,y:.5,tx:.5,ty:.5,vx:0,vy:0,bearing:.5,targetBearing:.5,vb:0,mass:1,recovery:0});unit.pose={x:.5,y:.5};
  }
  function destroyTilt(unit){
    centerSpring(unit);
    if(unit.card.vanillaTilt)unit.card.vanillaTilt.destroy();
    unit.card.style.transform=REST;
    syncRestProjection(unit,true);
    syncRaster(unit);
    status();
  }
  function initialize(unit){
    if(!allowed(unit)||unit.card.vanillaTilt)return;
    syncRestProjection(unit,false);
    VanillaTilt.init(unit.card,{max:16,perspective:850,scale:1,speed:220,easing:'cubic-bezier(.23,1,.32,1)',glare:false,gyroscope:false,reset:true});
    unit.card.vanillaTilt.removeEventListeners();unit.card.vanillaTilt.updateElementPosition();
    clearTimeout(unit.card.vanillaTilt.transitionTimeout);unit.card.style.transition='';
    // will-change belongs to the stylesheet (see pin): a hover-time toggle re-rasters
    // the card, which reads as a different card on entry.
    unit.card.style.willChange='';
    applyPose(unit,unit.spring.x,unit.spring.y);status();
  }
  function suspend(unit){
    if(unit.opened||unit.closing||hovered===unit||drag?.unit===unit||unit.card===document.activeElement||springing.has(unit))return;
    destroyTilt(unit);writeLight(unit.root,.5,.5);
  }
  // pokemon-cards-css interactEnd: hold the pose, then drift back on a soft, slow spring.
  function rest(unit,animate=true,delay=REST_DELAY){
    if(!unit)return;
    clearTimeout(unit.restTimer);
    if(animate&&allowed(unit)&&unit.card.vanillaTilt){unit.restTimer=setTimeout(()=>aim(unit,.5,.5,SNAP,.5),delay);return;}
    centerSpring(unit);
    if(unit.card.vanillaTilt&&allowed(unit))applyPose(unit,.5,.5);
    else{
      unit.card.style.transform=REST;writeLight(unit.root,.5,.5);
      syncRestProjection(unit,true);
      unit.card.dispatchEvent(new Event('cardGeometryChange'));
    }
    suspend(unit);
  }
  function chooseHover(unit){
    if(active&&active!==unit)return;
    if(hovered&&hovered!==unit)rest(hovered);
    hovered=unit;clearTimeout(unit.restTimer);initialize(unit);
  }
  function releaseDrag(){
    const previous=drag;drag=null;document.body.dataset.poseHeld='false';
    if(!previous)return null;
    previous.unit.card.classList.remove('dragging');
    if(previous.unit.card.hasPointerCapture(previous.id))previous.unit.card.releasePointerCapture(previous.id);
    if(previous.type==='touch'&&previous.moved)previous.unit.suppressUntil=performance.now()+400;
    return previous;
  }
  function activeState(){
    document.body.dataset.activeTier=active?.root.dataset.displayTier||'';
    document.body.classList.toggle('has-popover',Boolean(active));
    units.forEach(unit=>{
      const chosen=unit===active;
      unit.figure.classList.toggle('is-active',chosen);
      unit.root.classList.toggle('is-active',chosen);
      unit.root.inert=Boolean(active&&!chosen);
      unit.card.setAttribute('aria-expanded',String(chosen&&!unit.closing));
    });
  }
  // Lay out the print (including its 3D back and rotation pivot) at viewing size
  // before takeoff. The presenter only moves a downscaled copy toward 1:1.
  function travel(unit,from,to,motion){
    unit.move?.cancel();
    unit.presenter.style.transform=to;
    unit.move=motion?unit.presenter.animate([{transform:from},{transform:to}],motion):null;
    return unit.move?.finished;
  }
  function center(unit,animate=true){
    if(!unit||!unit.opened||unit.closing)return;
    const rect=unit.root.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const width=document.documentElement.clientWidth,height=window.innerHeight;
    // Whole-pixel final width and offsets keep the settled card on the pixel grid.
    const fit=Math.min(width*.9/rect.width,height*.9/rect.height,1.75);
    const scale=Math.max(1,Math.floor(rect.width*fit))/rect.width;
    const x=Math.round(width/2-rect.left-rect.width/2),y=Math.round(height/2-rect.top-rect.height/2);
    const zoom=Number(unit.root.dataset.baseScale||1)*scale;
    const target=`translate3d(${x+(1-scale)*rect.width/2}px,${y+(1-scale)*rect.height/2}px,0) scale(1)`;
    if(unit.present?.target===target&&unit.present.zoom===zoom)return;
    const previous=unit.present;
    let from=previous?getComputedStyle(unit.presenter).transform:null;
    const pose=unit.present={target,zoom,width:rect.width*scale,height:rect.height*scale,
      home:`translate3d(0px,0px,0) scale(${rect.width/(rect.width*scale)})`};
    if(previous&&from&&Math.abs(previous.width-pose.width)>.01){
      const matrix=new DOMMatrix(from);
      matrix.scaleSelf(previous.width/pose.width,previous.height/pose.height,1);
      from=matrix.toString();
    }
    unit.presenter.style.transformOrigin='0 0';
    unit.presenter.style.width=`${pose.width}px`;
    unit.presenter.style.height=`${pose.height}px`;
    unit.scale.style.setProperty('--card-zoom',String(zoom));
    unit.root.dataset.presentScale=String(scale);
    delete unit.root.dataset.presentZoom;
    const moved=travel(unit,from||pose.home,target,animate&&!reduced.matches?presentMotion:null);
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
    Promise.allSettled([moved,unit.turn?.finished]).then(()=>{
      if(unit.present!==pose||unit.closing||!unit.opened||!unit.root.isConnected)return;
      unit.root.dataset.presentZoom='true';
      unit.card.vanillaTilt?.updateElementPosition();
    });
  }
  function settleClose(unit){
    if(!unit.closing)return;
    unit.returnGeneration++;
    unit.closing=false;unit.opened=false;unit.present=null;unit.turning=false;
    syncRaster(unit);
    unit.move?.cancel();unit.move=null;unit.turn?.cancel();unit.turn=null;
    unit.presenter.style.transform='';unit.presenter.style.width='';unit.presenter.style.height='';
    unit.presenter.style.transformOrigin='';unit.scale.style.removeProperty('--card-zoom');
    unit.root.classList.remove('is-popover','is-closing');
    unit.root.dataset.presentScale='1';
    delete unit.root.dataset.presentZoom;
    if(active===unit)active=null;
    syncRaster(unit);
    activeState();unit.card.dispatchEvent(new Event('cardGeometryChange'));
    rest(unit,true,100);
  }
  function close(unit=active,immediate=false){
    if(!unit?.opened)return;
    if(unit.closing){if(immediate)settleClose(unit);return;}
    clearTimeout(centerTimer);releaseDrag();
    unit.closing=true;unit.root.classList.add('is-closing');activeState();
    if(immediate||reduced.matches||!unit.present){stopSprings(unit);settleClose(unit);return;}
    // If interrupted mid-turn, retrace only the visible part instead of snapping
    // to the front. The slot remains the anchor even if the user scrolls.
    if(unit.turn?.playState==='running')unit.turn.reverse();
    const generation=++unit.returnGeneration;
    const moved=travel(unit,getComputedStyle(unit.presenter).transform,unit.present.home,retreatMotion);
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
    rest(unit,true,100);
    Promise.allSettled([moved,unit.turn?.finished]).then(()=>{
      if(generation===unit.returnGeneration&&unit.root.isConnected)settleClose(unit);
    });
  }
  function open(unit){
    if(document.hidden||active||!unit.inView)return;
    releaseDrag();
    if(hovered&&hovered!==unit)rest(hovered,false);
    active=unit;hovered=unit;unit.opened=true;unit.closing=false;
    // Leaving face-on rest rebuilds the 3D layer tree and re-rasters the motion
    // canvas; let that land before the turn's first frame instead of inside it.
    const wasResting=unit.root.classList.contains('is-resting-projection');
    syncRestProjection(unit,false);
    initialize(unit);
    unit.root.classList.add('is-popover');activeState();
    unit.presenter.getBoundingClientRect();
    const first=unit.firstPopover&&!reduced.matches;
    if(first){
      unit.root.dataset.flipCount=String(Number(unit.root.dataset.flipCount||0)+1);
      unit.rotation.style.transition='none';unit.rotation.style.transform='';
      // turning=true now so applyPose cannot re-enter rest while the turn is deferred.
      unit.turning=true;syncRestProjection(unit,false);
      const token={};unit.pendingTurn=token;
      const startTurn=()=>{
        if(unit.pendingTurn!==token)return;
        unit.pendingTurn=null;
        // Closed (or detached) during the deferral: settleClose already reset state.
        if(!unit.opened||unit.closing||!unit.root.isConnected)return;
        // Reduced motion switched on during the deferral: land face-on without turning.
        if(reduced.matches){unit.turning=false;syncRestProjection(unit,unit.spring.x===.5&&unit.spring.y===.5);return;}
        unit.turn=unit.rotation.animate(flipFrames,{duration:presentMotion.duration,easing:presentMotion.easing});
        unit.turn.finished.then(()=>{
          unit.turning=false;
          if(!unit.root.isConnected)return;
          syncRestProjection(unit,unit.spring.x===.5&&unit.spring.y===.5);
          unit.card.dispatchEvent(new Event('cardGeometryChange'));
          // Drift back only after the turn lands; a fixed delay can overlap the
          // turn's tail on slow frames and the card lands still moving.
          if(active===unit&&!unit.closing)rest(unit,true,100);
        },()=>{});
      };
      if(wasResting)requestAnimationFrame(()=>requestAnimationFrame(startTurn));
      else startTurn();
    }
    center(unit,true);
    // As in pokemon-cards-css: keep the current tilt through the first turn, then drift back.
    if(!first)rest(unit,true,100);
    unit.firstPopover=false;
    unit.card.focus({preventScroll:true});unit.card.dispatchEvent(new Event('cardGeometryChange'));
  }
  function toggle(unit){if(active===unit){if(!unit.closing)close(unit);}else if(!active)open(unit);}
  function resizeUnit(unit){
    // Layout width ignores hover/tilt transforms, so every scale shares one basis.
    const layoutWidth=unit.root.offsetWidth||340;
    const ratio=layoutWidth/340;
    const changed=Math.abs(Number(unit.root.dataset.baseScale||1)-ratio)>.001;
    unit.scale.style.setProperty('--card-scale',String(ratio));
    unit.root.dataset.baseScale=String(ratio);
    unit.card.vanillaTilt?.updateElementPosition();
    if(unit.present&&(unit.opened||unit.closing)){
      unit.root.dataset.presentScale=String(unit.present.width/layoutWidth);
      unit.scale.style.setProperty('--card-zoom',String(unit.present.width/340));
      unit.present.zoom=unit.present.width/340;
      const home=`translate3d(0px,0px,0) scale(${layoutWidth/unit.present.width})`;
      if(home!==unit.present.home){
        unit.present.home=home;
        if(unit.closing){
          const generation=++unit.returnGeneration;
          const moved=travel(unit,getComputedStyle(unit.presenter).transform,home,reduced.matches?null:retreatMotion);
          Promise.allSettled([moved,unit.turn?.finished]).then(()=>{
            if(generation===unit.returnGeneration&&unit.closing&&unit.root.isConnected)settleClose(unit);
          });
        }
      }
    }
    if(!changed)return;
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
  }
  const resize=new ResizeObserver(()=>{
    units.forEach(resizeUnit);
    if(active)center(active,false);
  });
  const visibility=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      const unit=units.find(item=>item.root===entry.target);if(!unit)return;
      unit.inView=entry.isIntersecting;
      unit.root.classList.toggle('is-offscreen',!unit.inView&&active!==unit);
      if(!unit.inView&&active!==unit){if(drag?.unit===unit)releaseDrag();destroyTilt(unit);suspend(unit);}
    });
  });
  function onScroll(){
    if(scrollFrame!==null)return;
    scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=null;
      if(!active||active.closing)return;
      clearTimeout(centerTimer);centerTimer=setTimeout(()=>center(active),300);
    });
  }
  function syncMotion(){
    stopSprings();releaseDrag();
    document.body.dataset.reducedMotion=String(reduced.matches);
    document.body.classList.toggle('paused',reduced.matches||document.hidden);
    units.forEach(unit=>unit.root.classList.toggle('is-document-hidden',document.hidden));
    if(document.hidden){close(active,true);units.forEach(destroyTilt);clearTimeout(centerTimer);}
    else if(reduced.matches){
      units.forEach(destroyTilt);
      if(active?.closing)settleClose(active);
      else if(active){
        // A deferred first turn may not exist yet; cancel it so it cannot start after this change.
        if(active.pendingTurn){active.pendingTurn=null;active.turning=false;}
        active.turn?.finish();active.move?.finish();center(active,false);
      }
    }
    else if(active||hovered)initialize(active||hovered);
    status();
  }
  units.forEach(unit=>{
    const {card,surface}=unit;
    resizeUnit(unit);resize.observe(unit.root);visibility.observe(unit.root);
    surface.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'&&(!active||active===unit))chooseHover(unit);});
    surface.addEventListener('pointerleave',()=>{if(drag?.unit===unit)return;if(hovered===unit&&!unit.opened){hovered=null;rest(unit);}});
    // Mouse and pen tilt by hover only; dragging is touch-only (no hover there).
    surface.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='touch'||!unit.root.contains(event.target)||(active&&active!==unit)||event.isPrimary===false||drag||unit.closing)return;
      drag={unit,id:event.pointerId,type:event.pointerType,x:event.clientX,y:event.clientY,pose:{...unit.pose},committed:false,moved:false};
    });
    surface.addEventListener('pointermove',event=>{
      if(drag){
        if(drag.unit!==unit||drag.id!==event.pointerId)return;
        const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
        if(Math.hypot(dx,dy)>6)drag.moved=true;
        if(!drag.committed){
          if(Math.abs(dx)<6||Math.abs(dx)<=Math.abs(dy)*1.2||!motion())return;
          chooseHover(unit);drag.committed=true;card.setPointerCapture(event.pointerId);card.classList.add('dragging');document.body.dataset.poseHeld='true';
        }
        // Same direction as hover: the pose follows the finger as it would a pointer.
        const width=unit.root.getBoundingClientRect().width*(unit.opened?Number(unit.root.dataset.presentScale):1);
        setPose(unit,drag.pose.x+dx/(width*.95),drag.pose.y+dy/(width*1.2));event.preventDefault();
      }else if(event.pointerType!=='touch'&&(!active||active===unit)&&unit.live&&card.contains(event.target)){
        // Only a pointer over the card itself steers it, never the stage around it.
        if(!card.vanillaTilt)chooseHover(unit);
        const rect=card.getBoundingClientRect();setPose(unit,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
      }
    });
    card.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch'&&drag?.unit!==unit)rest(unit);});
    surface.addEventListener('pointerup',event=>{
      if(drag?.id!==event.pointerId)return;
      const previous=releaseDrag();
      if(previous.type==='touch'&&!previous.committed&&!previous.moved){unit.suppressUntil=performance.now()+400;toggle(unit);}
      else if(previous.committed&&!unit.opened)rest(unit);
    });
    surface.addEventListener('pointercancel',()=>{if(drag?.unit===unit){unit.suppressUntil=performance.now()+400;releaseDrag();if(!unit.opened)rest(unit);}});
    card.addEventListener('lostpointercapture',()=>{if(drag?.unit===unit)releaseDrag();});
    function clicked(event){event.preventDefault();if(performance.now()<unit.suppressUntil)return;toggle(unit);}
    card.addEventListener('click',clicked);
    card.addEventListener('focus',()=>{if(!active||active===unit)chooseHover(unit);});
    card.addEventListener('blur',()=>{if(unit.opened){close(unit);}else{if(hovered===unit)hovered=null;rest(unit);}});
    card.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();if(unit.opened)close(unit);else{releaseDrag();rest(unit);}return;}
      if(!allowed(unit)||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
      releaseDrag();let{x,y}=unit.pose;
      // Arrows move the virtual pointer, matching hover direction.
      if(event.key==='ArrowLeft')x-=.12;if(event.key==='ArrowRight')x+=.12;
      if(event.key==='ArrowUp')y-=.12;if(event.key==='ArrowDown')y+=.12;
      setPose(unit,x,y);event.preventDefault();
    });
    writeLight(unit.root,.5,.5);
  });
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',()=>{if(active)center(active,false);},{passive:true});
  window.addEventListener('blur',()=>{releaseDrag();stopSprings();close(active,true);units.forEach(unit=>rest(unit,false));});
  document.addEventListener('visibilitychange',syncMotion);reduced.addEventListener('change',syncMotion);
  document.body.dataset.depthMode='depth';document.body.dataset.depthStrength='1.2';document.body.dataset.autoRunning='false';
  document.body.dataset.previewMode='persistent-3d';
  installMaterials();syncMotion();
  window.CardPresentation=Object.freeze({depth:1.2,maximumTilt:16,automaticOrbit:false,instances:units.length,activeOnly:true,popover:true,cachedList:false,
    motion:Object.freeze({present:presentMotion.duration,retreat:retreatMotion.duration})});
})();
