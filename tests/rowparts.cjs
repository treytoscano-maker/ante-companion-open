'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const rows=require('../app/rowparts.js'),matte=require('../app/cutout.js'),kd=require('../app/engine.js');
function image(w,h,fill=[16,18,22]){
  const data=new Uint8ClampedArray(4*w*h);
  function dot(x,y,ink=[246,246,246]){
    data.set([...ink,255],4*(x+y*w));
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)dot(x,y,typeof fill==='function'?fill(x,y):fill);
  return {x:0,y:0,w,h,data,dot};
}
function labelRow({single=false,letter=false,joined=false}={}){
  const guesses=new WeakMap(),words=[];
  function part(x,w,text){
    const a={x,y:10,w,h:16,kind:'text',photo:'word'};
    guesses.set(a,text);words.push(a);
  }
  for(const x of single?[8]:[8,110]){
    if(joined)part(x,72,'OffersV');
    else{part(x,54,'Offers');part(x+55,17,'V')}
  }
  const controls=rows.navigation(words,guesses,a=>{
    const q=image(a.w,a.h);
    for(let k=0;k<14;k++){
      const y=4+Math.min(k,13-k);
      const v=letter?a.w-11+Math.floor(k/2):a.w-16+k;
      q.dot(v,y);q.dot(v,y+1);
    }
    return {...a,data:q.data};
  });
  return {words,controls,labels:words.map(a=>guesses.get(a))};
}
test('A repeated chevron belongs to its control and is excluded from a word rewrite',()=>{
  for(const joined of [false,true]){
    const {words,controls,labels}=labelRow({joined});
    assert.deepEqual(labels,['Offers','Offers']);
    assert.equal(controls.length,2);
    controls.forEach((a,i)=>{
      assert.equal(a.rowLabel,words[i]);
      assert(words[i].rightLimit<a.x+a.w-10);
    });
  }
});
test('Preserve solitary V, real upright letters and uneven or unsupported hints',()=>{
  assert.deepEqual(labelRow({single:true,joined:true}).labels,['OffersV']);
  assert.deepEqual(labelRow({letter:true}).labels,['Offers','V','Offers','V']);
  const a={x:8,y:10,w:36,h:16},b={...a,y:50},g=new Map([[a,'HSV'],[b,'HDTV']]);
  assert.deepEqual(rows.navigation([a,b],g,()=>undefined),[]);
  assert.equal(g.get(a),'HSV');assert.equal(g.get(b),'HDTV');
});
test('A box resolves three aligned icons with room for antialiasing. Blank, short and clipped rows stay empty',()=>{
  const q=image(134,42);
  assert.deepEqual(rows.symbols(q),[]);
  for(let k=0;k<3;k++){
    for(let x=-9;x<=9;x++)for(let y=-9;y<=9;y++){
      const r=Math.hypot(x,y);
      if(r>=7.4&&r<=9)q.dot(23+43*k+x,21+y);
    }
    if(k<2)assert.deepEqual(rows.symbols(q),[]);
  }
  const parts=rows.symbols(q);
  assert.equal(parts.length,3);assert(parts.every(a=>a.unit==='symbol'&&a.w>=19&&a.h>=19));
  q.data[3]=0;assert.deepEqual(rows.symbols(q),[]);
});
test('Use ink extent only on quiet ground with a full visible border',()=>{
  const a=image(44,19);
  for(let x=5;x<36;x+=4)for(let y=2;y<=15;y++)a.dot(x,y);
  assert.deepEqual(rows.visibleWord(a),{x:5,y:2,w:29,h:14});
  a.dot(9,0);assert.equal(rows.visibleWord(a),undefined);
});
function field(s,mode,light=false){
  const w=88*s,h=32*s,p=2*s,base=(x,y)=>{
    const v=Math.round(22+9*x/w+5*y/h);
    return light?[255-v,252-v,250-v]:[v,v+3,v+5];
  };
  const q=image(w+2*p,h+2*p,base),initial=q.data.slice(),ink=light?[0,0,0]:[255,255,255];
  const stroke=(x,y,alpha=1)=>{
    const a=base(x+p,y+p);
    q.dot(x+p,y+p,a.map((c,i)=>Math.round(ink[i]*alpha+c*(1-alpha))));
  };
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(mode==='panel'&&Math.min(x,w-x-1,y,h-y-1)<s)stroke(x,y);
    if(x>=10*s&&x<76*s&&Math.floor(x/s)%9<3&&y>=8*s&&y<24*s)
      stroke(x,y,x%(9*s)<s?.5:1);
  }
  return {q,initial,w,h,p};
}
test('Small glyphs and outlined controls keep their openings, neighbors and edge coverage at both scales',()=>{
  for(const mode of ['letters','mark','panel'])for(const s of [1,2])for(const light of [true,false]){
    const {q,initial,w,h,p}=field(s,mode,light);
    const result=matte.separate(q.data,w,h,s,mode);
    assert(result,mode+' '+s+' '+light);
    let semi=0,holes=0;
    for(let i=0;i<w*h;i++){
      const j=i*4,k=((Math.floor(i/w)+p)*q.w+i%w+p)*4,t=result.fg[j+3]/255;
      if(t>.4&&t<.6)semi++;
      if(t===0)holes++;
      for(let c=0;c<3;c++){
        const v=result.fg[j+c]*t+result.patch[j+c]*(1-t);
        assert(Math.abs(v-q.data[k+c])<=1);
        assert(Math.abs(result.patch[j+c]-initial[k+c])<=2);
        if(initial[k+c]===q.data[k+c])assert.equal(result.patch[j+c],initial[k+c]);
      }
    }
    assert(semi>=40);assert(holes>w*h/2);
  }
});
test('A crossing stripe, transparency, an incomplete rim and featureless pixels cannot authorize a repair',()=>{
  const {q,w,h}=field(1,'panel');
  for(let y=0;y<q.h;y++)q.dot(25,y);
  assert.equal(matte.separate(q.data,w,h,1,'panel'),undefined);
  const t=field(1,'mark');
  assert.equal(matte.separate(t.q.data,w,h,1,'panel'),undefined);
  t.q.data[3]=0;
  assert.equal(matte.separate(t.q.data,w,h,1,'mark'),undefined);
  assert.equal(matte.separate(image(q.w,q.h).data,w,h,1,'mark'),undefined);
  assert.equal(matte.separate(q.data,w,h,3,'mark'),undefined);
});

test('A reloaded matte is bound to the correct capture, kind, scale and interior bounds',()=>{
  const doc=kd.demo(),board=kd.board('Sample',360,200),src='data:image/png;base64,iVBORw0KGgo=';
  const source=kd.object('image','Source',0,0,360,200,{role:'source',lock:true,src});
  board.capture={source:'manual',scale:2,width:360,height:200,pixelWidth:720,pixelHeight:400,ref:'test',digest:null};
  const lift={method:'suggested',kind:'group',x:12,y:26,w:40,h:40,source:source.id,
    fill:'#222222',repair:false,estimated:true,matte:'disk'};
  const o=kd.object('image','Controls',26,54,40,40,{src,lift});
  board.items=[source,o];doc.boards=[board];
  assert.doesNotThrow(()=>kd.validate(kd.clone(doc)));
  for(const change of [{x:1},{x:3.5},{w:42},{matte:'panel'},{matte:'bogus'},{source:'new'},
     {photoMask:'AA=='},{estimated:false},{repair:true},{method:'manual'}]){
    o.lift={...lift,...change};
    assert.throws(()=>kd.validate(kd.clone(doc)));
  }
});

test('A solid control keeps white lettering when the surrounding page is white',()=>{
  const w=64,h=24,q=image(w,h,[14,14,14]);
  for(let i=0;i<w*h;i++){
    const x=i%w,y=Math.floor(i/w);
    if((x<4&&y<4)||x>=18&&x<=42&&y>=9&&y<=14){
      q.dot(x,y,[255,255,255]);q.data[i*4+3]=0;
    }
  }
  assert.equal(matte.enclosed(q.data,w,h),'filled');
  assert.equal(q.data[3],0);
  assert.equal(q.data[4*(12*w+25)+3],255);
  for(let x=1;x<w-1;x++)for(let y=1;y<h-1;y++)q.data[(w*y+x)*4+3]=0;
  assert.equal(matte.enclosed(q.data,w,h),'outline');
  assert.equal(q.data[4*(12*w+25)+3],0);
});
test('Cutting type keeps partial edge coverage and no other colors outside its support',()=>{
  for(const dark of [false,true]){
    const a=dark?18:240,b=dark?236:26;
    const source=image(24,12,[a,a,a]),ground=image(24,12,[a,a,a]);
    const mask=new Uint8Array(24*12);
    for(let k=1;k<=8;k++){
      for(let u=4;u<17;u++){source.dot(u,k,[b,b,b]);mask[k*24+u]=1}
      source.dot(3,k,Array(3).fill(Math.round(.3*b+.7*a)));
    }
    ground.data[3]=0;source.dot(0,0,[b,b,b]);
    const orig=source.data.slice();
    assert(matte.wordEdges(source.data,ground.data,mask));
    assert.equal(source.data[3],0);
    const i=4*(24+3),alpha=source.data[i+3]/255;
    assert(Math.abs(alpha-.3)<.01);
    assert(Math.abs(orig[i]-source.data[i]*alpha-a*(1-alpha))<=1);
  }
});
test('Preserve a thin colored stripe under an edge of a neutral stroke',()=>{
  const w=18,h=10,paper=image(w,h,[25,8,15]),source=image(w,h,[25,8,15]);
  const mask=new Uint8Array(w*h);
  for(let y=2;y<8;y++)for(let x=6;x<9;x++){
    mask[y*w+x]=1;source.dot(x,y,[255,255,255]);
  }
  const stripe=[72,8,15];
  source.dot(5,4,stripe);
  source.dot(5,5,stripe.map(c=>Math.round(c*.7+255*.3)));
  const original=source.data.slice();
  assert(matte.wordEdges(source.data,paper.data,mask));
  const untouched=(w*4+5)*4,partial=(w*5+5)*4;
  assert.equal(source.data[untouched+3],0);
  assert.equal(paper.data[untouched+3],0);
  const alpha=source.data[partial+3]/255;
  assert(Math.abs(alpha-.3)<.01);
  for(let k=0;k<3;k++){
    assert(Math.abs(paper.data[partial+k]-stripe[k])<=2);
    assert(Math.abs(source.data[partial+k]*alpha+paper.data[partial+k]*(1-alpha)-original[partial+k])<=1);
  }
});
test('Keep both colors of a badge on a tinted surround without lifting the surround',()=>{
  const w=80,h=40,q=image(w+4,h+4,[222,94,56]);
  for(let y=9;y<30;y++)for(let x=8;x<51;x++){
    if(x<24||x>=35)q.dot(x,y,x<24?[68,32,14]:[255,255,255]);
    if(x===8)q.dot(x,y,[145,63,35]);
  }
  const cut=matte.separate(q.data,w,h,1,'mark');
  assert(cut);
  const index=x=>4*(12*w+x-2);
  assert.equal(cut.fg[index(32)+3],0);
  assert(Math.abs(cut.fg[index(8)+3]-128)<=1);
  assert.equal(cut.fg[index(15)],68);
  assert.equal(cut.fg[index(45)],255);
  assert.deepEqual(Array.from(cut.patch.slice(index(14),index(14)+4)),[222,94,56,255]);
  q.dot(3,2);assert.equal(matte.separate(q.data,w,h,1,'mark'),undefined);
});
test('Pair an icon with a real three-bar menu, never two unstructured marks',()=>{
  const q=image(90,40);
  for(let y=12;y<28;y++)for(let x=10;x<26;x++)
    if(Math.abs(Math.hypot(x-17,y-19)-6)<1.3)q.dot(x,y);
  for(const y of [12,19]){
    for(let i=0;i<18;i++){q.dot(50+i,y);q.dot(50+i,y+1)}
  }
  assert.deepEqual(rows.controls(q),[]);
  for(let i=0;i<18;i++){q.dot(50+i,26);q.dot(50+i,27)}
  assert.deepEqual(rows.controls(q).map(k=>k.name),['Icon','Menu']);
  q.data[4*(11+4*q.w)+3]=0;
  assert.deepEqual(rows.controls(q),[]);
});
test('Page indicators require a mix of solid and hollow dots plus a navigation glyph',()=>{
  const q=image(150,44);
  for(const x of [20,46,72])for(let u=-4;u<=4;u++)for(let v=-4;v<=4;v++)
    if(Math.hypot(u,v)<=4.35&&(x!==46||Math.hypot(u,v)>3))q.dot(x+u,22+v);
  assert.deepEqual(rows.controls(q),[]);
  for(const x of [94,100])for(let y=16;y<28;y++){q.dot(x,y);q.dot(x+1,y)}
  assert.deepEqual(rows.controls(q).map(k=>k.name),['Page indicator','Page indicator','Page indicator','Pause']);
  for(let u=-4;u<=4;u++)for(let v=-4;v<=4;v++)if(Math.hypot(u,v)<4)q.dot(46+u,22+v);
  assert.deepEqual(rows.controls(q),[]);
});
test('Tight phrases stay independent of neighbors, text fragments and reading lines',()=>{
  const words=[];
  for(const [x,left,right] of [[20,'About','us'],[114,'My','account']]){
    const line={x,y:26,w:68,h:14};
    words.push({...line,w:32,line,photo:'word',text:left},{...line,x:x+36,w:32,line,photo:'word',text:right});
  }
  const group=(a,crop=()=>undefined)=>rows.phrases(a,k=>k.text,crop).map(k=>k.caption);
  assert.deepEqual(group(words),['About us','My account']);
  assert.deepEqual(group(words.slice(0,2)),[]);
  assert.deepEqual(group([words[1],words[2]]),[]);
  assert.deepEqual(group(words.map(o=>({...o,text:o.text.toLowerCase()}))),[]);
  assert.deepEqual(group(words,a=>{
    const q=image(a.w,a.h);
    for(let y=4;y<q.h-4;y++)for(let x=3;x<q.w-3;x++)if(x<29||x>45)q.dot(x,y);
    return {...q,...a};
  }),[]);
  words[2].text='Bag';words[3].text='(2)';
  assert.deepEqual(group(words.slice(2)),['Bag (2)']);
});
test('Only combine a complete measured phrase with an aligned control or two neighbors',()=>{
  const line={x:18,y:15,w:66,h:14,text:'Log in'};
  const ink={x:19,y:16,w:64,h:12,text:'Log in',kind:'text'};
  const parts=[{...line,photo:'word',line,w:39,text:'Log'},{...line,photo:'word',line,x:61,w:23,text:'in'}];
  const button={x:111,y:5,w:64,h:34,kind:'button'};
  const select=(a,pool=a)=>rows.rowLabels(a,o=>o.text,pool);
  assert.deepEqual(select([ink,...parts]),[]);
  assert.deepEqual(select([ink,button,...parts]),[ink]);
  assert.deepEqual(select([ink,button,parts[1]]),[]);
  assert.deepEqual(select([ink,button,parts[1]],parts),[ink]);
  assert.deepEqual(select([{...ink,text:'Log on'},button,...parts]),[]);
  assert.deepEqual(select([ink,{...button,y:44},...parts]),[]);
  assert.deepEqual(select([ink,button,{...parts[0],w:28},parts[1]]),[]);
  assert.deepEqual(select([ink,...parts,{...parts[0],x:110,line:null},{...parts[1],x:196,line:null}]),[ink]);
});
test('A repeated Japanese character remains text even when a neighboring line has a chevron',()=>{
  const words=[],g=new Map();
  for(const x of [10,150]){
    const a={x,y:10,w:48,h:18},b={...a,x:x+49,w:16};
    g.set(a,'続いて');g.set(b,'く');words.push(a,b);
  }
  assert.deepEqual(rows.navigation(words,g,()=>assert.fail('must not trim Japanese words')),[]);
  assert.deepEqual(words.map(a=>g.get(a)),['続いて','く','続いて','く']);
});
test('Recognize repeated square buttons touching either side only with two complete faces',()=>{
  const {findRegions}=require('../app/regions.js');
  for(const right of [false,true])for(const mode of ['arrows','single','joined','clipped','empty','transparent','stray']){
    const q=image(188,136,(x,y)=>[16,50+Math.floor(y/20),78+Math.floor(x/16)]);
    const x=right?q.w-48:0;
    for(const t of [17,mode==='joined'?65:68]){
      if(mode==='single'&&t>17)break;
      for(let u=0;u<48;u++)for(let v=0;v<48;v++){
        if(mode==='clipped'&&u===16&&v===0)continue;
        q.dot(x+u,t+v,[39,39,39]);
        if(mode!=='empty'&&v>=17&&v<=29&&Math.abs(u-(t>17?27:20)-(t>17?-1:1)*Math.abs(v-23))<=1)
          q.dot(x+u,t+v);
      }
      if(mode==='transparent')q.data[4*(x+12+(t+15)*q.w)+3]=0;
      if(mode==='stray')q.dot(x+4,t+6);
    }
    const hits=findRegions(q.data,q.w,q.h).filter(a=>a.name==='Icon button');
    assert.deepEqual(hits.map(a=>[a.x,a.y,a.w,a.h]),mode==='arrows'?[[x,17,48,48],[x,68,48,48]]:[],mode);
  }
});
test('Opposite aligned ends can form one staggered header menu but never a loose pair',()=>{
  for(const flip of [false,true])for(const w of [31,48]){
    const a=image(100,50),n=Math.round(w*.65);
    function bar(start,y,len){
      for(let u=start;u<start+len;u++)a.dot(flip?99-u:u,y);
    }
    bar(23,12,n);bar(23,22,w);
    assert.deepEqual(rows.menuBars(a,true),[]);
    bar(23+w-n,32,n);
    assert.deepEqual(rows.menuBars(a,true),[{x:flip?77-w:23,y:12,w,h:21,bars:3}]);
    assert.deepEqual(rows.menuBars(a,false),[]);
    for(let y=11;y<34;y++)a.dot(flip?68:31,y);
    assert.deepEqual(rows.menuBars(a,true),[]);
  }
});
test('Menu recognition requires aligned bars, a clean opening and no connecting strokes',()=>{
  const q=image(66,34,(x,y)=>[15+x,26+y,42]);
  function bar(y,length){
    for(let i=0;i<length;i++){
      q.dot(10+i,y,[250,253,255]);q.dot(10+i,y+1,[234,237,248]);
    }
  }
  bar(7,22);assert.deepEqual(rows.menuBars(q),[]);
  bar(14,15);assert.deepEqual(rows.menuBars(q),[]);
  bar(21,10);
  assert.deepEqual(rows.menuBars(q),[{x:10,y:7,w:22,h:16,bars:3}]);
  for(let y=7;y<22;y++)q.dot(10,y);
  assert.deepEqual(rows.menuBars(q),[]);
  const pair=image(60,30,[248,246,240]);
  for(const v of [6,13])for(let u=7;u<26;u++)pair.dot(u,v,[24,30,30]);
  assert.deepEqual(rows.menuBars(pair),[{x:7,y:6,w:19,h:8,bars:2}]);
  pair.data[3]=0;assert.deepEqual(rows.menuBars(pair),[]);
});
test('Lowercase navigation needs corroboration from multiple independent, spaced peers',()=>{
  const line={x:100,y:12,w:59,h:16};
  const word=(text,x,w,parent)=>({text,x,y:12,w,h:16,line:parent,photo:'word'});
  const pair=[word('field',100,30,line),word('note',134,25,line)];
  const choices=[word('shop',40,27),word('help',201,30)];
  const resolve=a=>rows.phrases(a,b=>b.text,()=>undefined).map(c=>c.caption);
  assert.deepEqual(resolve(pair),[]);
  assert.deepEqual(resolve(pair.concat(choices[0])),[]);
  assert.deepEqual(resolve(pair.concat(choices)),['field note']);
  assert.deepEqual(resolve(pair.concat(choices.map(o=>({...o,y:33})))),[]);
});

test('A two-pixel focus edge moves with the control while a separate rule stays on the page',()=>{
  const {findFields}=require('../app/regions.js');
  function controls(rule){
    const layer=image(230,90,[255,255,255]);
    function box(n,color){
      for(let v=20-n;v<62+n;v++)for(let u=30-n;u<200+n;u++)layer.dot(u,v,color);
    }
    box(2,[151,173,231]);box(1,[47,91,207]);box(0,[173,173,173]);
    for(let v=34;v<48;v++)for(let u=78;u<148;u++)if(u%7<4)layer.dot(u,v,[32,32,32]);
    if(rule)for(let u=rule===1?30:21;u<(rule===1?200:213);u++)layer.dot(u,18,[241,86,39]);
    return findFields(layer.data,layer.w,layer.h).controls.map(({x,y,w,h})=>[x,y,w,h]);
  }
  assert.deepEqual(controls(false),[[28,18,174,46]]);
  assert.deepEqual(controls(1),[[28,19,174,45]]);
  assert.deepEqual(controls(2),[]);
});
test('Small line icons reject flat fills, colored badges and pictures',()=>{
  const d=image(22,22,[252,252,252]),test=()=>matte.lineIcon(d.data,[255,255,255]);
  assert.equal(test(),false);
  for(let v=2;v<20;v++)for(let u=2;u<20;u++)if(u===v||u+v===21)d.dot(u,v,[42,42,42]);
  assert.equal(test(),true);
  d.dot(8,7,[200,36,8]);assert.equal(test(),false);
  d.dot(8,7,[252,252,252]);assert.equal(matte.lineIcon(d.data,[170,170,170]),false);
  for(let v=2;v<20;v++)for(let u=2;u<20;u++)d.dot(u,v,[48,48,48]);
  assert.equal(test(),false);
});
test('A flat overlay hides the bottom of a repeated control, not its label',()=>{
  const t=image(300,132,[12,12,12]),patch=({x,y,w,h})=>{
    const d=image(w,h);
    for(let row=0;row<h;row++)d.data.set(t.data.subarray(((y+row)*t.w+x)*4,((y+row)*t.w+x+w)*4),row*w*4);
    return {x,y,w,h,data:d.data};
  };
  for(const x of [29,155])for(let i=x;i<x+116;i++)for(let j=32;j<77;j++)t.dot(i,j);
  for(let i=0;i<300;i++)for(let j=68;j<132;j++)t.dot(i,j,[243,243,243]);
  const labels=[66,192].map(x=>({x,y:48,w:42,h:12,kind:'text',photo:'word'}));
  const read=()=>rows.clippedControls(labels,()=> 'Continue',patch,t.w,t.h);
  assert.deepEqual(read().map(a=>[a.x,a.y,a.w,a.h,a.clipped]),[[29,32,116,36,true],[155,32,116,36,true]]);
  assert.equal(rows.clippedControls(labels.slice(1),()=> 'Continue',patch,t.w,t.h).length,0);
  t.dot(150,68,[0,0,0]);assert.equal(read().length,0);
  t.dot(150,68,[243,243,243]);t.dot(28,50,[232,232,232]);assert.equal(read().length,0);
});
function glassScene(extra={}){
  const photo=image(116,60,(x,y)=>[171+x%3,172+x%3,173+x%3]);
  if(!extra.noBars)for(const y of [25,31])for(let x=20;x<34;x++){
    photo.dot(x,y,[190,190,190]);photo.dot(x,y+1,[190,190,190]);
  }
  if(!extra.noRing)for(let j=0;j<60;j++)for(let i=0;i<116;i++){
    if(Math.abs(Math.hypot(i-74,j-28)-6)<.75)photo.dot(i,j,[235,235,235]);
  }
  if(!extra.noHandle)for(let i=4;i<=7;i++)photo.dot(74+i,28+i);
  return photo;
}
test('Faint double stroke and a measured loop with a handle form two independent icons',()=>{
  const scene=glassScene(),icons=rows.glassIcons(scene);
  assert.deepEqual(icons.map(o=>[o.etched,o.rowLabel.x,o.rowLabel.w]),[['bars',20,14],['lens',68,14]]);
  for(const key of ['noBars','noRing','noHandle'])assert.deepEqual(rows.glassIcons(glassScene({[key]:true})),[]);
  scene.data[3]=220;assert.deepEqual(rows.glassIcons(scene),[]);
});
test('Known blank plate and measured foreground recompose at both supported scales',()=>{
  const photo=glassScene(),icons=rows.glassIcons(photo);
  assert.equal(icons.length,2);
  for(const s of [1,2])for(const a of icons){
    const w=a.w*s,h=a.h*s,W=w+4*s,H=h+4*s;
    const q=image(W,H,(u,v)=>{
      const i=((Math.floor(v/s)+a.y-2)*photo.w+Math.floor(u/s)+a.x-2)*4;
      return [...photo.data.subarray(i,i+3)];
    });
    const layer=matte.separate(q.data,w,h,s,a.etched);
    assert(layer,a.etched);
    let ink=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=4*(v*w+u),p=4*((v+2*s)*W+u+2*s);
      if(layer.fg[i+3])ink++;
      for(let k=0;k<3;k++){
        const real=q.data[p+k],alpha=layer.fg[i+3]/255,restored=alpha*layer.fg[i+k]+(1-alpha)*layer.patch[i+k];
        assert(Math.abs(real-restored)<=1,'recomposition');
        assert(Math.abs(layer.patch[i+k]-(171+k+(Math.floor(u/s)+a.x)%3))<=4,'known paper');
      }
    }
    assert(ink>14*s*s);
    q.data[3]=0;assert.equal(matte.separate(q.data,w,h,s,a.etched),undefined);
    assert.equal(matte.separate(image(W,H).data,w,h,s,a.etched),undefined);
  }
});
test('Local header requires the quiet field, centered emblem and flanking menu',()=>{
  const t=image(358,280,[0,0,0]),sample=({x,y,w,h})=>{
    const data=new Uint8ClampedArray(w*h*4);
    for(let i=0;i<h;i++)data.set(t.data.subarray(4*((y+i)*t.w+x),4*((y+i)*t.w+x+w)),4*w*i);
    return {x,y,w,h,data};
  };
  const a={x:133,y:69,w:92,h:14,photo:'word'};
  for(const y of [57,64,71])for(let x=14;x<35;x++){t.dot(x,y);t.dot(x,y+1)}
  for(let y=70;y<81;y++)for(let x=134;x<224;x++)if(x%6<4)t.dot(x,y);
  const parts=()=>rows.headerParts([a],()=> 'ORCHARD',sample,t.w,t.h);
  assert.equal(parts().length,0);
  for(let v=47;v<62;v++)for(let u=168;u<191;u++){
    if(!(u>170&&u<188&&v>49&&v<59))t.dot(u,v);
  }
  assert.deepEqual(parts().map(o=>o.name),['Menu','Wordmark']);
  for(let v=54;v<74;v++)for(let u=325;u<342;u++){
    if(u===325||u===341||v===54||v===73)t.dot(u,v,[7,7,7]);
  }
  assert.deepEqual(parts().map(o=>o.name),['Menu','Wordmark','Outline icon']);
  t.dot(349,64,[32,32,32]);
  assert.equal(parts().length,2);
});
test('Stacked header logo with secondary tagline stays intact opposite a menu and refuses brand without menu',()=>{
  const t=image(390,260,[245,245,245]),sample=reader(t);
  const word={x:144,y:55,w:102,h:15,photo:'word'};
  // Emblem above, wordmark in middle, small centered tagline below
  for(let v=40;v<52;v++)for(let u=185;u<205;u++)if(u<188||u>=202||v<43||v>=49)t.dot(u,v,[20,20,20]);
  for(let v=56;v<69;v++)for(let u=145;u<245;u++)if(u%6<4)t.dot(u,v,[20,20,20]);
  for(let v=73;v<80;v++)for(let u=156;u<234;u++)if(u%5<3)t.dot(u,v,[20,20,20]);
  const parts=()=>rows.headerParts([word],()=> 'BRAND',sample,t.w,t.h);
  // Without a menu on the left, brand alone must not be promoted
  assert.deepEqual(parts(),[]);
  // Add 3-bar menu on the left aligned with upper emblem band
  for(const y of [25,34,43])for(let x=16;x<44;x++){t.dot(x,y,[20,20,20]);t.dot(x,y+1,[20,20,20])}
  const found=parts();
  assert.deepEqual(found.map(o=>o.name),['Menu','Wordmark']);
  assert(found[1].y<=40&&found[1].y+found[1].h>=80,'Wordmark includes emblem and secondary tagline');
});
test('Loose single-pixel ascenders require a matching stroke, quiet perimeter and opaque background',()=>{
  const text={x:30,y:17,w:50,h:13,kind:'text'};
  const q=image(54,17,[11,11,12]);
  q.dot(9,1,[32,32,34]);
  assert.equal(rows.inkEdge(text,q),undefined);
  q.dot(9,2,[155,155,158]);
  assert.deepEqual(rows.inkEdge(text,q),{...text,y:16,h:14});
  q.dot(45,16,[37,37,37]);
  assert.equal(rows.inkEdge(text,q),undefined);
  q.dot(45,16,[11,11,12]);q.data[3]=0;
  assert.equal(rows.inkEdge(text,q),undefined);
});
test('Thin lettering may have no repeated full-coverage pixel',()=>{
  const w=40,h=15,q=image(w,h,[16,16,16]),bg=image(w,h,[16,16,16]),mask=new Uint8Array(w*h);
  for(let x=2,k=0;x<37;x+=3)for(let y=3;y<=9;y++){
    const v=71+2*k++;q.dot(x,y,[v,v,v]);mask[x+y*w]=1;
    q.dot(x+1,y,[65,65,65]);
  }
  const before=q.data.slice();
  assert(matte.wordEdges(q.data,bg.data,mask));
  assert(q.data[(4*w+3)*4+3]>32&&q.data[(4*w+3)*4+3]<160);
  for(let i=0;i<w*h;i++){
    const j=4*i,a=q.data[j+3]/255;
    assert(Math.abs(before[j]-q.data[j]*a-16*(1-a))<=1);
  }
  for(let i=0;i<w*h;i++)if(mask[i]){
    before[i*4+1]=20;before[i*4+2]=30;
  }
  assert.equal(matte.wordEdges(before,image(w,h,[16,16,16]).data,mask),undefined);
});
test('Anti-aliased navigation on a smooth tint keeps its pigment and rejects crossing artwork',()=>{
  const w=60,h=22,q=image(w+4,h+4,x=>Array(3).fill(165-Math.floor(x*.16)));
  let value=0;
  for(let x=6;x<60;x+=5)for(let y=7;y<17;y++)q.dot(x,y,Array(3).fill(value++%87));
  const result=matte.separate(q.data,w,h,1,'mark');
  assert(result);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=4*(w*y+x),a=result.fg[i+3]/255;
    assert(Math.abs(q.data[4*((w+4)*(y+2)+x+2)]-result.fg[i]*a-result.patch[i]*(1-a))<=2);
  }
  for(let y=0;y<h+4;y++)q.dot(29,y,[230,55,42]);
  assert.equal(matte.separate(q.data,w,h,1,'mark'),undefined);
});
test('Wide headers require a measured crest, title and matching opposite menu',()=>{
  const t=image(560,330,[25,25,28]);
  function sample({x,y,w,h}){
    assert(x>=0&&y>=0&&x+w<=t.w&&y+h<=t.h);
    const data=new Uint8ClampedArray(w*h*4);
    for(let i=0;i<h;i++)data.set(t.data.subarray(4*((y+i)*t.w+x),4*((y+i)*t.w+x+w)),4*w*i);
    return {x,y,w,h,data};
  }
  const word={x:53,y:35,w:98,h:17,photo:'word'};
  const check=(a=[word])=>rows.masthead(a,()=> 'Orchard',sample,t.w,t.h);
  for(let y=37;y<50;y++)for(let x=53;x<150;x++)if(x%6<4)t.dot(x,y);
  for(const y of [40,47])for(let x=517;x<540;x++)t.dot(x,y);
  assert.deepEqual(check(),[]);
  for(let y=28;y<59;y++)for(let x=20;x<44;x++)if(x%5!==2)t.dot(x,y);
  const parts=check();
  assert.deepEqual(parts.map(o=>o.name),['Wordmark','Menu']);
  assert.equal(parts[0].rowLabel.x,20);assert.equal(parts[1].etched,'bars');
  assert.equal(parts[1].pairedInk,undefined);
  assert.deepEqual(check([word,{...word,x:22,w:17}]),[]);
  for(let x=517;x<540;x++)t.dot(x,33);
  const [logo,triplet]=check();
  assert.equal(triplet.rowLabel.bars,3);
  assert.equal(triplet.pairedInk,logo.rowLabel);
  assert.deepEqual(check([word,{...word,x:22,w:17}]),[]);
  for(let v=40;v<48;v++)t.dot(517,v);
  assert.deepEqual(check(),[]);
});
test('Compact header joins a flush-left emblem and wordmark opposite a 3-bar menu without splitting letters',()=>{
  const t=image(390,260,[248,248,248]),dark=[22,22,22],sample=reader(t);
  const word={x:49,y:24,w:135,h:25,photo:'word'};
  // Emblem at [6..44, 6..56] + wordmark at [49..183, 25..47]
  for(let y=6;y<56;y++)for(let x=6;x<44;x++)if(x<14||x>=36||y<14||y>=48)t.dot(x,y,dark);
  for(let y=25;y<47;y++)for(let x=49;x<183;x++)if(x%8<5)t.dot(x,y,dark);
  const check=()=>rows.masthead([word],()=> 'SHOTCUT',sample,t.w,t.h);
  // No menu -> empty
  assert.deepEqual(check(),[]);
  // Add 3-bar menu on right at [342..364, 25..39]
  for(const y of [25,31,37])for(let x=342;x<364;x++){t.dot(x,y,dark);t.dot(x,y+1,dark)}
  const parts=check();
  assert.deepEqual(parts.map(o=>o.name),['Wordmark','Menu']);
  assert(parts[0].x<=6&&parts[0].x+parts[0].w>=183&&parts[0].y<=6&&parts[0].y+parts[0].h>=56);
});
test('A centered title needs both distinct outline controls and a separated menu',()=>{
  const t=image(400,320,[248,248,248]),dark=[23,23,23];
  function sample({x,y,w,h}){
    const data=new Uint8ClampedArray(w*h*4);
    for(let i=0;i<h;i++)data.set(t.data.subarray(4*((y+i)*t.w+x),4*((y+i)*t.w+x+w)),4*w*i);
    return {x,y,w,h,data};
  }
  const words=[{x:145,y:43,w:53,h:14,photo:'word'},{x:204,y:43,w:51,h:14,photo:'word'}];
  const parts=()=>rows.masthead(words,()=> 'HALL',sample,t.w,t.h);
  for(let v=44;v<=55;v++)for(let u=146;u<255;u++)if(u%13<7)t.dot(u,v,dark);
  for(const v of [43,50,57])for(let u=15;u<34;u++)t.dot(u,v,dark);
  for(const x of [327,367]){
    assert.equal(parts().length,0);
    for(let v=41;v<59;v++)for(let u=0;u<18;u++)if(!u||u===17||v===41||v===58)t.dot(x+u,v,dark);
  }
  assert.deepEqual(parts().map(a=>a.name),['Menu','Wordmark','Outline icon','Outline icon']);
  words[1].x+=38;
  assert.deepEqual(parts(),[]);
});
function reader(t){
  return ({x,y,w,h})=>{
    if(x<0||y<0||x+w>t.w||y+h>t.h)return;
    const data=new Uint8ClampedArray(4*w*h);
    for(let i=0;i<h;i++)data.set(t.data.subarray(((y+i)*t.w+x)*4,((y+i)*t.w+x+w)*4),4*i*w);
    return {x,y,w,h,data};
  };
}
test('Midtone icon rows need three regularly spaced, independent outlines',()=>{
  const t=image(166,49,[128,119,102]);
  function outline(r){
    for(let x=0;x<18;x++)for(let y=0;y<18;y++)
      if(Math.min(x,y,17-x,17-y)<2)t.dot(x+r,y+14,[51,53,40]);
  }
  outline(9);outline(51);
  assert.deepEqual(rows.controls(t),[]);
  outline(93);
  assert.deepEqual(rows.controls(t).map(a=>a.rowLabel.x),[9,51,93]);
  outline(144);
  assert.deepEqual(rows.controls(t),[]);
});
test('A quiet action pairs with a button across or down only with full text and measured gaps',()=>{
  const t=image(388,170,[170,185,177]);
  const line={x:70,y:28,w:77,h:16,text:'go back'};
  for(let y=30;y<42;y++)for(let x=72;x<146;x++)if(x%6!==0&&(x<98||x>=104))t.dot(x,y,[23,43,25]);
  const a={...line,line,photo:'word',w:28,text:'go'},b={...a,x:103,w:44,text:'back'};
  const btn={kind:'button',x:185,y:16,w:101,h:40};
  const parts=(button,words=[a,b])=>rows.actionLabels([...words,button],o=>o.text,reader(t));
  assert.equal(parts(btn)[0].caption,'go back');
  const [label]=parts(btn);
  assert.deepEqual(label.wordGaps,[[98-label.x,103-label.x]]);
  assert.deepEqual(parts(btn,[a,b,{...btn,x:57,w:112}]),[]);
  assert.equal(parts({...btn,x:38,y:58,w:141}).length,1);
  assert.deepEqual(parts({...btn,x:34,y:91,w:193}),[]);
  assert.deepEqual(parts({...btn,y:82}),[]);
  assert.deepEqual(parts(btn,[a]),[]);
  assert.deepEqual(parts(btn,[a,{...b,text:'forth'}]),[]);
  for(let y=30;y<42;y++)for(let x=96;x<112;x++)t.dot(x,y,[170,185,177]);
  assert.deepEqual(parts(btn),[]);
});
test('A terminal arrow belongs to the whole action only when the visible link and the OCR agree',()=>{
  const line={x:139,y:34,w:95,h:14,text:'Read on →'};
  const btn={kind:'button',x:10,y:20,w:107,h:42};
  const a={...line,line,photo:'word',w:45,text:'Read'};
  const b={...a,x:185,w:33,text:'on'},c={...a,x:220,w:14,text:'→'};
  function pick({parts=[a,b,c],extra=[],last='arrow',left=221}={}){
    const t=image(305,95);
    for(let x=140;x<216;x++)for(let y=35;y<=46;y++)
      if((x<182||x>=187)&&x%6!==0)t.dot(x,y);
    if(last==='arrow'){
      for(let i=0;i<12;i++)t.dot(left+i,41);
      for(let i=0;i<=4;i++){t.dot(left+11-i,41-i);t.dot(left+11-i,41+i)}
    }
    if(last==='dot')for(let x=222;x<232;x++)for(let y=37;y<46;y++)t.dot(x,y);
    return rows.actionLabels([btn,...parts,...extra],o=>o.text,reader(t));
  }
  const result=pick();
  assert.equal(result.length,1);
  assert.equal(result[0].caption,'Read on →');
  assert.deepEqual([result[0].x,result[0].w],[138,97]);
  assert.equal(result[0].wordGaps,undefined,'Two pixels cannot prove a protected gap');
  assert.deepEqual(pick({parts:[a,b]}),[]);
  assert.deepEqual(pick({parts:[a,c]}),[]);
  assert.deepEqual(pick({last:'absent'}),[]);
  assert.deepEqual(pick({last:'dot'}),[]);
  assert.deepEqual(pick({left:228}),[]);
  assert.deepEqual(pick({extra:[{x:217,y:28,w:28,h:26,kind:'button'}]}),[]);
  line.text='Read → on';
  assert.deepEqual(pick({parts:[a,{...b,text:'→'},{...c,text:'on'}]}),[]);
});
test('A badge requires physical ink and a measured enclosing label between two peers',()=>{
  const t=image(384,150);
  const a={x:120,y:44,w:53,h:16,photo:'word',text:'Library'};
  const b={...a,x:178,y:47,w:26,h:11,text:'51'};
  const frame={x:120,y:43,w:87,h:17,kind:'text'};
  const other=[{...a,x:25},{...a,x:251}];
  const parts=extra=>rows.actionLabels([a,b,frame,...extra],o=>o.text,reader(t));
  for(let y=45;y<58;y++)for(let x=120;x<172;x++)if(x%5!==4)t.dot(x,y);
  assert.deepEqual(parts(other),[]);
  for(let y=43;y<60;y++)for(let x=176;x<207;x++)if(x%3!==0||y<46)t.dot(x,y);
  assert.deepEqual(parts(other.slice(0,1)),[]);
  assert.equal(parts(other).length,1);
});
test('A measured menu and opposite labeled icon need a centered mark on the same row',()=>{
  const t=image(530,280);
  const a={x:53,y:47,w:52,h:16,photo:'word'},b={...a,x:429,w:80};
  const parts=(words=[a,b])=>rows.balancedHeader(words,()=> 'Link',reader(t),t.w,t.h);
  for(let y of [47,54,61])for(let x=21;x<42;x++){t.dot(x,y);t.dot(x,y+1)}
  for(let y=48;y<61;y++)for(let x=53;x<509;x++)if((x<105||x>=429)&&x%5!==4)t.dot(x,y);
  for(let x=402;x<419;x++)for(let y=45;y<62;y++)if(x<404||y<47||x>=417||y>=60)t.dot(x,y);
  assert.deepEqual(parts(),[]);
  for(let y=34;y<74;y++)for(let x=250;x<280;x++)if(x%4!==0)t.dot(x,y);
  assert.deepEqual(parts().map(a=>a.name),['Menu and label','Emblem','Icon and label']);
  assert.deepEqual(parts([a,b,{...a,x:136}]),[]);
  for(let y=40;y<89;y++)t.dot(30,y);
  assert.deepEqual(parts(),[]);
});
test('Only a closed, balanced solid face can survive the loss of both rounded corners',()=>{
  for(const s of [1,2])for(const light of [true,false]){
    const w=95*s,h=32*s,p=s*2,bg=light?[31,27,26]:[231,230,231],ink=light?[242,242,242]:[31,31,31];
    const t=image(w+2*p,h+2*p,bg);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const dx=Math.min(x,w-1-x),dy=Math.min(y,h-1-y);
      if(dx+dy<5*s||dx>32*s&&dy>11*s)continue;
      t.dot(x+p,y+p,ink);
    }
    const out=matte.separate(t.data,w,h,s,'panel');
    assert(out);
    for(let i=0;i<w*h;i++){
      const j=i*4,k=((Math.floor(i/w)+p)*t.w+i%w+p)*4,alpha=out.fg[j+3]/255;
      for(let c=0;c<3;c++){
        assert.equal(out.patch[j+c],bg[c]);
        assert(Math.abs(out.fg[j+c]*alpha+bg[c]*(1-alpha)-t.data[k+c])<=1);
      }
    }
    // A missing chunk of the outer or inner edge is not a rounded corner.
    t.dot(p+2*s,p+15*s,bg);
    assert.equal(matte.separate(t.data,w,h,s,'panel'),undefined);
    t.dot(p+2*s,p+15*s,ink);
    t.dot(p,p+15*s,bg);
    assert.equal(matte.separate(t.data,w,h,s,'panel'),undefined);
  }
});
const faces=require('../app/faces.js');
test('A square outline over a textured surface needs a continuous and uniform four-sided rim',()=>{
  const words=[{x:94,y:51,w:62,h:16}];
  const bg=(x,y)=>[36+x%47,75+Math.floor(y/4),112+Math.round(9*Math.sin(x*.2+y*.1))];
  for(const rim of [1,2,3]){
    const t=image(245,120,bg);
    for(let y=36;y<82;y++)for(let x=55;x<195;x++)
      if(Math.min(y-36,81-y,x-55,194-x)<rim||x>=94&&x<156&&x%5&&y>=51&&y<67)t.dot(x,y);
    const find=(labels=words)=>faces.local(t,labels).find(a=>a.closed&&a.outlined);
    const box=find();
    assert(box);
    assert.deepEqual([box.x,box.y,box.w,box.h,box.rimWidth,box.rounded],[55,36,140,46,rim,false]);
    assert.equal(find([]),undefined);
    assert.equal(find([{...words[0],x:63}]),undefined);
    for(const [u,v] of [[55,49],[80,36],[194,70],[178,81],[56,36],[55,36]]){
      t.dot(u,v,bg(u,v));assert.equal(find(),undefined);t.dot(u,v);
    }
  }
});
test('Only a four-sided smooth ramp with matching sides can corroborate a centered action',()=>{
  for(const slope of [-60,36,60]){
    const t=image(288,132,[249,250,251]),words=[{x:94,y:57,w:82,h:18}];
    const base=y=>[112+Math.round((y-36)*slope/59),94,123];
    for(let y=36;y<96;y++)for(let x=57;x<213;x++)t.dot(x,y,base(y));
    for(let y=60;y<70;y++)for(let x=94;x<176;x++)if(x%5)t.dot(x,y);
    const fit=()=>faces.local(t,words).find(a=>a.closed&&a.shaded);
    assert(fit());assert.deepEqual(faces.local(t,[]),[]);
    words[0].x-=25;assert.equal(fit(),undefined);words[0].x+=25;
    for(const [x,y] of [[57,50],[212,52],[100,36],[120,95],[63,76],[207,72]]){
      t.dot(x,y,[245,245,245]);assert.equal(fit(),undefined);t.dot(x,y,base(y));
    }
    for(let y=57;y<74;y++)for(let x=57;x<213;x++)t.dot(x,y,[31,39,177]);
    assert.equal(fit(),undefined);
  }
});
test('Two quiet actions need complete contours and centered lettering even on a translucent tint',()=>{
  function pair({ticks=false,offset=0,shift=0}={}){
    const t=image(304,96,[72,80,91]),words=[];
    for(const x of [15,158]){
      for(let y=24;y<72;y++)for(let i=x;i<x+128;i++){
        if(ticks&&y!==24&&y!==71&&(y<40||y>=56))continue;
        if(ticks&&y!==24&&y!==71&&i!==x&&i!==x+127)continue;
        t.dot(i,y,[81,90,105]);
      }
      for(const y of [31,51]){
        words.push({photo:'word',x:x+36+offset,y:y+shift,w:56,h:14});
        for(let i=x+36;i<x+92;i++)if(i%5)for(let j=y;j<y+14;j++)t.dot(i,j);
      }
    }
    return {t,words,run:()=>faces.frames(words,reader(t),t.w,t.h)};
  }
  const {run,words,t}=pair();
  assert.deepEqual(run().map(o=>[o.x,o.y,o.w,o.h,o.measuredFrame]),[[15,24,128,48,true],[158,24,128,48,true]]);
  assert.deepEqual(faces.frames(words.slice(0,2),reader(t),t.w,t.h),[]);
  assert.deepEqual(pair({offset:30}).run(),[]);
  assert.deepEqual(pair({shift:11}).run(),[]);
  assert.deepEqual(pair({ticks:true}).run(),[]);
  t.data[3]=0;
  assert.deepEqual(run(),[]);
});
test('Independent outlined buttons keep the outer box and reject a missing side',()=>{
  const t=image(260,85),words=[];
  for(const x of [16,135]){
    words.push({x:x+27,y:30,w:50,h:14,photo:'word'});
    for(let u=0;u<104;u++)for(let v=0;v<44;v++)
      if(u===0||v===0||u===103||v===43)t.dot(x+u,15+v);
  }
  const run=()=>faces.frames(words,reader(t),t.w,t.h);
  assert.deepEqual(run().map(o=>[o.x,o.y,o.w,o.h]),[[16,15,104,44],[135,15,104,44]]);
  for(let v=16;v<58;v++)t.dot(16,v,[16,18,22]);
  assert.deepEqual(run(),[]);
});
test('Dense OCR is bounded and repeated labels share a tile',()=>{
  const word={photo:'word',x:123,y:122,w:35,h:15};
  let calls=0,pixels=0;
  const sample=({w,h})=>{calls++;pixels+=w*h};
  faces.frames(Array(55).fill(word),sample,1920,1080);
  assert.equal(calls,1);
  calls=0;pixels=0;
  const spread=Array.from({length:260},(_,i)=>({...word,y:i*100}));
  faces.frames(spread,sample,1920,26000);
  assert(calls>1&&calls<=12&&pixels<=860000);
  calls=0;
  faces.frames(spread.concat(word),sample,1920,26000);
  assert.equal(calls,0);
});
test('A wide strip exposes three or more real stops, never tight prose or a single capsule',()=>{
  const bar={kind:'button',x:8,y:12,w:300,h:44};
  const words=[30,133,240].map(x=>({photo:'word',x,y:27,w:42,h:14}));
  assert.deepEqual(rows.stops(bar,words),words);
  assert.deepEqual(rows.barParts(bar,words),words);
  assert.deepEqual(rows.stops(bar,words.slice(0,2)),[]);
  assert.deepEqual(rows.stops(bar,[...words,{...words[0],x:76}]),[]);
  assert.deepEqual(rows.stops({...bar,pill:true},words),[]);
  const line={x:30,y:27,w:252,h:14};
  assert.deepEqual(rows.stops(bar,words.map(a=>({...a,line}))),[]);
  // Trailing narrow icon OCR glyph at far edge does not suppress valid nav stops;
  // a narrow glyph in the middle still rejects.
  const wideBar={kind:'button',x:0,y:0,w:1280,h:54,label:{x:135,y:20,w:1012,h:20}};
  const nav=[
    {photo:'word',x:652,y:20,w:106,h:14},
    {photo:'word',x:790,y:20,w:120,h:16},
    {photo:'word',x:941,y:21,w:79,h:13},
    {photo:'word',x:1051,y:21,w:58,h:14}
  ];
  const bagGlyph={photo:'word',x:1184,y:16,w:22,h:24};
  assert.deepEqual(rows.stops(wideBar,[...nav,bagGlyph]),nav);
  assert.deepEqual(rows.stops(wideBar,[nav[0],{photo:'word',x:770,y:20,w:12,h:16},...nav.slice(1)]),[]);
});
test('Wordmarks need a separate measured menu at the far side of a strip',()=>{
  const host={x:10,y:20,w:354,h:54,kind:'button',unit:'control'};
  const brand={photo:'word',x:36,y:39,w:95,h:16,text:'Kite'};
  const mark={...brand,x:312,w:21,text:'='},menu={...mark,menu:true};
  const t=image(390,120);
  for(let x=37;x<130;x++)for(let y=41;y<53;y++)if(x%9<7)t.dot(x,y);
  const resolve=(first=brand,last=mark,marks=[menu],sample=reader(t))=>
    rows.barParts(host,[first,last],o=>o.text,sample,()=>marks);
  assert.equal(resolve()[0].name,'Wordmark');
  assert.deepEqual(resolve(brand,mark,[]),[]);
  assert.deepEqual(resolve(brand,mark,[{...menu,menu:false}]),[]);
  assert.deepEqual(resolve(brand,{...mark,text:'Find'}),[]);
  assert.deepEqual(resolve(brand,{...mark,x:168},[{...menu,x:168}]),[]);
  assert.deepEqual(resolve({...brand,line:host}),[]);
  assert.deepEqual(resolve({...brand,text:undefined}),[]);
  assert.deepEqual(resolve(brand,mark,[menu],reader(image(390,120))),[]);
});
test('A second heading, separate icon and a real control face distinguish a two-row header',()=>{
  for(const w of [338,428,524]){
    const mid=w/2,brand={x:mid-30,y:24,w:96,h:16,photo:'word',text:'Sprout'};
    const title={x:mid-155,y:84,w:310,h:24,photo:'line'};
    const a={...title,w:120,photo:'word',line:title},b={...a,x:mid-28,w:183};
    const host={x:0,y:0,w,h:152,kind:'button',label:brand};
    const menu={x:w-56,y:24,w:26,h:16,menu:true};
    function check({icon=true,face=true,scan=true,extra=[],last=b,visible=true}={}){
      const t=image(w,210);
      const paint=(x,y,v,z,c)=>{for(let u=x;u<x+v;u++)for(let p=y;p<y+z;p++)t.dot(u,p,c)};
      if(icon)paint(mid-66,17,30,30,[92,190,105]);
      for(let u=brand.x;u<brand.x+95;u+=8)paint(u,25,6,14);
      if(face)paint(menu.x-11,12,48,40,[68,70,72]);
      for(let v=24;v<=38;v+=7)paint(menu.x,v,26,2);
      if(visible)for(let u=title.x+2;u<title.x+304;u+=10)paint(u,title.y+2,6,20);
      return rows.barParts(host,[a,brand,last,...extra],o=>o.text,reader(t),()=>scan?[menu]:[]);
    }
    const [mark,button,heading]=check();
    assert.equal(mark?.name,'Wordmark');assert.equal(button.name,'Menu');assert.equal(button.overlap,true);
    assert.equal(heading,title);
    for(const variant of [{icon:false},{face:false},{scan:false},{visible:false},{extra:[{...brand,y:60}]},{last:{...b,line:null}}])
      assert.deepEqual(check(variant),[]);
  }
});
test('Stacked text actions require separate, aligned ink and two underlines',()=>{
  const t=image(230,100),words=[];
  for(const y of [20,53]){
    const line={x:25,y,w:88,h:16};
    for(const x of [25,73]){
      words.push({x,y,w:40,h:16,photo:'word',line});
      for(let i=x;i<x+40;i++)if(i%4)for(let j=y;j<y+12;j++)t.dot(i,j);
    }
  }
  const run=()=>rows.actionLabels(words,()=>'',reader(t));
  assert.deepEqual(run(),[]);
  for(let x=25;x<113;x++)t.dot(x,34);
  assert.deepEqual(run(),[]);
  for(let x=25;x<113;x++)t.dot(x,67);
  assert.deepEqual(run().map(a=>[a.name,a.rowLabel.y,a.rowLabel.h]),[['Link',20,15],['Link',53,15]]);
});
test('A single clear row protects the previous sentence above two underlined actions',()=>{
  for(const paper of [[28,34,54],[247,245,247]]){
    const ink=paper[0]<50?[154,197,241]:[32,75,91],t=image(176,90,paper),words=[];
    for(const y of [23,54]){
      const line={x:24,y:y-1,w:102,h:18};
      for(const x of [24,79]){
        words.push({x,y:y-1,w:47,h:18,photo:'word',line});
        for(let i=x;i<x+47;i++)if(i%4)for(let j=y;j<y+14;j++)t.dot(i,j,ink);
      }
      for(let i=24;i<126;i++)t.dot(i,y+16,ink);
    }
    for(let y=15;y<=21;y++)t.dot(43,y,[97,99,104]);
    const run=()=>rows.actionLabels(words,()=>'',reader(t)),a=run();
    assert.deepEqual(a.map(v=>[v.name,!!v.nearLine,v.y,v.h]),[['Link',true,22,19],['Link',true,53,19]]);
    const tile=()=>reader(t)(a[0].nearLine);
    const layer=rows.linkInk(tile(),1,true);
    assert.deepEqual(layer.base,paper);
    assert.deepEqual(layer.ink,ink);
    assert.equal(layer.pixels.length,a[0].h*a[0].w*4);
    const scaled=tile(),W=scaled.w*2,H=scaled.h*2;
    const data=new Uint8ClampedArray(W*H*4);
    for(let v=0;v<H;v++)for(let u=0;u<W;u++){
      const i=4*((v>>1)*scaled.w+(u>>1));
      data.set(scaled.data.subarray(i,i+4),4*(v*W+u));
    }
    const retina=()=>rows.linkInk({...scaled,data},2,true);
    assert.deepEqual(retina().frame,layer.frame);
    // Even a single foreign subpixel in the gap invalidates the lift.
    data[4*((22-scaled.y)*2*W+2*(43-scaled.x))]+=1;
    assert(!retina());
    t.dot(125,39,ink.map((p,k)=>Math.round((p+paper[k])/2)));
    assert(rows.linkInk(tile()));
    t.dot(125,39,[255,5,5]);assert(!rows.linkInk(tile()));
    t.dot(125,39,ink);
    t.dot(43,22,[97,99,104]);assert(!rows.linkInk(tile()));
    t.dot(43,22,paper);t.dot(43,25,[234,80,73]);assert(!rows.linkInk(tile()));
    t.dot(43,25,ink);t.dot(43,39,paper);assert(!rows.linkInk(tile()));
  }
});
test('A faint account outline requires a centered two-part mark and a measured menu',()=>{
  const t=image(390,310),word={photo:'word',x:150,y:58,w:90,h:12};
  for(let x=150;x<240;x++)if(x%4)for(let y=58;y<70;y++)t.dot(x,y);
  for(let y of [43,50,57])for(let x=20;x<44;x++){t.dot(x,y);t.dot(x,y+1)}
  const run=()=>rows.headerParts([word],()=> 'Sample',reader(t),390,310).map(o=>o.name);
  assert.deepEqual(run(),[]);
  for(let x=184;x<206;x++)for(let y=32;y<53;y++)if(x%3)t.dot(x,y);
  assert.deepEqual(run(),['Menu','Wordmark']);
  for(let x=350;x<366;x++)for(let y=43;y<59;y++)
    if(x===350||x===365||y===43||y===58)t.dot(x,y,[22,24,28]);
  assert.deepEqual(run(),['Menu','Wordmark','Outline icon']);
  for(let x=350;x<366;x++)for(let y=43;y<59;y++)t.dot(x,y,[22,24,28]);
  assert.deepEqual(run(),['Menu','Wordmark']);
});
test('A measured icon before an OCR word is separate from its text only with matching header evidence',()=>{
  const t=image(500,230),read=reader(t);
  const mark={photo:'word',x:23,y:30,w:78,h:13},end={photo:'word',x:391,y:30,w:58,h:13};
  const words=[mark,end],guesses=new Map([[mark,'=SHOP'],[end,'ACCOUNT']]);
  const run=()=>rows.pairedEdges(words,guesses,read,500,230);
  for(let x=21;x<43;x++)for(const y of [32,40]){t.dot(x,y);t.dot(x,y+1)}
  for(let x=56;x<=100;x++)for(let y=31;y<42;y++)if(x%5)t.dot(x,y);
  for(let x=391;x<=448;x++)for(let y=31;y<42;y++)if(x%5)t.dot(x,y);
  for(let x=461;x<479;x++)for(let y=28;y<46;y++)if(x<=462||x>=477||y<=29||y>=44)t.dot(x,y);
  assert.deepEqual(run(),[]);
  assert.equal(guesses.get(mark),'=SHOP');
  for(let x=213;x<287;x++)for(let y=22;y<51;y++)if(x%6)t.dot(x,y);
  guesses.set(mark,'=12.00');
  assert.deepEqual(run(),[]);
  guesses.set(mark,'=SHOP');
  const found=run();
  assert.deepEqual(found.map(a=>a.name),['Menu and label','Wordmark','Icon and label']);
  assert.equal(guesses.get(mark),'SHOP');assert.equal(guesses.get(end),'ACCOUNT');
  assert(mark.x>43&&mark.x+mark.w<=103&&found[0].x<=21&&found[0].x+found[0].w>=101);
});
test('A white word can cross the midtone cutoff on a colored ground, without moving a seam',()=>{
  for(const s of [1,2]){
    const w=70*s,h=14*s,p=2*s;
    const paper=(x,y)=>[219+Math.floor(x/14),139+Math.floor(y/2),82+Math.floor(x/5)];
    const t=image(w+2*p,h+2*p,paper);
    for(let x=0;x<w;x++)for(let y=0;y<h;y++){
      if(x%(11*s)>4*s||y>=h-2*s)continue;
      const alpha=x%(11*s)===4*s?.24:.96;
      t.dot(x+p,y+p,paper(x+p,y+p).map(c=>Math.round(c*(1-alpha)+255*alpha)));
    }
    const m=matte.separate(t.data,w,h,s,'letters');
    assert(m);assert.equal(m.ink,'#ffffff');
    for(let i=0;i<w*h;i++){
      const x=i%w+p,y=Math.floor(i/w)+p,alpha=m.fg[4*i+3]/255;
      for(let k=0;k<3;k++){
        const background=m.patch[4*i+k];
        assert(Math.abs(background-paper(x,y)[k])<=1);
        assert(Math.abs(m.fg[4*i+k]*alpha+(1-alpha)*background-t.data[4*(y*t.w+x)+k])<=1);
      }
    }
    t.dot(7*s,10*s,[0,140,138]);
    assert.equal(matte.separate(t.data,w,h,s,'letters'),undefined);
    t.data[3]=0;assert.equal(matte.separate(t.data,w,h,s,'letters'),undefined);
  }
});
test('A flat header and an opposite menu corroborate the complete two-part logo',()=>{
  const t=image(390,260,[131,131,131]);
  for(const y of [21,27,33])for(let x=346;x<366;x++){t.dot(x,y);t.dot(x,y+1)}
  for(let x=23;x<61;x++)for(let y=11;y<31;y++)if((x+y)%5)t.dot(x,y,[25,25,25]);
  for(let x=23;x<61;x++)if(x%3)for(let y=37;y<44;y++)t.dot(x,y,[28,21,44]);
  const run=()=>rows.iconHeader(reader(t),t.w,t.h);
  const marks=run();
  assert.deepEqual(marks.map(a=>a.name),['Menu','Logo']);
  assert.deepEqual(marks[1].rowLabel,{x:23,y:11,w:38,h:33});
  t.dot(193,27);assert.deepEqual(run(),[]);
  t.dot(193,27,[131,131,131]);
  t.dot(2,30);assert.deepEqual(run(),[]);
  t.dot(2,30,[131,131,131]);
  for(let y=33;y<35;y++)for(let x=346;x<366;x++)t.dot(x,y,[131,131,131]);
  assert.deepEqual(run(),[]);
});
test('Measured round film preserves underlying detail and adjusts the fill independently of its bars',()=>{
  const {diskMaterial}=require('../app/backdrop.js');
  for(const s of [1,2])for(const tone of [0,255]){
    const base=tone?[36,17,103]:[235,232,214],w=48*s,p=3*s,W=w+2*p,r=w/2;
    const blend=(a,f)=>a.map(v=>Math.round(v+(tone-v)*f));
    const paper=blend(base,.16),detail=blend(base,.28);
    const plate=image(W,W,base);
    const circle=new Uint8ClampedArray(w*w*4);
    for(let y=0;y<w;y++)for(let x=0;x<w;x++){
      if(Math.hypot(x+.5-r,y+.5-r)>r)continue;
      circle[(y*w+x)*4+3]=255;
      const stripe=y>=7*s&&y<9*s&&Math.abs(x-r)<3*s;
      plate.dot(x+p,y+p,stripe?blend(detail,.16):paper);
    }
    const run=()=>diskMaterial(plate.data,w,s,()=>circle);
    assert(!run(),'plain disk');
    const bar=(y,rgb)=>{
      for(let v=y-s;v<y+s;v++)for(let u=r-8*s;u<r+8*s;u++)plate.dot(u+p,v+p,rgb);
    };
    const white=[tone,tone,tone];
    bar(r,white);assert(!run(),'one line');
    bar(r+6*s,white);assert(!run(),'two lines');
    bar(r-6*s,white);
    const m=run();assert.equal(m.opacity,16);
    const center=(r*w+r)*4,letter=(8*s*w+r)*4;
    const edited=m.paint(41);
    assert.equal(edited[center+3],255);
    assert(Math.abs(edited[letter+3]-255*.41)<1);
    assert.equal(edited[3],0);
    for(let k=0;k<3;k++){
      assert(Math.abs(m.patch[center+k]-base[k])<=1);
      assert(Math.abs(m.patch[letter+k]-detail[k])<=1);
    }
    for(const n of [0,28.2,101,NaN])assert.throws(()=>m.paint(n));
    assert(!diskMaterial(plate.data.subarray(4),w,s));
    assert(!diskMaterial(plate.data,w,3));
    plate.dot(r+p-10*s,r+p,[28,79,26]);assert(!run(),'edge under label');
    plate.dot(r+p-10*s,r+p,paper);plate.data[3]=0;assert(!run(),'nonopaque input');
  }
});
test('Only isolated lettering can supply a tighter textured row mask',()=>{
  for(const s of [1,2])for(const light of [false,true]){
    const w=65*s,h=24*s,b=light?36:198,z=light?251:10;
    const {data,dot}=image(w,h,(x,y)=>[b+x%7,b+y%7,b+3]);
    for(let v=5*s;v<19*s;v++)for(let u=5*s;u<60*s;u++){
      if(u%(8*s)<3*s||v<7*s||v>=17*s)dot(u,v,[z,z,z]);
    }
    const run=()=>matte.isolatedWord(data,w,h,s);
    const a=run();assert(a&&a.w<65&&a.h<24);
    assert.equal(a.mask.length,a.w*a.h*s*s);
    assert(!a.mask[0]);assert(a.mask.some(Boolean));
    assert(!matte.isolatedWord(data.slice(4),w,h,s));
    dot(2*s,8*s,[z,z,z]);assert(!run(),'neighbor crosses margin');
    dot(0,0,[247,17,216]);assert(!run(),'background boundary');
  }
});
test('An overhanging serif follows its stem while a separate line cannot enter the mask',()=>{
  for(const s of [1,2]){
    const w=64*s,h=32*s,t=image(w,h);
    const block=(x,y,k,m)=>{
      for(let u=x*s;u<(x+k)*s;u++)for(let v=y*s;v<(y+m)*s;v++)t.dot(u,v);
    };
    block(4,2,7,2);block(8,4,3,19);
    for(let x=16;x<57;x+=8)block(x,10,3,13);
    const fit=()=>matte.isolatedWord(t.data,w,h,s,true);
    const measured=fit();assert(measured);
    assert.equal(measured.y,1);
    assert(measured.mask[(3-measured.y)*s*s*measured.w+(4-measured.x)*s]);
    block(48,2,6,2);assert(!fit());
  }
});
test('A smaller group rectangle can split a word even inside the normal OCR padding',()=>{
  for(const s of [1,2]){
    const w=68*s,h=36*s,q=image(w,h);
    for(const x of [7,18,31,46,57])for(let i=x*s;i<(x+3)*s;i++)
      for(let j=(x===18?7:12)*s;j<24*s;j++)q.dot(i,j);
    assert(!matte.isolatedWord(q.data,w,h,s,true,'folder',true));
    const fit=matte.isolatedWord(q.data,w,h,s,true,'folder',true,true);
    assert.equal(fit.y,6);
    assert(!matte.isolatedWord(q.data,w,h,s,false,'folder',true,true));
    q.dot(42*s,6*s,[215,40,10]);
    assert(!matte.isolatedWord(q.data,w,h,s,true,'folder',true,true));
  }
});
test('A single stray point, a legitimate dot and contaminated padding are distinct',()=>{
  for(const s of [1,2]){
    const w=56*s,h=35*s,fit={x:3,y:6,w:50,h:23};
    for(const kind of ['point','edge','distant','ink','dot','clean','faint']){
      const q=image(w,h),draw=(x,y,k,m,c)=>{
        for(let j=y*s;j<(y+m)*s;j++)for(let i=x*s;i<(x+k)*s;i++)q.dot(i,j,c);
      };
      for(const x of [6,19,26,38,46])draw(x,10,3,13);
      if(kind==='edge'||kind==='distant')draw(27,5,3,2,[221,58,26]);
      if(kind==='edge')for(let y=7*s+1;y<10*s;y++)q.dot(27*s,y);
      if(kind==='dot')draw(19,7,2,2);
      if(kind==='ink')draw(19,7,1,3);
      if(kind==='faint')draw(19,7,1,1,[24,24,26]);
      if(kind==='point'){
        draw(19,7,1,1);
        draw(19,8,1,2,[39,41,44]);
      }
      const width=fit.w*s;
      fit.mask=Uint8Array.from({length:width*fit.h*s},(_,i)=>{
        const y=Math.floor(i/width),x=i%width;
        return y>=s&&q.data[4*((fit.y*s+y)*w+fit.x*s+x)]>100;
      });
      const original=q.data.slice();
      assert.equal(matte.captionMargin(q.data,w,s,fit),['edge','point'].includes(kind),kind+' '+s);
      assert.equal(matte.splitCaption(q.data,w,h,s,'shop'),kind==='point',kind+' '+s);
      assert.deepEqual(q.data,original);
    }
  }
});
test('A split stem or missing dot can stop a group move without widening a mask',()=>{
  for(const s of [1,2]){
    const w=46*s,h=30*s;
    const examine=(shape,letters='print')=>{
      const q=image(w,h);
      const stroke=(x,y,width,height)=>{
        for(let i=x*s;i<(x+width)*s;i++)for(let j=y*s;j<(y+height)*s;j++)q.dot(i,j);
      };
      stroke(21,8,3,12);
      if(shape==='top')stroke(9,5,3,9);
      if(shape==='bottom')stroke(33,18,3,7);
      if(shape==='off')stroke(17,3,3,3);
      if(shape==='dot'||shape==='edge')stroke(21,3,3,3);
      if(shape==='edge')q.dot(0,1);
      const original=q.data.slice();
      const result=matte.splitCaption(q.data,w,h,s,letters);
      assert.deepEqual(q.data,original);
      assert.equal(matte.splitCaption(q.data.slice(4),w,h,s,letters),false);
      return result;
    };
    for(const kind of ['top','bottom','dot'])assert(examine(kind),kind);
    for(const kind of ['clean','off','edge'])assert(!examine(kind),kind);
    assert(!examine('dot','paper'));
  }
});
test('Raised dots need matching stems, matching letters and the same ink',()=>{
  for(const s of [1,2]){
    const w=72*s,h=32*s;
    const measure=(word,extra='')=>{
      const t=image(w,h);
      const block=(x,y,k,m,c)=>{
        for(let u=x*s;u<(x+k)*s;u++)for(let v=y*s;v<(y+m)*s;v++)t.dot(u,v,c);
      };
      for(const x of [7,19,31,43,55,62])block(x,10,3,13);
      block(7,3,3,7);
      block(extra==='off'?37:extra==='two'?19:31,4,extra==='wide'?8:3,extra==='speck'?1:3,extra==='color'?[244,15,24]:undefined);
      if(extra==='two')block(43,4,3,3);
      if(extra==='elsewhere')block(19,4,3,3);
      if(extra==='below')block(52,26,3,3);
      if(extra==='line')block(23,3,23,2);
      return matte.isolatedWord(t.data,w,h,s,true,word);
    };
    const a=measure('editor');
    assert(a);assert.equal(a.y,2);
    assert(a.mask[(5-a.y)*s*s*a.w+(32-a.x)*s],'dot stays with the stem');
    assert(measure('edited'));
    assert(measure('united'));
    assert(measure('finish','two'));
    for(const extra of ['off','wide','speck','color','two','elsewhere','below','line'])
      assert(!measure('editor',extra),extra);
    for(const word of [undefined,'','other','I','3.14','label','use it','☀︎'])
      assert(!measure(word),'no corresponding letter');
  }
});
test('A dot already crossing or inside the word uses up its letter',()=>{
  for(const s of [1,2])for(const y of [8,9,10]){
    const w=72*s,h=36*s,t=image(w,h,[255,255,255]);
    const stroke=(x,y,k,m)=>{
      for(let u=x*s;u<(x+k)*s;u++)for(let v=y*s;v<(y+m)*s;v++)t.dot(u,v,[10,10,10]);
    };
    const fit=word=>matte.isolatedWord(t.data,w,h,s,true,word,true);
    for(const x of [7,22,30,43,55,62])stroke(x,13,3,12);
    stroke(7,5,3,8);stroke(30,10,3,3);
    stroke(22,y,3,y<9?3:2);
    assert(fit('linked'));
    stroke(30,5,3,3);
    assert(!fit('linked'),'one letter cannot own both dots at '+y+' / '+s);
    assert(fit('limits'),'two genuine dots survive');
  }
});
test('A tall word sample leaves the nearby rule, colored mark and lone speck behind',()=>{
  for(const s of [1,2]){
    const w=72*s,h=36*s;
    const measure=kind=>{
      const t=image(w,h);
      const stroke=(x,y,k,m,c)=>{
        for(let u=x*s;u<(x+k)*s;u++)for(let v=y*s;v<(y+m)*s;v++)t.dot(u,v,c);
      };
      for(const x of [7,19,31,43,55,62])stroke(x,11,3,14);
      stroke(7,4,3,7);stroke(31,5,3,3);
      if(kind==='speck')stroke(24,3,1,1);
      if(kind==='mark')stroke(21,1,3,3,[228,37,41]);
      if(kind==='rule')stroke(14,2,28,1);
      if(kind==='connected')stroke(7,1,3,4);
      if(kind==='same')stroke(21,1,3,3);
      if(kind==='shadow')stroke(5,2,14,11,[184,51,128]);
      return matte.isolatedWord(t.data,w,h,s,true,'editor',true);
    };
    const base=measure('clean');assert(base);
    for(const k of ['speck','mark','rule'])assert.deepEqual(measure(k),base,k);
    for(const k of ['same','connected','shadow'])assert(!measure(k),k);
  }
});
test('A multicolor graphic and its caption leave a clean plate, including faint border pixels',()=>{
  for(const s of [1,2]){
    const base=[14,21,25],w=92*s,h=122*s,pad=2*s;
    const t=image(w+2*pad,h+2*pad,base);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const d=Math.hypot(x/s-46,y/s-46);
      if(d<40)t.dot(x+pad,y+pad,y<44*s?[10,54,195]:[232,35,22]);
      else if(d<41)t.dot(x+pad,y+pad,[35,45,53]);
      if(y>=94*s&&y<110*s&&x>17*s&&x<75*s&&x%(5*s)<3*s)t.dot(x+pad,y+pad);
    }
    const run=()=>matte.separate(t.data,w,h,s,'flatGroup'),m=run();
    assert(m);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=4*(y*w+x),j=4*((y+pad)*t.w+x+pad),alpha=m.fg[i+3]/255;
      for(let k=0;k<3;k++){
        assert.equal(m.patch[i+k],base[k]);
        assert(Math.abs(t.data[j+k]-Math.round(m.fg[i+k]*alpha+base[k]*(1-alpha)))<=1);
      }
    }
    t.dot(0,23,[15,21,25]);assert.equal(run(),undefined);
    t.dot(0,23,base);t.data[3]=250;assert.equal(run(),undefined);
    t.data[3]=255;t.dot(pad,42);assert.equal(run(),undefined);
    assert.equal(matte.separate(t.data,w,h,s,'flatMark'),undefined);
  }
});
test('Peer graphics and captions still need matching alignment and blank gutters across detectors',()=>{
  const t=image(260,168),list=[];
  for(const x of [25,147]){
    for(let u=x;u<x+86;u++)for(let v=22;v<108;v++)if(Math.hypot(u-x-42.5,v-64.5)<43)t.dot(u,v);
    for(let u=x+22;u<x+64;u++)for(let v=120;v<134;v++)if((u-x)%5!==0)t.dot(u,v);
    list.push({x,y:22,w:86,h:86,kind:'shape'},{x:x+22,y:120,w:42,h:14,kind:'text'});
  }
  const run=(change={})=>rows.captioned(list.map((o,i)=>i!==2?o:
    {...o,photo:'subject',kind:'image',...change}),reader(t));
  const pairs=run();
  assert.equal(pairs.length,2);
  assert(pairs.every(o=>o.kind==='group'&&o.unit==='navigation'&&o.h>=112));
  const graphics=rows.captioned([list[0],list[2]],reader(t),list);
  assert.equal(graphics.length,2);
  assert(graphics.every(o=>o.name==='Graphic'&&o.h===90&&o.y+o.h<120));
  const mixed=rows.captioned(list.slice(0,3),reader(t),list);
  assert.deepEqual(mixed.map(o=>o.name),['Graphic and caption','Graphic']);
  const ambiguous=[...list,{...list[1],y:list[1].y+6}];
  assert.deepEqual(rows.captioned(list,reader(t),ambiguous),[]);
  assert.deepEqual(rows.captioned(list,reader(t),ambiguous.reverse()),[]);
  for(const tweak of [{photo:'detail'},{manual:true},{clipped:true},{correction:'adjusted'},{x:155},{y:28}])
    assert.deepEqual(run(tweak),[]);
  t.dot(144,69);assert.deepEqual(run(),[]);
});
function adjacentPills({h=36,contrast=176,gap=0,count=3,shape='pill',noise=0,hide=-1,offset=0}={}){
  // Fractional raster coverage at a round edge matters most where two
  // buttons meet. Use the same light surface for all members of this row.
  const widths=[2*h+9,3*h+1,2*h+16,2*h+3].slice(0,count);
  const box=[],words=[],width=widths.reduce((s,w)=>s+w,0)+(count-1)*gap;
  const t=image(36+width,36+h,[41,50,47]);
  const ink=a=>[41,50,47].map(v=>Math.round(v+a*contrast));
  let x=18,y=18;
  for(let j=0;j<count;j++){
    const w=widths[j];
    box.push([x,y,w,h]);
    const label={photo:'word',x:x+Math.round(w*.26)+offset,y:y+Math.round(h*.32),
      w:Math.round(w*.48),h:Math.round(h*.36)};
    if(j!==hide)words.push(label);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      let radius=h/2;
      const edge=shape==='single'?Math.max(radius-(x+u-18)-.5,x+u-18+.5-width+radius,0):
        Math.max(radius-u-.5,u+.5-w+radius,0);
      const d=shape==='rail'?1:Math.min(1,Math.max(0,radius+.5-Math.hypot(edge,v+.5-radius)));
      let c=ink(d);
      if(x+u>=label.x&&x+u<label.x+label.w&&y+v>=label.y&&y+v<label.y+label.h&&u%4<2)c=[8,8,8];
      if(noise&&v%11===1)c=c.map(a=>a+noise);
      t.dot(x+u,y+v,c);
    }
    x+=w+gap;
  }
  return {box,t,words,run:()=>faces.frames(words,reader(t),t.w,t.h).sort((a,b)=>a.x-b.x)};
}
test('Touching fills need two separate rounded contours, including the shared tangent',()=>{
  for(const [h,gap,contrast,count] of [[24,0,168,2],[32,0,20,3],[37,0,138,4],[46,1,65,3],[52,2,160,2]]){
    const {box,run}=adjacentPills({h,gap,contrast,count});
    const got=run();
    assert.deepEqual(got.map(o=>[o.x,o.y,o.w,o.h]),box,'separate faces '+[h,gap,contrast,count]);
    assert(got.every(o=>o.measuredFrame&&o.unit==='control'&&o.kind==='button'));
    assert(got.every((o,i)=>!i||got[i-1].x+got[i-1].w<=o.x));
  }
});
test('No new divisions from a single rim, flat track, clipped face or a stray word',()=>{
  for(const settings of [{shape:'rail'},{shape:'single'},{count:2,hide:0},{offset:35},
                        {count:1},{contrast:3}]){
    const {run}=adjacentPills(settings);
    assert.equal(run().length,0,JSON.stringify(settings));
  }
  const {words,t}=adjacentPills({count:2});
  t.data[3]=0;assert.deepEqual(faces.frames(words,reader(t),t.w,t.h),[]);
});
test('An overlapping first pass must remeasure both ends of every neighboring pill',()=>{
  for(const setting of [{},{count:4,h:28},{count:2,h:54},{count:2,h:46,gap:1}]){
    const {t,box}=adjacentPills(setting);
    const rough=box.map(([x,y,w,h],i)=>Object.freeze({kind:'button',unit:'control',name:'Button',
      x:x-(i?1:0),y,w:w+Number(i>0)+Number(i<box.length-1),h}));
    const input=Object.freeze(rough.slice().reverse());
    const crops=[];
    const result=faces.refineRows(input,a=>{crops.push(a);return reader(t)(a)},t.w,t.h);
    assert.deepEqual(result.map(o=>[o.x,o.y,o.w,o.h]),box.slice().reverse());
    assert.equal(crops.length,1);
    assert(result.every(o=>o.tangent&&o.measuredFrame&&o.seam));
    assert(result.every(o=>o.label?.photo==='word'&&o.label.x>o.x&&o.label.w<o.w));
    assert(!result[0].seam.right&&!result.at(-1).seam.left);
    assert.equal(result[0].seam.left.gap,setting.gap||0);
    assert.equal(faces.refineRows(input,()=>null,t.w,t.h),input);
    assert.equal(faces.refineRows(result,()=>assert.fail('already measured'),t.w,t.h),result);
  }
});
test('A row of ink can recover faint independent faces without dividing a shared surface',()=>{
  for(const settings of [{contrast:17},{shape:'rail'},{shape:'single'},{contrast:3},{count:2,hide:1},{offset:33},{gap:-11}]){
    const {t,box,words}=adjacentPills(settings),ink=words.map(({x,y,w,h})=>({kind:'text',x,y,w,h}));
    const output=faces.refineRows(ink,reader(t),t.w,t.h);
    if(settings.contrast===17){
      assert.deepEqual(output.filter(o=>o.tangent).map(o=>[o.x,o.y,o.w,o.h]),box);
      assert(ink.every(o=>output.includes(o)));
    }else assert.equal(output,ink,JSON.stringify(settings));
  }
});
test('A partial outline or a split mark at any edge needs review, while a clean stroke can move',()=>{
  const {splitStroke}=require('../app/backdrop.js');
  for(const s of [1,2])for(const light of [false,true])for(const side of [0,1,2,3]){
    const w=214*s,h=44*s,p=5*s,dim=[w,h,w,h];
    const paper=light?[243,242,241]:[18,19,23],ink=light?[224,222,221]:[181,200,223];
    const point=(n,i,d)=>[[i,d],[w-1-d,i],[i,h-1-d],[d,i]][n].map(v=>v+p);
    const run=(offset,mark,strip=false)=>{
      const t=image(w+2*p,h+2*p,paper);
      for(let n=0;n<(strip?1:4);n++)for(let i=0;i<dim[n];i++)for(let v=0;v<s;v++){
        t.dot(...point(n,i,v+(n===side?offset:0)),ink);
      }
      if(mark)for(let j=-p;j<mark;j++)t.dot(...point(side,Math.floor(dim[side]*.34),j),[195,15,21]);
      return splitStroke(t.data,w,h,s);
    };
    assert(!run(0));
    assert(!run(s));
    assert(run(1-2*s));
    assert(!run(-s,0,true),'an unframed rule is not a button');
    assert(run(0,1));
    assert(!run(0,-1),'a clear gap does not own a neighbor');
  }
});
test('Stacked outline masks keep focus, lettering and the open gap separate on normal and Retina displays',()=>{
  const {strokeFrame}=require('../app/backdrop.js');
  for(const s of [1,2])for(const focus of [false,true]){
    const extra=focus?4:0,w=(184+2*extra)*s,h=(42+2*extra)*s;
    const paper=[250,247,241],accent=[89,130,251],rim=[219,216,210];
    const frame=image(w+4,h+4,paper);
    const paint=(x,y,c)=>frame.dot(2+x,2+y,c);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const d=Math.min(x,w-1-x,y,h-1-y);
      if(focus&&d<2*s)paint(x,y,accent);
      if(d>=extra*s&&d<(extra+1)*s)paint(x,y,rim);
      if(Math.abs(x-w/2)<31*s&&Math.abs(y-h/2)<7*s&&x%(6*s)<3*s)paint(x,y,[16,24,36]);
    }
    const read=()=>strokeFrame(frame.data,w,h,s);
    const result=read();assert(result);
    assert.equal(result.frameWidth,184);assert.equal(result.floor,0);assert.equal(result.focus,focus);
    assert.equal(result.inset,focus?undefined:1);
    assert.equal(result.mask[(h/2)*w],1);assert.equal(result.mask[(h/2)*w+w/2],1);
    if(focus)assert.equal(result.mask[(h/2)*w+3*s],0);
    assert.throws(()=>result.render(-1));assert.throws(()=>result.render(101));
    for(const [x,y] of [[-1,10*s],[w,18*s],[52*s,7*s]]){
      paint(x,y,accent);assert.equal(read(),undefined);paint(x,y,paper);
    }
    for(let m=0;m<s;m++)paint(10*s,extra*s+m,paper);
    assert.equal(read(),undefined,'broken contour cannot close the interior');
    for(let m=0;m<s;m++)paint(10*s,extra*s+m,rim);
    assert(read());frame.data[3]=212;assert.equal(read(),undefined);
    assert.equal(strokeFrame(frame.data.subarray(4),w,h,s),undefined);
  }
});
test('Matching thin split borders require evidence at every corner',()=>{
  const {strokeFrame}=require('../app/backdrop.js');
  const w=192,h=42,base=[244,244,244],line=[149,149,149],peak=[92,92,92];
  const frame=image(w+4,h+4,base),mark=(x,y,c)=>frame.dot(x+2,y+2,c);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(Math.min(x,y,w-1-x,h-1-y)<2)mark(x,y,line);
    if(Math.abs(x-w/2)<23&&Math.abs(y-h/2)<6&&x%4<2)mark(x,y,[30,30,30]);
  }
  const read=()=>strokeFrame(frame.data,w,h,1);
  assert.equal(read().inset,2,'ordinary two-pixel border');
  mark(2,1,peak);assert(!read(),'one accent cannot change the entire opacity');
  for(const u of [2,w-3])for(const v of [1,h-2])mark(u,v,peak);
  assert(!read(),'four dark accents cannot prove radius or transparency');
  mark(w-3,h-2,[92,20,20]);assert(!read(),'different color');
  for(const u of [2,w-3])for(const v of [1,h-2])mark(u,v,line);
  for(let i=0;i<2;i++)for(let j=0;j<2;j++)
    for(const u of [i,w-1-i])for(const v of [j,h-1-j])mark(u,v,peak);
  assert(read(),'a perfectly uniform set of square joints can stay opaque');
  mark(1,1,line);
  assert(!read(),'joints with a different footprint do not qualify');
  mark(1,1,peak);mark(0,h-1,[51,124,230]);
  assert(!read(),'joints with unequal colors do not qualify');
});
test('A disconnected mark inside any rounded corner stays on the original page',()=>{
  const {strokeFrame}=require('../app/backdrop.js');
  for(const s of [1,2]){
    const w=180*s,h=44*s,r=16*s,paper=[255,255,255],ink=[25,25,25];
    const tile=image(w+4,h+4,paper);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const d=Math.hypot(Math.max(0,r-Math.min(x+.5,w-x-.5)),Math.max(0,r-Math.min(y+.5,h-y-.5)));
      if(d<=r&&d>r-s||Math.abs(x-w/2)<20*s&&Math.abs(y-h/2)<5*s)tile.dot(2+x,2+y,ink);
    }
    const read=()=>strokeFrame(tile.data,w,h,s);
    for(const l of [2,w+2-2*s])for(const t of [2,h+2-2*s]){
      const mark=color=>{
        for(let y=t;y<t+2*s;y++)for(let x=l;x<l+2*s;x++)tile.dot(x,y,color);
      };
      assert(read(),'the clean twin must remain editable');
      mark(ink);assert(!read(),'a detached mark cannot move with the outline');
      mark(paper);
    }
  }
});
test('A dense capture still checks short rows near its bottom within the original pixel budget',()=>{
  const {t,words,box}=adjacentPills({h:44}),dx=100,dy=870;
  const anchors=Array.from({length:7},(_,i)=>({x:36,y:60+i*112,w:51,h:16,photo:'word'}));
  const last=words.map(a=>({...a,x:a.x+dx,y:a.y+dy}));
  const sizes=[];
  function read({x,y,w,h}){
    sizes.push(w*h);
    const data=new Uint8ClampedArray(4*w*h).fill(255);
    for(let v=Math.max(y,dy);v<Math.min(y+h,dy+t.h);v++){
      const l=Math.max(x,dx),end=Math.min(x+w,dx+t.w);
      if(end<=l)continue;
      const j=(v-dy)*t.w+l-dx;
      data.set(t.data.subarray(j*4,(j+end-l)*4),((v-y)*w+l-x)*4);
    }
    return {x,y,w,h,data};
  }
  const result=faces.frames(anchors.concat(last),read,900,960);
  assert.deepEqual(result.map(o=>[o.x-dx,o.y-dy,o.w,o.h]),box);
  assert.equal(sizes.filter(n=>n===700*154).length,7);
  assert(sizes.reduce((a,b)=>a+b)<=860000);
  const ink=last.map(o=>({...o,kind:'text'}));
  assert.equal(faces.refineRows(ink,()=>assert.fail('over budget'),900,960,2000),ink);
});
test('Faint coverage just beyond the strong edge belongs to the curve, a continuous rule does not',()=>{
  const {box,t,run}=adjacentPills({h:28});
  for(const [x,y,w,h] of box){
    for(let i=x+14;i<x+w-14;i++)t.dot(i,y-1,[85,94,91]);
    for(let i=x;i<x+w;i++)t.dot(i,y+h,[85,94,91]);
  }
  assert.deepEqual(run().map(o=>[o.x,o.y,o.w,o.h]),box.map(([x,y,w,h])=>[x,y-1,w,h+1]));
  for(const [x,y,w] of box)t.dot(x+Math.floor(w/2),y-2,[105,103,105]);
  assert.deepEqual(run().map(o=>[o.x,o.y,o.w,o.h]),box);
});
test('The second look respects complex surfaces, immutable rows and a fixed sampling budget',()=>{
  const {box,t,words}=adjacentPills({count:2});
  const raw=box.map(([x,y,w,h])=>({kind:'button',unit:'control',x:x-1,y,w:w+2,h}));
  const ink=words.map(a=>({...a,kind:'text'}));
  for(const prop of [{surface:{}},{segment:{}},{track:{}},{clipped:true},{unit:'tab'},{background:true},{label:ink[0]}]){
    const list=[...ink,raw[0],{...raw[1],...prop}];
    assert.equal(faces.refineRows(list,reader(t),t.w,t.h),list);
  }
  const dense=Array.from({length:120},(_,i)=>raw.map(a=>({...a,y:160*i+9}))).flat();
  let calls=0,pixels=0;
  const sample=({w,h})=>{calls++;pixels+=w*h};
  assert.equal(faces.refineRows(dense,sample,1920,19900),dense);
  assert(calls>0&&calls<=6&&pixels<=120000);
});
test('The only seam allowed in a blank surround is the measured neighboring curve',()=>{
  const {t,run}=adjacentPills(),buttons=run();
  for(const candidate of buttons){
    const {x,y,w,h,seam}=candidate;
    const sample=reader(t)({x:x-2,y:y-2,w:w+4,h:h+4});
    const base=()=>faces.flatSeam(sample.data,w,h,1,seam);
    assert.deepEqual(base(),[41,50,47]);
    // A line through either side, a color crossing the top, and a
    // translucent pixel all invalidate the otherwise plausible repair.
    for(const [u,v,pixel]of [[0,7,[7,10,29,255]],[w+2,4,[80,65,35,255]],
      [5,0,[12,203,11,255]],[12,h+2,[41,50,47,51]],[w+3,h/2+2,[55,13,76,255]]]){
      const at=4*((w+4)*v+u);
      const original=sample.data.slice(at,at+4);
      sample.data.set(pixel,at);assert.equal(base(),undefined);
      sample.data.set(original,at);
    }
    assert.deepEqual(base(),[41,50,47]);
    assert.equal(faces.flatSeam(sample.data,w,h,1,{}),undefined);
    assert.equal(faces.flatSeam(sample.data,w-1,h,1,seam),undefined);
  }
});
test('A menu and action can share a seam only with two measured solid fills',()=>{
  const bg=[31,32,36],orange=[184,62,14],cream=[237,239,231];
  const t=image(192,76,bg),sample=reader(t);
  const a={x:16,y:18,w:102,h:40,arc:true,closed:true};
  const z={x:118,y:18,w:40,h:40,signal:'disk',kind:'button'};
  for(const o of [a,z])for(let v=0;v<40;v++)for(let u=0;u<o.w;u++){
    if(Math.hypot(Math.max(0,19.5-u,u+.5-o.w+20),v-19.5)<20)t.dot(o.x+u,o.y+v,o===a?orange:cream);
  }
  const pair=faces.menuSeam(a,z,sample);
  assert.deepEqual(pair[0].seam.right.tone,cream);
  assert.deepEqual(pair[1].seam.left.tone,orange);
  assert.equal(a.tangent,undefined);assert.equal(z.tangent,undefined);
  const flat=()=>pair.map(o=>faces.flatSeam(sample({x:o.x-2,y:o.y-2,w:o.w+4,h:o.h+4}).data,o.w,o.h,1,o.seam));
  assert.deepEqual(flat(),[bg,bg]);
  t.dot(132,16,[10,51,64]);assert.deepEqual(flat(),[bg,undefined]);
  for(const patch of [{ring:true},{halo:1},{x:117},{w:39},{y:31},{kind:'group'}])
    assert.equal(faces.menuSeam(a,{...z,...patch},sample),undefined);
  t.dot(138,20,[42,35,19]);
  assert.equal(faces.menuSeam(a,z,sample),undefined);
});
test('A verified flat rim blends into its new color and keeps all the original ink',()=>{
  const base=[41,50,47],other=[221,37,21];
  for(const s of [1,2]){
    const {t,run}=adjacentPills({h:36*s});
    for(const o of run()){
      const {w,h,tone}=o,d=reader(t)(o).data,raw=d.slice();
      assert(faces.unblendRim(d,w,h,s,base,tone));
      let partial=0;
      for(let i=0;i<d.length;i+=4){
        const alpha=d[i+3]/255;
        if(alpha>0&&alpha<1)partial++;
        for(let k=0;k<3;k++){
          assert(Math.abs(raw[i+k]-Math.round(d[i+k]*alpha+base[k]*(1-alpha)))<=1);
          if(raw[i+k]===8)assert.equal(d[i+k],8);
          if(alpha>0&&alpha<1){
            const covered=(raw[i+k]-base[k])/(tone[k]-base[k]);
            assert(Math.abs(d[i+k]*alpha+other[k]*(1-alpha)-tone[k]*covered-other[k]*(1-covered))<=1);
          }
        }
      }
      assert(partial>=h);
      for(const px of [[73,217,62,255],[41,50,47,120]]){
        const invalid=raw.slice();invalid.set(px,invalid.length-4);
        const before=invalid.slice();
        assert.equal(faces.unblendRim(invalid,w,h,s,base,tone),undefined);
        assert.deepEqual(invalid,before);
      }
    }
  }
});
test('Measured arcs survive retina samples and reverse button order',()=>{
  const {box,t,words}=adjacentPills({h:80,count:2});
  const result=faces.frames(words.slice().reverse(),reader(t),t.w,t.h);
  assert.deepEqual(result.map(a=>[a.x,a.y,a.w,a.h]),box);
});

test('Only independently measured adjoining buttons can be clipped on copy',()=>{
  const a=adjacentPills().run()[0],{w,h}=a;
  const rgba=image(w,h,[255,107,16]).data;
  for(const patch of [{manual:true},{correction:true},{kind:'shape'},{tangent:false},
     {surface:{}},{background:{}},{measuredFrame:false},{seam:{}},{seam:null}]){
    const out=rgba.slice();
    assert.equal(faces.clipCopy({...a,...patch},out,w,h),undefined);
    assert.deepEqual(out,rgba);
  }
  for(const [x,y] of [[w-1,h],[w,16],[0,h],[w,h+1],[w+.1,h]]){
    assert.equal(faces.clipCopy(a,rgba.slice(),x,y),undefined);
  }
});
test('Detached button silhouettes remove photo corners and keep interiors and edge coverage',()=>{
  for(const h of [27,38,41,72]){
    const a=adjacentPills({h}).run()[0],w=a.w,r=h/2;
    const source=image(w,h,(u,v)=>[u%255,v%255,138]).data;
    const at=(u,v)=>4*(u+v*w);
    const copy=source.slice();assert(faces.clipCopy(a,copy,w,h));
    let partial=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const d=Math.hypot(Math.max(0,r-u-.5,u+.5-w+r),v+.5-r)-r;
      const i=at(u,v);
      if(d>=.75)assert.equal(copy[i+3],0);
      if(d<=-.75)for(let c=0;c<4;c++)assert.equal(copy[i+c],source[i+c]);
      if(copy[i+3]>0&&copy[i+3]<255){
        assert(Math.abs(d)<.75);partial++;
        assert.equal(copy[i+3],copy[at(w-1-u,v)+3]);
        assert.equal(copy[i+3],copy[at(u,h-1-v)+3]);
      }
    }
    assert(partial>h);
    const hollow=source.slice();
    for(let i=3;i<hollow.length;i+=4)hollow[i]=i%8===3?0:160;
    const out=hollow.slice();assert(faces.clipCopy(a,out,w,h));
    for(let i=3;i<hollow.length;i+=4)assert(out[i]<=hollow[i]);
  }
});

function rampIcon(s,bad){
  const w=28*s,p=2*s,W=w+p*2;
  const tone=(x,y)=>[24+x*.28/s,61+y*.33/s,112+(x+y)*.16/s].map(Math.round);
  const data=new Uint8ClampedArray(4*W*W);
  for(let y=0;y<W;y++)for(let x=0;x<W;x++){
    const dx=Math.abs(x+.5-W/2),dy=Math.abs(y+.5-W/2);
    const ink=Math.hypot(dx,dy)<13*s&&!(dx<3*s&&dy<3*s);
    const rgb=ink?[224,215,36]:bad==='flat'?[24,61,112]:tone(x,y);
    data.set([...rgb,255],4*(y*W+x));
  }
  if(bad==='stripe')for(let y=0;y<W;y++)data[4*(y*W+1)]=66;
  if(bad==='extra')data[4*(W/2*W+W/2)]=203;
  if(bad==='alpha')data[3]=254;
  return {w,tone,p,parts:matte.shadedIcon(data,w,w,s)};
}
test('Shaded marks recover a hollow action against a measured two-axis slope',()=>{
  for(const s of [1,2]){
    const {w,tone,p,parts}=rampIcon(s);
    assert(parts);assert.equal(parts.ink,'#e0d724');
    assert(parts.fg[4*(w/2*w+w/2)+3]<=2);
    assert.equal(parts.fg[4*(w/2*w+6*s)+3],255);
    for(let y=0;y<w;y++)for(let x=0;x<w;x++){
      const i=4*(y*w+x);
      assert.equal(parts.patch[i+3],255);
      tone(x+p,y+p).forEach((v,k)=>assert(Math.abs(parts.patch[i+k]-v)<=1));
    }
    for(const bad of ['stripe','extra','flat','alpha'])assert.equal(rampIcon(s,bad).parts,undefined,bad);
  }
});
test('An opaque gray stroke survives moving a shaded black icon onto black',()=>{
  for(const s of [1,2]){
    const w=16*s,p=2*s,W=w+2*p;
    const d=image(W,W,(x,y)=>{
      const u=(x-p)/s,v=(y-p)/s;
      const value=u>=5&&u<11&&v>=7&&v<9?112:
        u>=1&&u<14&&v>=1&&v<15?20:Math.round(205+x*.3/s);
      return [value,value,value];
    }).data;
    const part=matte.shadedIcon(d,w,w,s);
    assert(part);
    const j=4*(8*s*w+8*s);
    assert.deepEqual(Array.from(part.fg.slice(j,j+4)),[112,112,112,255]);
    d.set([20,20,20,255],4*((8*s+p)*W+15*s+p));
    assert.equal(matte.shadedIcon(d,w,w,s),undefined);
  }
});

test('Tight mark repair is restricted to compact suggested image masks on import',()=>{
  const doc=kd.demo(),board=kd.board('Sample',360,200),src='data:image/png;base64,iVBORw0KGgo=';
  const source=kd.object('image','Source',0,0,360,200,{role:'source',lock:true,src});
  board.capture={source:'manual',scale:2,width:360,height:200,pixelWidth:720,pixelHeight:400,ref:'test',digest:null};
  const lift={method:'suggested',kind:'image',x:12,y:26,w:32,h:32,source:source.id,
    fill:'#222222',repair:false,estimated:true,tightMark:true,photoMask:Buffer.alloc(512,255).toString('base64')};
  const o=kd.object('image','Icon',26,54,32,32,{src,lift});
  board.items=[source,o];doc.boards=[board];
  assert.doesNotThrow(()=>kd.validate(kd.clone(doc)));
  for(const change of [{method:'manual'},{tightMark:1},{kind:'text'},{detail:true},
    {photoMask:undefined},{w:96,photoMask:Buffer.alloc(1536,255).toString('base64')}]){
    o.lift={...lift,...change};
    assert.throws(()=>kd.validate(kd.clone(doc)));
  }
});

test('Card exchanges remain scoped to the capture after a save and fall back when edited',()=>{
  const changes=require('../app/changes.js');
  const doc=kd.demo(),b=kd.board('Grid',360,200),src='data:image/png;base64,iVBORw0KGgo=';
  const s=kd.object('image','Source',0,0,360,200,{role:'source',lock:true,src});
  b.capture={source:'manual',scale:2,width:360,height:200,pixelWidth:720,pixelHeight:400,ref:'test',digest:null};
  const card=(x,dest)=>kd.object('image','Card',dest,10,104,104,{src,stretch:true,
    cardOrigin:{source:s.id,x,y:10,w:104,h:104}});
  const a=card(8,114),p=card(114,8);
  b.items=[s,a,p];doc.boards=[b];
  const saved=kd.validate(kd.clone(doc)).boards[0];
  const prompt=board=>changes.describe(board,null,360,{compact:true});
  assert.equal((prompt(saved).match(/Swap the two whole cards/g)||[]).length,1);
  assert.match(prompt(saved),/\(8, 10\) and \(114, 10\)/);
  for(const change of [{x:7},{h:100},{r:90},{hidden:true},{opacity:.5},{stretch:false}]){
    const modified=kd.clone(saved);Object.assign(modified.items[2],change);
    assert.doesNotMatch(prompt(modified),/Swap the two whole cards/);
    assert.match(prompt(modified),/Place a copy of the original card/);
  }
  for(const change of [{x:-1},{w:0},{x:3.5},{y:104},{h:191},{source:'other'},{w:Infinity}]){
    const modified=kd.clone(doc);Object.assign(modified.boards[0].items[1].cardOrigin,change);
    assert.throws(()=>kd.validate(modified));
  }
});

test('flat composite symbols carry every color and small letter with a clear gap at both scales',()=>{
  for(const s of [1,2]){
    const w=68*s,h=21*s,p=2*s,paper=[249,250,252],q=image(w+2*p,h+2*p,paper);
    const ink=(x,y,c)=>q.dot(x+p,y+p,c);
    for(let y=3*s;y<18*s;y++)for(let x=3*s;x<22*s;x++){
      if(y%4===0)continue;
      ink(x,y,x<11*s&&y<10*s?[19,61,131]:[224,29,16]);
    }
    for(let x=28*s;x<64*s;x+=4*s)for(let y=6*s;y<16*s;y++){
      ink(x,y,[0,0,0]);ink(x+1,y,x>52*s?[215,217,216]:[94,95,96]);
    }
    const old=matte.separate(q.data,w,h,s,'mark');
    const cut=matte.separate(q.data,w,h,s,'flatMark');assert.ok(cut);
    assert.deepEqual(matte.separate(q.data,w,h,s,'mark'),old);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*(y*w+x),a=cut.fg[j+3]/255,k=4*((y+p)*(w+2*p)+x+p);
      assert.equal(cut.patch[j+3],255);
      for(let u=0;u<3;u++){
        assert.equal(cut.patch[j+u],paper[u]);
        assert.ok(Math.abs(a*cut.fg[j+u]+(1-a)*paper[u]-q.data[k+u])<=1);
      }
      if(x>=22*s&&x<28*s)assert.equal(a,0);
    }
    ink(w-1,4*s,[36,16,253]);assert.equal(matte.separate(q.data,w,h,s,'flatMark'),undefined);
    ink(w-1,4*s,paper);ink(-1,5*s,[236,242,249]);
    assert.equal(matte.separate(q.data,w,h,s,'flatMark'),undefined);
    ink(-1,5*s,paper);q.data[3]=0;
    assert.equal(matte.separate(q.data,w,h,s,'flatMark'),undefined);
  }
});

test('a saved composite mark protects ordered interior gaps and never widens an earlier matte',()=>{
  const doc=kd.demo(),board=kd.board('Label',360,200),src='data:image/png;base64,iVBORw0KGgo=';
  const source=kd.object('image','Source',0,0,360,200,{role:'source',lock:true,src});
  board.capture={source:'manual',scale:2,width:360,height:200,pixelWidth:720,pixelHeight:400,ref:'test',digest:null};
  const lift={method:'suggested',kind:'group',x:12,y:24,w:115,h:22,source:source.id,
    fill:'#273b57',repair:false,estimated:true,matte:'flatMark',wordGaps:[[23,32],[68,75]]};
  const o=kd.object('image','Label',20,88,115,22,{src,lift});
  board.items=[source,o];doc.boards=[board];
  const verify=()=>kd.validate(kd.clone(doc));
  assert.doesNotThrow(verify);
  for(const wordGaps of [[],[[]],[[2,4]],[[8,24],[23,36]],[[2,11],[11,14]],[[9,2]],[[9,114]],[[5,13.5]],[[5,13,16]],'invalid']){
    o.lift={...lift,wordGaps};assert.throws(verify);
  }
  o.lift={...lift,matte:'mark'};assert.throws(verify);
  o.lift={...lift,matte:'flatSymbol',w:24,h:24};assert.throws(verify);
  delete o.lift.wordGaps;assert.doesNotThrow(verify);
  o.lift.matte='thinInk';assert.doesNotThrow(verify);
  for(const size of [[6,14],[7,7],[41,18],[17,41]]){
    [o.lift.w,o.lift.h]=size;assert.throws(verify);
  }
  o.lift={...lift,matte:'flatSymbol',w:24,h:24};
  delete o.lift.wordGaps;assert.doesNotThrow(verify);
  for(const size of [[10,10],[75,75],[15,31],[30,10]]){
    [o.lift.w,o.lift.h]=size;assert.throws(verify);
  }
});

test('a row of colored symbols stays in separate complete frames and protects the next mark',()=>{
  const w=184,h=49,im=image(w,h,[242,243,247]),items=[];
  for(const l of [12,54,96,138]){
    for(let y=10;y<37;y++)for(let x=l;x<l+27;x++){
      im.dot(x,y,x<l+17?[166,18,46]:[40,135,120]);
    }
    items.push({x:l+2,y:10,w:11,h:27,photo:'subject',kind:'image'});
  }
  const read=({x,y,w,h})=>{
    const q=image(w,h);q.x=x;q.y=y;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const at=4*((j+y)*im.w+i+x);q.dot(i,j,im.data.slice(at,at+3));
    }
    return q;
  };
  const box={x:5,y:5,w:125,h:37},parts=items.slice(0,2);
  const full=rows.artworkStrip(box,parts,read);
  assert.deepEqual(full.map(a=>[a.x,a.y,a.w,a.h,a.fullSymbol]),[[10,8,31,31,true],[52,8,31,31,true],[94,8,31,31,true]]);
  assert.equal(rows.artworkStrip(box,[items[0]],read),undefined);
  assert.equal(rows.artworkStrip(box,[...parts,{...items[0],id:'alreadyMoved'}],read),undefined);
  assert.equal(rows.artworkStrip({...box,w:108},parts,read),undefined);
  im.dot(13,5,[26,78,200]);
  assert.equal(rows.artworkStrip(box,parts,read),undefined);
  for(let y=0;y<im.h;y++)for(let x=0;x<im.w;x++)
    if(y<9||y>=38)im.dot(x,y,x%2?[116,140,92]:[38,39,33]);
  assert(rows.artworkStrip(box,parts,read).every(o=>o.roughStrip));
});

test('a narrow graphic keeps a three-column gap and a crossing rule requires review',()=>{
  const bg=[26,35,45],w=99,h=42,q=image(w,h,bg);
  for(let y=5;y<37;y++)for(let x=4;x<25;x++)q.dot(x,y,x<15?[61,160,187]:[231,145,49]);
  for(let x=28;x<85;x+=8)for(let y=12;y<30;y++)for(let k=0;k<3;k++)q.dot(x+k,y);
  const a={x:4,y:5,w:21,h:32,kind:'image',photo:'subject'};
  const b={x:28,y:12,w:59,h:18,kind:'text',photo:'word'};
  const strip=()=>rows.artworkStrip({x:0,y:0,w,h},[a,b],()=>q);
  const r=strip();assert.equal(r.length,2);assert.equal(r[0].fullSymbol,true);
  assert.equal(r[0].x+r[0].w,26);assert.equal(r[1].x,27);
  for(let y=0;y<h;y++)for(let x=13;x<16;x++)q.dot(x,y,[76,66,183]);
  const risk=strip();assert.equal(risk[0].roughStrip,a);assert.equal(risk[1],b);
});

test('A one-pixel repair halo can meet an intact border only on observed solid paper',()=>{
  const w=40,h=16,bg=[245,233,221],q=image(w,h,bg);
  const mask=new Uint8Array(w*h),support=new Uint8Array(w*h);
  for(let x=1;x<w-1;x++)for(let y=1;y<h-1;y++){
    if(x%5>2)continue;
    q.dot(x,y,[12,21,36]);
    mask[y*w+x]=1;
    for(let j=y-1;j<=y+1;j++)support.fill(1,j*w+x-1,j*w+x+2);
  }
  const read=()=>matte.wordPaper(q.data,w,h,mask,support);
  assert.deepEqual(Array.from(read()),bg);
  q.dot(3,5,[244,232,220]);assert.deepEqual(Array.from(read()),bg);
  q.dot(3,5,[241,232,220]);assert.equal(read(),undefined);
  q.dot(3,5,bg);mask[w]=1;assert.equal(read(),undefined);
  mask[w]=0;q.dot(0,1,[244,233,221]);assert.equal(read(),undefined);
});
test('unowned color in the padding cannot tint the new paper estimate',()=>{
  for(const s of [1,2]){
    const w=47*s,h=21*s,bg=[222,231,236],q=image(w,h,bg);
    const mask=new Uint8Array(w*h),support=new Uint8Array(w*h);
    for(let y=4*s;y<16*s;y++)for(let x=4*s;x<40*s;x++){
      if(x%(8*s)>2*s)continue;
      q.dot(x,y,[21,40,47]);mask[y*w+x]=1;
      for(let j=y-1;j<=y+1;j++)for(let i=x-1;i<=x+1;i++)support[j*w+i]=1;
    }
    const read=()=>matte.wordPaper(q.data,w,h,mask,support);
    assert.equal(read(),undefined);
    for(let y=3*s;y<h-2*s;y++)q.dot(w-2*s,y,[116,32,44]);
    assert.deepEqual(Array.from(read()),bg);
    assert.equal(mask[7*s*w+8*s],1);q.dot(8*s,7*s,[11,99,245]);assert.equal(read(),undefined);
    q.dot(8*s,7*s,[21,40,47]);
    for(let y=0;y<h;y++)q.dot(20*s,y,[217,227,234]);
    assert.equal(read(),undefined);
  }
});

test('tinted controls separate their caption and reject unexplained strokes on a varying field',()=>{
  const back=require('../app/backdrop.js');
  for(const s of [1,2]){
    const w=122*s,h=42*s;
    const ground=image(w,h,(x,y)=>[22+Math.floor(x/s*.37),36+Math.floor(y/s*.58),55+Math.floor(x/s*.31)]);
    const data=ground.data.slice(),base=ground.data;
    const face=[190,211,228],ink=[23,31,22];
    for(let i=0;i<w*h;i++){
      const u=(i%w+.5)/s,v=(Math.floor(i/w)+.5)/s;
      const z=21-Math.hypot(Math.max(0,21-u,u-101),v-21);
      const cover=Math.max(0,Math.min(1,z*s+.5))*.4;
      const glyph=v>15&&v<27&&u>40&&u<82&&u%8<4;
      for(let k=0;k<3;k++)data[4*i+k]=glyph?ink[k]:cover*face[k]+(1-cover)*base[4*i+k];
    }
    const a=back.material(w,h,s,data,base);
    assert.ok(a);assert.ok(Math.abs(a.tint-40)<=1);
    assert.equal(a.pixels[3],0);
    assert.equal(a.pixels[4*(w*20*s+42*s)+3],255);
    for(let i=0;i<w*h;i++){
      const a1=a.pixels[4*i+3]/255;
      for(let k=0;k<3;k++)assert.ok(Math.abs(a.pixels[4*i+k]*a1+base[4*i+k]*(1-a1)-data[4*i+k])<=2);
    }
    const evidence={};
    for(let y=16*s;y<24*s;y++)data.set([230,12,116,255],4*(y*w+52*s));
    assert.equal(back.material(w,h,s,data,base,false,evidence),undefined);
    assert.equal(evidence.transmits,true);
    data[3]=0;assert.equal(back.material(w,h,s,data,base),undefined);
  }
});

test('one ink on flat paper retains faint fringes and refuses secondary pigment',()=>{
  for(const s of [1,2]){
    const w=15*s,h=22*s,pad=2*s,paper=[255,255,255],ink=[45,51,57];
    const q=image(w+2*pad,h+2*pad,paper);
    const put=(x,y,c)=>q.dot(x+pad,y+pad,c);
    for(let y=2*s;y<h-2*s;y++)for(let x=4*s;x<7*s;x++)put(x,y,ink);
    put(4*s-1,4*s,[251,251,251]);put(7*s,6*s,[150,153,156]);
    const layer=matte.separate(q.data,w,h,s,'thinInk');
    assert(layer);assert.equal(layer.ink,'#2d3339');
    const j=4*(4*s*w+4*s-1);assert(layer.fg[j+3]>0&&layer.fg[j+3]<9);
    assert.equal(layer.patch[j],255);
    for(let k=0;k<3;k++){
      const a=layer.fg[j+3]/255;
      assert(Math.abs(251-(layer.patch[j+k]*(1-a)+layer.fg[j+k]*a))<1);
    }
    for(const [x,y,v] of [[0,3*s,ink],[-1,6*s,ink],[w-1,8*s,ink],[8*s,5*s,[4,99,22]]]){
      put(x,y,v);assert.equal(matte.separate(q.data,w,h,s,'thinInk'),undefined);put(x,y,paper);
    }
    q.data[3]=229;assert.equal(matte.separate(q.data,w,h,s,'thinInk'),undefined);
  }
});

test('an isolated icon handoff keeps nearby labels in place',()=>{
  const changes=require('../app/changes.js');
  const doc=kd.demo(),b=kd.board('Icons',360,200),src='data:image/png;base64,iVBORw0KGgo=';
  const source=kd.object('image','Source',0,0,360,200,{role:'source',lock:true,src});
  b.capture={source:'manual',scale:2,width:360,height:200,pixelWidth:720,pixelHeight:400,ref:'test',digest:null};
  const lift={method:'suggested',kind:'group',x:64,y:52,w:14,h:22,source:source.id,
    fill:'#283147',repair:false,estimated:true,matte:'thinInk'};
  b.items=[source,kd.object('image','Chevron',108,52,14,22,{src,lift})];doc.boards=[b];
  const saved=kd.validate(kd.clone(doc)).boards[0],text=changes.describe(saved,null,360,{compact:true});
  assert.match(text,/independently/);assert.match(text,/nearby lettering in place/);
  assert.match(text,/44 px right/);assert.doesNotMatch(text,/photograph|labels together/);
});

test('a raised graphic needs optical and text support, a quiet surround and a separate header control',()=>{
  function resolve({detection=true,sibling=true,quiet=true,space=0,extra=false,width=16,above=true}={}){
    const word={kind:'text',photo:'word',x:66,y:46,w:76,h:33};
    const crest={kind:'shape',x:70,y:38,w:width,h:20};
    const whole={kind:'text',x:66,y:38,w:76,h:41};
    const button={kind:'shape',x:212,y:49,w:24,h:24};
    const parts=[word,above?crest:whole,...(sibling?[button]:[])];
    if(!detection)parts.splice(1,1,{...crest,y:46});
    if(extra)parts.push({kind:'text',x:71,y:37,w:40,h:13,photo:'word'});
    return rows.raisedMarks(parts,()=> 'Garden',area=>{
      const q=image(area.w,area.h);
      for(let y=38;y<58-space;y++)for(let x=70;x<70+width;x++)q.dot(x-area.x,y-area.y);
      for(let y=59;y<75;y++)for(let x=68;x<138;x++)if(x%12<7)q.dot(x-area.x,y-area.y);
      if(!quiet)q.dot(2,2);
      return {...area,data:q.data};
    });
  }
  for(const above of [true,false]){
    const [mark]=resolve({above});assert.equal(mark.name,'Wordmark');
    assert.equal(mark.unit,'symbol');
    assert.deepEqual(mark.rowLabel,{x:66,y:38,w:76,h:41});
    assert.deepEqual([mark.x,mark.y,mark.w,mark.h],[64,36,80,45]);
  }
  for(const decline of [{sibling:false},{detection:false},{quiet:false},{extra:true},{space:5},{width:7}])
    assert.deepEqual(resolve(decline),[]);
});

test('a verified flat mark is described as one piece while a real photo warning stays in a mixed edit',()=>{
  const changes=require('../app/changes.js');
  const doc=kd.demo(),b=kd.board('Practice',360,200),src='data:image/png;base64,iVBORw0KGgo=';
  const source=kd.object('image','Source',0,0,360,200,{role:'source',lock:true,src});
  b.capture={source:'manual',scale:1,width:360,height:200,pixelWidth:360,pixelHeight:200,ref:'test',digest:null};
  const lift={method:'suggested',kind:'group',x:44,y:24,w:93,h:40,source:source.id,
    fill:'#283147',repair:false,estimated:true,matte:'flatMark'};
  b.items=[source,kd.object('image','Wordmark',60,24,93,40,{src,lift})];doc.boards=[b];
  const describe=()=>changes.describe(kd.validate(kd.clone(doc)).boards[0],null,360,{compact:true});
  assert.match(describe(),/each selected mark as a whole/);
  assert.match(describe(),/16 px right/);
  assert.doesNotMatch(describe(),/surrounding photograph|hidden background/);
  const other={...lift,matte:'mark',x:210,y:50,w:70,h:20};
  b.items.push(kd.object('image','Artwork',215,65,70,20,{src,lift:other}));
  assert.match(describe(),/surrounding photograph/);assert.match(describe(),/each selected mark as a whole/);
});
test('only two matching framed neighbors and clean surrounding paper justify a borderless action',()=>{
  const t=image(380,100,[248,247,246]);
  const line={x:44,y:29,w:85,h:16,text:'go home'};
  for(let y=31;y<43;y++)for(let x=45;x<128;x++)if((x===45||x%5)&&(x<79||x>=85))t.dot(x,y,[23,45,50]);
  const a={...line,line,photo:'word',w:36,text:'go'},b={...a,x:84,w:45,text:'home'};
  const frame={kind:'button',x:154,y:15,w:86,h:44,measuredFrame:true};
  const next={...frame,x:250},label={photo:'word',x:169,y:30,w:56,h:14,text:'Next'};
  const other={...label,x:265,text:'Submit'};
  const run=(second=next,last=other)=>rows.actionLabels([a,b,frame,second,label,last],o=>o.text,reader(t))[0]?.actionFrame;
  assert.deepEqual([run()?.x,run()?.y,run()?.w,run()?.h],[29,15,115,44]);
  assert.equal(run({...next,measuredFrame:false}),undefined);
  assert.equal(run({...next,y:19}),undefined);
  assert.equal(run(next,{...other,x:277}),undefined);
  t.dot(35,35,[0,0,0]);
  assert.equal(run(),undefined);
});
test('a unified emblem crossing the header seam selects with review, while independent captions stay apart',()=>{
  const create=(joined=true,seam=56)=>{
    const t=image(360,160,[255,255,255]);
    const words=[{x:118,y:24,w:46,h:12},{x:194,y:24,w:48,h:12}].map(o=>({...o,photo:'word'}));
    for(let y=5;y<70;y++)for(let x=0;x<t.w;x++){
      if(y>=seam)t.dot(x,y,[55,63,60]);
      if(Math.abs(x-180)<Math.min(86,4*(y-4),4*(65-y))&&(joined||Math.abs(x-180)>28))
        t.dot(x,y,[170,20,49]);
    }
    return extra=>rows.headerEmblem(words.concat(extra||[]),reader(t),t.w,t.h);
  };
  const badge=create()();
  assert(badge&&badge.roughStrip&&badge.name==='Emblem');
  assert(badge.x<=95&&badge.x+badge.w>=265&&badge.y+badge.h>56);
  assert.equal(create(false)(),undefined);
  assert.equal(create(true,32)(),undefined);
  assert.equal(create()({kind:'button',x:121,y:7,w:80,h:20}),undefined);
});
test('Navigation chevrons recognize mid-contrast V marks, padded standalone boxes, and filled triangles',()=>{
  // 1. Mid-contrast dark-mode V-chevrons OCR'd as '~' and 'v'
  const g1=new WeakMap(),w1=[];
  const add=(x,w,text)=>{const o={x,y:20,w,h:14,kind:'text',photo:'word'};g1.set(o,text);w1.push(o);return o};
  add(20,56,'Platform');add(78,12,'~');
  add(120,62,'Solutions');add(184,12,'v');
  const c1=rows.navigation(w1,g1,a=>{
    const q=image(a.w,a.h,[0,0,0]);
    const pts=[[2,5],[3,6],[4,7],[5,8],[6,8],[7,7],[8,6],[9,5]];
    for(const [u,v] of pts)if(u<a.w&&v<a.h)q.dot(u,v,[120,120,120]);
    return {...a,data:q.data};
  });
  assert.equal(c1.length,2,'mid-contrast ~ and v pair as nav dropdowns');
  // 2. Filled downward triangle ▾ OCR'd as '-' inside a wide padded token box
  const g2=new WeakMap(),w2=[];
  const add2=(x,w,text)=>{const o={x,y:20,w,h:14,kind:'text',photo:'word'};g2.set(o,text);w2.push(o);return o};
  add2(20,64,'Products');add2(86,26,'-');
  add2(124,78,'Developers');add2(204,16,'-');
  const c2=rows.navigation(w2,g2,a=>{
    const q=image(a.w,a.h,[255,255,255]);
    for(let r=0;r<4;r++)for(let u=4+r;u<=11-r;u++)if(u<a.w)q.dot(u,5+r,[90,90,90]);
    return {...a,data:q.data};
  });
  assert.equal(c2.length,2,'filled downward triangles pair even inside padded OCR boxes');
  // 3. Plain horizontal hyphen '-' must NOT match as a dropdown chevron
  const g3=new WeakMap(),w3=[];
  const add3=(x,w,text)=>{const o={x,y:20,w,h:14,kind:'text',photo:'word'};g3.set(o,text);w3.push(o);return o};
  add3(20,64,'Products');add3(86,16,'-');
  add3(124,78,'Developers');add3(204,16,'-');
  const c3=rows.navigation(w3,g3,a=>{
    const q=image(a.w,a.h,[255,255,255]);
    for(let u=4;u<=11;u++)q.dot(u,7,[90,90,90]);
    return {...a,data:q.data};
  });
  assert.equal(c3.length,0,'plain horizontal dashes stay rejected');
});
test('trimHairline protects continuous 1 px dividers below words at 1x and 2x while leaving word underlines alone',()=>{
  for(const s of [1,2]){
    for(const [bg,rule] of [[[20,19,21],[52,50,54]],[[255,255,255],[220,220,222]],[[20,19,21],[21,19,21]]]){
      const w=80*s,h=36*s,q=image(w,h,bg);
      // Draw word strokes in rows [6*s .. 24*s]
      for(let u=8*s;u<72*s;u+=5*s)for(let v=6*s;v<24*s;v++)q.dot(u,v,[240,240,240]);
      // Draw 1 px continuous hairline divider at y=30 (spans full width 0..w-1)
      for(let u=0;u<w;u++)q.dot(u,30*s,rule);
      const t=rows.trimHairline(q.data,w,h,s,4,4*s,28*s);
      assert(t&&t.top===0&&t.height===30,'trims strictly above 1px hairline at '+s+'x');
    }
    // Word-width underline stopping inside outer margins must NOT be trimmed
    const w2=80*s,h2=36*s,q2=image(w2,h2,[20,19,21]);
    for(let u=8*s;u<72*s;u+=5*s)for(let v=6*s;v<24*s;v++)q2.dot(u,v,[240,240,240]);
    for(let u=8*s;u<72*s;u++)q2.dot(u,30*s,[240,240,240]);
    assert.equal(rows.trimHairline(q2.data,w2,h2,s,4,4*s,28*s),undefined,'keeps word-width underline intact');
    // Smooth vertical gradient must NOT trigger a hairline trim
    const q3=image(w2,h2,(x,y)=>[20+Math.floor(y/s),20+Math.floor(y/s),22+Math.floor(y/s)]);
    assert.equal(rows.trimHairline(q3.data,w2,h2,s,4,4*s,28*s),undefined,'ignores vertical gradient');
  }
});
