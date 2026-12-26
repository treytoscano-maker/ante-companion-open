'use strict';
// Trial state lives only in the review that opened it. Neither the model
// adapter nor the board history receives the editable prompt.
window.Trials=(()=>{
  const bridge=NativeChannel.available,send=NativeChannel.send;
  const examples={
    manual:'Compare the current instructions with a local alternative. No model is used.',
    position:'Only this example goes to Qwen. A label at (64, 40) moves 12 px right. The draft says x = 88. Check x.',
    color:'Only this example goes to Qwen. Label #155560, body #FFFFFF. The draft says label #155566. Check the label.'
  };
  function attach(host,read,choose){
    const dialog=document.createElement('dialog');
    dialog.id='tryDrafts';dialog.setAttribute('aria-label','Test Mode');
    dialog.innerHTML='<header><strong>Test Mode</strong><button id="discardTrial">Keep neither</button></header>'+
      '<div class="trialBar"><button id="refreshTrial">Compare drafts</button><button id="revealTrial">Reveal</button>'+
      '<button id="undoTrial" disabled>Undo choice</button></div><div id="trialChoices"></div>'+
      '<p id="trialState" role="status"></p><details><summary>Local reviewer · sample only</summary>'+
      '<label>For this trial<select id="runRole"><option value="">Default</option><option value="manual">Manual</option>'+
      '<option value="position">Position reviewer</option><option value="color">Color reviewer</option></select></label>'+
      '<p id="trialInput"></p><div class="trialBar"><button id="runSample">Run local sample</button>'+
      '<button id="stopSample" disabled>Cancel run</button></div><output id="trialResult"></output></details>';
    document.body.append(dialog);
    const get=id=>dialog.querySelector('#'+id),message=text=>get('trialState').textContent=text;
    const start=document.createElement('button');
    start.type='button';start.textContent='Test Mode';start.id='testMode';host.before(start);
    let trial,undo,role,token=0,busy=false,disposed=false,revision=0;
    const roleOf=()=>get('runRole').value||role?.role||'manual';
    function describe(){
      const active=roleOf(),scope=get('runRole').value?'One attempt':role?.scope||'Default';
      get('trialInput').textContent=scope+' · '+(active==='manual'?'Manual':(role?.model||'Unavailable')+' · '+active)+' — '+examples[active];
      get('runSample').disabled=busy||active==='manual';get('stopSample').disabled=!busy;
    }
    function cancel(){
      token++;
      if(busy)send('cancelReviewTrial')?.catch(()=>{});
      busy=false;get('runRole').value='';describe();
    }
    async function defaults(){
      const stamp=++revision;
      role=null;
      try{role=await send('reviewRole')}catch{}
      if(disposed||revision!==stamp)return;
      describe();
    }
    get('runRole').onchange=describe;
    get('stopSample').onclick=()=>{cancel();get('trialResult').textContent='Canceled. Your default is unchanged.'};
    get('runSample').onclick=async()=>{
      const key=roleOf(),stamp=++token;
      if(!role?.context||!bridge()){get('trialResult').textContent='Local sample unavailable here. Continue manually.';return}
      busy=true;describe();get('trialResult').textContent='Checking the local model…';
      try{
        const data=await send('reviewTrial',{role:key,context:role.context,kind:'text'});
        if(stamp!==token)return;
        const expected=key==='position'?'76':'#155560';
        get('trialResult').textContent=data.correct&&String(data.answer).toUpperCase()===expected?
          data.model+' · '+data.milliseconds+' ms · Verified correction '+expected:'Unsupported correction. Draft unchanged.';
      }catch{if(stamp===token)get('trialResult').textContent='Local reviewer unavailable. Retry or continue manually.'}
      finally{if(stamp===token)cancel()}
    };
    const same=(a,b)=>!!a&&!!b&&a.key===b.key&&a.text===b.text;
    async function contextOK(saved){
      if(!bridge())return saved===null;
      try{return !!saved&&saved===await send('contextVersion')}catch{return false}
    }
    async function compare(){
      const frozen=read();trial=null;
      get('trialChoices').replaceChildren();get('revealTrial').disabled=true;
      if(!frozen){message('Review the current edit and remove any private notes first.');return}
      const serial=++revision;
      let context=null;
      try{if(bridge())context=await send('contextVersion')}catch{message('Project unavailable. Reopen Review.');return}
      if(disposed||serial!==revision||!dialog.open)return;
      const entries=[{title:'Current wording',text:frozen.text,original:true},{title:'Generated · compact',text:frozen.alternative}];
      if(crypto.getRandomValues(new Uint8Array(1))[0]&1)entries.reverse();
      trial={frozen,entries,context};
      for(const [i,entry] of entries.entries()){
        const item=document.createElement('section'),title=document.createElement('b'),body=document.createElement('pre'),button=document.createElement('button');
        title.textContent='Draft '+(i?'B':'A');body.textContent=entry.text;button.textContent='Use '+(i?'B':'A');
        button.dataset.choose=String(i);
        button.onclick=async()=>{
          const t=trial;
          if(!t||t.entries[i]!==entry||!await contextOK(t.context)||!dialog.open||disposed||t!==trial||!same(read(),frozen)){
            message('The edit or project changed. Compare again.');return;
          }
          if(entry.original&&frozen.custom!==null){dialog.close();return}
          if(!Fidelity.matches(entry.original?read().text:read().alternative,entry.text)){message('Draft changed. Compare again.');return}
          choose(entry.text,true);
          undo={before:frozen,after:read(),context:t.context};
          get('undoTrial').disabled=false;dialog.close();
        };
        item.append(title,body,button);get('trialChoices').append(item);
      }
      get('revealTrial').disabled=false;
      message('Same frozen revision · local drafts. A choice changes only the instructions.');
    }
    get('undoTrial').onclick=async()=>{
      const u=undo;
      if(!u||!await contextOK(u.context)||u!==undo||!dialog.open||!same(u.after,read())){
        message('The draft changed. Undo is unavailable.');return;
      }
      choose(u.before.custom,u.before.generated);undo=null;get('undoTrial').disabled=true;dialog.close();
    };
    get('revealTrial').onclick=()=>{
      if(trial)get('trialChoices').querySelectorAll('b').forEach((el,i)=>el.textContent=trial.entries[i].title);
    };
    get('refreshTrial').onclick=compare;
    dialog.oncancel=()=>{trial=null;revision++;cancel()};
    get('discardTrial').onclick=()=>{trial=null;revision++;cancel();dialog.close()};
    dialog.onclose=()=>{cancel();trial=null;revision++;get('trialChoices').replaceChildren();get('trialResult').textContent=''};
    start.onclick=async()=>{dialog.showModal();await defaults();if(dialog.open)compare()};
    return ()=>{disposed=true;revision++;cancel();dialog.remove();undo=trial=null};
  }
  return {attach};
})();
