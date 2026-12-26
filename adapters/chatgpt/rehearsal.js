'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const uuid=()=>crypto.randomUUID();
  const chat=(id,sample)=>({id,sample,draft:'',images:[],added:0});
  const chats=[chat('A','tour'),chat('B','poster')];
  let current=chats[0], generation=0;
  const sessions=new Map();
  const active=s=>current===s.chat && s.generation===generation && s.chat.panel===s;
  const destination=s=>({lease:s.lease,instance:s.instance,epoch:s.epoch,active:active(s),label:'Chat '+s.chat.id});
  const send=(s,msg)=>s.frame.contentWindow?.postMessage({jsonrpc:'2.0',...msg},'*');
  const sync=s=>send(s,{method:'ui/notifications/host-context-changed',params:{'kodo/destination':destination(s)}});
  function refresh(){
    const c=current;
    $('build').disabled=!c.panel?.ready;
    $('name').textContent=c===chats[0]?'Orbit tour page':'Orbit poster';
    $('request').textContent=c===chats[0]?'Move the date next to Get tickets. Mark what you want to keep.':'Try a new placement for the Miami headline and add a note.';
    $('identity').textContent=(c===chats[0]?'01':'02')+'   /   Fictional campaign';
    $('a').setAttribute('aria-pressed',String(c===chats[0]));
    $('b').setAttribute('aria-pressed',String(c===chats[1]));
    document.querySelector('label[for=draft]').textContent='Draft in Chat '+c.id;
    $('draft').value=c.draft;
    $('files').replaceChildren();
    c.images.forEach((item,index)=>{
      const span=document.createElement('span'),image=new Image(),remove=document.createElement('button');
      image.src='data:image/png;base64,'+item.data;image.alt=item._meta?.['openai/title']||'Ante Companion preview';
      remove.textContent='×';remove.setAttribute('aria-label','Remove '+image.alt);
      remove.onclick=()=>{c.images.splice(index,1);refresh()};span.append(image,remove);$('files').append(span);
    });
    $('receipt').textContent=c.added?c.images.length+(c.images.length===1?' image':' images')+' · Unsent · Editable here':'Only on this device. Nothing can send.';
    $('view').textContent='Chat '+c.id+' · '+(c.added?'Draft ('+c.images.length+')':'View draft');
  }
  function open(chat,replace=false){
    if (replace && chat.panel) {
      const old=chat.panel;
      sessions.delete(old.frame.contentWindow);old.frame.remove();delete chat.panel;
    }
    if(current!==chat&&current.panel)current.panel.epoch++;
    current=chat;
    for(const s of sessions.values()){
      s.frame.hidden=s.chat!==chat;
      if (s.mode!=='unbound') sync(s);
    }
    if (!chat.panel){
      const frame=document.createElement('iframe');
      frame.title='Quick Edit · Chat '+chat.id;frame.setAttribute('sandbox','allow-scripts allow-downloads');
      const session=chat.panel={chat,frame,generation,epoch:0,lease:uuid(),instance:uuid(),mode:$('mode').value,receipts:new Set()};
      frame.srcdoc=KODO_PANEL;
      $('panels').append(frame);sessions.set(frame.contentWindow,session);
    }
    $('mode').value=chat.panel.mode;refresh();
  }
  // A one-shot reply port ties the chosen frame to the requesting panel.
  // No access to a camera, microphone, arbitrary URL or cross-chat frame.
  window.addEventListener('message',async e=>{
    const s=sessions.get(e.source),port=e.ports[0];
    if(!s||e.origin!=='null'||e.data!=='kodo/local-tab'||!port)return;
    const valid=()=>active(s)&&s.ready&&s.frame.isConnected;
    if(!valid()||s.capturing||!navigator.userActivation?.isActive){port.postMessage(null);port.close();return}
    s.capturing=true;
    try{
      const canvas=await chooseOneTab(valid);
      const bitmap=await createImageBitmap(canvas);
      if(valid())port.postMessage(bitmap,[bitmap]);
      else{bitmap.close();port.postMessage(null)}
    }catch{port.postMessage(null)}
    finally{s.capturing=false;port.close()}
  });
  window.addEventListener('message',e=>{
    const s=sessions.get(e.source),m=e.data;
    if (!s || e.origin!=='null' || m?.jsonrpc!=='2.0') return;
    const reply=result=>send(s,{id:m.id,result});
    if (m.method==='ui/initialize'){
      const caps={message:{text:{}}};
      if(s.mode!=='unsupported') caps.experimental={'openai/message':{},'kodo/draft-guard':{version:1}};
      if(s.mode!=='text') caps.message.image={};
      const context={theme:'dark',platform:'desktop',displayMode:'fullscreen'};
      if(navigator.mediaDevices?.getDisplayMedia&&navigator.userActivation)context['kodo/local-tab']=true;
      if(s.mode!=='unbound') context['kodo/destination']=destination(s);
      return reply({protocolVersion:m.params.protocolVersion,hostInfo:{name:'kodo-rehearsal',version:'0.2.2'},hostCapabilities:caps,hostContext:context});
    }
    if (m.method==='ui/notifications/initialized'){
      s.ready=true;if(current===s.chat)$('build').disabled=false;
      return send(s,{method:'ui/notifications/tool-result',params:{
        content:[{type:'text',text:'Fictional sample'}],
        structuredContent:{sample:s.chat.sample,source:'fictional'},_meta:{'kodo/instance':s.instance}
      }});
    }
    if (m.method==='ui/message'){
      const p=m.params, flag=p?._meta?.['openai/message'], items=p?.content;
      const request=p?._meta?.['kodo/request'];
      const ok=active(s) && flag?.target==='active' && flag.send===false && p._meta['kodo/epoch']===s.epoch &&
        p._meta['kodo/destination']===s.lease && p._meta['kodo/instance']===s.instance &&
        typeof request==='string' && !s.receipts.has(request) && p.role==='user' &&
        Array.isArray(items) && items.length>=2 && items.length<=3 && items[0].type==='text' &&
        typeof items[0].text==='string' && items[0].text.trim() && items[0].text.length<=12000 &&
        items.slice(1).every(i=>i.type==='image' && i.mimeType==='image/png' && /^iVBORw0KGgo/.test(i.data)) &&
        items.slice(1).reduce((n,i)=>n+i.data.length,0)*0.75<=5242880;
      if(!ok || ['unsupported','text','unbound','reject'].includes(s.mode))return reply({isError:true});
      if (s.mode==='disconnect') return send(s,{id:uuid(),method:'ui/resource-teardown',params:{}});
      // Bind and append in one event-loop turn. Only in-memory, never networked.
      s.receipts.add(request);
      s.chat.draft+=(s.chat.draft?'\n\n':'')+items[0].text;
      s.chat.images.push(...items.slice(1));s.chat.added++;refresh();
      if (s.mode!=='timeout') reply({isError:false,'kodo/receipt':request,'kodo/destination':s.lease});
      return;
    }
    if(m.method && m.id!==undefined)send(s,{id:m.id,error:{code:-32601,message:'Unsupported'}});
  });
  $('draft').oninput=()=>{current.draft=$('draft').value};
  $('build').onclick=()=>{
    const s=current.panel;
    if(!s?.ready)return;
    document.body.classList.remove('open');
    s.frame.focus();
    send(s,{method:'ui/notifications/host-context-changed',params:{'kodo/previewRequest':uuid()}});
  };
  $('a').onclick=()=>open(chats[0]);$('b').onclick=()=>open(chats[1]);
  $('view').onclick=()=>{document.body.classList.add('open');$('close').focus()};
  $('close').onclick=()=>{document.body.classList.remove('open');$('view').focus()};
  document.addEventListener('keydown',e=>{if(e.key==='Escape')document.body.classList.remove('open')});
  $('mode').onchange=()=>open(current,true);
  $('share').onclick=()=>{
    const image=Object.assign(document.createElement('canvas'),{width:780,height:500});
    const c=image.getContext('2d');
    c.fillStyle='#351b46';c.fillRect(0,0,780,500);
    c.fillStyle='#ff995f';c.beginPath();c.arc(576,225,148,0,Math.PI*2);c.fill();
    c.fillStyle='#fff1ea';c.font='bold 84px Helvetica';c.fillText('WAVE',40,150);
    c.font='bold 19px Helvetica';c.fillText('SAMPLE    /    '+current.id,46,198);
    c.fillRect(46,322,198,58);c.fillStyle='#351b46';c.fillText('Join the list',78,358);
    send(current.panel,{method:'ui/notifications/host-context-changed',params:{'kodo/sharedStill':image.toDataURL()}});
  };
  $('account').onclick=()=>{generation++;for(const s of sessions.values()){s.epoch++;if(s.mode!=='unbound')sync(s)}};
  open(current);
})();
