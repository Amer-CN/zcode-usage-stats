/* Final original-scale composition: one card, restored backdrop, and foreground usage ink.
 * A display tier picks a profile; the stack, inputs and artwork stay shared. */
(() => {
  'use strict';
  const card=window.ModelCard;
  const mount=card.mountCard;
  const depthOf=card.depthOf;
  const viewport=window.CardViewport;
  // Base depths at 1.0×; the product applies the fixed 1.2× multiplier.
  // UR (crossing): the character breaks forward past the frame and the nickname.
  // SSR (fullart): the character stands well off the background but stays behind the frame;
  // the nickname sits between them, so the figure covers part of it as on UR.
  const PROFILES=Object.freeze({
    UR:Object.freeze({code:'UR',name:'传说',comp:'crossing',
      depths:Object.freeze({character:48,archiveName:20,archiveGrade:52,archiveReadout:54,archiveFoot:54,front:54}),
      boundary:viewport.OPEN_TOP}),
    // The art-window line is card print, so it gets its own plane behind the character.
    SSR:Object.freeze({code:'SSR',name:'史诗',comp:'fullart',
      depths:Object.freeze({distant:3,foil:4,artWindow:5,archiveName:9,character:20,frame:26,archiveBrand:29,archiveGrade:33,archiveReadout:33,archiveFoot:33,front:33}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true}),
    // SR (fullart): shallower than SSR, same order.
    SR:Object.freeze({code:'SR',name:'超稀有',comp:'fullart',
      depths:Object.freeze({distant:2,foil:3,artWindow:4,archiveName:6,character:13,frame:18,archiveBrand:20,archiveGrade:23,archiveReadout:23,archiveFoot:23,front:23}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true}),
    // R and N share SR's full-art composition: the figure stays at full size behind
    // the frame. They differ from SR in material and depth only.
    R:Object.freeze({code:'R',name:'稀有',comp:'fullart',
      depths:Object.freeze({distant:1,foil:2,artWindow:3,archiveName:4,character:9,frame:13,archiveBrand:15,archiveGrade:17,archiveReadout:17,archiveFoot:17,front:17}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true}),
    // N is flat: depth is the first upgrade R unlocks. Its depths only fix the
    // stacking order; every plane is drawn at Z0.
    N:Object.freeze({code:'N',name:'普通',comp:'fullart',flat:true,
      depths:Object.freeze({distant:1,foil:2,artWindow:3,archiveName:4,character:9,frame:13,archiveBrand:15,archiveGrade:17,archiveReadout:17,archiveFoot:17,front:17}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true})
  });
  // Depth is looked up per tier; a bare composition key resolves to its first profile.
  const profileOf=key=>PROFILES[key]||Object.values(PROFILES).find(profile=>profile.comp===key);
  card.depthOf=(key,plane)=>{const profile=profileOf(key);return profile?.depths[plane]??depthOf(profile?.comp??key,plane);};
  card.mountCard=(root,main)=>{
    mount(root,main);
    const profile=PROFILES[root.dataset.displayTier]||PROFILES.UR;
    const material=card.materialOf(root.dataset.model);
    root.dataset.comp=profile.comp;
    root.dataset.depthKey=profile.code;
    root.dataset.flat=String(Boolean(profile.flat));
    root.classList.add('original-scale-study');
    const scene=root.querySelector('.scene');
    scene.querySelectorAll('.model-tag,[data-plane="archiveTrace"],[data-plane="archiveLedge"]').forEach(plane=>plane.remove());
    scene.querySelectorAll('.archive-grade b').forEach(label=>{label.textContent=profile.code;});
    scene.querySelectorAll('.archive-grade').forEach(badge=>{badge.dataset.len=String(profile.code.length);});
    scene.querySelectorAll('.archive-grade>span').forEach(label=>label.remove());
    const frame=scene.querySelector('.frame-plane');
    frame.insertAdjacentHTML('beforeend','<span class="ur-frame-box" aria-hidden="true"></span><span class="ur-art-window" aria-hidden="true"></span>');
    // When the frame sits in front of the character, the line through the art must not:
    // it moves to its own plane behind the figure. Planes are later ordered by depth.
    if(profile.printBehindArt){
      const print=document.createElement('span');
      print.className='plane archive-plane art-window-plane';
      print.dataset.plane='artWindow';
      print.setAttribute('aria-hidden','true');
      print.appendChild(frame.querySelector('.ur-art-window'));
      scene.insertBefore(print,scene.querySelector('.character-plane'));
    }
    const world=scene.querySelector('.sea-world,.manuscript-world,.dragon-world');
    if(world){
      const wordmark=document.createElement('span');
      wordmark.className='background-wordmark';
      wordmark.setAttribute('aria-hidden','true');
      material.wordmark.forEach(line=>{
        const span=document.createElement('span');
        span.textContent=line;
        wordmark.appendChild(span);
      });
      world.appendChild(wordmark);
    }
    const portrait=scene.querySelector('.character-plane>.character-art>img');
    if(portrait)portrait.alt=material.alt;
    root.querySelectorAll('.archive-tide').forEach(node=>node.remove());
    root.querySelector('.card-controller').setAttribute('aria-label',`${material.brand} ${material.nickname} ${profile.code} ${profile.name}收藏卡，累计 TOKEN 223.41 亿示例用量，前景文字信息层。`);
    window.CardRaster.attach(root);
    const boundary=root.dataset.model==='claude'&&profile.code==='UR'?viewport.CLAUDE_UR_HEM:profile.boundary;
    viewport.attach(root,boundary);
    root.dataset.fullArtReady='true';
    return root;
  };
  window.FullArtStudy=Object.freeze({version:'deepseek-tiers-1',art:Object.freeze({left:0,top:-2,width:340,height:604.444444}),name:Object.freeze({left:18,top:300,size:34}),profiles:PROFILES,depths:PROFILES.UR.depths,textDepth:54});
})();
