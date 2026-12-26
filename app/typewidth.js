'use strict';
// Preserve the original right edge. Never move a word left just because the
// source line has room. The person must preview that particular proposal.
const TypeWidth=(()=>{
  const row=$('widthChoice'),note=$('widthNote'),grow=$('growWidth'),fit=$('approveFit');
  function paper(s,o,x){
    const b=s.board,k=b.capture.scale,scan=s.layout.scan;
    const l=Math.floor(x*k)-1,r=Math.round(o.x*k),top=Math.floor(o.y*k)-1,bot=Math.ceil((o.y+o.h)*k)+1;
    if(!Number.isInteger(scan.paper)||l<0||r<=l||top<0||bot>b.capture.pixelHeight||
       (r-l)*(bot-top)>350000)return false;
    const img=picture(b.items[0].src);
    if(!img.naturalWidth||img.naturalWidth<r||img.naturalHeight<bot)return false;
    const d=Backdrop.read(img,l,top,r-l,bot-top).data;
    for(let i=0;i<d.length;i+=4)
      if(d[i+3]!==255||((d[i]<<16)|(d[i+1]<<8)|d[i+2])!==scan.paper)return false;
    const overlaps=q=>q.x<o.x&&q.x+q.w>l/k&&q.y<bot/k&&q.y+q.h>top/k;
    if(b.items.some(v=>v!==s.raw&&v.id!==o.id&&v.role!=='source'&&!v.hidden&&
       overlaps(bounds([projected(v)]))))return false;
    return !Picker.status().regions.some(p=>p.kind==='button'&&overlaps(p))&&
      !Photo.candidates().some(p=>p.kind==='text'&&p.x+p.w<=o.x&&overlaps(p));
  }
  function plan(s,o,ctx){
    const t=s.layout,a=o.lift;
    if(!t.scan||t.scan.center||!o.typeLayout||s.pieces||s.suffix||a.repair||a.inkMask||
       a.parentId||o.r||o.runs||o.wrap||o.align!=='left'||o.text.length>256||o.text.includes('\n')||
       o.y!==a.y||o.x!==a.x||o.w!==a.w||o.h!==a.h||a.unit==='letter'||o.offsetLocked||
       !fonts.includes(o.font)||s.revision!==doc.revision||s.board!==current())return;
    const layout={...o.typeLayout,mode:'preserve'};
    const natural=layoutType(ctx,{...o,w:100000,typeLayout:layout})[0];
    if(!natural?.pinned||natural.factor!==1||natural.spans.length!==1||!document.fonts.check(ctx.font,o.text))return;
    const w=Math.ceil(Math.max(.85,(layout.inset||0)*o.h)+natural.inkWidth+.85);
    const x=o.x+o.w-w;
    if(!Number.isFinite(w)||w<=o.w||x<1||!paper(s,o,x))return;
    const trial=layoutType(ctx,{...o,w,x,typeLayout:layout})[0];
    if(trial.factor!==1||Math.abs(trial.baseline-layout.baseline*o.h)>.001)return;
    return {x,w,typeLayout:layout};
  }
  function update(s,ctx){
    const o=s.draft,t=s.layout;
    row.hidden=true;s.fitRequired=false;
    if(!s.changed||o.wrap||!o.text.trim()||o.text.includes('\n')||!o.fitType||s.pieces){
      t.widthKey=t.widthVote=null;return;
    }
    const f=layoutType(ctx,o)[0].factor,px=round(o.size*f);
    const severe=f<.65||f<.9&&px<8;
    const trial=f<.97?plan(s,o,ctx):null;
    if(!trial&&!severe){t.widthKey=t.widthVote=null;return}
    const key=JSON.stringify([o.id,o.x,o.y,o.w,o.h,o.text,o.font,o.weight,o.size,o.tracking,
      o.align,o.runs,o.typeLayout,trial,px,s.revision,Photo.generation]);
    t.widthKey=key;
    if(t.widthVote?.key!==key)t.widthVote=null;
    const choice=t.widthVote?.mode;
    row.hidden=false;row.classList.toggle('needsChoice',severe&&!choice);
    grow.hidden=!trial;fit.hidden=!severe;
    if(trial)grow.textContent=choice==='grow'?'Undo width':'Widen to '+trial.w+' px';
    fit.textContent=choice==='fit'?'Undo fit':'Use '+px+' px';
    grow.title='Use blank space on the left. Keep the right edge and natural type size.';
    fit.title='Keep the smaller text shown in this preview.';
    s.fitRequired=severe&&!choice;
    if(choice==='grow'){
      Object.assign(o,trial);
      note.textContent='Right edge fixed';
    }else if(choice==='fit'){
      note.textContent='Keeping the smaller size';
    }else{
      note.textContent=severe?(trial?'Text is very small. Choose a size.':'Text is very small. Shorten it or keep this fit.'):
        'Keep type size by moving the left edge';
    }
  }
  function setup(getSession,redraw){
    for(const [el,mode] of [[grow,'grow'],[fit,'fit']])el.onclick=()=>{
      const t=getSession()?.layout;
      if(!t?.widthKey||row.hidden||el.hidden)return;
      t.widthVote=t.widthVote?.mode===mode?null:{mode,key:t.widthKey};
      redraw();
      if(!row.hidden&&!el.hidden)el.focus({preventScroll:true});
    };
  }
  return {setup,update,hide(){row.hidden=true}};
})();
