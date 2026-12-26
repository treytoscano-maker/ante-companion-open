const {test}=require('node:test');
const assert=require('node:assert/strict');
const e=require('../app/engine.js');
function equal(a,b){assert.ok(Math.abs(a-b)<1e-6,a+' differs from '+b)}
function same(p,q){equal(p.x,q.x);equal(p.y,q.y)}
test('document IDs survive loading, unique board and layer identities',()=>{
  let d=e.demo();assert.deepStrictEqual(e.validate(e.clone(d)),d);
  d.boards[1].items[0].id=d.boards[0].items[0].id;
  assert.throws(()=>e.validate(d));
});
test('a custom pivot moves independently from rotated artwork',()=>{
  const obj=e.object('rect','Block',44,77,116,32,{r:48});
  const t=e.movePivot(obj,.11,.92);
  for(const x of [0,.3,1])for(const y of [0,.5,1])same(e.point(obj,x,y),e.point(t,x,y));
});
test('rotated resize fixes opposite point, option resize fixes pivot',()=>{
  let o=e.object('image','Poster',-5,40,100,200,{r:29,px:.2,py:.7});
  for(let shift of [true,false])for(let alt of [true,false]){
    let next=e.resize(o,1,1,80,72,shift,alt);
    let fn=a=>alt?e.pivot(a):e.point(a,0,0);
    same(fn(o),fn(next));if(shift)equal(next.w/next.h,.5);
  }
});
test('snaps only within tolerance on each axis',()=>{
  let hit=e.snap({x:12,y:20,w:25,h:10},[{x:40,y:40,w:14,h:5}],4);
  assert.deepEqual(hit.delta,{x:3,y:0});assert.equal(hit.guides.length,1);
});
test('a narrow frame projects real layer coordinates in both directions',()=>{
  let b=e.demo().boards[0];
  for(let w of [320,375,390,430,742,743,768,900,1160,1260]){
    for(let o of b.items){
      let f=e.project(b,o,false,w),q=e.project(b,f,true,w);
      if(o.name==='Headline')assert.ok(f.x+f.w<=w);
      for(const k of ['x','y','w','h','tracking','size'])equal(o[k],q[k]);
    }
  }
});
test('link reuses original city and date, stacks at breakpoint, detaches cleanly',()=>{
  const d=e.demo(),b=d.boards[0],start=e.clone(d);e.together(b);
  for(let w of [320,390,742,743,768,1160]){
    const role=key=>e.project(b,b.items.find(o=>o.role===key),false,w);
    let c=role('place'),v=role('date'),a=role('button');
    assert.ok(c.x+v.w<=w&&c.y<v.y&&v.y+v.h<e.size(b,w).height);
    if(w<=742){equal(c.x,a.x);assert.ok(c.y>a.y+a.h)}
    else assert.ok(c.x>a.x+a.w);
  }
  e.together(b,false);assert.deepEqual(start,d);
});
test('freeform positions do not depend on preview width',()=>{
  let b=e.demo().boards[1];for(let o of b.items)assert.deepEqual(e.project(b,o,false,390),o);
});
test('history supports redo and clears forked changes',()=>{
  const h=e.history();h.push('a');h.push('b');assert.equal(h.back('c'),'b');
  assert.equal(h.forward('b'),'c');assert.equal(h.back('c'),'b');
  h.push('b');assert.equal(h.forward('d'),'d');assert.deepEqual(h.state(),[2,0]);
});
test('declines unsupported, missing or linked input',()=>{
  for(const mutate of [d=>d.version=99,d=>d.boards[0].items[0].src='https://example.org/x',d=>d.boards[0].base=0,d=>d.boards[0].items[0].x=Infinity,d=>d.boards[0].items[1].kind='bad']){
    let d=e.demo();mutate(d);assert.throws(()=>e.validate(d))
  }
});
test('a direction follows edited artwork and reflows into its phone column',()=>{
  const b=e.demo().boards[0],art=b.items[0];
  const arrow=e.object('arrow','Mark',art.x,art.y,100,100,{direction:true,target:art.id,points:[[0,0],[1,1]]});
  b.items.push(arrow);
  const prev=e.clone(b);
  art.x+=50;art.y-=28;
  e.follow(b,prev);
  same(art,arrow);
  same(e.project(b,art,false,390),e.project(b,arrow,false,390));
});
test('a changed pivot does not move a linked direction',()=>{
  const b=e.demo().boards[0],art=b.items[0];art.r=17;
  const o=e.object('note','Anchor',300,42,10,10,{direction:true,target:art.id});
  b.items.push(o);const before=e.clone(b);
  Object.assign(art,e.movePivot(art,.15,.35));e.follow(b,before);
  same(o,before.items.at(-1));
});
test('the label accompanies a moved ticket button',()=>{
  const b=e.demo().boards[0],before=e.clone(b);b.items[6].x+=15;e.follow(b,before);
  equal(b.items[7].x,before.items[7].x+15)
});
test('spaced compact symbols remain individually selectable without breaking tight or hollow glyphs',()=>{
  const {findRegions}=require('../app/regions.js');
  function scene(gap,counter=0){
    const w=240,h=120,px=new Uint8ClampedArray(w*h*4).fill(255);
    for(const left of [43,67+gap])for(let y=0;y<24;y++)for(let x=0;x<24;x++){
      const r=Math.hypot(x-11.5,y-11.5);
      if(r>14||r<counter)continue;
      const k=((y+41)*w+left+x)*4;px.fill(20,k,k+3);
    }
    return findRegions(px,w,h).map(a=>a.kind);
  }
  assert.deepEqual(scene(17),['shape','shape']);
  assert.deepEqual(scene(3),['text']);
  assert.deepEqual(scene(17,4),['text']);
  assert.deepEqual(scene(17,8),['shape','shape']); // Existing outline recognition.
});

test('move releases a near guide without losing new or fine alignments',()=>{
  for(const zoom of [.75,1,2]){
    const origin={x:40,y:50,w:120,h:90},guide={x:300,y:50+1/zoom,w:100,h:230};
    const move=(dy,stops=[guide])=>e.snap({...origin,x:40+7/zoom,y:50+dy/zoom},stops,5/zoom,origin);
    for(const n of [0,5,-3])equal(move(n).delta.y,0);
    equal(move(.5).delta.y,.5/zoom);
    equal(move(3,[{...guide,y:50+2/zoom}]).delta.y,0);
    equal(move(5,[guide,{...guide,y:50+7/zoom}]).delta.y,2/zoom);
  }
});

test('moved groups reject partial, unrelated, empty or non-text child masks',()=>{
  const g={kind:'group',method:'suggested',source:'base',x:10,y:10,w:40,h:20};
  const k={kind:'text',method:'suggested',source:'base',x:14,y:17,w:4,h:2,photoMask:'/w=='};
  assert.ok(e.onSubject(g,k,1));
  for(const other of [{x:8},{x:48},{y:29},{source:'elsewhere'},{photoMask:'AA=='},{kind:'image'}])
    assert.ok(!e.onSubject(g,{...k,...other},1));
  for(const other of [{method:'manual'},{parentId:'prior'},{surface:{}},{cover:true}])
    assert.ok(!e.onSubject({...g,...other},k,1));
});
test('only an explicit measured button can hold a complete saved label mask',()=>{
  const p={kind:'button',carriesText:true,method:'suggested',source:'image',x:2,y:5,w:70,h:28,repair:false};
  const k={kind:'text',method:'suggested',source:'image',x:20,y:17,w:4,h:2,photoMask:'/w==',repair:false};
  assert.ok(e.onSubject(p,k,1));
  for(const x of [{carriesText:undefined},{method:'manual'},{parentId:'other'},{surface:{}},
    {track:{}},{cover:true},{repair:true},{matte:'panel'},{photoMask:'x'},{clipped:true}]){
    assert.ok(!e.onSubject({...p,...x},k,1));
  }
  for(const x of [{method:'manual'},{source:'wrong'},{photoMask:'AA=='},{overlay:true},{cover:true},
    {kind:'image'},{repair:true},{x:0},{y:30,w:2,h:4}])assert.ok(!e.onSubject(p,{...k,...x},1));
});

test('A crowded marquee index preserves the exact intersection predicate as regions arrive',()=>{
  const index=e.regionIndex(),seen=[];
  let seed=343;
  const random=n=>(seed=Math.imul(seed,1664525)+1013904223>>>0)%n;
  const make=()=>({x:random(4000)/4-125,y:random(2400)/4-120,
    w:random(700)/4+.125,h:random(32)?random(300)/4+.125:1100});
  const match=(a,b)=>a.x<b.x+b.w&&a.y<b.y+b.h&&a.x+a.w>b.x&&a.y+a.h>b.y;
  for(let k=0;k<1200;k++){
    const o={...make(),i:k};seen.push(o);index.add(o);
    const q=make();
    const group=k%11;
    const accepts=t=>t.i%11===group&&match(q,t);
    assert.equal(index.some(q,accepts),seen.some(accepts));
    if(k%23)continue;
    const selected=[];
    index.some(q,t=>{if(match(q,t))selected.push(t.i);return false});
    assert.deepEqual(selected.sort((a,b)=>a-b),seen.filter(t=>match(q,t)).map(t=>t.i));
  }
  const a={x:-10,y:-32,w:10,h:32};
  index.add(a);
  for(const q of [{x:0,y:0,w:2,h:2},{x:-.1,y:-.1,w:.1,h:.1},{x:-1000,y:-1000,w:2000,h:2000}])
    assert.equal(index.some(q,t=>t===a&&match(q,t)),match(a,q));
});

test('Transparent buttons reopen with their stencil and preserve an explicitly supplied plate',()=>{
  for(const s of [1,2]){
    const b=e.board('Demo',460,288),src='data:image/png;base64,AAAA';
    b.capture={ref:'demo',source:'manual',digest:null,width:460,height:288,pixelWidth:460*s,pixelHeight:288*s,scale:s};
    const base=e.object('image','Capture',0,0,460,288,{role:'source',lock:true,src});
    const check=lift=>{
      b.items=[base,e.object('image','Control',80,100,180,44,{stretch:true,src,lift})];
      e.validate({id:'test',name:'Test',version:1,revision:2,boards:[b]});
    };
    const stencil=Buffer.alloc(Math.ceil(180*44*s*s/8),255).toString('base64');
    const lift={kind:'button',method:'suggested',source:base.id,x:40,y:60,w:180,h:44,
      estimated:true,repair:false,fill:'#fafaff',scene:{mode:'photo',stencil,fillOpacity:0}};
    const packed=e.portableLift(lift);
    check(lift);check(packed);
    assert(!packed.scene&&!packed.estimated);
    assert.deepEqual(e.restoreLift(JSON.parse(JSON.stringify(packed))),lift);
    const source={...lift,scene:{...lift.scene,mode:'source',plate:[40*s,60*s,1,1,'AAAA']}};
    const saved=e.portableLift(source);
    check(saved);assert.deepEqual(e.restoreLift(saved),source);
    assert.deepEqual(saved.scene.plate,source.scene.plate);assert(!('fillOpacity' in saved.scene));
    for(const n of [1,45,100]){
      const positive={...lift,scene:{...lift.scene,fillOpacity:n}};
      check(positive);assert.equal(e.portableLift(positive),positive);
      for(const v of [lift,source]){
        const adjusted={...v,scene:{...v.scene,fillOpacity:n,outline:true}};
        const copy=JSON.parse(JSON.stringify(e.portableLift(adjusted)));
        assert(!copy.scene?.fillOpacity);check(copy);
        assert.deepEqual(e.restoreLift(copy),adjusted);
        copy.frameFill.fillOpacity=101;assert.throws(()=>check(copy));
      }
    }
    for(const v of [null,false,{},[],{...lift.scene,fillOpacity:1},{...lift.scene,mode:'texture'},
        {...lift.scene,stencil:stencil.slice(4)},{...lift.scene,shadow:true}])
      assert.throws(()=>check({...packed,frameFill:v}));
    assert.throws(()=>check({...packed,estimated:true}));
    assert.throws(()=>check({...packed,scene:source.scene}));
    assert.throws(()=>check({...saved,scene:source.scene}));
    const narrow=Buffer.alloc(Math.ceil(45*44*s*s/8)).toString('base64');
    assert.throws(()=>check({...lift,w:45,scene:{...lift.scene,stencil:narrow}}));
  }
});
test('a single compact move is legible and preserves its landing pixel at both scales',()=>{
  const changes=require('../app/changes.js');
  function brief(values){
    const b=e.board('Studio',1024,620),src='data:image/png;base64,AAAA';
    b.capture={ref:'test',source:'manual',width:1024,height:620,pixelWidth:2048,pixelHeight:1240,scale:2};
    const base=e.object('image','Source',0,0,1024,620,{role:'source',lock:true,src});
    b.items=[base,...values.map((d,i)=>{
      const x=48+i*64,y=234,w=40,h=22;
      return e.object('image','Word',x,y+d,w,h,{stretch:true,src,
        lift:{source:base.id,kind:'text',method:'suggested',x,y,w,h,photoMask:'ff',estimated:true,repair:false,fill:'#808080'}});
    })];
    return changes.describe(b,null,1024,{compact:true});
  }
  assert.match(brief([52.101287370996886]),/52\.1 px down to \(48, 286\.1\)/);
  for(const sign of [-1,1])for(const boundary of [.25,.5,.75])for(const delta of [-.001,.001]){
    const v=sign*(8+boundary+delta),text=brief([v]),m=text.match(/([\d.]+) px (up|down)/);
    assert.ok(m,text);
    const actual=Number(m[1])*(m[2]==='up'?-1:1);
    for(const s of [1,2])assert.equal(Math.round(actual*s),Math.round(v*s),text);
  }
  const split=brief([8.249,8.249,8.249,8.249,8.251]);
  assert.match(split,/4 selected words together 8\.249 px down/);
  assert.doesNotMatch(split,/5 selected words/);
});
test('render snapshot keeps source geometry at both densities and isolates private or reordered layers',()=>{
  const Changes=require('../app/changes.js');
  const board=e.board('Sample',629,574);
  const left=e.object('rect','L',6,56,63,26,{id:'left'});
  const right=e.object('text','R',72,58,44,26,{id:'right',text:'good',lift:{kind:'text',x:72,y:56,w:44,h:26}});
  const note=id=>e.object('text','note',1,2,18,14,{id,direction:true,text:id});
  const hidden={...note('private'),privateNote:true},excluded=note('excluded');
  const source=e.object('image','source',0,0,629,574,{role:'source',src:'data:image/png;base64,AAAA'});
  board.items=[source,left,right,note('a,b'),note('a'),note('b'),hidden,excluded];
  function capture(scale){
    board.capture={scale,pixelWidth:629*scale,pixelHeight:574*scale,ref:'fixture-ref'};
    return Changes.snapshot(board,['a,b'],629,'fixture-r18');
  }
  const first=capture(1),second=capture(2);
  assert.deepEqual(first.record,second.record);
  assert.deepEqual(first.record.sourceSize,[629,574]);
  assert.deepEqual(first.record.targets.map(t=>t.id),['left','right']);
  assert.deepEqual(first.record.targets[1],{id:'right',frame:[72,58,44,26,0],type:'preserve',estimated:true});
  assert.equal(JSON.stringify(first.record).includes('base64'),false);
  assert.deepEqual(first.ids,['a,b']);
  assert.equal(first.board.items.length,4);
  assert(Object.isFrozen(second.board.items[2].lift));
  assert(!Object.isFrozen(right.lift));
  assert(second.matches(board,['a,b']));
  assert(!second.matches(board,['a','b']));
  assert(!second.matches({...board,items:[source,right,left,board.items[3]]},['a,b']));
  right.lift.x+=.00001;
  assert.equal(second.board.items[2].lift.x,72);
  assert(!second.matches(board,['a,b']));
  right.lift.x=72;
  board.items.splice(1,1,e.object('rect','L',6,56,63,26,{id:'center'}));
  assert(!second.matches(board,['a,b']));
});
