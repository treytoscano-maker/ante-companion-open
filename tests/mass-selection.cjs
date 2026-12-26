'use strict';
// Editor only. Use the same pointer input and image loading path as the
// in-place toolbar. No active captures, clipboard, camera or website.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const path=require('node:path'),{pathToFileURL}=require('node:url');
async function fixture([nx,ny,zoom]){
  // In-place paint fits the capture. Use spare height to force a measured
  // fit zoom while leaving the group and horizontal guide positions alone.
  const canvas=document.createElement('canvas'),w=canvas.width=50*nx+72;
  const contentHeight=30*ny+90;
  const h=canvas.height=Math.max(contentHeight,zoom?Math.round(art.clientHeight/zoom):0);
  const c=canvas.getContext('2d');c.fillStyle='#faf8f5';c.fillRect(0,0,w,h);
  c.fillStyle='#111622';c.font='600 12px Arial';c.textBaseline='top';
  const lines=[];
  for(let row=0;row<ny;row++){
    const words=[],guesses=[];
    for(let j=0;j<nx;j++){
      const x=36+j*50,y=44+row*30,text='A'+String(j+row*nx).padStart(3,'0');
      c.fillText(text,x,y);
      words.push([(x+.05)/w,(y+.05)/h,30.9/w,13.9/h]);guesses.push(text);
    }
    lines.push({words,guesses,guess:guesses.join(' '),rect:[36/w,(44+row*30)/h,(nx*50-19)/w,14/h]});
  }
  if(!await InPlace.load(canvas.toDataURL()))throw Error('Could not start sample');
  Photo.install({lines});
  return {w,h,contentHeight};
}
(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1520,height:1150}});
    const errors=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
    await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
    const frame=page.locator('#editor'),f=await(await frame.elementHandle()).contentFrame();
    await f.waitForFunction(()=>InPlace.active()&&Picker.status().status!=='searching');
    const offset=await frame.boundingBox();
    const nx=20,ny=12,count=nx*ny;
    const {w,h}=await f.evaluate(fixture,[nx,ny]);
    await f.waitForFunction(()=>Picker.status().status==='ready');
    const base=await f.evaluate(()=>{
      Lens.reset();snapping=false;
      const draw=paint;window.drawCount=0;
      paint=(...args)=>{window.drawCount++;return draw(...args)};
      window.dropMoves=false;
      window.addEventListener('pointermove',e=>{
        if(window.dropMoves&&e.buttons)e.stopImmediatePropagation();
      },true);
      return JSON.stringify(current());
    });
    const [left,top,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
    const xy=(x,y)=>[offset.x+left+x*z,offset.y+top+y*z];
    const status=()=>f.evaluate(base=>[Select.members().length,!!drag,JSON.stringify(current())===base],base);
    const start=async p=>{await page.mouse.move(...p);await page.mouse.down()};
    const select=async(reverse=false)=>{
      await f.evaluate(()=>{Select.assign([]);setTool('group')});
      const a=xy(26,33),b=xy(w-23,h-32);
      await start(reverse?b:a);await page.mouse.move(...(reverse?a:b),{steps:12});await page.mouse.up();
      assert.deepEqual(await status(),[count,false,true]);
    };
    // Rapid reversal and an interrupted move must restore all membership.
    await select(true);
    assert(await f.evaluate(()=>[...images.keys()].every(src=>src===current().items[0].src)));
    await f.evaluate(()=>{window.drawCount=0});
    await start(xy(52,51));await page.mouse.move(...xy(80,63),{steps:8});
    await f.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const during=await f.evaluate(()=>[current().items.length-1,Select.members().length,drag?.mode,drawCount]);
    assert.deepEqual(during.slice(0,3),[count,count,'move']);
    assert(during[3]<36,'one repaint per image when decoding a group');
    await page.keyboard.press('Escape');await page.mouse.up();
    assert.deepEqual(await status(),[count,false,true]);
    // Simulate a release delivered after the browser coalesced all moves.
    await f.evaluate(()=>{window.dropMoves=true});
    await start(xy(52,51));await page.mouse.move(...xy(70,62));await page.mouse.up();
    await f.evaluate(()=>{window.dropMoves=false});
    const placed=await f.evaluate(()=>current().items.slice(1).map(o=>[o.x-o.lift.x,o.y-o.lift.y]));
    assert.equal(placed.length,count);
    assert(placed.every(([x,y])=>Math.abs(x-18)<.04&&Math.abs(y-11)<.04));
    await f.evaluate(()=>step(false));
    assert.equal((await status())[2],true);
    await select();
    const menu=f.locator('#layerChooser');
    await f.locator('[data-quick=members]').click();
    const filter=menu.getByRole('searchbox'),keep=menu.locator('[data-keep]');
    await filter.fill('A07');
    const matching=menu.locator('[data-member]:visible');
    assert.equal(await matching.count(),10);
    await menu.getByRole('button',{name:'Clear',exact:true}).click();
    assert.equal(await keep.textContent(),'Keep 230 layers');
    await menu.getByRole('button',{name:'All',exact:true}).click();
    assert.equal(await keep.textContent(),'Keep 240 layers');
    await menu.getByRole('button',{name:'Only',exact:true}).click();
    assert.equal(await keep.textContent(),'Keep 10 layers');
    await matching.last().scrollIntoViewIfNeeded();
    const last=await matching.last().boundingBox(),footer=await keep.boundingBox();
    assert(last.y+last.height<=footer.y+1);
    await filter.fill('missing');
    assert.equal(await matching.count(),0);
    assert(await menu.getByRole('button',{name:'Only',exact:true}).isDisabled());
    await filter.fill('A07');
    await page.screenshot({path:'evidence/integrated/group-filter.png'});
    await keep.click();
    await menu.waitFor({state:'hidden'});
    assert.deepEqual(await status(),[10,false,true]);
    // Add a second row, starting over the lettering of a retained layer.
    // An overlapping additive box must never drag the first batch or toggle it off.
    const collect=f.locator('[data-quick=multi]');
    await collect.click();
    const names=()=>f.evaluate(()=>Select.members().map(a=>Photo.guess(a)).sort());
    const first=await names();
    assert.equal(first.length,10);
    const more=async reverse=>{
      const ends=[xy(541,136),xy(1031,181)];
      if(reverse)ends.reverse();
      await start(ends[0]);await page.mouse.move(...ends[1],{steps:5});
      assert.equal(await f.locator('#selectionHint').textContent(),'20 layers');
    };
    await more(false);
    await page.keyboard.press('Escape');await page.mouse.up();
    assert.deepEqual(await status(),[10,false,true]);
    assert.deepEqual(await names(),first);
    await more(false);await page.mouse.up();
    assert.deepEqual(await status(),[20,false,true]);
    assert.deepEqual(await names(),first.concat(first.map(v=>v.replace('A07','A09'))));
    await more(true);await page.mouse.up();
    assert.deepEqual(await status(),[20,false,true]);
    await page.mouse.click(...xy(544,139));assert.deepEqual(await status(),[19,false,true]);
    await page.mouse.click(...xy(544,139));assert.deepEqual(await status(),[20,false,true]);
    await collect.click();
    assert.equal(await f.evaluate(()=>Select.multi),false);
    console.log('PASS  Overlapping Add more boxes, exact count, click, repeat, Escape, Finish, no artwork change');
    // The edge of a short label sits only a few screen pixels from its
    // center. Keep the label movable, and the top grip available outside.
    await f.evaluate(()=>{Select.assign([]);setTool('group')});
    await start(xy(29,37));await page.mouse.move(...xy(176,123),{steps:4});await page.mouse.up();
    assert.deepEqual(await status(),[9,false,true]);
    const [mid,edge]=await f.evaluate(()=>{
      const m=Select.members();
      return [(Math.min(...m.map(o=>o.x))+Math.max(...m.map(o=>o.x+o.w)))/2,Math.min(...m.map(o=>o.y))];
    });
    await start(xy(mid,edge+5/z));
    assert.equal(await f.evaluate(()=>drag.mode),'move','top label is draggable');
    await page.mouse.move(...xy(mid+12,edge+5/z+22),{steps:4});await page.mouse.up();
    assert(await f.evaluate(()=>Select.members().every(o=>o.id&&o.lift&&
      Math.abs(o.x-o.lift.x-12)<.1&&Math.abs(o.y-o.lift.y-22)<.1&&
      Math.abs(o.w-o.lift.w)<.01&&Math.abs(o.h-o.lift.h)<.01)));
    await start(xy(mid+12,edge+22-4/z));
    assert.equal(await f.evaluate(()=>drag.mode),'resize','top grip is reachable');
    await page.keyboard.press('Escape');await page.mouse.up();
    await f.evaluate(()=>step(false));
    assert.equal((await status())[2],true);
    console.log('PASS  Top label moves every member at the same size, exposed edge resizes')
    // A new capture cannot adopt any cut, selection or pending image.
    await select();
    await f.evaluate(()=>Select.assign([]));
    await f.evaluate(fixture,[4,3]);
    await f.waitForFunction(()=>Picker.status().status==='ready');
    assert(await f.evaluate(()=>!drag&&!Select.members().length&&current().items.length===1&&
      [...images.keys()].every(src=>src===current().items[0].src)));
    // Move flat dark labels from white to near-black. Edges should keep
    // partial coverage rather than transporting flecks of white paper.
    await f.evaluate(async()=>{
      const canvas=document.createElement('canvas');canvas.width=620;canvas.height=370;
      const c=canvas.getContext('2d');
      c.fillStyle='#fff';c.fillRect(0,0,620,370);
      c.fillStyle='#111';c.fillRect(0,225,620,145);
      c.font='400 22px Arial';c.fillText('Open',90,120);c.fillText('Close',210,120);
      await InPlace.load(canvas.toDataURL());
      Photo.install({lines:[]});Lens.reset();snapping=false;
    });
    await f.waitForFunction(()=>Picker.status().status==='ready');
    const origin=await f.evaluate(()=>{
      const hits=[90,210].map(x=>({x:x-3,y:96,w:68,h:32,kind:'text'}));
      Select.assign(hits);$('toast').textContent='';
      return [cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z,JSON.stringify(current())];
    });
    const ground=(x,y)=>[offset.x+origin[0]+x*origin[2],offset.y+origin[1]+y*origin[2]];
    await start(ground(176,110));await page.mouse.move(...ground(176,280),{steps:5});await page.mouse.up();
    await f.waitForFunction(()=>$('toast').textContent.includes('Low contrast'));
    const moved=await f.evaluate(()=>{
      const b=current(),work=document.createElement('canvas');
      work.width=620;work.height=370;
      const c=work.getContext('2d');renderBoard(c,b,b.width);
      const area=c.getImageData(80,255,210,55).data;
      return [b.items.length,Math.max(...area.filter((_,i)=>i%4!==3)),b.items.slice(1).every(o=>o.fill==='#111111')];
    });
    assert.deepEqual(moved,[3,17,true]);
    await f.evaluate(()=>step(false));
    assert.equal(await f.evaluate(()=>JSON.stringify(current())),origin[3]);
    console.log('PASS  No white fringe on dark photo, low contrast notice without recoloring, exact undo');
    // The region worker samples wide images below full size. Its
    // smaller shape boxes must not block a page of measured words.
    const sweep=async(from,to)=>{
      const [x,y,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
      const pt=([u,v])=>[offset.x+x+u*z,offset.y+y+v*z];
      await start(pt(from));await page.mouse.move(...pt(to),{steps:4});await page.mouse.up();
    };
    const wide=await f.evaluate(fixture,[40,5]);
    await f.waitForFunction(()=>Picker.status().status==='ready');
    const savedWide=await f.evaluate(()=>{
      Lens.reset();snapping=false;Select.assign([]);setTool('group');return JSON.stringify(current());
    });
    await sweep([22,32],[wide.w-26,184]);
    assert.equal(await f.evaluate(()=>Select.members().length),200);
    await sweep([52,51],[60,67]);
    const wideResult=await f.evaluate(async()=>{
      const b=current(),file=await Review.packet();
      const copy=KD.validate(KD.clone(doc)).boards.find(board=>board.id===b.id);
      return [b.items.slice(1).filter(o=>o.lift?.kind==='text'&&Math.abs(o.x-o.lift.x-8)<.05&&
        Math.abs(o.y-o.lift.y-16)<.05).length,file.text.length<24000,
        file.image===Review.imagesFor(copy,[],widthOf(copy),false).url,!drag];
    });
    assert.deepEqual(wideResult,[200,true,true,true]);
    // A long saved prompt must reopen intact and block Done until corrected.
    const exact='🦉'.repeat(12000),excess=exact+'x';
    const closePrompt=async()=>{
      await f.locator('#cancelReview').click();
      await f.waitForFunction(()=>!document.getElementById('replyText'));
    };
    await f.evaluate(()=>Review.open());
    await f.locator('#replyText').fill(excess);
    await f.waitForFunction(()=>document.getElementById('returnStatus').textContent.includes('24,000'));
    assert.ok(await f.locator('#copyPrompt').isDisabled());
    await closePrompt();
    const reopened=await f.evaluate(async()=>{
      const saved=JSON.parse(JSON.stringify(Review.snapshot()));
      Review.load(saved);
      let reason='';
      try{await Review.packet()}catch(e){reason=e.message}
      Review.open();
      return reason;
    });
    assert.match(reopened,/24,000/);
    assert.equal(await f.locator('#replyText').inputValue(),excess);
    await f.locator('#replyText').fill(exact);await closePrompt();
    const wording=await f.evaluate(async()=>{
      const saved=Review.snapshot();
      Review.load(saved);
      const text=(await Review.packet()).text;
      const record=saved.find(r=>r.id===current().id);
      record.basedOn='Z'.repeat(38490);record.custom='Preserve these instructions';
      Review.load(saved);
      const ref=Review.snapshot().find(r=>r.id===current().id);
      const protectedDraft=Review.brief()===null&&ref.basedOn===record.basedOn&&ref.custom===record.custom;
      Review.load([]);return [text,protectedDraft];
    });
    assert.deepEqual(wording,[exact,true]);
    console.log('PASS  Oversized saved wording retained, blocked, shortened and reopened with long references intact');
    await f.evaluate(()=>step(false));
    assert.equal(await f.evaluate(()=>JSON.stringify(current())),savedWide);
    const grips=await f.evaluate(()=>{
      const knobs=(w,h,group)=>cutHandles({x:100,y:100,w:w/cam.z,h:h/cam.z,px:.5,py:.5,r:0},group)
        .filter(g=>g.u===.5||g.t===.5).map(g=>g.u===.5?'horizontal':'vertical');
      return [knobs(40,12,true),knobs(12,40,true),knobs(12,12,true),knobs(40,12,false)];
    });
    assert.deepEqual(grips,[['horizontal','horizontal'],['vertical','vertical'],[],[]]);
    console.log('PASS  Wide text selection, compact group instructions, exact reload, long-edge grips');
    // The centered text grid has 19 px more space on the right. A
    // release 2 px past its center guide is deliberate. One near the
    // guide should still align at both fit and ordinary zoom.
    for(const zoom of [null,.75,1])for(const [dx,expected] of [[11.5,11.5],[10.25,9.5]]){
      const box=await f.evaluate(fixture,[12,8,zoom]);
      await f.waitForFunction(()=>Picker.status().status==='ready');
      const actual=await f.evaluate(()=>{
        Lens.reset();snapping=true;Select.assign([]);setTool('group');paint();return cam.z;
      });
      if(zoom)assert(Math.abs(actual-zoom)<.006,JSON.stringify({zoom,actual}));
      await sweep([22,32],[box.w-26,box.contentHeight-40]);
      assert.equal(await f.evaluate(()=>Select.members().length),96);
      await sweep([52,51],[52+dx,65]);
      const drifts=await f.evaluate(()=>current().items.slice(1).map(o=>o.x-o.lift.x));
      assert.equal(drifts.length,96);
      assert.ok(drifts.every(d=>Math.abs(d-expected)<.08),[zoom,dx,expected,drifts[0]].join('/'));
      await f.evaluate(()=>step(false));
    }
    console.log('PASS  Large selection releases beyond the center guide and still snaps nearby');
    // The source repair extends past the box in both directions. A
    // single word or whole line should align its original selected edge.
    for(const zoom of [.75,1.5])for(const whole of [false,true])for(const gap of [1,3]){
      await f.evaluate(fixture,[5,3,zoom]);
      await f.waitForFunction(()=>Picker.status().status==='ready');
      const [x,y,w,initial,actual]=await f.evaluate(whole=>{
        Lens.reset();snapping=true;setTool('select');
        const first=Photo.wordAt({x:50,y:51}),a=whole?first.line:first;
        Select.assign([a]);paint();
        return [a.x,a.y,a.w,JSON.stringify(current()),cam.z];
      },whole);
      assert(Math.abs(actual-zoom)<.006,JSON.stringify({zoom,actual}));
      const from=[x+14,y+7];
      await sweep(from,[from[0]-x+gap,from[1]+11]);
      const moved=await f.evaluate(async()=>{
        const o=current().items[1];if(!o?.lift)return null;
        const fg=new Image();fg.src=o.src;await fg.decode();
        const c=Backdrop.make(fg.width,fg.height).getContext('2d');
        c.drawImage(fg,0,0);
        const ink=c.getImageData(0,0,fg.width,fg.height).data;
        for(let i=3;i<ink.length;i+=4)
          if(ink[i]&&Math.round(o.x)+(i>>2)%fg.width<0)throw Error('Text clipped during alignment');
        KD.validateCopy(snapshot());
        return [o.x-o.lift.x,o.y-o.lift.y,o.lift.x,o.lift.w];
      });
      assert(moved&&moved[2]<x&&moved[3]>w,JSON.stringify({zoom,whole,x,w,moved}));
      const left=gap===1?0:gap;
      const passed=Math.abs(x+moved[0]-left)<.08&&Math.abs(moved[1]-11)<.08;
      assert(passed,JSON.stringify({zoom,whole,x,moved,gap}));
      await f.evaluate(()=>step(false));
      assert.equal(await f.evaluate(()=>JSON.stringify(current())),initial);
    }
    console.log('PASS  Single word and text line snap to the selected edge, preserving source padding');
    // A reverse sweep that starts just inside the next cell's corner
    // is still a marquee. Swapping two cards is one exact edit.
    await f.evaluate(async()=>{
      const c=document.createElement('canvas');c.width=291;c.height=340;
      const g=c.getContext('2d');g.fillStyle='#111319';g.fillRect(0,0,c.width,c.height);
      for(const [i,y] of [24,169,314].entries())for(const [j,x] of [1,146].entries()){
        g.fillStyle=['#ebcea8','#c6e7eb','#bd9acf'][(i+j)%3];g.fillRect(x,y,144,144);
        g.fillStyle='#111319';g.font='bold 32px Arial';g.fillText(String(2*i+j),x+52,y+69);
        for(const [e,d] of [[x,1],[x+144,-1]]){
          g.fillRect(e,y+143,d*3,1);g.fillRect(e,y+141,d,3);
        }
      }
      if(!await InPlace.load(c.toDataURL()))throw Error('Tile sample');
      Photo.install({lines:[]});
      const a=g.getImageData(1,24,144,144),b=g.getImageData(146,24,144,144);
      g.putImageData(b,1,24);g.putImageData(a,146,24);window.expectedGrid=c.toDataURL();
    });
    await f.waitForFunction(()=>Picker.status().status==='ready');
    const initialGrid=await f.evaluate(()=>{setTool('select');return JSON.stringify(current())});
    await sweep([289,173],[1,19]);
    assert.deepEqual(await f.evaluate(()=>[Select.canSwap(),Select.members().length,!!drag]),[true,2,false]);
    assert.equal(await f.evaluate(()=>JSON.stringify(current())),initialGrid);
    await f.locator('[data-quick=swap]').click();
    const swapped=await f.evaluate(async()=>{
      const p=await Review.packet(),i=new Image(),j=new Image();
      i.src=p.image;j.src=window.expectedGrid;
      await Promise.all([i.decode(),j.decode()]);
      const pixels=a=>{
        const c=document.createElement('canvas');c.width=a.naturalWidth;c.height=a.naturalHeight;
        const g=c.getContext('2d');g.drawImage(a,0,0);return g.getImageData(0,0,c.width,c.height).data;
      };
      const a=pixels(i),b=pixels(j);
      return [a.length===b.length&&a.every((v,k)=>b[k]===v),p.text.match(/Swap the two whole cards/g)?.length,
        Photo.copies(Select.members()).every(o=>!o.cardOrigin),Select.canSwap()];
    });
    assert.deepEqual(swapped,[true,1,true,false]);
    await f.evaluate(()=>step(false));
    assert.equal(await f.evaluate(()=>JSON.stringify(current())),initialGrid);
    console.log('PASS  Reverse grid selection, exact two-card swap, detached duplicate, one undo');
    // Collisions are temporary feedback. A label in the empty gap
    // between the two moving words must never count as covered.
    for(const zoom of [1,1.18]){
      const initial=await f.evaluate(async()=>{
        const c=document.createElement('canvas');c.width=520;c.height=310;
        const g=c.getContext('2d');g.fillStyle='#fcfcfc';g.fillRect(0,0,c.width,c.height);
        g.font='bold 15px Arial';g.textBaseline='top';g.fillStyle='#181820';
        const lines=[['First',42,60],['Last',220,60],['Gap',128,112],['Below',42,165]].map(([guess,x,y])=>{
          g.fillText(guess,x,y);
          return {guess,words:[],guesses:[],rect:[(x+.01)/520,(y+.01)/310,44.98/520,17.98/310]};
        });
        if(!await InPlace.load(c.toDataURL()))throw Error('overlap fixture');
        Photo.install({lines});snapping=false;Lens.reset();setTool('select');
        const list=Photo.candidates().filter(o=>o.y===60&&o.kind==='text');
        const b=current();
        b.items.push(object('text','Local',220,230,80,20,{text:'Local'}));
        Select.assign(list);paint();return JSON.stringify(b);
      });
      await f.waitForFunction(()=>Picker.status().status==='ready');
      assert.equal(await f.evaluate(()=>Select.members().length),2);
      const [ox,oy,factor]=await f.evaluate(zoom=>{
        if(zoom>1)art.dispatchEvent(new WheelEvent('wheel',{deltaY:-Math.log(zoom)/.003,
          clientX:art.clientWidth/2,clientY:art.clientHeight/2,bubbles:true,cancelable:true}));
        if(Math.abs(Lens.factor-zoom)>.01)throw Error('wheel failed');
        return [cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z];
      },zoom);
      const at=(x,y)=>[offset.x+ox+x*factor,offset.y+oy+y*factor];
      const check=async(x,y,mode,n)=>{
        await page.mouse.move(...at(x,y),{steps:7});
        await f.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
        const s=await f.evaluate(()=>[drag?.mode,drag?.overlaps?.length||0,$('pickAnnouncement').textContent]);
        assert.deepEqual(s.slice(0,2),[mode,n],JSON.stringify([x,y,s]));
        if(n)assert.match(s[2],/Overlaps/);
      };
      const cancel=async()=>{
        await page.keyboard.press('Escape');await page.mouse.up();
        assert(await f.evaluate(before=>!drag&&JSON.stringify(current())===before,initial));
      };
      await start(at(59,69));
      await check(59,121,'move',0); // between members
      await check(59,174,'move',1); // detected text
      await check(59,239,'move',1); // existing text
      await check(59,121,'move',0);
      await check(59,174,'move',1);
      await cancel();
      // A corner scales both axes proportionally. A vertical pull on
      // the middle grip stretches just the height into the other row.
      await start(at(265,78));
      await check(265,193,'resize',0);
      await cancel();
      await start(at(153.5,78+4/factor));
      await check(153.5,193,'resize',1);
      await cancel();
    }
    console.log('PASS  Small group overlap indicator, empty gap, other text, resize and cancel');
    // Reusing pixels must never reuse an editable layer or a correction.
    await f.evaluate(fixture,[12,8]);
    await f.waitForFunction(()=>Picker.status().status==='ready');
    const reuse=await f.evaluate(()=>{
      const b=current(),start=JSON.stringify(b),img=picture(b.items[0].src);
      const word=Photo.candidates().find(a=>a.photo==='word'&&a.line);
      const encode=HTMLCanvasElement.prototype.toDataURL;
      let calls=0;
      try{
        HTMLCanvasElement.prototype.toDataURL=function(...args){calls++;return encode.apply(this,args)};
        const a=Photo.cut(word,b,img),bits=a.lift.photoMask,art=a.src,fill=a.fill;
        const cost=Photo.cropPixels(word,b);
        const startCount=calls;
        a.x+=30;a.lift.photoMask='modified';a.src='invalid';a.fill='#ac3900';
        const fresh=Photo.cut(word,b,img);
        const hit=calls===startCount;
        const same=fresh.src===art&&fresh.fill===fill&&fresh.lift.photoMask===bits&&fresh.x===fresh.lift.x;
        const separate=fresh.id!==a.id&&fresh.lift!==a.lift;
        const raw=atob(bits),changed=btoa(String.fromCharCode(raw.charCodeAt(0)^1)+raw.slice(1));
        const correction=Photo.cut(word,b,img,changed);
        const corrected=correction.lift.photoMask===changed&&correction.src!==art&&calls===startCount+1;
        const old=word.leftLimit;word.leftLimit=word.x;
        const clipped=Photo.cut(word,b,img);
        if(old===undefined)delete word.leftLimit;else word.leftLimit=old;
        const next=Photo.cut(word,b,img);
        const measured=clipped.x===word.x&&clipped.x>fresh.x&&next.src===art&&
          cost===fresh.w*fresh.h*b.capture.scale**2;
        const generation=Photo.generation;
        Photo.install({lines:[]});const afterRefresh=calls;
        Photo.cut(word,b,img);
        return {hit,same,separate,corrected,measured,reset:calls===afterRefresh+1&&Photo.generation>generation,
          clean:JSON.stringify(current())===start&&!drag};
      }finally{HTMLCanvasElement.prototype.toDataURL=encode}
    });
    assert.deepEqual(reuse,{hit:true,same:true,separate:true,corrected:true,measured:true,reset:true,clean:true});
    console.log('PASS  Dense words reuse pixels only, with fresh identities, OCR invalidation and mask corrections');
    for(const s of [1,2]){
      const repairs=await f.evaluate(async s=>{
        const w=320,h=210,dx=80,dy=60,canvas=document.createElement('canvas');
        canvas.width=w*s;canvas.height=h*s;
        const c=canvas.getContext('2d');
        c.scale(s,s);c.fillStyle='#fff';c.fillRect(0,0,w,h);
        c.translate(dx,dy);c.fillStyle='#0a0a0a';
        for(const x of [7,22,30,43,55,62])c.fillRect(x,13,3,12);
        c.fillRect(7,5,3,8);c.fillRect(22,10,3,3);c.fillRect(22,5,3,3);
        const decode=Capture.decode;
        try{
          Capture.decode=async(...args)=>{
            const image=await decode(...args);
            return {...image,metadata:{...image.metadata,width:w,height:h,scale:s}};
          };
          if(!await InPlace.load(canvas.toDataURL()))throw Error('Word sample');
        }finally{Capture.decode=decode}
        Photo.install({lines:[{guess:'linked',words:[],rect:[(dx+3.01)/w,(dy+9.01)/h,65.98/w,17.98/h]}]});
        const b=current(),raw=Photo.candidates().find(a=>a.photo==='word');
        const a=Photo.groupWord(raw,true),cut=Photo.cut(a,b,picture(b.items[0].src));
        const mask=new Uint8Array(25*s*s);
        for(let y=s;y<4*s;y++)mask.fill(1,y*5*s+s,y*5*s+4*s);
        return [21,35].map(x=>{
          const prior={x:dx+x,y:dy+4,w:5,h:5,photoMask:Photo.encode(mask),source:b.items[0].id,kind:'text'};
          return [Photo.overlaps(a,prior),Photo.disjoint(a,prior),Photo.sharedText(cut.lift,prior,s)];
        });
      },s);
      assert.deepEqual(repairs,[[true,false,true],[true,true,false]]);
    }
    console.log('PASS  Fitted and saved word repairs agree on owned dots and empty padding at both scales');
    // From the first member the far corner can cross the export boundary
    // while the cursor is still well inside the picture.
    for(const s of [1,2]){
      await f.evaluate(async s=>{
        const c=document.createElement('canvas');c.width=600*s;c.height=356*s;
        const ctx=c.getContext('2d');ctx.fillStyle='#eee';ctx.fillRect(0,0,c.width,c.height);
        const read=Capture.decode;
        try{
          if(s===2)Capture.decode=async(...args)=>{
            const v=await read(...args);
            return {...v,metadata:{...v.metadata,width:600,height:356,scale:s}};
          };
          if(!await InPlace.load(c.toDataURL()))throw Error('group edge capture');
        }finally{Capture.decode=read}
        Photo.install({lines:[]});Lens.reset();setTool('select');
      },s);
      await f.waitForFunction(()=>['ready','empty'].includes(Picker.status().status));
      const [x,y,k,initial]=await f.evaluate(()=>{
        const b=current();snapping=false;
        b.items.push(object('rect','First',35,24,62,38,{fill:'#ff00ff'}),
          object('rect','Last',526,300,66,46,{fill:'#183760'}));
        Select.assign(b.items.slice(1));art.focus();paint();
        return [cam.x+b.left*cam.z,cam.y+b.top*cam.z,cam.z,JSON.stringify(b)];
      });
      const at=(u,v)=>[offset.x+x+u*k,offset.y+y+v*k];
      const move=async(u,v,dx,dy)=>{
        await start(at(u,v));await page.mouse.move(...at(u+dx,v+dy),{steps:4});await page.mouse.up();
      };
      const shifted=async(dx,dy)=>{
        const state=await f.evaluate(()=>current().items.slice(1).map(o=>[o.x,o.y,o.w,o.h]));
        const want=[[35+dx,24+dy,62,38],[526+dx,300+dy,66,46]];
        assert.equal(state.length,want.length);
        assert(state.every((a,i)=>a.every((p,j)=>Math.abs(p-want[i][j])<.02)),JSON.stringify({s,state,want}));
      };
      const undo=async()=>{
        await f.evaluate(()=>{step(false);Select.assign(current().items.slice(1));art.focus()});
        assert(await f.evaluate(before=>!drag&&JSON.stringify(current())===before,initial));
      };
      await move(66,43,90,44);await shifted(8,10);
      await move(74,53,44,22);await shifted(8,10);
      await page.keyboard.press('ArrowRight');await shifted(8,10);
      await undo(); // Two blocked moves must leave the history alone.
      await move(559,323,-80,-58);await shifted(-35,-24);await undo();
      await page.keyboard.down('Shift');
      try{await move(66,43,75,75)}finally{await page.keyboard.up('Shift')}
      await shifted(8,8);await undo();
      await page.keyboard.press('Shift+ArrowRight');await shifted(8,0);await undo();
      await start(at(66,43));await page.mouse.move(...at(163,75));
      await page.keyboard.press('Escape');await page.mouse.up();await shifted(0,0);
    }
    console.log('PASS  Groups stay inside all four capture edges at both scales with one undo, arrows, diagonal and cancel');
    // Near either window edge, a stationary pointer must be able to
    // remove and then restore the same item without hitting Finish.
    for(const bottom of [true,false]){
      const original=await f.evaluate(async bottom=>{
        const canvas=document.createElement('canvas'),w=canvas.width=art.clientWidth,h=canvas.height=art.clientHeight;
        const c=canvas.getContext('2d');
        c.fillStyle='#f7efe0';c.fillRect(0,0,w,h);
        if(!await InPlace.load(canvas.toDataURL()))throw Error('Edge sample');
        const list=[-1,0,1].map(i=>object('rect','Block '+i,w/2-50+i*112,bottom?h-42:8,100,34,{fill:'#794e3c'}));
        edit(()=>current().items.push(...list));Select.assign(list);paint();
        return JSON.stringify(current());
      },bottom);
      await collect.click();
      const inspect=async count=>{
        const state=await f.evaluate(bottom=>{
          const x=innerWidth/2,y=bottom?innerHeight-25:25;
          const hint=document.getElementById('selectionHint'),p=hint.getBoundingClientRect();
          return {x,y,shown:y<p.top||y>p.bottom,free:document.elementFromPoint(x,y)===art,
            hint:hint.textContent,members:Select.members().map(o=>o.name).sort(),adding:Select.multi};
        },bottom);
        assert(state.shown&&state.free&&state.adding);
        assert(state.hint.startsWith(count+' selected'));
        assert.deepEqual(state.members,count===3?['Block -1','Block 0','Block 1']:['Block -1','Block 1']);
        return [offset.x+state.x,offset.y+state.y];
      };
      const at=await inspect(3);
      await page.mouse.click(...at);await inspect(2);
      await page.mouse.click(...at);await inspect(3);
      if(bottom)await collect.click();
      else await page.keyboard.press('Escape');
      assert(await f.evaluate(([original,bottom])=>!drag&&!Select.multi&&Select.members().length===(bottom?3:0)&&
        JSON.stringify(current())===original,[original,bottom]));
    }
    console.log('PASS  Finish and the selection hint stay clear of toggled layers at both screen edges');
    assert.deepEqual(errors,[]);
    console.log('PASS  240 labels, reversed marquee, bounded paints, cancel, coalesced release, undo and clean capture');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
