'use strict';
// Paint, tree order, keyboard moves and drop markers share the same two
// planes. Array order is back to front. The tree reads from the front.
const Layers=(()=>{
  function shown(b){return KD.stack(b,true).reverse().concat(KD.stack(b,false).reverse())}
  function blocked(o){
    return before?'Viewing original':o.role==='source'?'Original pixels are protected':o.lock?'Unlock this layer first':
      o.hidden?'Show this layer first':attached(o)?'Detach ticket details first':'';
  }
  function name(o,b=current()){
    const same=KD.siblings(b.items,o);
    return same.length>1?o.name+' · '+(same.indexOf(o)+1)+' of '+same.length:o.name;
  }
  function row(o){
    const title=name(o),selectedNow=selected.includes(o.id),permanent=o.role==='source';
    const disabled=blocked(o),hint=disabled||'Drag to reorder or use Option and an arrow';
    const extra=title!==o.name?'<span class="ordinal">'+(KD.siblings(current().items,o).indexOf(o)+1)+'</span>':'';
    return '<div data-layer="'+o.id+'" class="row layer '+(selectedNow?'selected ':'')+(o.hidden?'dim ':'')+(o.lock?'protected':'')+'" title="'+esc(hint)+'">'+
      '<span class="grip" aria-hidden="true">'+ico('grip')+'</span>'+
      btn('layer-'+o.id,o.kind,title,'<span class="truncate">'+esc(o.name)+'</span>'+extra,'grow')
        .replace('<button ','<button aria-pressed="'+selectedNow+'" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" ')+
      btn('lock-'+o.id,o.lock?'lock':'unlock',permanent?'Protected original':(o.lock?'Unlock ':'Lock ')+title,'',o.lock?'locked':'',permanent||before)+
      btn('hide-'+o.id,o.hidden?'hidden':'eye',permanent?'Original stays visible':(o.hidden?'Show ':'Hide ')+title,'',o.hidden?'invisible':'',permanent||before)+'</div>';
  }
  function controls(o){
    const reason=blocked(o),b=current();
    const move=(id,title)=>{
      const why=reason||(!KD.canOrder(b,o.id,id)?(id==='up'?'Already at the front':'Already at the back'):'');
      return btn(id,id,title+(why?' · '+why:''),'','',!!why);
    };
    return '<div class="line" title="'+esc(reason)+'">'+
      btn('lock-'+o.id,o.lock?'lock':'unlock',o.role==='source'?'Protected original':o.lock?'Unlock':'Lock','',o.lock?'locked':'',o.role==='source')+
      move('up','Bring forward')+move('lower','Send backward')+btn('copy','copy','Duplicate','','',!!reason)+
      btn('trash','trash','Delete','','',!!reason)+'</div>'+(reason?'<small class="layerReason">'+esc(reason)+'</small>':'');
  }
  function focusRow(id){
    const el=$('tree').querySelector('[data-do="layer-'+id+'"]');
    if(el&&!$('tree').hidden){el.scrollIntoView({block:'nearest'});el.focus({preventScroll:true})}
  }
  function move(id,how,target,focus=false){
    const b=current(),o=b.items.find(a=>a.id===id);
    if(!o)return;
    const reason=blocked(o);
    if(reason){toast(reason);return}
    if(!KD.canOrder(b,id,how,target)){toast('This layer cannot move there.');return}
    selected=[o.id];dir=!!o.direction;if(dir)marks=true;edit(()=>KD.reorder(b,id,how,target));
    if(focus)focusRow(o.id);
    const order=shown(b);
    toast(name(o)+' moved to '+(order.indexOf(o)+1)+' of '+order.length);
  }
  const tree=$('tree');
  let sort=null,ignoreClick=false;
  // Measure once in scroll coordinates. Row gaps, borders, SVGs and the
  // sticky tab strip should never make the insertion point blink on/off.
  function begin(s){
    const r=tree.getBoundingClientRect(),top=tree.querySelector('.dockTitle').getBoundingClientRect().bottom;
    const order=shown(current()),nodes=[...tree.querySelectorAll('[data-layer]')];
    const rows=nodes.map((row,index)=>{
      const rect=row.getBoundingClientRect(),o=order[index];
      return {row,index,id:o.id,plane:!!o.direction,source:o.role==='source',
        mid:rect.top+rect.height/2+tree.scrollTop,half:rect.height/2};
    });
    const from=rows.findIndex(a=>a.row===s.row);
    if(from<0)return;
    const same=rows.filter(a=>a.plane===rows[from].plane&&!a.source);
    const label=document.createElement('div');
    label.className='layerDrag';label.setAttribute('aria-hidden','true');
    label.innerHTML=ico(order[from].kind)+'<b class="truncate">'+esc(s.row.querySelector('.grow').innerText.trim().replace(/\s+/g,' '))+'</b><span></span>';
    document.body.appendChild(label);
    Object.assign(s,{moved:true,label,r,top,from,first:same[0],last:same.at(-1),rows});
    s.row.classList.add('sorting');tree.classList.add('ordering');tree.setPointerCapture(s.pointerId);
  }
  function aim(s){
    const {r,top,first,last,from,rows,x,y,label}=s;
    const low=r.bottom,valid=x>=r.left-18&&x<=r.right+26&&y>=top-25&&y<=low+20;
    const at=clamp(y,top+1,low-1)+tree.scrollTop;
    // Travel towards the next row to swap. The first few pixels inside a
    // neighbour count too, even on a short drag from the grip.
    let i=first.index,j=last.index+1;
    while(i<j){
      const mid=(i+j)>>1,a=rows[mid];
      if(at<a.mid+Math.sign(from-mid)*Math.min(6,a.half*.36))j=mid;
      else i=mid+1;
    }
    const isAbove=i<=from,index=isAbove?i:i-1,target=rows[index];
    const how=isAbove?'above':'below';
    const reason=!valid?'Cancel':at<first.mid-first.half-6&&first.index>0?'Direction above':
      at>last.mid+last.half+6&&last.index<rows.length-1?(last.plane?'Artwork below':'Protected original'):'';
    const allowed=!reason&&index!==from&&KD.canOrder(current(),s.id,how,target.id);
    const marker=allowed?target.row:null;
    if(s.marker!==marker){
      s.marker?.classList.remove('dropBefore','dropAfter');
      marker?.classList.add(isAbove?'dropBefore':'dropAfter');s.marker=marker;
    }
    s.over=allowed?target.id:null;s.how=how;
    const text=reason||(index+1)+' / '+rows.length;
    if(label.lastChild.textContent!==text)label.lastChild.textContent=text;
    label.classList.toggle('invalid',!!reason);
    label.style.transform='translate('+Math.min(innerWidth-label.offsetWidth-6,Math.max(r.right+8,x+16))+'px,'+
      clamp(y+(r.right+label.offsetWidth+12<innerWidth?-16:y<top+46?14:-52),6,innerHeight-40)+'px)';
    const edge=Math.min(46,(low-top)/4);
    s.speed=!valid?0:clamp((y-low+edge)/edge,0,1)-clamp((top+edge-y)/edge,0,1);
  }
  function scroll(time){
    const s=sort;if(!s?.moved)return;
    if(!s.row.isConnected){stop(true);return}
    if(s.speed){
      const ms=clamp(time-(s.lastFrame??time-16),0,32);
      s.scrollCarry+=s.speed*Math.abs(s.speed)*ms*.76;
      const step=Math.trunc(s.scrollCarry);
      if(step){tree.scrollTop+=step;s.scrollCarry-=step}
    }
    if(s.offset!==tree.scrollTop){s.offset=tree.scrollTop;aim(s)}
    s.lastFrame=time;s.frame=requestAnimationFrame(scroll);
  }
  function stop(cancel=false){
    const s=sort;sort=null;
    if(!s?.moved)return;
    cancelAnimationFrame(s.frame);
    tree.classList.remove('ordering');s.label.remove();
    s.row.classList.remove('sorting');s.marker?.classList.remove('dropBefore','dropAfter');
    if(tree.hasPointerCapture(s.pointerId))tree.releasePointerCapture(s.pointerId);
    ignoreClick=true;setTimeout(()=>{ignoreClick=false},0);
    if(!cancel&&s.over&&s.row.isConnected)move(s.id,s.how,s.over,true);
  }
  tree.addEventListener('pointerdown',e=>{
    if(sort||e.button!==0||!e.isPrimary||before||e.target.closest('button:not(.grow)'))return;
    const row=e.target.closest('[data-layer]');if(!row)return;
    const id=row.dataset.layer,o=current().items.find(o=>o.id===id);
    if(!o||blocked(o))return;
    sort={id,row,x:e.clientX,y:e.clientY,pointerId:e.pointerId,scrollCarry:0};
  });
  window.addEventListener('pointermove',e=>{
    const s=sort;
    if(!s||e.pointerId!==s.pointerId)return;
    if(!(e.buttons&1)||!s.row.isConnected){stop(true);return}
    if(!s.moved){
      if(Math.hypot(e.clientX-s.x,e.clientY-s.y)<4)return;
      begin(s);if(!s.moved){stop(true);return}
      s.frame=requestAnimationFrame(scroll);
    }
    s.x=e.clientX;s.y=e.clientY;aim(s);
  });
  window.addEventListener('pointerup',e=>{
    if(sort&&e.pointerId===sort.pointerId){
      if(sort.moved){sort.x=e.clientX;sort.y=e.clientY;aim(sort)}
      stop(false);
    }
  });
  for(const type of ['pointercancel','lostpointercapture']){
    tree.addEventListener(type,e=>{if(sort?.pointerId===e.pointerId&&(type!=='lostpointercapture'||e.target===tree))stop(true)});
  }
  window.addEventListener('resize',()=>stop(true));
  window.addEventListener('blur',()=>stop(true));
  tree.addEventListener('click',e=>{if(ignoreClick){e.preventDefault();e.stopImmediatePropagation()}},true);
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&sort){stop(true);e.preventDefault();e.stopImmediatePropagation();return}
    if(sort?.moved){e.preventDefault();e.stopImmediatePropagation();return}
    if(sheet.open||drag||e.target.closest('input,textarea,select,[role=separator]'))return;
    const arrow=e.altKey&&['ArrowUp','ArrowDown'].includes(e.key),bracket=(e.metaKey||e.ctrlKey)&&['[',']'].includes(e.key);
    if(!arrow&&!bracket)return;
    const row=e.target.closest('[data-layer]'),id=row?.dataset.layer||(selected.length===1&&selected[0]);
    if(!id)return;
    e.preventDefault();e.stopImmediatePropagation();move(id,['ArrowUp',']'].includes(e.key)?'up':'lower',null,!!row);
  },true);
  return {row,shown,controls,move,name,focusRow};
})();
