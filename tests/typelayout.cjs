'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),url=require('node:url');
const example=url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href;
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const width of [1050,390]){
      const page=await browser.newPage({viewport:{width,height:820},offline:true,reducedMotion:'reduce',colorScheme:width===390?'dark':'light'});
      const errors=[];
      page.setDefaultTimeout(4500);
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
      await page.goto(example);
      const f=await (await page.locator('#editor').elementHandle()).contentFrame();
      const field=id=>f.locator('#'+id);
      const flow=id=>f.locator('[data-flow='+id+']');
      const snap=n=>f.locator('body').screenshot({path:'evidence/'+n+'-'+width+'.png'});
      await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
      const lines=await f.evaluate(async()=>{
        await Promise.all([400,600,700].map(weight=>document.fonts.load(weight+' 18px "Hanken"')));
        await document.fonts.ready;
        const c=document.createElement('canvas');c.width=629;c.height=574;
        const p=c.getContext('2d');
        p.fillStyle='#191a1b';p.fillRect(0,0,c.width,c.height);
        const rows=[];
        const rect=(x,y,w,h)=>[(x+.1)/629,(y+.1)/574,(w-.2)/629,(h-.2)/574];
        function line(x,y,words,color,weight=400){
          p.font=weight+' 18px "Hanken"';
          const start=x,boxes=[];
          for(const [i,word] of words.entries()){
            p.fillStyle=color[i]||color[0];p.fillText(word,x,y);
            const w=Math.ceil(p.measureText(word).width);
            boxes.push(rect(x,y-15,w,20));x+=w+9;
          }
          rows.push({rect:rect(start,y-15,x-start-9,20),words:boxes,guess:words.join(' '),guesses:words});
        }
        line(115,295,['library','links'],['#43b3dc'],400);
        line(356,295,['tools'],['#43b3dc'],600);
        line(9,74,["What's",'new'],['#77bb41','#ffffff'],700);
        line(64,483,['feel.'],['#9c9d9d']);
        line(566,392,['edge'],['#cccccc']);
        p.fillStyle='#9c9d9d';p.font='14px "Hanken"';
        p.fillText('Type specimen',10,28);p.fillText('View font',35,295);
        p.fillText('View color',277,295);p.fillText('controls',8,483);
        p.fillRect(240,273,8,28);p.fillRect(158,461,5,25);
        await InPlace.load(c.toDataURL());
        return rows;
      });
      await f.waitForFunction(()=>Picker.status().status==='ready');
      await f.evaluate(lines=>Photo.install({lines}),lines);
      // Real mouse clicks in the iframe rather than direct calls to the type editor.
      const runGesture=async toolName=>{
        await f.evaluate(name=>{Select.reset();Picker.clear();selected=[];setTool(name);sync()},toolName);
        const pos=async()=>{
          const box=await page.locator('#editor').boundingBox();
          const [x,y]=await f.evaluate(()=>[cam.x+(current().left+138)*cam.z,cam.y+(current().top+289)*cam.z]);
          return [box.x+x,box.y+y];
        };
        const [x,y]=await pos();
        await page.mouse.move(x,y);
        assert.equal(await f.evaluate(()=>art.style.cursor),'default');
        await page.mouse.click(x,y);
        assert(await f.evaluate(()=>!inlineLayer&&Select.members().length===1),'single click selects');
        const before=await f.evaluate(()=>doc.revision);
        const [u,v]=await pos();
        await page.mouse.dblclick(u,v);
        await field('inlineType').waitFor({state:'visible'});
        assert.equal(await field('inlineType').inputValue(),'library');
        const getWidth=()=>f.evaluate(()=>inlineLayer.lift.w);
        const w=await getWidth();
        await f.locator('[data-scope=line]').click();
        assert.equal(await field('inlineType').inputValue(),'library links');
        assert((await getWidth())>w);
        await snap('ante-line-'+toolName);
        await f.locator('[data-scope=word]').click();
        assert.equal(await getWidth(),w);
        await field('typeCancel').click();
        assert.equal(await f.evaluate(()=>doc.revision),before,'cancel keeps revision');
        console.log('PASS Pointer, select, double-click, word, line and cancel',width,toolName);
      };
      for(const toolName of ['select','inside'])await runGesture(toolName);
      await f.evaluate(()=>{Select.reset();Picker.clear();selected=[];setTool('select');sync()});
      const start=async(x,y)=>assert(await f.evaluate(([x,y])=>{
        const p={x,y},a=Photo.wordAt(p);
        return !!a&&TypeEditor.flat(a,p,'word');
      },[x,y]),'Start text edit at '+x+','+y);
      const change=async(text,weight=400)=>{
        await field('inlineType').fill(text);
        await field('typeFont').selectOption('Hanken');
        await field('typeWeight').selectOption(String(weight));
        await field('typeSize').fill('18');
        await field('typeTracking').fill('0');
      };
      const preview=()=>f.evaluate(async()=>{
        const b=TypeEditor.preview(current()),items=b.items.slice(1);
        await Promise.all(items.filter(v=>v.src).map(v=>picture(v.src).decode()));
        const a=items.find(v=>v.kind==='text');
        const line=layoutType(document.createElement('canvas').getContext('2d'),a)[0];
        return {width:a.w,mask:a.lift.w,mode:a.typeLayout?.mode,scale:line.factor,
          y:a.y+line.baseline,shift:items[1]?items[1].x-items[1].lift.x:0,hint:$('typeMeasure').textContent};
      });
      const render=()=>f.evaluate(()=>Review.imagesFor(TypeEditor.preview(current()),[],629,false).url);
      const original=await render();
      await start(125,289);await field('inlineType').fill('books');
      await field('typeDone').click();
      const same=await f.evaluate(async()=>{KD.validateCopy(snapshot());return (await Review.packet()).text});
      assert.match(same,/“books”.*Keep the original typeface/);
      assert.doesNotMatch(same,/typeface [A-Z]|weight [0-9]|type size [0-9]|tracking [0-9]/);
      await f.evaluate(()=>step(false));assert.equal((await render())===original,true);
      assert.doesNotMatch(same,/color #|Hanken/);
      assert.match(same,/existing text style or design token/);
      console.log('PASS  Wording only preserves the source font and suppresses estimates',width);
      await start(125,289);
      await field('pickTextStyle').click();
      assert.match(await field('pickedStyle').textContent(),/^≈ /);
      await field('typeCancel').click();
      await start(365,289);await field('useTextStyle').click();
      await field('inlineType').fill('New');await field('typeDone').click();
      const transfer=await f.evaluate(async()=>{
        const state=structuredClone(snapshot());KD.validateCopy(state);
        const target=current().items.at(-1);
        const broken=structuredClone(state);
        broken.doc.boards.find(b=>b.id===current().id).items.at(-1).styleSource.w=99999;
        let invalid=false;
        try{KD.validateCopy(broken)}catch{invalid=true}
        return {hint:target.styleSource,invalid,brief:(await Review.packet()).text};
      });
      assert(transfer.invalid&&transfer.hint.x<125&&transfer.hint.x+transfer.hint.w>=125);
      assert.match(transfer.brief,/Reuse the source text style at/);
      const duplicated=await f.evaluate(async()=>{
        const b=current(),target=b.items.at(-1),n=b.items.length;
        Select.assign([target]);edit(duplicate);
        if(current().items.length!==n+1)throw Error('Duplicate rejected');
        const copy=current().items.at(-1);
        KD.validateCopy(JSON.parse(JSON.stringify(snapshot())));
        const brief=(await Review.packet()).text;
        const sameSource=!copy.lift&&JSON.stringify(copy.styleSource)===JSON.stringify(target.styleSource);
        edit(()=>TypeRanges.change(copy,0,copy.text.length,'fill','#c32534'));
        const recolored=(await Review.packet()).text;
        step(false);step(false);
        return {brief,sameSource,recolored,restored:current().items.length===n};
      });
      assert(duplicated.sameSource&&duplicated.restored);
      assert.equal(duplicated.brief.match(/Reuse the source text style at/g)?.length,2);
      assert.equal(duplicated.brief.match(/Replace /g)?.length,1);
      assert.doesNotMatch(duplicated.brief,/Hanken|color #|typeface [A-Z]|weight [0-9]|type size [0-9]/);
      assert.match(duplicated.recolored,/color #c32534/);
      console.log('PASS  Copied lettering keeps the sampled style without a second source patch',width);
      assert.doesNotMatch(transfer.brief,/Hanken|typeface [A-Z]|color #|weight [0-9]|type size [0-9]|library/);
      await f.evaluate(()=>step(false));assert.equal((await render())===original,true);
      await start(365,289);await field('inlineType').fill('News');
      await field('typeColor').fill('#4fa0b3');await field('typeDone').click();
      const chosen=await f.evaluate(async()=>{KD.validateCopy(snapshot());return (await Review.packet()).text});
      assert.match(chosen,/color #4fa0b3/);
      assert.doesNotMatch(chosen,/typeface [A-Z]|weight [0-9]|type size [0-9]/);
      await f.evaluate(()=>step(false));assert.equal((await render())===original,true);
      console.log('PASS  Sampled type references its source, explicit colors survive and one undo restores pixels',width);
      await start(125,289);await change('libraries');
      const fit=await preview();
      assert.equal(fit.mode,'fit',JSON.stringify(fit));
      assert(fit.scale<1&&fit.width===fit.mask&&!fit.shift);
      assert(await flow('reflow').isEnabled(),JSON.stringify(fit));
      await flow('reflow').click();
      const reflow=await preview();
      assert.equal(reflow.mode,'reflow',JSON.stringify(reflow));
      assert(reflow.shift>0&&reflow.width>reflow.mask&&reflow.scale===1,JSON.stringify(reflow));
      assert(Math.abs(reflow.y-295)<=2,JSON.stringify(reflow));
      assert(await f.evaluate(()=>{
        const o=inlineLayer,b=current(),r=$('typebar').getBoundingClientRect();
        const y=art.getBoundingClientRect().top+cam.y+(b.top+o.y)*cam.z;
        return y>=r.bottom||y+o.h*cam.z<=r.top;
      }),'Selected word must stay visible outside controls');
      await snap('flow');
      await flow('fit').click();
      assert.equal((await preview()).width,fit.mask);
      await field('typeCancel').click();
      assert.equal((await render())===original,true);
      console.log('PASS  Collision fallback, proportional fit, reflow preview and exact cancel',width);
      await start(125,289);await change('libraries');
      await field('typeTracking').fill('0.25');await flow('reflow').click();
      const tracked=await preview();assert.equal(tracked.mode,'reflow',JSON.stringify(tracked));
      const before=await render();await field('typeDone').click();
      const packet=await f.evaluate(async()=>{KD.validateCopy(snapshot());return Review.packet()});
      assert(packet.image===before,'Preview must match exported PNG');
      const [startError,gapError]=await f.evaluate(async([original,edited])=>{
        async function bounds(data){
          const img=new Image();img.src=data;await img.decode();
          const c=document.createElement('canvas');c.width=629;c.height=574;
          const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
          const strip=ctx.getImageData(105,273,133,28).data;
          const ink=[];
          for(let x=0;x<133;x++)for(let y=0;y<28;y++){
            if(strip[4*(y*133+x)+2]>60){ink.push(x);break}
          }
          return [ink[0],Math.max(...ink.slice(1).map((x,i)=>x-ink[i]))];
        }
        const a=await bounds(original),b=await bounds(edited);
        return a.map((n,i)=>Math.abs(n-b[i]));
      },[original,packet.image]);
      assert(startError<=1&&gapError<=2,JSON.stringify({startError,gapError}));
      assert.match(packet.text,/typeface Hanken, weight 400, type size 18 px/);
      assert.match(packet.text,/tracking 0.25 px/);
      assert.match(packet.text,/baseline at y = /);
      assert.doesNotMatch(packet.text,/Resize /);
      assert.match(packet.text,/Move .*following/i);
      await f.evaluate(()=>step(false));
      assert((await render())===original);
      assert.equal(await f.evaluate(()=>current().items.length),1);
      console.log('PASS  One undo, tracking, baseline directions, identical preview and exported PNG',width);
      await start(575,389);await change('no space beyond this edge');
      assert.equal((await preview()).mode,'fit');assert(await flow('reflow').isDisabled());
      await field('typeCancel').click();
      await start(125,289);await change('libraries and several longer words');
      await flow('reflow').click();
      assert.equal((await preview()).mode,'fit');
      await field('typeCancel').click();
      console.log('PASS  Edge and obstacle block unsafe growth',width);
      await start(70,479);await change('feeling');
      const grown=await preview();assert(grown.width>grown.mask,JSON.stringify(grown));
      await field('typeDone').click();
      await f.evaluate(()=>TypeEditor.open(current().items.at(-1)));
      await change('feeling well!');
      const reopened=await preview();
      assert(reopened.width<=grown.width&&reopened.mode==='fit',JSON.stringify(reopened));
      await field('typeCancel').click();
      await f.evaluate(()=>step(false));
      console.log('PASS  Editing an expanded word respects the original obstacle',width);
      for(const [x,y,text,weight] of [[70,479,'feal.',400],[125,289,'libraries',400],[362,289,'news',600],[78,68,'good',700],[18,68,"What's",700]]){
        await start(x,y);await change(text,weight);
        if(text==='libraries')await flow('reflow').click();
        await field('typeDone').click();
      }
      const info=await f.evaluate(async()=>{
        const b=current();
        KD.validateCopy(snapshot());
        const packet=await Review.packet();
        const img=new Image();img.src=packet.image;await img.decode();
        const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
        const context=c.getContext('2d');context.drawImage(img,0,0);
        const rows=b.items.filter(v=>v.kind==='text').map(o=>{
          const line=layoutType(document.createElement('canvas').getContext('2d'),o)[0];
          const pixels=context.getImageData(o.x,o.y,o.w,o.h).data;
          const rgb=o.fill.slice(1).match(/../g).map(s=>parseInt(s,16));
          let solid=0;
          for(let i=0;i<pixels.length;i+=4)if(rgb.every((n,k)=>Math.abs(n-pixels[i+k])<=2))solid++;
          return [o.text,o.y+line.baseline,line.factor,o.typeLayout.mode,o.fill,solid];
        });
        const invalid=clone(snapshot());invalid.doc.boards.find(i=>i.id===b.id).items.at(-1).typeLayout.baseline=2;
        let rejected=false;
        try{KD.validateCopy(invalid)}catch{rejected=true}
        return {rows,packet,rejected};
      });
      // The five colors must survive in the actual PNG. Do not send a
      // sampled hex value to the receiving app as a new color instruction.
      assert.deepEqual(info.rows.map(r=>r[4]),['#9c9d9d','#43b3dc','#43b3dc','#ffffff','#77bb41']);
      assert(info.rows.every(r=>r[5]>=2),JSON.stringify(info.rows));
      assert.doesNotMatch(info.packet.text,/color #[\da-f]{6}/i);
      assert(info.rejected,'Refuse invalid baseline');
      assert.deepEqual(info.rows.map(r=>r[0]),['feal.','libraries','news','good',"What's"]);
      for(const [i,row] of info.rows.entries()){
        assert(Math.abs(row[1]-[483,295,295,74,74][i])<=.5,JSON.stringify(info.rows));
        assert(row[2]>=.98,JSON.stringify(info.rows));
      }
      assert.equal(info.rows[1][3],'reflow');
      assert(!errors.length,errors.join(', '));
      if(width===1050){
        const png=data=>Buffer.from(data.split(',')[1],'base64');
        fs.writeFileSync('evidence/flow-example.png',png(info.packet.image));
        fs.writeFileSync('evidence/flow-source.png',png(original));
        fs.writeFileSync('evidence/flow-example.txt',info.packet.text);
      }
      console.log('PASS  Five-word example keeps size and baseline, rejects invalid layout',width);
      await page.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
