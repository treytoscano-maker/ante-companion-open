'use strict';
// Each comment is one ordinary, reversible direction arrow. Its tip is the
// measured location. No chat title, host window or extra layer format is saved.
window.kodoOverlay=(()=>{
  const state=()=>window.kodoHost.sourceState();
  const mac=state().mac;
  const native=NativeChannel.send;
  const hideButton=()=>mac?'<button type="button" class="tuck" aria-label="Hide overlay" title="Hide overlay · ⌘W">'+ico('lower')+'<span>Hide</span></button>':'';
  const pop=document.createElement('dialog');
  pop.id='commentBox';pop.setAttribute('aria-labelledby','commentHeading');
  pop.innerHTML='<div class="line"><b id="commentHeading">Comment</b><small id="commentXY"></small></div>'+
    '<textarea id="commentBody" aria-label="Comment at this point" maxlength="900" placeholder="What should change here?" rows="3"></textarea>'+
    '<div class="line"><label title="Excluded from the prompt and marked image"><input type="checkbox" id="commentPrivate">Private</label>'+
    '<button type="button" id="cancelComment">Cancel</button><button type="button" class="solid" id="addComment">Add</button></div>';
  document.body.append(pop);
  const text=$('commentBody'),save=$('addComment');
  const start=()=>{selected=[];marks=true;dir=false;setTool('comment');art.focus({preventScroll:true})};
  function toggle(){
    if(before||sheet.open||inlineLayer||drag||Refine.active||!current().capture)return;
    if(tool!=='comment')return start();
    setTool('select');art.focus({preventScroll:true});
  }
  // Hit only an arrow's visible stroke, not the empty rectangle around it.
  function near(p){
    if(!marks)return;
    return current().items.slice().reverse().find(o=>{
      if(!o.direction||o.kind!=='arrow'||!o.instruction||o.hidden||o.lock||!o.points?.length)return false;
      const a=projected(o),s=point(a,...a.points[0]),end=point(a,...a.points.at(-1));
      const dx=end.x-s.x,dy=end.y-s.y;
      const t=clamp(((p.x-s.x)*dx+(p.y-s.y)*dy)/(dx*dx+dy*dy||1),0,1);
      return Math.hypot(s.x+t*dx-p.x,s.y+t*dy-p.y)*cam.z<=10;
    });
  }
  const hover=document.createElement('div');
  hover.id='commentHover';hover.hidden=true;document.body.append(hover);
  art.addEventListener('pointermove',e=>{
    const o=tool==='comment'&&!before&&!drag&&!pop.open?near(local(mouse(e))):null;
    hover.hidden=!o;
    if(!o)return;
    hover.textContent=(o.privateNote?'Private · ':'')+o.instruction;
    hover.style.left=clamp(e.clientX+14,8,innerWidth-hover.offsetWidth-8)+'px';
    hover.style.top=clamp(e.clientY-hover.offsetHeight-12,8,innerHeight-hover.offsetHeight-8)+'px';
  });
  for(const evt of ['pointerleave','pointerdown','wheel','keydown'])art.addEventListener(evt,()=>hover.hidden=true);
  function place(p){
    if(before||drag||sheet.open||pop.open||!current().capture)return;
    const b=current(),w=widthOf(b),h=size(b,w).height;
    const x=clamp(Math.round(p?.x??w/2),0,w-1),y=clamp(Math.round(p?.y??h/2),0,h-1);
    const found=near({x,y});
    const pin=found?point(projected(found),...found.points.at(-1)):{x,y};
    const rect=art.getBoundingClientRect();
    const sx=rect.left+cam.x+(b.left+pin.x)*cam.z,sy=rect.top+cam.y+(b.top+pin.y)*cam.z;
    $('commentXY').textContent='≈ '+Math.round(pin.x)+', '+Math.round(pin.y)+' px';
    text.value=found?.instruction||'';$('commentPrivate').checked=!!found?.privateNote;
    save.textContent=found?'Update':'Add';
    text.oninput=()=>{save.disabled=!text.value.trim()};text.oninput();
    pop.showModal();
    const width=pop.offsetWidth,height=pop.offsetHeight;
    const right=sx+width+28<=innerWidth,left=sx-width-28>=0;
    const x0=right?sx+20:left?sx-20-width:sx-width/2;
    const y0=right||left?sy-35:sy+height+28<=innerHeight?sy+20:sy-height-20;
    pop.style.left=clamp(x0,8,innerWidth-width-8)+'px';
    pop.style.top=clamp(y0,8,innerHeight-height-8)+'px';
    $('commentPoint')?.remove();
    const dot=document.createElement('div');dot.id='commentPoint';document.body.append(dot);
    dot.style.left=sx+'px';dot.style.top=sy+'px';
    text.focus();text.select();
    pop.onclose=()=>{if(pop.open)return;dot.remove();text.value='';save.onclick=null;art.focus({preventScroll:true})};
    $('cancelComment').onclick=()=>pop.close();
    text.onkeydown=e=>{
      if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.stopPropagation();e.preventDefault();if(!save.disabled)save.click()}
    };
    save.onclick=()=>{
      const instruction=text.value.trim(),privateNote=$('commentPrivate').checked;
      if(!instruction||b!==current()||!pop.open)return;
      pop.close();
      edit(()=>{
        if(found){Object.assign(found,{instruction,privateNote});return}
        const dx=Math.min(w*.31,68/cam.z),dy=Math.min(h*.28,46/cam.z);
        const u=x>w/2?1:0,v=y>h/2?1:0;
        const target=itemAt({x,y},b);
        const arrow=object('arrow','Comment',x-dx*u,y-dy*v,dx,dy,{
          points:[[1-u,1-v],[u,v]],fill:'#8e78ff',size:clamp(3.3/cam.z,1,14),direction:true,instruction,privateNote
        });
        if(target&&!target.direction&&target.role!=='source')arrow.target=target.id;
        else if(!target||target.role==='source'){
          const guess=Picker.candidate({x,y});if(guess)arrow.regionKind=guess.kind;
        }
        b.items.push(arrow);marks=true;
      });
      toast(privateNote?'Private comment · excluded from review':'Comment saved · Click its arrow to edit');
    };
  }
  document.addEventListener('click',event=>{
    if(!event.isTrusted)return;
    if(event.target.closest('.tuck'))native('tuck').catch(()=>toast('Use ⌘W to hide Ante Companion.'));
    if(event.target.closest('.expandChat')){
      const button=event.target.closest('.expandChat');button.disabled=true;
      window.kodoHost.expand().then(ok=>{
        if(!ok&&$('intakeHint'))$('intakeHint').textContent='Popup unavailable. Choose the image here instead.';
      }).finally(()=>button.disabled=false);
    }
  });
  function intake(){
    const home=document.querySelector('.intakeHome');
    if(!home)return;
    if(mac){
      home.querySelector('h1').textContent='Comment over any app';
      home.querySelector('.intakeDrop p').textContent='Hide Ante Companion, then press ⌥⌘K over a chat, image or build. Drag around what you want to edit.';
      home.querySelector('.intakeBrand').insertAdjacentHTML('beforeend',hideButton());
    }
  }
  function hostButton(){
    const list=document.querySelector('#intake .intakeActions');
    if(!list||mac)return;
    const old=list.querySelector('.expandChat');
    if(document.documentElement.hasAttribute('data-comment-window')){
      $('intakeTitle').textContent='Comment over chat';
      document.querySelector('#intake .intakeDrop p').textContent=state().attachment?
        'Preview the image from this chat, then select an object or press C to comment.':
        'Choose the image to comment on. You can also paste a screenshot of the current build.';
    }
    if(!state().expand){old?.remove();return}
    if(!old)list.insertAdjacentHTML('afterbegin','<button type="button" class="expandChat solid">'+ico('focus')+'Open over chat</button>');
  }
  window.addEventListener('kodo-host',hostButton);
  return {
    actions:()=>btn('comment','note','Comment at a point · C',nameTag('Comment'),'commentMode'+(tool==='comment'?' on':''),before)+hideButton(),
    review(){
      if(mac)$('cancelReview').insertAdjacentHTML('beforebegin',hideButton());
    },
    intake(){intake();hostButton()},
    keys(capture,resume){
      const copy=document.querySelector('.intakeDrop p');
      if(copy)copy.textContent=(capture?'Press ⌥⌘K over a chat, image or build.':'Choose Capture Area from the Ante Companion menu.')+
        ' Drag around what you want to edit.'+(resume?' Use ⌥⌘J to hide or resume.':'');
    },
    toggle,place,writing:()=>pop.open,
    adopted(b){
      if(!mac&&b.capture.source!=='host'&&!document.documentElement.hasAttribute('data-comment-window'))return;
      if(doc.boards.length>1){isolated=true;oldCam=null;cam.fit='board'}
      selected=[];marks=true;dir=false;setTool('select');art.focus({preventScroll:true});
    }
  };
})();
