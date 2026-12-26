'use strict';
const pilot=!!window.kodoHost;
const directEdit=pilot&&(window.parent===window||window.kodoHost.manualOnly===true);
const Capture=(()=>{
  let live=Orbit.initial(), shown, requested=false, offer=null, stale=new Set();
  const blank=()=>({id:uid(),name:'Quick Edit',version:1,revision:0,boards:[board('Choose a source',1160,760)]});
  const description=b=>!b.capture?'Native artwork':b.capture.intake==='example'?'Class sample':b.capture.intake==='tab'?'Tab capture':b.capture.source==='manual'?'Manual still':
    b.capture.source==='host'?'Shared still':(stale.has(b.id)?'Earlier view':b.capture.route+' · '+b.capture.scale+'×');
  async function checksum(src){
    if(globalThis.crypto?.subtle){
      // Hash the exact stored PNG. Re-encoding it in a different browser
      // could produce a different byte stream even for identical pixels.
      const bytes=Uint8Array.from(atob(src.slice(src.indexOf(',')+1)),c=>c.charCodeAt(0));
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    }
    // Offline, non-secure file contexts may have no SubtleCrypto. Keep only
    // an opaque revision ID there, never claim to have verified a hash.
    return null;
  }
  async function verifyCopy(state){
    const loaded=new Map();
    let unchecked=false;
    for(const b of [...state.doc.boards,...state.original.boards]){
      for(const o of b.items){
        if(o.kind!=='image')continue;
        if(!loaded.has(o.src)){
          const img=new Image();img.src=RES[o.src]||o.src;
          try{await img.decode()}catch{throw Error('An image is damaged. Your current work is unchanged.')}
          loaded.set(o.src,[img.naturalWidth,img.naturalHeight]);
        }
        if(o.role!=='source')continue;
        const [w,h]=loaded.get(o.src);
        if(w!==b.capture.pixelWidth||h!==b.capture.pixelHeight)
          throw Error('The original image size is inconsistent. Your current work is unchanged.');
        if(!b.capture.digest||!globalThis.crypto?.subtle){unchecked=true;continue}
        if(state.doc.boards.includes(b)&&await checksum(o.src)!==b.capture.digest)
          throw Error('The original image checksum does not match. Your current work is unchanged.');
      }
    }
    return !unchecked;
  }
  function validateFrame(f){
    if(!(f.surface instanceof HTMLCanvasElement))throw Error('The preview has no shareable pixels.');
    const p=f.metadata,{width:w,height:h}=f.surface;
    if(!p||!['preview','manual','host'].includes(p.source)||!w||!h||w>6000||h>6000||w*h>16000000||
      p.width*p.scale!==w||p.height*p.scale!==h||![1,2].includes(p.scale))
      throw Error('Choose a still up to 6000 px per side and 16 megapixels.');
    if(p.source==='preview'&&(!['/tour','/miami'].includes(p.route)||!Number.isSafeInteger(p.version)))throw Error('Unrecognized preview.');
  }
  async function freeze(f){
    validateFrame(f);
    // Copy before awaiting so a later paint cannot replace what the user saw.
    const {surface,metadata:p}=f,c=document.createElement('canvas');
    c.width=surface.width;c.height=surface.height;c.getContext('2d').drawImage(surface,0,0);
    const name=p.source==='preview'?(p.route==='/tour'?'Tour website':'Miami poster'):p.source==='host'?'Shared preview':p.intake==='example'?'Class sample':p.intake==='tab'?'Tab capture':'Quick Edit';
    const b=board(name,Math.max(120,p.width),Math.max(100,p.height));
    const src=c.toDataURL('image/png');
    if(src.length>32000000)throw Error('Choose a smaller image to keep this trial responsive.');
    const layer=object('image','Original image',0,0,p.width,p.height,{src,lock:true,role:'source'});
    b.items.push(layer);
    b.capture={source:p.source,width:p.width,height:p.height,scale:p.scale,pixelWidth:c.width,pixelHeight:c.height,
      ref:uid(),digest:await checksum(src),...(p.intake?{intake:p.intake}:{}),
      ...(p.source==='preview'?{route:p.route,version:p.version,scrollY:p.scrollY,scrollX:0,menu:p.menu,redacted:p.redacted}:{})};
    await picture(src).decode();
    return b;
  }
  async function adopt(f,initial=false,stillCurrent=()=>true,fresh=false){
    const id=activeId,rev=doc.revision,session=doc.id;
    const b=await freeze(f);
    if(doc.id!==session||activeId!==id||doc.revision!==rev||drag||inlineLayer||!stillCurrent())
      throw Error('Your edit changed. Open the source again when ready.');
    if(fresh){
      // Freeze and validate before replacing anything. A cancelled capture leaves the old session intact.
      const next={...blank(),boards:[b]};
      loadState({doc:next,original:clone(next),activeId:b.id,reviews:[]},{fresh:true});
      const source=b.items.find(o=>o.role==='source').src;
      for(const key of images.keys())if(key!==source)images.delete(key);
      stale.clear();sync();
    }else if((initial||!requested)&&pilot&&!rev&&!current().items.length&&doc.boards.length===1){
      doc={...blank(),name:'Orbit',boards:[b]};activeId=b.id;original=clone(doc);timeline=KD.history();
      if(b.capture.source!=='preview')doc.name=original.name='Quick Edit';
      selected=[];before=false;cam.fit='board';sync();
    }else{
      before=false;addBoard(b);
      if(activeId!==b.id)throw Error('Keep this draft and try a smaller capture.');
    }
    requested=true;
    if(sheet.open)sheet.close();
    if(directEdit&&!$('intake').hidden){
      $('intake').hidden=true;$('intake').replaceChildren();
      $('bar').inert=$('workspace').inert=false;
      art.focus({preventScroll:true});
    }
    window.kodoOverlay?.adopted(b);
    return b;
  }
  async function still(file,source='manual',intake){
    if(!file)return;
    return adopt(await decode(file,source,intake));
  }
  async function decode(file,source='manual',intake){
    if(file.size>24000000||!['image/png','image/jpeg','image/webp'].includes(file.type))
      throw Error('Choose a PNG, JPEG or WebP up to 24 MB.');
    const bytes=new Uint8Array(await file.slice(0,32).arrayBuffer());
    const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
    const sig=String.fromCharCode(...bytes);
    if(!(file.type==='image/png'&&png||file.type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216||
      file.type==='image/webp'&&sig.startsWith('RIFF')&&sig.slice(8,12)==='WEBP'))throw Error('The file does not match its image type.');
    if(png&&(bytes.length<24||new DataView(bytes.buffer).getUint32(16)*new DataView(bytes.buffer).getUint32(20)>16000000))
      throw Error('Choose a PNG up to 16 megapixels.');
    const src=URL.createObjectURL(file);
    try{
      const img=new Image();img.src=src;await img.decode();
      const width=img.naturalWidth,height=img.naturalHeight;
      if(!width||!height||width>6000||height>6000||width*height>16000000)
        throw Error('Choose a still up to 6000 px per side and 16 megapixels.');
      const surface=document.createElement('canvas');surface.width=width;surface.height=height;
      surface.getContext('2d').drawImage(img,0,0);
      return {surface,metadata:{source,width,height,scale:1,intake}};
    }finally{URL.revokeObjectURL(src)}
  }
  function refresh(){
    shown=Orbit.render(live);
    const holder=$('previewPixels');holder.replaceChildren(shown.surface);
    // Interactive hotspots are part of this fictional page only. The picker
    // receives the flattened canvas, without links, DOM bounds or labels.
    const buttonAt=e=>{
      const r=shown.surface.getBoundingClientRect();
      const phone=live.width===390,base=phone?390:1160;
      const x=(e.clientX-r.left)*base/r.width;
      const y=((e.clientY-r.top)*live.height/r.height+live.scroll)*base/live.width;
      return phone?((x>=24&&x<=188&&y>=608&&y<=656)||(x>=282&&x<=373&&y<62)):
        ((x>=62&&x<=276&&y>=534&&y<=596)||(x>=969&&x<=1102&&y<88));
    };
    shown.surface.onpointermove=e=>{shown.surface.style.cursor=buttonAt(e)||live.menu?'pointer':''};
    shown.surface.onclick=e=>{
      if(live.menu||buttonAt(e)){
        $('ticketMenu').checked=live.menu=!live.menu;refresh();
      }
    };
    if(live.redact){
      const overlay=document.createElement('div');
      overlay.className='redactions';
      overlay.innerHTML='<input aria-label="Fictional private field" readonly value="Private test entry"><span aria-label="Restricted frame">Restricted frame</span>';
      holder.append(overlay);
    }
    const p=shown.metadata;
    $('frameInfo').textContent=p.route+'   ·   '+p.width+' × '+p.height+' CSS px   ·   '+p.scale+'×   ·   y '+p.scrollY+'   ·   v'+p.version+(p.redacted?'   ·   Bottom strip excluded':'');
  }
  function intake(){
    const start=$('intake');
    $('bar').inert=$('workspace').inert=true;
    start.innerHTML='<div class="intakeHome"><div class="intakeBrand"><img alt="" src="'+RES['assets/ante-mark.svg']+'">Ante Companion</div>'+
      '<div class="intakeDrop"><div class="intakeMark" aria-hidden="true">'+ico('image')+ico('select')+'</div>'+
      '<h1 id="intakeTitle">Start with a screenshot</h1>'+
      '<p>Paste or drop an image. Move or resize its parts, then add directions for your build.</p>'+
      '<div class="intakeActions">'+btn('tool-image','image','Choose a screenshot','Choose image','solid')+TabStill.control('border')+'</div>'+
      '<small id="intakeHint" role="status">PNG, JPEG or WebP · up to 24 MB and 16 megapixels</small></div>'+
      '<button type="button" class="trySample" id="trySample"><img alt="" src="'+RES['assets/sample.png']+'">'+
        '<span>Try the class sample<small>Resize text, move a background or edit a button.</small></span>'+ico('back')+'</button>'+
      '<p class="intakePrivacy">Manual return · No chat connected<br>Copy the reviewed prompt and save the images to attach yourself.</p></div>';
    $('trySample').onclick=async e=>{
      const button=e.currentTarget;button.disabled=true;
      try{
        // Exactly the same flattened PNG path as a user-chosen image.
        const bytes=Uint8Array.from(atob(RES['assets/sample.png'].split(',')[1]),s=>s.charCodeAt(0));
        await still(new Blob([bytes],{type:'image/png'}),'manual','example');
      }catch(error){button.disabled=false;failure(error)}
    };
    window.kodoTransfer?.intake(start);
    start.hidden=false;
    start.querySelector('button').focus({preventScroll:true});
  }
  function open(){
    if(!pilot)return;
    if(directEdit){
      if(!$('intake').hidden){$('imageImport').click();return}
      modal('Add a view','<div id="sourceView"><p>Paste or drop a screenshot, or choose a new view. Each one opens on its own artboard.</p>'+
        btn('tool-image','image','Choose a screenshot','Choose image','solid')+TabStill.control('border')+
        '<small role="status" id="sourceHint">PNG, JPEG or WebP. The original stays locked.</small></div>');
      window.kodoTransfer?.addView($('sourceView'));
      return;
    }
    modal('Sample build','<div id="sourceView"><div class="sourceControls">'+
      '<select id="route" aria-label="Page"><option value="tour">Tour page</option><option value="poster">Miami poster</option></select>'+
      '<select id="viewportSize" aria-label="Viewport"><option value="1160">Desktop</option><option value="768">Tablet</option><option value="390">Phone</option></select>'+
      '<select id="density" aria-label="Pixel scale"><option value="1">1×</option><option value="2">2×</option></select>'+
      '<label><input id="ticketMenu" type="checkbox"> Tickets</label></div>'+
      '<div id="previewPixels"></div><small id="frameInfo"></small>'+
      '<div class="sourceControls"><label class="grow">Scroll <input type="range" min="0" max="480" step="1" id="scrollY"></label>'+
      '<label><input type="checkbox" id="sensitive"> Test privacy</label><button type="button" id="revise">Update build</button></div>'+
      '<div class="sourceActions"><button type="button" id="manual">'+ico('image')+' Choose image</button>'+
      TabStill.control()+(offer?'<button type="button" id="shared">Use shared still</button>':'')+
      '<button type="button" class="solid" id="take" aria-keyshortcuts="K">'+ico('select')+' Edit this view <kbd>K</kbd></button></div>'+
      '<small id="sourceHint" role="status">Fictional preview. '+(offer?'One still is available.':'No other page was shared. Paste or choose a still to edit it.')+' Each capture opens a separate artboard.</small></div>');
    for(const [id,key] of [['route','sample'],['viewportSize','width'],['density','scale'],['scrollY','scroll'],['ticketMenu','menu'],['sensitive','redact']]){
      const el=$(id),checked=el.type==='checkbox';
      if(checked)el.checked=live[key];else el.value=live[key];
      el.oninput=()=>{live[key]=checked?el.checked:key==='sample'?el.value:+el.value;live.height=Orbit.sizes[live.width];refresh()};
    }
    $('previewPixels').onwheel=e=>{
      e.preventDefault();const slider=$('scrollY');
      slider.value=live.scroll+e.deltaY;live.scroll=+slider.value;refresh();
    };
    $('revise').onclick=()=>{
      live.version++;
      for(const b of doc.boards)if(b.capture?.source==='preview'&&b.capture.version<live.version)stale.add(b.id);
      refresh();sync();
      $('sourceHint').textContent='Build changed. Keep the frozen original or open this update alongside it.';
    };
    $('manual').onclick=()=>$('imageImport').click();
    if($('shared'))$('shared').onclick=async()=>{
      try{await still(offer,'host')}catch(e){failure(e)}
    };
    $('take').onclick=async()=>{
      $('take').disabled=true;
      try{await adopt(shown)}catch(e){failure(e)}finally{if($('take'))$('take').disabled=false}
    };
    refresh();
  }
  function failure(err){
    const message=err instanceof Error&&!(err instanceof DOMException)?err.message:'This image could not be opened. The previous edit is intact.';
    if(sheet.open&&$('sourceHint'))$('sourceHint').textContent=message;
    else if($('intakeHint'))$('intakeHint').textContent=message;
    else toast(message);
  }
  async function init(){
    if(!pilot)return;
    leftOpen=rightOpen=false;saved='Session only';
    if(directEdit){intake();return}
    // Only choose a viewport for a fictional sample, never resize a supplied still.
    function sampleViewport(sample){
      const width=innerWidth<=510?390:innerWidth<835?768:1160;
      return {...Orbit.initial(sample),width,height:Orbit.sizes[width]};
    }
    const ready=Promise.all([document.fonts.load('800 120px Hanken'),document.fonts.load('600 17px "Spline Mono"')]);
    let loading=false;
    async function hydrate(){
      const s=window.kodoHost.snapshot();
      if(!s.sample||requested||loading||doc.revision||sheet.open||current().items.length)return;
      loading=true;
      try{await ready;live=sampleViewport(s.sample);await adopt(Orbit.render(live),true)}
      catch(e){failure(e)}finally{loading=false}
    }
    window.addEventListener('kodo-host',hydrate);
    window.addEventListener('kodo-preview',()=>{
      if(!sheet.open&&!inlineLayer&&!drag&&!loading)open();
    });
    window.addEventListener('kodo-still',e=>{
      if(e.detail instanceof Blob){offer=e.detail;toast('A sample still is ready in Preview source.')}
    });
    hydrate();
    setTimeout(()=>{if(!requested&&!loading&&!doc.revision&&!sheet.open)open()},4600);
  }
  return {init,blank,still,decode,adopt,freeze,verifyCopy,validateFrame,description,open,failure,isStale:b=>stale.has(b.id)};
})();
