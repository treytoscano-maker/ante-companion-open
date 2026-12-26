'use strict';
// Loaded only in the app connector. The ordinary editor and rehearsal neither
// request host files nor expose a native bridge.
window.kodoTransfer=(()=>{
  const host=window.kodoHost,mac=host.sourceState().mac;
  const native=NativeChannel.send;
  const asData=blob=>new Promise((ok,fail)=>{
    const reader=new FileReader();reader.onerror=fail;reader.onload=()=>ok(reader.result);
    reader.readAsDataURL(blob);
  });
  const blobOf=url=>{
    if(typeof url!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(url)||url.length>32000032)throw Error();
    const [info,data]=url.split(',');
    return new Blob([Uint8Array.from(atob(data),a=>a.charCodeAt(0))],{type:info.slice(5,-7)});
  };
  const sourceButton=(key,icon,label,primary=false)=>
    '<button type="button" class="'+(primary?'solid':'border')+'" data-transfer="'+key+'">'+ico(icon)+label+'</button>';
  function controls(){
    const state=host.sourceState();
    return (state.attachment?sourceButton('file','image','Preview attachment',true):'')+
      (state.library?sourceButton('library','layers','ChatGPT files'):'')+
      (mac?sourceButton('capture','region','Capture area')+sourceButton('paste','copy','Paste image'):'');
  }
  function mount(target){
    const node=document.createElement('div');
    node.className='appInputs';
    node.innerHTML=controls();
    target.prepend(node);
  }
  function refresh(){
    const markup=controls();
    for(const node of document.querySelectorAll('.appInputs')){
      if(node.dataset.previous!==markup)node.innerHTML=markup;
      node.dataset.previous=markup;
      const pick=node.closest('.intakeActions')?.querySelector('[data-do=tool-image]');
      if(pick){
        pick.classList.toggle('solid',!host.sourceState().attachment);
        pick.classList.toggle('border',host.sourceState().attachment);
      }
    }
  }
  const title={file:'ChatGPT attachment',library:'ChatGPT file',capture:'Selected area',paste:'Pasted image',open:'Shared image'};
  let cancelPreview;
  async function offer(key,provided){
    if(!title[key]||window.kodoOverlay?.writing()||inlineLayer||Refine.active||drag||Review.active()||(sheet.open&&!$('sourceView')))return false;
    const state=host.sourceState(),remote=key==='file'||key==='library';
    if(!remote&&!mac)return false;
    if(remote&&!(key==='file'?state.attachment:state.library))return false;
    if(key==='capture'){
      // The Mac picker replaces the frame only after a successful selection.
      // It cannot start underneath the preview dialog used for file imports.
      if(sheet.open)sheet.close();
      try{if(await native('capture')===true)return true}catch{}
      toast('Capture unavailable. Choose an image or try again.');
      return false;
    }
    const documentId=doc.id,rev=doc.revision,boardId=activeId;
    modal('Check the image','<div id="sharedFrame" aria-busy="true"></div>'+
      '<small id="sharedHint" role="status">Waiting for one image…</small>'+
      '<div class="sharedActions"><button type="button" id="useShared" class="solid" disabled>Use image</button>'+
      '<button type="button" id="skipShared">Cancel</button></div>');
    const frame=$('sharedFrame'),hint=$('sharedHint'),use=$('useShared'),skip=$('skipShared');
    const controller=new AbortController();
    const here=()=>sheet.open&&frame.isConnected&&!controller.signal.aborted;
    const valid=()=>here()&&doc.id===documentId&&doc.revision===rev&&activeId===boardId&&
      (!remote||(!host.sourceState().ended&&host.sourceState().epoch===state.epoch));
    let view=null;
    const close=()=>{
      controller.abort();view=null;frame.replaceChildren();
      if(cancelPreview===close)cancelPreview=null;
    };
    cancelPreview=close;
    sheet.addEventListener('close',()=>{
      close();
      if(!sheet.open&&frame.isConnected)sheet.replaceChildren();
    },{once:true});
    skip.onclick=()=>{close();sheet.close();sheet.replaceChildren()};
    try{
      const data=remote?await host.loadFile(key==='library',controller.signal):
        blobOf(provided||await native(key));
      if(!valid())throw Error();
      view=await Capture.decode(data,remote?'host':'manual');
      if(!valid())throw Error();
      frame.setAttribute('aria-busy','false');
      const {surface}=view;
      surface.setAttribute('aria-label',title[key]+' preview');
      frame.replaceChildren(surface);
      hint.textContent=title[key]+' · '+surface.width+' × '+surface.height+' px. Check for private details before editing.';
      use.disabled=false;
      use.onclick=async event=>{
        if(!event.isTrusted||use.disabled||!valid()||!view)return;
        use.disabled=true;
        try{
          await Capture.adopt(view,false,valid);
          if(remote)host.consumed();
        }catch{if(here())hint.textContent='View changed. Cancel and choose the image again.'}
      };
      return true;
    }catch{
      if(here()){
        frame.setAttribute('aria-busy','false');
        frame.replaceChildren();skip.textContent='Back';
        hint.textContent=remote?'Couldn’t open this file. Choose a single PNG, JPEG or WebP, or paste a screenshot.':
          'No supported image found. Copy an image or choose a PNG, JPEG or WebP.';
        skip.focus();
      }
      return false;
    }
  }
  window.addEventListener('kodo-host',()=>{
    if(cancelPreview&&host.sourceState().ended){
      cancelPreview();
      if($('sharedHint'))$('sharedHint').textContent='This connection closed. Choose the image again.';
      if($('useShared'))$('useShared').disabled=true;
    }
    refresh();
  });
  document.addEventListener('click',event=>{
    const el=event.target.closest('[data-transfer]');
    if(el&&event.isTrusted)offer(el.dataset.transfer);
  });
  const transfer={
    intake(root){
      const state=host.sourceState();
      root.querySelector('h1').textContent='Bring in an image';
      root.querySelector('.intakeDrop p').textContent=mac?
        'Paste from ChatGPT or Freebuff, drop an image here, or select part of any window.':
        state.embedded?'Choose a screenshot or a single image to edit. Check the frame before you start.':
        'Paste or drop an image from ChatGPT, Freebuff or another app. You can also capture one browser tab.';
      root.querySelector('.intakePrivacy').textContent='Your original stays intact. Nothing goes to a chat until you paste or attach it yourself.';
      const actions=root.querySelector('.intakeActions');
      mount(actions);
      if(mac)actions.append(actions.querySelector('.appInputs'));
      window.kodoOverlay?.intake();
      refresh();
    },
    addView(root){mount(root);refresh()},
    async copyImage(file){
      try{
        if(mac)return await native('copyPNG',{image:file.url})===true;
        const blob=new Blob([pngBytes(file.url)],{type:'image/png'});
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
        return true;
      }catch{return false}
    }
  };
  if(mac){
    // Native Open With, app menu and Services are explicit user actions.
    transfer.receive=async data=>offer('open',data);
    transfer.request=key=>offer(key);
    transfer.copyText=text=>native('copyPrompt',{text});
    transfer.save=async(name,blob)=>{
      const kind=name.endsWith('.kodo')?'editable':name.endsWith('.zip')?'reply':
        name==='Kodo-clean.png'?'clean':name==='Kodo-direction.png'?'marked':'';
      if(!kind)return;
      let ok=false;
      try{ok=await native('save',{kind,data:await asData(blob)})}catch{}
      const msg=ok?'Saved on this Mac.':'File not saved.';
      if($('returnStatus'))$('returnStatus').textContent=msg;else toast(msg);
    };
    transfer.saveSet=async(text,images)=>{
      try{return await native('saveFiles',{text,images:images.map(i=>i.url)})===true}catch{return false}
    };
  }
  return Object.freeze(transfer);
})();
