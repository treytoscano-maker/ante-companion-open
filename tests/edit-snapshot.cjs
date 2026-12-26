'use strict';
// Only the built-in example and its in-memory sample layers. No system clipboard.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const hash=x=>createHash('sha256').update(x).digest('hex');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({offline:true,reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    page.setDefaultTimeout(6500);
    await page.goto(pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
    const f=await(await page.locator('#editor').elementHandle()).contentFrame();
    await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
    const samples=await f.evaluate(async()=>{
      const letters=["What's",'good','libraries','news','feal.'];
      const words=letters.map((text,i)=>KD.object('text','Word '+(i+1),
        [6,72,112,353,61][i],[56,56,277,277,465][i],[63,44,69,47,41][i],26,
        {text,font:'Hanken',weight:[700,700,400,600,400][i],size:18}));
      await Promise.all([400,600,700].map(w=>document.fonts.load(w+' 18px "Hanken"')));
      const rect=(x,name)=>KD.object('rect',name,x,409,112,36,{radius:18,fill:'#882811'});
      const pill=rect(42,'Discover'),pair=[rect(42,'Left'),rect(337,'Right')];
      const src=current().items[0].src;
      const photo=KD.object('image','Photo',200,26,204,134,{src});
      const hidden=KD.object('text','Secret',5,10,22,36,{text:'NEVER_INCLUDE',privateNote:true,direction:true});
      const rows=[];
      const b=current(),source=b.items[0];
      for(const [name,layers] of Object.entries({words,pill:[pill],pair,photo:[photo]})){
        b.items=[source,...layers,hidden];
        const a=await Review.packet(),again=await Review.packet();
        const ids=Review.exportMarks(b,true);
        const direct=Review.imagesFor(b,ids,widthOf(b),false).url;
        if(a.image!==direct||a.image===src||a.text.includes('NEVER_INCLUDE')||
          JSON.stringify(a)!==JSON.stringify(again))throw Error('Inconsistent '+name);
        if(name==='words'&&!letters.every(t=>a.text.includes(t)))throw Error('Literal lost');
        rows.push({name,image:a.image,text:a.text});
      }
      b.items=[source,pill];
      return rows;
    });
    for(const s of samples)console.log('PAIR',s.name,hash(s.image),hash(s.text));
    const paired=await f.evaluate(async()=>{
      const p=await Review.prepare().render('sample-token');
      const {width,height}=await new Promise((resolve,reject)=>{
        const image=new Image();image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});
        image.onerror=reject;image.src=p.image;
      });
      const rejected=[];
      const original=HTMLCanvasElement.prototype.toDataURL;
      try{
        for(const kind of ['empty','shape','pixels']){
          HTMLCanvasElement.prototype.toDataURL=function(){
            if(kind==='empty')return 'data:image/png;base64,';
            const c=document.createElement('canvas');
            c.width=this.width+(kind==='shape'?1:0);c.height=this.height;
            return original.call(c,'image/png');
          };
          try{await Review.prepare().render('sample-token')}
          catch(err){if(/verify/i.test(err.message))rejected.push(kind)}
        }
      }finally{HTMLCanvasElement.prototype.toDataURL=original}
      return {p,width,height,rejected};
    });
    const {p,width,height,rejected}=paired;
    assert.deepEqual(rejected,['empty','shape','pixels']);
    const flags=[p.custom,p.marked,p.movedLabel].map(Number).join('');
    const digest=hash(['ante-pair-v1','sample-token',width+'x'+height,flags,p.image,p.text].join('\n'));
    assert.deepEqual(p.approval,{width,height,digest});
    console.log('PASS Decoded pair matches approved pixels and digest. Refused empty, resized and substituted PNGs');
    const result=await f.evaluate(async()=>{
      // Full text and revision stay equal for this uncommitted subpixel motion.
      const layer=current().items.at(-1),x=layer.x;
      const status=p=>p.then(()=>false,e=>/changed/.test(e.message));
      const race=status(Review.packet());
      layer.x+=.00001;
      const subpixel=await race;
      layer.x=x;
      const aba=status(Review.packet());
      const beforeRev=doc.revision;
      edit(()=>{layer.x+=1});
      step(false);
      const undo=await aba&&doc.revision===beforeRev+2&&current().items.at(-1).x===x;
      // Fake the asynchronous native context handshake in this private iframe.
      const sent=[],receive=window.inPlaceDemo;
      let release;
      window.inPlaceDemo=null;
      window.webkit={messageHandlers:{kodo:{postMessage:async req=>{
        if(req.op==='contextVersion'&&req.preparePair===true)return new Promise(r=>{release=r});
        if(req.op==='packet')sent.push(req);
        return true;
      }}}};
      const done=()=>{if(!InPlace.perform('done')||!release)throw Error('Done did not request the context')};
      const flush=async()=>{release('fixture');for(let i=0;i<60&&InPlace.busy();i++)await new Promise(r=>setTimeout(r,15));
        if(InPlace.busy())throw Error('Done left the canvas locked')};
      done();
      edit(()=>{current().items.at(-1).x+=11});
      await flush();
      const stale=sent.length;
      sent.length=0;
      const manual=await Review.packet();
      done();await flush();
      const parity=sent.length===1&&sent[0].image===manual.image&&sent[0].text===manual.text&&
        sent[0].approval?.digest.length===64;
      window.inPlaceDemo=receive;
      delete window.webkit;
      return {subpixel,undo,stale,parity,keys:Object.keys(manual).sort()};
    });
    console.log('GUARD',JSON.stringify(result));
    assert.deepEqual(result,{subpixel:true,undo:true,stale:0,parity:true,keys:['custom','image','marked','movedLabel','text']});
    assert.deepEqual(errors,[]);
    console.log('PASS Same pixels and prompt, rejects late context, motion and edit/undo races');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
