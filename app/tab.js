'use strict';
// A single user-picked browser tab. Never read a URL, title, DOM or audio.
// The live capture ends before the user reviews the frame for import.
const TabStill=(()=>{
  function available(){
    if(window.kodoHost?.manualOnly&&window.kodoHost.inApp)return false;
    if(pilot&&!directEdit)return !!window.kodoHost.snapshot().localTab;
    const policy=document.permissionsPolicy||document.featurePolicy;
    return !!navigator.mediaDevices?.getDisplayMedia&&(!policy||policy.allowsFeature('display-capture'));
  }
  function requestLocalFrame(){
    return new Promise((resolve,reject)=>{
      const channel=new MessageChannel();
      const fail=()=>{channel.port1.close();reject(Error('No tab captured. Try a browser tab or choose a screenshot.'))};
      const timer=setTimeout(fail,90000);
      channel.port1.onmessage=({data})=>{
        clearTimeout(timer);channel.port1.close();
        if(!(data instanceof ImageBitmap))return fail();
        const canvas=document.createElement('canvas');
        canvas.width=data.width;canvas.height=data.height;
        canvas.getContext('2d').drawImage(data,0,0);data.close();resolve(canvas);
      };
      window.parent.postMessage('kodo/local-tab','*',[channel.port2]);
    });
  }
  function control(cls=''){
    return available()?btn('tab-still','desktop','Capture a browser tab','Capture tab',cls):'';
  }
  function open(){
    const editor=doc.id,boardId=activeId,revision=doc.revision;
    const epoch=window.kodoHost?.snapshot().destinationEpoch;
    const valid=()=>doc.id===editor&&activeId===boardId&&doc.revision===revision&&
      (!pilot||(!window.kodoHost.snapshot().ended&&epoch===window.kodoHost.snapshot().destinationEpoch));
    modal('Capture a tab','<div id="tabFrame"></div>'+
      '<p id="tabHelp" role="status">Choose a browser tab showing the preview you want. Hide private details first. Ante Companion takes one visible frame without audio. Review it before adding it here.</p>'+
      '<div class="line"><button type="button" id="tabChoose" class="solid">Choose a tab</button>'+
      '<button type="button" id="tabUse" class="solid" hidden>Use this frame</button>'+
      '<button id="tabFile" type="button" data-do="tool-image" class="border" hidden>Choose image</button>'+
      btn('close','x','Cancel capture','Cancel')+'</div>');
    const frame=$('tabFrame'),help=$('tabHelp'),choose=$('tabChoose'),use=$('tabUse'),file=$('tabFile');
    const stillHere=()=>sheet.open&&frame.isConnected&&valid();
    const lost='View changed. Close this window and choose the tab again.';
    let surface;
    const dismiss=()=>{if(!frame.isConnected||!sheet.open){frame.replaceChildren();surface=null}};
    sheet.addEventListener('close',dismiss,{once:true});
    choose.onclick=async event=>{
      if(!event.isTrusted||choose.disabled)return;
      if(!stillHere()){help.textContent=lost;return}
      choose.disabled=true;use.hidden=file.hidden=true;surface=null;frame.replaceChildren();
      try{
        surface=pilot&&!directEdit?await requestLocalFrame():await chooseOneTab(stillHere);
        if(!stillHere())throw Error(lost);
        const {width,height}=surface;
        surface.setAttribute('aria-label','Captured tab for review');
        frame.append(surface);
        help.textContent=width+' × '+height+' px · Capture stopped. Check the frame for private information before importing.';
        choose.textContent='Retake';choose.className='border';use.hidden=false;use.focus();
      }catch(error){
        if(!stillHere()){help.textContent=lost;return}
        file.hidden=false;
        help.textContent=error instanceof DOMException?'No tab captured. Return to the preview tab before retrying, or choose a screenshot.':error.message;
      }finally{
        choose.disabled=false;
      }
    };
    use.onclick=async event=>{
      if(!event.isTrusted||!surface||use.disabled)return;
      if(!stillHere()){help.textContent=lost;return}
      use.disabled=choose.disabled=true;
      try{
        await Capture.adopt({surface,metadata:{source:'manual',intake:'tab',width:surface.width,height:surface.height,scale:1}},false,stillHere);
      }catch(error){help.textContent=error.message;use.disabled=choose.disabled=false}
    };
    choose.focus();
  }
  return {open,control};
})();
