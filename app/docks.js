'use strict';
// View preferences are independent of documents, capture records and editor history.
const Docks=(()=>{
  const key='kodo.design.panels.v1';
  const options={
    treeTab:'both',inspectorTab:'artwork',left:238,right:264,
    work:{tree:!pilot,prop:!pilot},atlas:{tree:false,prop:false}
  };
  if(!pilot)try{
    const v=JSON.parse(localStorage.getItem(key)||'null');
    if(v&&['both','boards','layers'].includes(v.treeTab)){
      options.treeTab=v.treeTab;
      if(v.inspectorTab==='direction')options.inspectorTab=v.inspectorTab;
      for(const side of ['left','right'])if(Number.isFinite(v[side]))options[side]=clamp(v[side],190,430);
      for(const workspace of ['work','atlas'])for(const id of ['tree','prop'])
        if(typeof v[workspace]?.[id]==='boolean')options[workspace][id]=v[workspace][id];
    }
  }catch{/* An unavailable preference store never prevents editing. */}
  const prefs=()=>options[atlas?'atlas':'work'];
  function remember(){
    if(!pilot)try{localStorage.setItem(key,JSON.stringify(options))}catch{}
  }
  function chooseInspector(value){
    options.inspectorTab=value?'direction':'artwork';remember();
  }
  function load(initial=false){
    if(initial&&options.inspectorTab==='direction'){dir=marks=true;tool='select'}
    leftOpen=!compact.matches&&prefs().tree;rightOpen=!compact.matches&&prefs().prop;
  }
  function widths(){
    const limit=Math.max(202,Math.min(430,Math.round((innerWidth-426)/2)));
    for(const side of ['left','right']){
      const value=clamp(options[side],side==='left'?198:222,limit);
      $('workspace').style.setProperty('--'+side+'Width',value+'px');
      const edge=$(side+'Resize');edge.setAttribute('aria-valuenow',value);
      edge.setAttribute('aria-valuemax',limit);edge.setAttribute('aria-valuemin',side==='left'?198:222);
    }
  }
  function action(id){
    const side=id==='tree'||id.startsWith('view-')?'tree':'prop';
    if(id.startsWith('view-')){
      options.treeTab=id.slice(5);
      leftOpen=true;
    }else if(id==='dock-art'||id==='dock-dir'){
      rightOpen=true;dir=id==='dock-dir';if(dir)marks=true;
      tool=dir?'ink':'select';chooseInspector(dir);
    }else if(side==='tree')leftOpen=!leftOpen;
    else rightOpen=!rightOpen;
    if(compact.matches){
      if(side==='tree')rightOpen=false;else leftOpen=false;
    }else prefs()[side]=side==='tree'?leftOpen:rightOpen;
    remember();sync();
    if(id.startsWith('view-'))$('tree').scrollTop=0;
  }
  function treeHeader(){
    const tab=options.treeTab;
    return '<div class="dockTitle"><div class="tabs" role="group" aria-label="Navigator tabs">'+
      btn('view-both','work','Show both groups','',tab==='both'?'on':'')+
      btn('view-boards','','Artboards tab','Artboards',tab==='boards'?'on':'')+
      btn('view-layers','','Layers tab','Layers',tab==='layers'?'on':'')+'</div>'+
      btn('tree','collapseL','Collapse navigator')+'</div>';
  }
  function render(){
    widths();
    $('leftRail').hidden=leftOpen||compact.matches||focused;
    $('rightRail').hidden=rightOpen||compact.matches||focused;
    $('leftResize').hidden=!leftOpen||compact.matches||atlas||focused;
    $('rightResize').hidden=!rightOpen||compact.matches||atlas||focused;
    $('tree').dataset.view=options.treeTab;
    for(const id of ['leftRail','rightRail']){
      if($(id).hidden)continue;
      const left=id==='leftRail';
      setHTML(id,left?
        btn('tree','collapseR','Expand navigator')+btn('view-boards','atlas','Open artboards tab')+btn('view-layers','layers','Open layers tab'):
        btn('prop','collapseL','Expand inspector')+btn('dock-art','sliders','Open artwork tab')+btn('dock-dir','note','Open direction tab'));
    }
    for(const control of document.querySelectorAll('[data-do="tree"],[data-do="prop"]')){
      const left=control.dataset.do==='tree';
      control.setAttribute('aria-controls',left?'tree':'inspector');
      control.setAttribute('aria-expanded',String(left?leftOpen:rightOpen));
    }
    for(const control of document.querySelectorAll('.tabs button'))
      control.setAttribute('aria-pressed',String(control.classList.contains('on')));
  }
  for(const side of ['left','right']){
    const el=$(side+'Resize'),sign=side==='left'?1:-1;
    let grip;
    const resize=value=>{
      options[side]=clamp(value,Number(el.getAttribute('aria-valuemin')),Number(el.getAttribute('aria-valuemax')));
      widths();
    };
    el.onpointerdown=e=>{
      if(e.button!==0)return;
      grip={x:e.clientX,start:Number(el.getAttribute('aria-valuenow'))};el.setPointerCapture(e.pointerId);
    };
    el.onpointermove=e=>{if(grip)resize(grip.start+sign*(e.clientX-grip.x))};
    el.onpointercancel=()=>{if(grip)resize(grip.start)};
    el.onlostpointercapture=()=>{grip=null;remember()};
    el.ondblclick=()=>{resize(side==='left'?238:264);remember()};
    el.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      resize(e.key==='Home'?0:e.key==='End'?500:Number(el.getAttribute('aria-valuenow'))+sign*(e.key==='ArrowLeft'?-12:12));
      remember();
    };
  }
  window.addEventListener('resize',widths);
  return {action,render,load,treeHeader,chooseInspector};
})();
