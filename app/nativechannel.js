'use strict';
// One boundary for the Mac editor. Absence or denial must leave manual editing
// usable. Native WebKit still checks the main document, session and each value.
const NativeChannel=(()=>{
  const fields={
    tuck:[],paste:[],capture:[],contextVersion:['preparePair'],creativeContext:[],designDefaults:[],
    reviewRole:[],reviewTrial:['role','context','kind'],cancelReviewTrial:[],
    rankDesign:['context','mode','flags'],cancelDesignReview:[],
    state:['state'],copyPNG:['image'],copyPrompt:['text'],save:['kind','data'],saveFiles:['text','images'],
    packet:['context','approval','image','text','movedLabel','marked','custom']
  };
  for(const action of ['beginHeading','requestHeading','checkHeading','approveHeading','endHeading'])
    fields[action]=['context','requestId'];
  const allowedState=['lens','zoom','tool','before','undo','redo','expanded','busy','same'];
  function handler(){
    try{
      const target=window.webkit?.messageHandlers?.kodo;
      if(typeof target?.postMessage==='function')return target;
    }catch{}
  }
  const valid=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
  async function send(op,body={}){
    const host=handler();
    if(!host)throw Error('Mac controls are unavailable. Use the manual editor.');
    if(typeof op!=='string'||!Object.hasOwn(fields,op)||!valid(body,fields[op])||
       (op==='state'&&!valid(body.state,allowedState)))throw Error('Unsupported editor action.');
    return host.postMessage({op,...body});
  }
  return Object.freeze({available:()=>!!handler(),send});
})();
