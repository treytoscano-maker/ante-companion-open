'use strict';
// A single local library serves the direct text tools and the image style sheet.
// Preview strings are local DOM text, never markup or persisted OCR transcripts.
const FontBook=(()=>{
  const dialog=document.createElement('dialog');
  dialog.id='fontLibrary';dialog.setAttribute('aria-label','Font library');
  dialog.innerHTML='<header><strong>Font library</strong><span id="fontCount"></span><button type="button" aria-label="Close font library">×</button></header>'+
    '<input id="fontSearch" type="search" placeholder="Search fonts" aria-label="Search fonts" autocomplete="off">'+
    '<div id="fontResults" role="group" aria-label="Font previews"></div>';
  document.body.append(dialog);
  const input=$('fontSearch'),list=$('fontResults');
  let session;
  function show(){
    if(!session)return;
    const {field,preview,weight,ranked}=session;
    const filter=input.value.trim().toLowerCase();
    const sorted=[...new Set([...ranked,...fonts.slice().sort((a,b)=>a.localeCompare(b))])];
    const names=sorted.filter(name=>fonts.includes(name)&&name.toLowerCase().includes(filter));
    $('fontCount').textContent=names.length+' '+(names.length===1?'family':'families');
    const frag=document.createDocumentFragment();
    for(const name of names){
      const row=document.createElement('button'),title=document.createElement('span'),sample=document.createElement('span');
      row.type='button';row.dataset.face=name;
      row.setAttribute('aria-pressed',String(field.value===name));
      title.textContent=name;
      sample.textContent=preview.trim().slice(0,90)||'The quick brown fox';
      sample.style.fontFamily='"'+name+'"';
      sample.style.fontWeight=String(weight||400);
      row.append(title,sample);
      if(ranked.includes(name)){
        const badge=document.createElement('small');
        badge.textContent=ranked[0]===name?'Closest':'Similar';row.append(badge);
      }
      frag.append(row);
    }
    list.replaceChildren(frag);list.scrollTop=0;
    if(!names.length)list.textContent='No matching fonts. Try a shorter name.';
  }
  function choose(row){
    if(!row||!session)return;
    const {field,button}=session;
    field.value=row.dataset.face;
    dialog.close();
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
    button.focus({preventScroll:true});
  }
  function attach(button,field,detail){
    button.onclick=()=>{
      if(dialog.open)return;
      session={field,button,ranked:[],...detail()};
      input.value='';show();dialog.showModal();input.focus({preventScroll:true});
    };
  }
  dialog.querySelector('header button').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(!dialog.open){session=null;list.replaceChildren();input.value=''}};
  list.onclick=e=>choose(e.target.closest('[data-face]'));
  input.oninput=show;
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing)return;
    if(e.key==='Enter'&&e.target===input){e.preventDefault();choose(list.querySelector('button'))}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const row=e.target.closest('[data-face]');
      (e.key==='ArrowDown'?row?.nextElementSibling||(!row&&list.firstElementChild):row?.previousElementSibling||input)?.focus?.();
    }
  };
  return {attach};
})();
