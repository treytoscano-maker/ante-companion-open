const {test}=require('node:test'),assert=require('node:assert/strict'),engine=require('../app/designcheck.js');
const box={id:'a',x:22,y:7,w:51,h:20,kind:'text',fit:.77,tracking:1.8,approximate:true};
const page={width:80,height:60};
test('Creative mode authority is temporary, project, personal, then partner',()=>{
  assert.equal(engine.resolve(),'partner');
  assert.equal(engine.resolve('assistant','director','partner'),'partner');
  assert.equal(engine.resolve('director','assistant'),'assistant');
  assert.equal(engine.resolve('director','__proto__','owner'),'director');
  assert.equal(engine.resolve('constructor'),'partner');
});
test('Assistant sees facts, Partner adds findings, Director adds directions, original stays identical',()=>{
  const item=Object.freeze({...box,x:-2.32,kind:'button',pair:{fill:'#fff7e9',ink:'#ffffff'}});
  for(const mode of ['assistant','partner','director']){
    const result=engine.inspect([item],page,{},mode);
    assert.equal(result.measures[0].x,-2.32);
    assert.equal(result.issues.length,mode==='assistant'?0:4);
    assert.equal(result.directions.length,mode==='director'?2:0);
    if(mode!=='assistant')assert.deepEqual(result.issues.map(r=>r.key),['crop','contrast','fit','type']);
  }
});
test('Project tracking is opt-in and hidden, private, original and annotation layers stay out',()=>{
  const bad=['hidden','privateNote','direction'].map(k=>({...box,[k]:true})).concat({...box,role:'source'});
  assert.equal(engine.inspect(bad,page).measures.length,0);
  assert(!engine.inspect([box],page).issues.some(r=>r.key==='spacing'));
  assert(engine.inspect([box],page,{tracking:0}).issues.some(r=>r.key==='spacing'));
  assert(!engine.inspect([box],page,{tracking:1.8}).issues.some(r=>r.key==='spacing'));
});
test('Contrast is calculated only for a complete opaque color pair',()=>{
  assert.equal(engine.contrast('#FFFFFF','#000000'),21);
  assert.equal(engine.contrast('#FF0088','#ff0088'),1);
  for(const invalid of ['none',null,undefined,'white','#ff8800bb','#ccc','#pp0000']){
    assert.equal(engine.contrast(invalid,'#ffffff'),null);
  }
});
test('Exact wording distinguishes unknown and unavailable from mismatch',()=>{
  assert.equal(engine.exact('Still, Moving','Still, Moving','authored'),'passed');
  for(const v of ['Still Moving','still, Moving','Still, Moving.','Still, Moving ',''])assert.equal(engine.exact('Still, Moving',v,'authored'),'failed');
  for(const k of ['screenshot','ocr',null])assert.equal(engine.exact('Still, Moving','Still, Moving',k),'unknown');
  assert.equal(engine.exact('Still, Moving',null,'authored'),'unknown');
});
test('Companion agrees with the Intelligence director across the T17 contract',()=>{
  const check=require('../app/evidence.js'),{cases}=require('./t17-parity.json');
  assert.equal(cases.length,52);
  for(const row of cases)assert.deepEqual(check.compare(row),row.expected,row.name);
  const row=cases[0];
  for(const change of [{authorized:false},{project:'x\n'},{epoch:1.5},{digest:'invented'}]){
    const context={...row.frozen,...change};
    assert.equal(check.compare({...row,frozen:context,current:context,returned:context,measuredAt:context}),null);
  }
});
test('Two color directions use the current palette when possible and never lower the review threshold',()=>{
  const src={ink:'#ffffff',fill:'#fcfaf1'};
  const pair=engine.colorDirections(src,['#12273a','#fdf6de']);
  assert.equal(pair.length,2);
  assert.equal(pair[0].previewInk,'#12273a');
  assert.equal(pair[1].previewFill,'#12273a');
  for(const ink of ['#181a23','#ffffff','#f3aa22','#d77700','#fffbf1'])for(const fill of ['#f5f5f7','#ff0f0f','#000000','#888888']){
    const plans=engine.colorDirections({ink,fill},['url(file:///invalid)','#12273a','#fdf6de']);
    assert(plans.every(p=>engine.contrast(p.previewInk,p.previewFill)>=4.5));
    assert(plans.every(p=>p.previewInk!==ink||p.previewFill!==fill));
  }
});

test('Overlap warns about hidden edges and stays ahead of styling',()=>{
  const item={...box,kind:'image',photo:true,overlap:'back'};
  const warnings=engine.inspect([item],page,{}).issues;
  assert.equal(warnings[0].key,'repair');
  assert.match(warnings[0].description,/hides part/);
  assert.equal(engine.inspect([item],page,{},'assistant').issues.length,0);
  assert.equal(engine.inspect([{...item,overlap:'front'}],page,{}).issues[0].key,'repair');
});
test('The spacing check reads one row or column, regardless of selection order',()=>{
  const item=(id,x,y)=>({id,x,y,w:24,h:10,r:0,opacity:1});
  const row=[item('c',74,15),item('a',0,10),item('b',34,13)];
  const raw=JSON.stringify(row);
  assert.deepEqual(engine.spacing(row),{axis:'row',gaps:[10,16],label:'Row · Frame gaps 10, 16 px',equal:false,suggested:13});
  assert.equal(JSON.stringify(row),raw);
  assert.deepEqual(engine.spacing([item('x',8,0),item('y',1,10.015625)]).gaps,[1/64]);
  assert.equal(engine.spacing([item('x',0,0),item('y',2,10)]).axis,'column');
  assert.equal(engine.spacing([item('x',0,0),item('y',90,0)]).suggested,null);
  assert.equal(engine.spacing(row.slice(0,1)),undefined);
  for(const invalid of [{direction:true},{role:'source'},{hidden:true},{opacity:0},{privateNote:true},
      {x:41.1},{x:Infinity},{h:0},{w:-8},{id:'b'},{id:'_'},{id:'🎊'},{x:true},
      {r:.01},{lock:true},{lift:{parentId:'a'}},{parent:'a'},{x:44},{y:25}]){
    assert.equal(engine.spacing([{...row[0],...invalid},...row.slice(1)]),undefined,JSON.stringify(invalid));
  }
  assert.equal(engine.spacing(Array.from({length:65},(_,i)=>item('i'+i,i*34,0))),undefined);
});
test('Scene review ranks measured floor contact over approximate surface advice without changing copy',()=>{
  const item={...box,kind:'image',fit:1,photo:true,scene:{mode:'studio',shadow:true,rise:13.9}};
  const snap=JSON.stringify(item);
  const partner=engine.inspect([item],page,{},'partner');
  assert.equal(partner.issues[0].key,'repair');assert.equal(partner.issues[0].scene,true);
  assert.match(partner.issues[0].description,/14 px above/);
  assert.equal(engine.inspect([item],page,{},'assistant').issues.length,0);
  for(const [scene,title] of [[{mode:'studio'},/floor seam/],[{mode:'source'},/source alignment/],
    [{mode:'photo'},/estimated fill/],[{mode:'photo',outline:true},/outline/]]){
    const result=engine.inspect([{...item,scene}],page,{},'director');
    assert.equal(result.issues.filter(q=>q.key==='edge').length,1);
    assert.match(result.issues.find(q=>q.key==='edge').title,title);
  }
  assert.equal(JSON.stringify(item),snap);
});
test('the source baseline, never the ink boundary, controls a same-run offer',()=>{
  const anchor={kind:'text',run:'line',axis:'horizontal',source:'capture',id:'left',approved:true,
    metrics:'layout',script:'latin',role:'word',opacity:1,x:6,y:56,w:63,h:26,size:17,baseline:74};
  const word={...anchor,id:'right',x:72,w:44,y:58,baseline:76};
  for(const scale of [1,2]){
    const peer={...anchor,scale},ask=(o={},p={})=>engine.baseline({...word,scale,...o},{...peer,...p});
    for(const value of [-3,-2,-1,0,1,2,3]){
      const result=ask({y:56+value,baseline:74+value});
      if(!value)assert.equal(result,undefined);
      else assert.deepEqual(result,{peer:'left',gap:3,observed:74+value,y:74,offset:value});
    }
    const optical={baseline:74};
    const cases=[
      [{run:'next'}],[{role:'superscript'}],[{role:'subscript'}],[{axis:'curve'}],[{r:1}],
      [{metrics:'ocr'}],[{},{approved:false}],[{...optical,inkBottom:75}],[{...optical,descender:5}],
      [{offsetLocked:true}],[{...optical,tracking:2}],[{},{hidden:true}],[{id:'left'}],
      [{script:'mixed'}],[{kind:'path'}],[{source:'other'}],[{axis:'vertical'}],[{wrap:true}],
      [{role:'badge'}],[{},{approved:false,source:'revoked'}]
    ];
    for(const [i,pair] of cases.entries())assert.equal(ask(...pair),undefined,'exception '+(i+1)+' @'+scale);
    for(const v of [.5,-.5,3.015625,-3.015625,NaN,Infinity])assert.equal(ask({baseline:74+v}),undefined);
    assert.equal(ask({baseline:74.515625}).offset,.515625);
    for(const p of [{size:12},{opacity:0},{x:49},{direction:true},{lock:true},{w:NaN},{run:null},{x:212}]){
      assert.equal(ask(p),undefined);
    }
  }
});
