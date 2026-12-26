function sampleDrafts(show){
  let packet,chat=0,part='both';
  const tabs=[...document.querySelectorAll('#tabs button')],input=el('message');
  const drafts=[{text:'Keep the illustration as it is.'},{text:'For the next edition.'}];
  function view(i){
    chat=i;
    tabs.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    const draft=drafts[i];
    input.value=draft.text;
    el('attachment').hidden=!draft.image;
    if(draft.image)el('attachment').src=draft.image;
    else el('attachment').removeAttribute('src');
    el('receipt').textContent=draft.image&&draft.text.includes(packet.text)?'Image and instructions added':draft.image?'Image added':draft.text.includes(packet.text)?'Instructions added':'Nothing leaves this demo.';
    input.focus();input.setSelectionRange(input.value.length,input.value.length);
  }
  tabs.forEach((b,i)=>b.onclick=()=>view(i));
  input.oninput=()=>drafts[chat].text=input.value;
  function paste(){
    if(!packet)return;
    const mode=part==='both'?el('accept').value:part;
    if(mode!=='image'&&!input.value.includes(packet.text))
      drafts[chat].text=input.value+(input.value?'\n\n':'')+packet.text;
    if(mode!=='text')drafts[chat].image=packet.image;
    view(chat);
    el('status').textContent='Pasted into '+tabs[chat].textContent;
  }
  for(const b of document.querySelectorAll('[data-part]'))b.onclick=()=>{
    part=b.dataset.part;
    el('status').textContent=({image:'Image',text:'Text',both:'Both'})[part]+' ready · ⌘V';
    input.focus()
  };
  document.addEventListener('keydown',evt=>{
    if(!packet||evt.key.toLowerCase()!=='v'||!(evt.metaKey||evt.ctrlKey)||evt.altKey||evt.shiftKey)return;
    evt.preventDefault();if(!evt.repeat)paste();
  });
  el('paste').onclick=paste;
  el('clear').onclick=el('back').onclick=()=>{
    packet=null;el('bubble').hidden=el('drafts').hidden=true;
    el('thumb').removeAttribute('src');document.body.classList.remove('ready');show(true)
  };
  return data=>{
    part='both';packet=data;show(false);document.body.classList.add('ready');
    el('bubble').hidden=el('drafts').hidden=false;
    el('thumb').src=data.image;el('status').textContent='Ready to paste · ⌘V';
    view(chat);return true;
  };
}
