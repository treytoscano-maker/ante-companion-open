'use strict';
// Read the same editor used by the native bridge, with an isolated fictional host.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),url=require('node:url'),path=require('node:path');
const dir=path.resolve('evidence/heading');fs.mkdirSync(dir,{recursive:true});
const before=process.argv.includes('--baseline');
async function run(browser,width){
  const page=await browser.newPage({viewport:{width,height:790},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
  await page.clock.install();
  await page.goto(url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
  const f=await(await page.locator('#editor').elementHandle()).contentFrame();
  const get=id=>f.locator('#'+id),wait=fn=>f.waitForFunction(fn);
  const open=async()=>{await f.evaluate(()=>Ante.open());await get('anteTitle').waitFor({state:'visible'})};
  const show=()=>get('anteHeading').waitFor({state:'visible'}),hide=()=>get('anteHeading').waitFor({state:'hidden'});
  const choose=mode=>get('anteMode').selectOption(mode);
  const close=async()=>{await get('anteClose').click();await get('anteCheck').waitFor({state:'hidden'})};
  const shot=kind=>page.screenshot({path:path.join(dir,kind+'-'+width+'.png')});
  await wait(()=>InPlace.active()&&Picker.status().status==='ready');
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=840;c.height=480;
    const g=c.getContext('2d');g.fillStyle='#f4ecdd';g.fillRect(0,0,840,480);
    g.fillStyle='#272521';g.font='bold 14px Arial';g.fillText('ECHO   /   03',44,60);
    g.fillRect(44,78,752,1);g.fillRect(44,398,752,1);g.fillText('SPRING CAMPAIGN',44,430);
    await InPlace.load(c.toDataURL());
  });
  await wait(()=>InPlace.active()&&Picker.status().status==='ready');
  await f.evaluate(()=>{
    const o=object('text','Heading',40,148,680,106,{id:'hero-title',text:'Still Moving',size:84,fill:'#272521'});
    edit(()=>current().items.push(o));Select.assign([o]);
    const lab=window.lab={role:'assistant',hasProject:true,hasHeading:true,requests:[],held:[],time:120000,
      mutate:'',hold:false,holdBegin:false,values:'Still, Moving',permits:{},revision:3,project:'echo-A'};
    lab.holdIf=(hold,value)=>hold?new Promise(resolve=>lab.held.push(()=>resolve(value))):value;
    const host=async data=>{
      const {op,requestId,context}=data;
      lab.requests.push(data);
      if(op==='creativeContext')return {context:'private',hasProject:lab.hasProject,personal:lab.role,hasHeading:lab.hasHeading};
      if(op==='endHeading')return true;
      if(op==='rankDesign')throw Error('offline');
      if(!['beginHeading','requestHeading','checkHeading'].includes(op))return;
      if(context!=='private')throw Error('wrong context');
      const s=JSON.parse(Ante.headingSnapshot());
      const b={project:lab.project,layer:s.layer,revision:s.revision,digest:'a'.repeat(64),epoch:lab.revision,
        sourceId:'heading',sourceVersion:5,mode:s.mode};
      if(op!=='checkHeading'){
        lab.permits[requestId]=b;
        const permit={binding:b,validForMs:lab.time};
        if(lab.mutate==='permitKey')permit.bad=1;
        return lab.holdIf(lab.holdBegin,permit);
      }
      const a={protocol:'ante.heading.v1',requestId,binding:{...b},status:'different',before:s.text,after:lab.values,
        sourceLabel:'Approved hero heading',reason:'The heading differs from the approved wording.',action:'edit-manually'};
      const bad=lab.mutate;
      if(bad in b)a.binding[bad]=typeof b[bad]==='number'?b[bad]+1:bad==='digest'?'e'.repeat(64):'echo-B';
      if(bad==='extra')a.more=1;
      if(bad==='bindingExtra')a.binding.more=1;
      if(bad==='control')a.after='Forbidden\u0001';
      if(bad==='superfluous')a.after=s.text;
      if(bad==='action')a.action='edit';
      if(bad==='id')a.requestId=crypto.randomUUID();
      if(bad==='offline')throw Error('unavailable');
      return lab.holdIf(lab.hold,a);
    };
    Object.defineProperty(window,'webkit',{value:{messageHandlers:{kodo:{postMessage:host}}},configurable:true});
  });
  const setup=changes=>f.evaluate(changes=>Object.assign(lab,changes)&&true,changes);
  const ops=()=>f.evaluate(()=>lab.requests.filter(x=>/Heading$/.test(x.op)).map(x=>x.op));
  const digest=async()=>require('node:crypto').createHash('sha256')
    .update(await f.evaluate(()=>JSON.stringify([doc,selected,original,Review.snapshot()]))).digest('hex');
  const original=await digest();
  await open();
  if(before){
    console.log('Assistant sent',JSON.stringify(await ops()),'visible',await get('anteHeading').isVisible());
    await setup({mutate:'project'});await choose('director');
    console.log('Unbound project reply visible',await get('anteHeading').isVisible());
    await page.clock.fastForward(121000);
    console.log('After 121 seconds role',await get('anteMode').inputValue(),'result visible',await get('anteHeading').isVisible());
    assert.deepEqual(errors,[]);await page.close();return;
  }
  assert.deepEqual(await ops(),[]);
  assert.equal(await get('anteMode').inputValue(),'assistant');
  await get('anteRecheck').click();await show();
  assert.deepEqual(await ops(),['requestHeading','checkHeading']);
  assert.match(await get('anteHeading').textContent(),/Still, Moving/);
  await shot('explicit');
  const first=await f.evaluate(()=>lab.requests.find(r=>r.op==='checkHeading').requestId);
  await get('anteHeading').getByText('Dismiss').click();await hide();
  assert.equal(await get('anteHeading').textContent(),'');
  await get('anteRecheck').click();await show();
  await f.evaluate(id=>Ante.expireHeading(id),first);
  assert.equal(await get('anteHeading').isVisible(),true);
  await page.clock.fastForward(120000);await hide();
  assert.equal(await get('anteHeading').textContent(),'');assert.equal(await get('anteRecheck').isVisible(),true);
  await choose('director');await show();assert.equal(await get('anteReset').isVisible(),true);
  await shot('trial');
  await page.clock.fastForward(120000);await hide();
  assert.equal(await get('anteMode').inputValue(),'assistant');
  assert.equal(await get('anteHeading').textContent(),'');assert.equal(await get('anteReset').isVisible(),false);
  await shot('expired');
  await choose('partner');await show();await get('anteReset').click();await hide();
  assert.equal(await get('anteMode').inputValue(),'assistant');
  assert.equal(await digest(),original);
  // A late success, stale failure or old expiry cannot disturb a newer request.
  for(const held of ['holdBegin','hold']){
    await setup({[held]:true,values:'From an old request'});
    await choose('director');await wait(()=>lab.held.length===1);
    await setup({[held]:false,values:'Still, Moving',revision:4});
    await choose('partner');await show();
    const count=(await ops()).filter(x=>x==='checkHeading').length;
    await f.evaluate(()=>lab.held.shift()());
    assert.match(await get('anteHeading').textContent(),/Still, Moving/);
    assert.doesNotMatch(await get('anteHeading').textContent(),/old request/);
    assert.equal((await ops()).filter(x=>x==='checkHeading').length,count);
    await choose('assistant');await hide();
  }
  await setup({hold:true});await get('anteRecheck').click();await wait(()=>lab.held.length===1);
  await page.clock.fastForward(10000);await f.evaluate(()=>lab.held.shift()());
  assert.equal(await get('anteHeading').textContent(),'');await setup({hold:false});
  const rejects=['project','layer','revision','mode','digest','sourceId','sourceVersion','epoch',
    'extra','bindingExtra','control','action','superfluous','permitKey','id','offline'];
  for(const mutate of rejects){
    await setup({mutate});
    await get('anteRecheck').click();
    await wait(()=>!$('anteRecheck').disabled);
    assert.equal(await get('anteHeading').textContent(),'',mutate);
    assert.equal(await get('anteHeading').isVisible(),false,mutate);
  }
  await setup({mutate:'',values:'<b>inert</b> 📑'});await get('anteRecheck').click();await show();
  assert.equal(await get('anteHeading').locator('b').count(),0);
  assert.match(await get('anteHeading').textContent(),/<b>inert<\/b> 📑/);
  await close();assert.equal(await digest(),original);
  const facts=await f.evaluate(()=>{
    const ids=lab.requests.filter(x=>['beginHeading','requestHeading'].includes(x.op)).map(x=>x.requestId);
    return [ids.length===new Set(ids).size,lab.requests.every(r=>!('text' in r)&&!('project' in r)&&!('layer' in r))];
  });
  assert.deepEqual(facts,[true,true]);
  await setup({role:'partner',values:'Still, Moving',requests:[]});
  for(const props of [{ocr:true},{evidence:'screenshot'},{preview:true},{lock:true},{opacity:0}]){
    await f.evaluate(obj=>Object.assign(Select.members()[0],obj)&&true,props);
    await open();await hide();assert.equal(await get('anteApprove').count(),0);
    await close();
    await f.evaluate(obj=>{
      const a=Select.members()[0]||current().items.find(o=>o.id==='hero-title');
      for(const key of Object.keys(obj)){
        if(key==='lock')a.lock=false;else if(key==='opacity')a.opacity=1;else delete a[key];
      }
      Select.assign([a]);
    },props);
  }
  assert.deepEqual(await ops(),[]);
  await setup({hasHeading:false});await open();
  assert.equal(await get('anteApprove').count(),1);assert.equal(await get('anteRecheck').count(),0);await close();
  await setup({hasProject:false,hasHeading:true});await open();await hide();
  assert.deepEqual(await ops(),[]);await close();
  await setup({hasProject:true,project:'echo-B',values:'After Light'});await open();await show();
  assert.match(await get('anteHeading').textContent(),/After Light/);
  assert.doesNotMatch(await get('anteHeading').textContent(),/Still, Moving/);
  assert.equal(await f.evaluate(()=>document.querySelector('#anteCheck').scrollWidth<=document.querySelector('#anteCheck').clientWidth+1),true);
  await get('anteHeading').getByText('Edit manually').click();
  await wait(()=>!Ante.active&&!!inlineLayer);
  assert.equal(await f.evaluate(()=>Select.members()[0].text),'Still Moving');
  await page.keyboard.press('Escape');await wait(()=>!inlineLayer);
  assert.equal(await digest(),original);
  assert.deepEqual(errors,[]);await page.close();
  console.log('PASS',width,'one-shot approval checks, quiet Assistant, expiry, invalidation and manual path');
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const w of before?[1080]:[1080,390,320])await run(browser,w)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
