'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const url=pathToFileURL(path.resolve('dist/Quick-Edit.html')).href;
const file=fs.readFileSync('native/Field.png').toString('base64');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const audit=[];
    for(const mode of ['missing','denied','throws','available']){
      const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1050,height:820}});
      const page=await context.newPage();page.setDefaultTimeout(4000);
      const errors=[],actions=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
      await page.addInitScript(mode=>{
        window.sent=[];
        if(mode==='denied')Object.defineProperty(window,'webkit',{get(){throw Error('Access denied')}});
        if(mode==='throws'||mode==='available')window.webkit={messageHandlers:{kodo:{postMessage:async req=>{
          window.sent.push([req.op,Object.keys(req).sort()]);
          if(mode==='throws')throw Error('Unavailable');
          return true;
        }}}};
        Object.defineProperty(navigator,'clipboard',{value:{read(){throw Error('unexpected read')},write(){throw Error('unexpected write')}}});
      },mode);
      await page.goto(url);
      await page.waitForTimeout(90);
      assert.deepEqual(errors,[],mode+' startup '+errors);
      await page.waitForSelector('#intake:not([hidden])');
      const hasAccess=await page.evaluate(()=>kodoHost.sourceState().mac);
      assert.equal(hasAccess,mode==='throws'||mode==='available');
      if(hasAccess){
        await page.locator('#intake [data-transfer=capture]').click();
        await page.waitForFunction(()=>window.sent.some(([op])=>op==='capture'));
        assert.equal(await page.evaluate(()=>sheet.open),false);
        actions.push('explicit area request');
      }
      const trial=await page.evaluate(async src=>{
        const example=new File([Uint8Array.from(atob(src),c=>c.charCodeAt(0))],'test.png',{type:'image/png'});
        await importFile(example);
        const b=current();
        if(!b.capture)throw Error('No import');
        const unchanged=JSON.stringify(b);
        edit(()=>b.items.push(KD.object('rect','Review test',22,21,84,36,{fill:'#f04242'})));
        const edited=JSON.stringify(current());
        step(false);const undo=JSON.stringify(current())===unchanged;
        step(true);
        const restored=JSON.stringify(current())===edited;
        const packet=await Review.packet();
        const noStore=localStorage.getItem('kodo.design.quick.v1')===null;
        return {undo,restored,noStore,image:packet.image!==b.items[0].src,
          supported:packet.image.startsWith('data:image/png;base64,')&&!!packet.text};
      },file);
      for(const [key,value] of Object.entries(trial))assert(value,mode+' '+key);
      const safe=await page.evaluate(async()=>{
        if(typeof NativeChannel==='undefined')return false;
        const n=window.sent.length;
        const blocked=[];
        for(const [op,extra] of [['notACommand',{}],['state',{op:'paste'}],['contextVersion',{text:'bad'}],
          ['reviewTrial',{image:'bad'}],['checkHeading',{approved:true}],['state',{state:{projectName:'bad'}}]]){
          try{await NativeChannel.send(op,extra)}catch{blocked.push(op)}
        }
        return window.sent.length===n&&blocked.length===6;
      });
      assert(safe,'unexpected host message');
      if(!hasAccess){
        const [download]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>copyFile())]);
        assert(download.suggestedFilename().endsWith('.kodo'));
        const data=JSON.parse(fs.readFileSync(await download.path()));
        assert(data.original.boards.some(b=>b.capture&&b.items[0].src.startsWith('data:image/png;base64,')));
        await download.delete();
        assert.deepEqual(await page.evaluate(()=>window.sent),[]);
        actions.push('manual file');
      }else{
        await page.evaluate(()=>copyFile());
        await page.waitForFunction(()=>window.sent.some(([op])=>op==='save'));
        await page.waitForFunction(()=>/Saved on this Mac|File not saved/.test($('toast').textContent));
        const result=await page.locator('#toast').textContent();
        assert.equal(result,mode==='throws'?'File not saved.':'Saved on this Mac.');
        actions.push('simulated '+result);
      }
      assert.deepEqual(errors,[]);
      audit.push({mode,actions,trial,unsafeMessages:0});
      console.log('PASS',mode,actions.join(', '),'import, edit, undo, redo, export, no browser persistence');
      await context.close();
    }
    fs.writeFileSync('evidence/manual-host.json',JSON.stringify(audit,null,2));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
