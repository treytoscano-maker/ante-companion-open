'use strict';
// Pure geometry. Board coordinates are canonical. A responsive view is a projection.
const KD = (() => {
  const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
  const clone=v=>JSON.parse(JSON.stringify(v));
  const round=v=>Math.round(v*100)/100;
  const uid=()=>globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2);
  // Short-lived index for immutable, positive-area bounds during one
  // marquee pass. Test the original predicate for every possible match.
  // Large spans fall back to the ordinary array rather than filling bins.
  function regionIndex(){
    const rows=new Map(),tall=[],all=[];
    const first=a=>Math.floor(a.y/32),last=a=>Math.floor((a.y+a.h)/32);
    const wide=(i,j)=>j-i>12||!Number.isSafeInteger(i)||!Number.isSafeInteger(j);
    function add(a){
      all.push(a);
      const l=first(a),r=last(a);
      if(wide(l,r)){tall.push(a);return}
      for(let y=l;y<=r;y++){
        if(!rows.has(y))rows.set(y,[]);
        rows.get(y).push(a);
      }
    }
    function some(a,match){
      const l=first(a),r=last(a);
      if(wide(l,r))return all.some(match);
      if(tall.some(match))return true;
      for(let y=l;y<=r;y++){
        const row=rows.get(y);
        if(!row)continue;
        for(const t of row)if((y===l||first(t)===y)&&a.x<=t.x+t.w&&t.x<=a.x+a.w&&match(t))return true;
      }
      return false;
    }
    return {add,some};
  }
  function rotate(x,y,angle){
    let a=angle*Math.PI/180;
    return {x:x*Math.cos(a)-y*Math.sin(a),y:x*Math.sin(a)+y*Math.cos(a)};
  }
  function pivot(o){return {x:o.x+o.w*o.px,y:o.y+o.h*o.py}}
  function point(o,u,v){
    const p=pivot(o),d=rotate((u-o.px)*o.w,(v-o.py)*o.h,o.r);
    return {x:p.x+d.x,y:p.y+d.y};
  }
  function bounds(items){
    let pts=items.flatMap(o=>[[0,0],[0,1],[1,1],[1,0]].map(([u,v])=>point(o,u,v)));
    const x=Math.min(...pts.map(p=>p.x)),y=Math.min(...pts.map(p=>p.y));
    return {x,y,w:Math.max(...pts.map(p=>p.x))-x,h:Math.max(...pts.map(p=>p.y))-y,r:0,px:.5,py:.5};
  }
  function movePivot(o,px,py){
    const p=point(o,px,py);
    return {...o,x:p.x-o.w*px,y:p.y-o.h*py,px,py};
  }
  function resize(o,hx,hy,dx,dy,ratio,fromPivot=false){
    const ax=fromPivot?o.px:1-hx,ay=fromPivot?o.py:1-hy;
    const p=point(o,ax,ay),d=rotate(dx,dy,-o.r);
    let w=hx===.5||Math.abs(hx-ax)<.001?o.w:Math.max(4,o.w+d.x/(hx-ax));
    let h=hy===.5||Math.abs(hy-ay)<.001?o.h:Math.max(4,o.h+d.y/(hy-ay));
    if(ratio){
      let s=Math.abs(w/o.w-1)>Math.abs(h/o.h-1)?w/o.w:h/o.h;
      // Project onto the anchor-to-handle line for cutouts. A tiny
      // vertical wobble should not dominate a long, thin line of type.
      if(ratio==='project'){
        const vx=(hx-ax)*o.w,vy=(hy-ay)*o.h;
        s=1+(vx*d.x+vy*d.y)/Math.max(.001,vx*vx+vy*vy);
      }
      s=Math.max(s,Math.min(4,o.w)/o.w,Math.min(4,o.h)/o.h);w=o.w*s;h=o.h*s;
    }
    const v=rotate((ax-o.px)*w,(ay-o.py)*h,o.r);
    return {...o,x:p.x-v.x-o.px*w,y:p.y-v.y-o.py*h,w,h};
  }
  function scaleAtPivot(o,factor){
    const p=pivot(o),w=o.w*factor,h=o.h*factor;
    return {...o,x:p.x-w*o.px,y:p.y-h*o.py,w,h,size:o.size*factor,tracking:o.tracking*factor,radius:o.radius*factor};
  }
  function size(b,width=b.width){
    const narrow=b.mode==='Responsive' && b.stack && width<=b.base*.64;
    const factor=width/b.base;
    return {width,height:Math.round(b.height*(b.mode==='Freeform'?1:narrow?factor*2.64:factor)),narrow,factor};
  }
  function mapping(b,o,width=b.width){
    const layout=size(b,width),d=width-b.base;
    if(o.direction&&o.target){
      const target=b.items.find(i=>i.id===o.target&&!i.direction);
      if(target){const m=mapping(b,target,width);return {...m,dw:0}}
    }
    let sx=1,sy=1,tx=0,ty=0,dw=0;
    if(b.mode==='Responsive'){
      if(o.rule==='Scale'){sx=sy=layout.factor}
      if(o.rule==='Right')tx=d;
      if(o.rule==='Center')tx=d*.5;
      if(o.rule==='Stretch')dw=d;
      if(o.rule==='Flow'){
        sx=sy=layout.factor;
        if(layout.narrow){
          const col=o.column||'left';
          if(col==='left'){sx=sy=layout.factor*1.82;tx=-.045*width;ty=-.118*width}
          if(col==='right'){
            const k=b.ticket?1.55:1.42;
            sx=sy=layout.factor*k;tx=(.5-.713*k)*width;ty=(b.ticket?.81:.71)*width;
          }
          if(col==='bottom'){
            sx=sy=layout.factor*1.38;
            tx=o.align==='right'?-.38*width:0;ty=layout.height-b.height*sy;
            if(o.kind==='rect'){sx=layout.factor;if(b.ticket)ty+=width*.094}
          }
          if(col==='top'){sx=sy=layout.factor*1.38;tx=o.align==='right'?-.38*width:0}
        }
      }
    }
    // The two sidecars are real text objects. Changing width lays them out again.
    const link=b.ticket;
    if(link && [link.place,link.date].includes(o.id)){
      const btn=b.items.find(i=>i.id===link.button);
      if(btn){
        const a=mapping({...b,ticket:null},btn,width),k=a.sx;
        const center=link.place===o.id?-1:1;
        sx=sy=k;
        const dx=layout.narrow?0:btn.w+link.gap;
        const dy=layout.narrow?btn.h+link.gap/2+(center===1?31:0):btn.h/2-17+center*15;
        tx=a.tx+(btn.x+dx-o.x)*k;
        ty=a.ty+(btn.y+dy-o.y)*k;
      }
    }
    return {sx,sy,tx,ty,dw};
  }
  function project(b,o,reverse=false,width=b.width){
    const {sx,sy,tx,ty,dw}=mapping(b,o,width);
    const attached=[b.ticket?.place,b.ticket?.date].includes(o.id);
    if(attached&&!reverse)o={...o,align:'left',w:360,h:28};
    const v=reverse?-1:1;
    const x=reverse?(o.x-tx)/sx:o.x*sx+tx;
    const y=reverse?(o.y-ty)/sy:o.y*sy+ty;
    const w=reverse?(o.w-dw)/sx:Math.max(.001,o.w*sx+dw);
    const k=sy**v;
    return {...o,x,y,w,h:o.h*k,size:o.size*k,tracking:o.tracking*k,radius:o.radius*k};
  }
  function snap(box,others,threshold,origin){
    const guides=[],delta={x:0,y:0};
    for(const [key,span] of [['x','w'],['y','h']]){
      const travel=origin?box[key]-origin[key]:0;
      // A level drag must not shift the untouched axis. Keep exact guides visible.
      let best=origin&&travel===0?Number.EPSILON:threshold,guide;
      for(let rect of others)for(let f of [0,.5,1])for(let g of [0,.5,1]){
        let t=rect[key]+rect[span]*f,d=t-(box[key]+box[span]*g);
        // Release the starting guide after 3 screen px of deliberate motion.
        // Other alignments stay magnetic, including a return to the start.
        if(origin&&Math.abs(travel)>=threshold*.6){
          const start=t-(origin[key]+origin[span]*g);
          if(Math.abs(start)<=threshold*.4&&(start*d<0||Math.abs(d)>Math.abs(start)))continue;
        }
        if(Math.abs(d)<best){best=Math.abs(d);delta[key]=d;guide=t}
      }
      if(guide!==undefined)guides.push({key,value:guide});
    }
    return {delta,guides};
  }
  function object(kind,name,x,y,w,h,extra={}){
    return {id:uid(),kind,name,x,y,w,h,px:.5,py:.5,r:0,fill:'#fff8ec',opacity:1,radius:0,
      text:'',font:'Hanken',weight:600,size:28,tracking:0,leading:1.12,align:'left',
      rule:'Scale',lock:false,hidden:false,direction:false,...extra};
  }
  function board(name,width=1160,height=760){
    return {id:uid(),name,left:0,top:0,width,base:width,height,bg:'#100e10',items:[],mode:'Freeform',stack:false};
  }
  // Sample document for the engine tests. The image paths are names only and are
  // never loaded: the built editor replaces this function.
  function demo(){
    const site=board('Tour website'),poster=board('Miami poster',660,880),live=board('Show announcement',880,880);
    site.mode='Responsive';site.stack=true;site.bg='#090707';
    function text(name,t,x,y,w,h,size,extra={}){
      return object('text',name,x,y,w,h,{text:t,size,...extra});
    }
    const mono={font:'Spline Mono',weight:500};
    const title={font:'Hanken',weight:900,tracking:-5,leading:.79};
    site.items=[
      object('image','Glass heart',459,69,736,607,{src:'assets/object.jpg',column:'right'}),
      text('Headline','AFTER\nHOURS',58,212,560,236,151,title),
      object('star','Tour emblem',62,39,38,38,{column:'top',fill:'#ff4439'}),
      text('Artist','THE ANNEX',111,41,206,37,30,{column:'top',weight:900,tracking:-1.4}),
      text('Navigation','TOUR      MUSIC      STORE  ↗',684,49,412,30,20,{...mono,column:'top',align:'right'}),
      text('Kicker','NORTH AMERICAN TOUR   /   2027',65,153,477,30,19,mono),
      object('rect','Ticket button',65,501,243,68,{radius:34,fill:'#fa4536'}),
      text('Ticket label','Get tickets     ↗',66,520,240,36,25,{align:'center',weight:750,fill:'#130c0a'}),
      object('rect','Footer rule',64,656,1032,1,{column:'bottom',fill:'#605653'}),
      text('First stop','01   /   BROOKLYN, NY',64,692,500,36,20,{...mono,column:'bottom'}),
      text('Next date','SEP 21      •      8:00 PM',652,692,443,36,20,{...mono,column:'bottom',align:'right'})
    ].map(o=>({...o,rule:'Flow'}));
    poster.bg='#f6a9c9';
    poster.items=[
      text('Tour','ON TOUR                      09.27',37,29,595,50,28,{...mono,fill:'#401026'}),
      object('rect','Rule',36,79,588,3,{fill:'#401026'}),
      text('Title','AFTER\nHOURS',31,96,596,259,153,{...title,fill:'#401026',align:'center'}),
      object('heart','Wave heart',96,371,468,374,{fill:'#60142c'}),
      object('star','Spark',400,368,110,110,{fill:'#fffb8b'}),
      object('rect','Rule',36,762,588,3,{fill:'#401026'}),
      text('City','Miami',34,776,590,95,77,{weight:850,tracking:-4,align:'center',fill:'#401026'})
    ];
    live.bg='#120909';
    live.items=[
      object('image','Stage',0,138,880,570,{src:'assets/heart.jpg'}),
      text('Artist','THE ANNEX',41,24,790,104,94,{...title,leading:1,tracking:-4}),
      object('star','Mark',737,37,74,74,{fill:'#ff4937'}),
      text('Venue','Live in Brooklyn',38,723,821,80,68,{font:'Fraunces',weight:520,tracking:-3}),
      text('Date','AFTER HOURS   /   09.21.27',43,815,766,34,25,mono)
    ];
    poster.left=-735; live.left=1235;
    for(const [i,art] of [site,poster,live].entries()){
      art.id='campaign-'+i;
      art.items.forEach((o,j)=>o.id='item-'+i+'-'+j);
    }
    ;['button','label','rule','place','date'].forEach((k,i)=>site.items[i+6].role=k);
    return {id:'after-hours',revision:0,version:1,name:'After Hours',boards:[site,poster,live]};
  }
  const photo=/^(assets\/(object|heart)\.jpg|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*)$/;
  // Older readers infer a textured patch under filled buttons and reject
  // a zero fill. Let them use the PNG over its measured paper color.
  // A user-supplied background stays a source plate in either version.
  function portableLift(a){
    if(!a?.scene?.outline&&a?.scene?.fillOpacity!==0)return a;
    const {scene,estimated,...rest}=a;
    if(scene.mode==='source'){
      const {fillOpacity,outline,...source}=scene;
      return {...rest,estimated,scene:source,frameFill:outline?{fillOpacity,outline}:{fillOpacity}};
    }
    return {...rest,frameFill:scene};
  }
  function restoreLift(a){
    if(a?.frameFill===undefined)return a;
    const {frameFill:f,...rest}=a;
    const bad=()=>{throw Error('Invalid transparent button settings')};
    if(!f||typeof f!=='object'||Array.isArray(f)||f.fillOpacity!==0&&f.outline!==true)bad();
    const fields=f.outline===true?2:1;
    if(a.scene!==undefined){
      if(a.scene?.mode!=='source'||!a.estimated||'fillOpacity' in a.scene||'outline' in a.scene||
         !('fillOpacity' in f)||Object.keys(f).length!==fields)bad();
      return {...rest,scene:{...a.scene,...f}};
    }
    if(a.estimated!==undefined||f.mode!=='photo'||Object.keys(f).length!==fields+2)bad();
    return {...rest,estimated:true,scene:f};
  }
  // Untrusted imports must never define an unbounded canvas, mask or region.
  function validateScene(a,p,bad,num){
    const q=a.scene,W=p.pixelWidth,H=p.pixelHeight,s=p.scale,n=a.w*a.h*s*s;
    const validKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
    const binary=(v,count)=>typeof v==='string'&&v.length===4*Math.ceil(count/3)&&
      /^[A-Za-z0-9+/]+={0,2}$/.test(v)&&v.length/4*3-(v.endsWith('==')?2:v.endsWith('=')?1:0)===count;
    const area=([x,y,w,h])=>[x,y,w,h].every(Number.isInteger)&&x>=0&&y>=0&&
      w>0&&h>0&&x+w<=W&&y+h<=H;
    if(!validKeys(q,['mode','plan','shadow','words','plate','stencil','radius','cast','followInk','manual','fillOpacity','outline','veil'])||
      !['studio','photo','texture','source'].includes(q.mode)||!a.estimated||a.repair||a.grid||a.surface||
      a.track||a.matte||a.inkMask||a.flat||a.parentId||a.tabRail||a.detail||
      ![a.x,a.y,a.w,a.h].every(Number.isInteger)||n>4000000||
      a.photoMask&&(a.kind!=='image'||W*H>6000000)||q.mode==='texture'&&(!a.photoMask||q.plan)||
      q.cast!=null&&(q.cast!==true||!a.photoMask||q.plan||typeof q.shadow!=='boolean'))bad();
    if(q.plan!=null){
      const plan=q.plan;
      if(!a.photoMask||W*H>6000000||typeof q.shadow!=='boolean'||
        !validKeys(plan,['box','floor','joint'])||!Array.isArray(plan.box)||plan.box.length!==4||!area(plan.box))bad();
      const [l,t,w,h]=plan.box;
      if(l<22||t<30||l+w>W-22||t+h>H-20||l<a.x*s||t<a.y*s||l+w>(a.x+a.w)*s||
        t+h>(a.y+a.h)*s||w<210||h<72||w<W*.27||w/h<1.27||w/h>6)bad();
      const line=(v,max,slope)=>{
        if(!Array.isArray(v)||v.length!==2)bad();
        num(v[0],-max,max*2);num(v[1],-slope,slope);
      };
      line(plan.floor,H,.24);
      const mid=plan.floor[0]+plan.floor[1]*(l+w/2);
      if(mid<t||mid>t+h)bad();
      if(plan.joint!=null)line(plan.joint,W,.6);
    }else if(q.mode==='studio'||!q.cast&&q.shadow!=null)bad();
    if(q.manual!=null&&(q.manual!==true||!a.photoMask))bad();
    if(q.followInk!=null&&(q.followInk!==true||!q.words))bad();
    if(q.words!=null){
      if(!a.photoMask||W*H>6000000||!Array.isArray(q.words)||!q.words.length||q.words.length>40)bad();
      for(const box of q.words)
        if(!Array.isArray(box)||box.length!==4||!area(box)||box[2]*box[3]>W*H*.07)bad();
    }
    if('outline' in q&&(q.outline!==true||!('fillOpacity' in q)))bad();
    if((q.outline||q.fillOpacity===0)&&(a.w<2.4*a.h||a.w>420||a.h<24||a.h>90||![1,2].includes(s)))bad();
    if('fillOpacity' in q&&(!Number.isInteger(q.fillOpacity)||q.fillOpacity<0||q.fillOpacity>100||
       !q.stencil||a.kind!=='button'||a.method!=='suggested'||a.w*a.h*s*s>180000))bad();
    if(q.stencil!=null&&(a.kind!=='button'||a.photoMask||q.radius!=null||n>300000||
      !binary(q.stencil,Math.ceil(n/8))))bad();
    if(q.veil!==undefined&&(!q.stencil||a.kind!=='button'||a.method!=='suggested'||n>180000||
      q.fillOpacity!=null||!Array.isArray(q.veil)||q.veil.length!==2||![0,255].includes(q.veil[0])||
      !binary(q.veil[1],n)))bad();
    if(q.radius!=null){
      if(a.photoMask||!['button','manual','shape'].includes(a.kind))bad();
      num(q.radius,0,Math.min(a.w,a.h)/2);
    }
    if(q.mode==='source'){
      const v=q.plate;
      if(!Array.isArray(v)||v.length!==5||!area(v)||v[2]*v[3]>2400000||!binary(v[4],v[2]*v[3]*3))bad();
      if(!a.photoMask&&(v[0]<a.x*s||v[1]<a.y*s||v[0]+v[2]>(a.x+a.w)*s||v[1]+v[3]>(a.y+a.h)*s))bad();
    }else if(q.plate!=null)bad();
  }
  function validShell(o){
    const c=o.capsule,s=o.fixedLabel;
    if(!s||o.design||!c||typeof c!=='object'||Array.isArray(c)||
       Object.keys(c).some(k=>!['tone','size','box','weight','fill','stroke'].includes(k)))return false;
    const tuple=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isInteger);
    if(!tuple(c.tone,3)||!tuple(c.size,2)||!tuple(c.box,4)||!tuple([c.weight,c.fill,c.stroke],3))return false;
    const [w,h]=c.size,[x,y,u,v]=c.box;
    return c.tone.every(k=>k>=0&&k<=255)&&c.fill>=0&&c.fill<=100&&c.stroke>=0&&c.stroke<=100&&
      c.weight>=0&&c.weight<=4*s&&w>=1.9*h&&h>=18*s&&w*h<=180000&&
      x>c.weight&&y>c.weight&&u>0&&v>0&&x+u<=w-c.weight-1&&y+v<=h-c.weight-1&&
      (!o.lift||o.lift.w*s===w&&o.lift.h*s===h&&o.lift.scene?.stencil);
  }
  function validate(doc){
    const ids=new Set();
    const bad=()=>{throw Error('Invalid Ante Companion document')};
    const id=s=>{if(typeof s!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(s)||ids.has(s))bad();ids.add(s)};
    const color=s=>{if(!/^#[a-f0-9]{6}$/i.test(s))bad()};
    const num=(v,min=-100000,max=100000)=>{if(!Number.isFinite(v)||v<min||v>max)bad()};
    const str=s=>{if(typeof s!=='string'||s.length>16000)bad()};
    if(!doc||!Number.isSafeInteger(doc.revision))bad();
    id(doc.id);str(doc.name);num(doc.revision,0,Number.MAX_SAFE_INTEGER);
    if(doc.version!==1||!Array.isArray(doc.boards)||!doc.boards.length||doc.boards.length>60)bad();
    for(const b of doc.boards){
      id(b.id);num(b.left);num(b.top);num(b.base,120,6000);color(b.bg);str(b.name);num(b.width,120,6000);num(b.height,100,6000);num(b.base,120,6000);
      if(!['Responsive','Freeform'].includes(b.mode)||!Array.isArray(b.items)||b.items.length>3000)bad();
      if(b.capture){
        const p=b.capture,s=b.items[0];
        if(!s||s.role!=='source'||s.lock!==true||s.kind!=='image'||s.x||s.y||s.r||s.hidden||s.opacity!==1||s.direction||
          !Number.isInteger(p.width)||!Number.isInteger(p.height)||p.pixelWidth*p.pixelHeight>16000000||
          (p.intake!=null&&(!['tab','example'].includes(p.intake)||p.source!=='manual'))||
          !['manual','host','preview'].includes(p.source)||![1,2].includes(p.scale)||s.w!==p.width||s.h!==p.height||
          p.pixelWidth!==p.width*p.scale||p.pixelHeight!==p.height*p.scale||
          !/^[a-z0-9_-]{1,80}$/i.test(p.ref)||p.digest!==null&&!/^[a-f0-9]{64}$/.test(p.digest))bad();
        num(p.width,1,6000);num(p.height,1,6000);
        if(p.source==='preview'){
          if(!['/tour','/miami'].includes(p.route)||typeof p.menu!=='boolean'||typeof p.redacted!=='boolean')bad();
          num(p.scrollY,0,100000);num(p.scrollX,0,100000);num(p.version,1,1e9);
        }
      }
      const previousItems=new Map();
      for(const o of b.items){
        id(o.id);color(o.fill);
        if(o.colorLink!=null&&(o.kind!=='text'||o.direction||typeof o.colorLink!=='string'||
           !/^[A-Za-z0-9_-]{1,80}$/.test(o.colorLink)))bad();
        if(o.role==='source'&&(!b.capture||b.items[0]!==o))bad();
        if(o.labelZoom!=null){
          if(!o.fixedLabel)bad();
          num(o.labelZoom,.0001,10000);
        }
        if(o.capsule!==undefined&&!validShell(o))bad();
        if(o.lift?.scene?.veil&&(!o.capsule||o.capsule.tone.some(k=>k!==o.lift.scene.veil[0])))bad();
        if(o.fixedLabel!=null&&(!b.capture||o.fixedLabel!==b.capture.scale||o.kind!=='image'||
           !o.stretch||o.role==='source'||o.direction||o.lift&&o.lift.kind!=='button'))bad();
        if(o.cardOrigin!=null){
          const a=o.cardOrigin;
          if(!b.capture||o.kind!=='image'||o.direction||o.lift||o.role==='source'||
             a.source!==b.items[0].id||![a.x,a.y,a.w,a.h].every(Number.isInteger)||
             a.w*a.h*b.capture.scale**2>1600000)bad();
          num(a.x,0,b.capture.width);num(a.y,0,b.capture.height);
          num(a.w,1,b.capture.width-a.x);num(a.h,1,b.capture.height-a.y);
        }
        const parent=previousItems.get(o.lift?.parentId);
        previousItems.set(o.id,o);
        if(o.lift){
          const a=restoreLift(o.lift);
          if(!b.capture||a.source!==b.items[0].id||!['image','text'].includes(o.kind)||o.direction||o.role==='source'||
            !['suggested','manual'].includes(a.method)||!['shape','button','image','text','manual','group'].includes(a.kind)||
            typeof a.repair!=='boolean')bad();
          color(a.fill);num(a.x,0,b.capture.width);num(a.y,0,b.capture.height);
          num(a.w,1,b.capture.width-a.x);num(a.h,1,b.capture.height-a.y);
          if(a.unit!=null&&(o.kind!=='text'||!['letter','word','line'].includes(a.unit)))bad();
          if(a.inkMask!=null&&(a.inkMask!==true||a.kind!=='manual'||!a.estimated||a.repair||a.surface||a.track||
             ![a.x,a.y,a.w,a.h].every(Number.isInteger)||a.w*a.h*b.capture.scale**2>1250000))bad();
          if(a.clipped!=null&&(a.clipped!==true||a.kind!=='button'||a.method!=='suggested'||a.surface||a.track||a.grid))bad();
          if(a.estimated!=null&&typeof a.estimated!=='boolean')bad();
          if(a.carriesText!=null&&(a.carriesText!==true||o.kind!=='image'||a.kind!=='button'||
             a.method!=='suggested'||a.repair||a.clipped||a.photoMask||a.matte||
             a.parentId||a.surface||a.track||a.cover||a.overlay))bad();
          if(a.wordGaps!=null){
            if(a.matte!=='flatMark'||!Array.isArray(a.wordGaps)||!a.wordGaps.length||a.wordGaps.length>5)bad();
            let end=1;
            for(const gap of a.wordGaps){
              if(!Array.isArray(gap)||gap.length!==2||!gap.every(Number.isInteger)||gap[0]<=end||
                 gap[1]-gap[0]<3||gap[1]>a.w-2)bad();
              end=gap[1];
            }
          }
          if(a.matte!=null){
            if(!['letters','mark','flatMark','flatSymbol','thinInk','disk','panel','bars','lens'].includes(a.matte)||!a.estimated||a.repair||
               a.grid||a.tabRail||a.surface||a.track||a.inkMask||a.photoMask||a.method!=='suggested'||
               ![a.x,a.y,a.w,a.h].every(Number.isInteger)||a.w*a.h*b.capture.scale**2>300000||
               a.x<2||a.y<2||a.x+a.w+2>b.capture.width||a.y+a.h+2>b.capture.height||
               a.kind!==(a.matte==='panel'?'button':a.matte==='letters'?'text':'group')||
               a.matte==='thinInk'&&(a.w<7||a.h<8||a.w>40||a.h>40)||
               a.matte==='flatSymbol'&&(a.w<14||a.h<14||a.w>68||a.h>68||a.w<a.h*.52||a.w>a.h*1.85)||
               a.matte==='flatMark'&&(a.w<14||a.w>384||a.h<7||a.h>76||a.w<a.h*1.25)||
               a.matte==='disk'&&(a.w!==a.h||a.w>80)||
               a.matte==='bars'&&(a.w<14||a.w>42||a.h<10||a.h>18)||
               a.matte==='lens'&&(a.w!==a.h||a.w<16||a.w>33))bad();
          }
          if('tint' in a&&(!Number.isInteger(a.tint)||a.tint<0||a.tint>62&&a.tint!==100||!a.estimated||a.repair||
             a.kind!=='button'||a.method!=='suggested'||a.scene||a.grid||a.tabRail||a.surface||a.track||
             a.clipped||a.photoMask||a.matte||a.parentId||a.inkMask||![a.x,a.y,a.w,a.h].every(Number.isInteger)))bad();
          if(a.tabRail!=null&&(a.tabRail!==true||a.kind!=='button'||!a.estimated||a.repair||a.grid||
             a.surface||a.track||a.inkMask||a.photoMask))bad();
          if(a.parentId!=null&&(!parent||parent.kind!=='image'||typeof a.parentId!=='string'||!a.photoMask))bad();
          if(a.detail!=null&&(a.detail!==true||a.kind!=='image'||!a.photoMask))bad();
          if(a.flat!=null){
            if(!Array.isArray(a.flat)||a.flat.length!==6||!a.photoMask||a.kind!=='image'||a.detail||a.parentId)bad();
            const [axis,start,end,layer]=a.flat;
            if(!['x','y'].includes(axis)||!['front','back'].includes(layer)||start===end)bad();
            const length=axis==='x'?b.capture.width:b.capture.height;
            num(start,0,length);num(end,0,length);num(a.flat[4],0,length);
            if(!Number.isInteger(a.flat[5]))bad();
            num(a.flat[5],0,0xffffff);
          }
          if(a.shadowPad!=null){
            if(a.kind!=='group'||a.method!=='suggested'||a.repair||a.surface||a.photoMask)bad();
            num(a.shadowPad,1,Math.min(a.w,a.h)/2);
          }
          if(a.tightMark!=null&&(a.tightMark!==true||a.kind!=='image'||!a.photoMask||a.detail||
             a.flat||a.scene||a.method!=='suggested'||Math.max(a.w,a.h)>84||Math.min(a.w,a.h)<12))bad();
          if(a.wordPaper!=null&&(a.wordPaper!==true||a.wordFringe!==true))bad();
          if(a.wordFringe!=null&&(a.wordFringe!==true||!a.photoMask||a.kind!=='text'||
             a.w*a.h*b.capture.scale**2>120000||a.method!=='suggested'))bad();
          if(a.photoMask!=null){
            const pixels=a.w*a.h*b.capture.scale**2,bytes=Math.ceil(pixels/8);
            if(typeof a.photoMask!=='string'||!a.estimated||a.repair||a.grid||a.surface||a.track||a.inkMask||
              !['text','image'].includes(a.kind)||![a.x,a.y,a.w,a.h].every(Number.isInteger)||pixels>4000000||
              a.photoMask.length!==4*Math.ceil(bytes/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(a.photoMask)||
              a.photoMask.length/4*3-(a.photoMask.endsWith('==')?2:a.photoMask.endsWith('=')?1:0)!==bytes)bad();
            if(parent&&!onSubject(parent.lift,a,b.capture.scale))bad();
          }
          if(a.scene!==undefined)validateScene(a,b.capture,bad,num);
          if(a.overlay!=null&&(a.overlay!==true||o.design?.mode!=='background'||a.repair||a.surface||a.track))bad();
          if(a.grid!=null&&(a.grid!==true||!a.estimated||a.kind!=='button'||a.repair||a.surface||
             ![a.x,a.y,a.w,a.h].every(Number.isInteger)))bad();
          if(a.track!=null){
            if(a.kind!=='shape'||a.surface||a.repair||!Number.isInteger(a.track.width))bad();
            num(a.track.width,a.w+1,b.capture.width-a.x);color(a.track.color);color(a.track.base);
          }
          if(a.surface!=null){
            const f=a.surface;
            if(!['circle','card','button','track'].includes(f.shape)||a.kind!=='shape'||o.kind!=='image'||a.repair||
               ![a.x,a.y,a.w,a.h].every(Number.isInteger)||!Array.isArray(f.neighbors)||f.neighbors.length>40)bad();
            num(f.radius,0,Math.min(a.w,a.h)/2+1);num(f.pad,0,Math.min(a.w,a.h)/2);
            if(f.shape==='track'&&(!Number.isInteger(f.split)||f.split<1||f.split>=a.w))bad();
            if(f.soft!=null&&typeof f.soft!=='boolean')bad();
            color(f.color);color(f.base);f.neighbors.forEach(color);
          }
        }
        if(o.design!=null){
          const d=o.design;
          if(o.kind!=='image'||o.role==='source'||typeof d!=='object'||!['pill','ink','object','background'].includes(d.mode)||
            Object.keys(d).some(k=>!['mode','base','ink','tone','label','family','weight','explicitFont','explicitWeight','explicitInk','arrow','hug'].includes(k)))bad();
          if(d.hug!=null&&(d.mode!=='pill'||!d.label||!Number.isInteger(d.hug)||d.hug<1||d.hug>6000||
            d.hug*(o.lift?.h||o.h)*(b.capture?.scale||1)>4000000))bad();
          if(d.arrow!=null){if(d.mode!=='pill')bad();color(d.arrow)}
          color(d.base);for(const c of [d.ink,d.tone])if(c!=null)color(c);
          if(d.label&&(!d.ink||!d.family||!d.weight))bad();
          if(d.label!=null&&(typeof d.label!=='string'||d.label.length>120||!d.label.trim()))bad();
          if(d.family!=null&&(typeof d.family!=='string'||!/^[a-zA-Z][a-zA-Z0-9 -]{0,55}$/.test(d.family)))bad();
          for(const key of ['explicitFont','explicitWeight','explicitInk'])
            if(d[key]!=null&&(typeof d[key]!=='boolean'||!d.label))bad();
          if(d.weight!=null)num(d.weight,100,900);
        }
        if(o.runs!=null){
          if(o.kind!=='text'||typeof o.text!=='string'||!Array.isArray(o.runs)||o.runs.length>1024)bad();
          let end=0;
          for(const r of o.runs){
            if(!r||!Number.isInteger(r.from)||!Number.isInteger(r.to)||r.from<end||r.to<=r.from||r.to>o.text.length||
               [r.from,r.to].some(i=>/[\udc00-\udfff]/.test(o.text[i]))||
               Object.keys(r).some(k=>!['font','fill','weight','scale','from','to'].includes(k)))bad();
            if(r.font!=null&&(typeof r.font!=='string'||!/^[A-Za-z][A-Za-z0-9 -]{0,63}$/.test(r.font)))bad();
            if(r.fill!=null)color(r.fill);
            if(r.weight!=null)num(r.weight,1,1000);
            if(r.scale!=null)num(r.scale,.001,1000);
            end=r.to;
          }
        }
        if(o.autoName!=null&&(o.kind!=='text'||typeof o.autoName!=='boolean'))bad();
        if(o.typeLayout!=null){
          const layout=o.typeLayout;
          if(!o.fitType||o.kind!=='text'||typeof layout!=='object'||Array.isArray(layout)||
             Object.keys(layout).some(k=>!['mode','baseline','inset'].includes(k))||
             !['fit','preserve','reflow'].includes(layout.mode))bad();
          num(layout.baseline,.01,.99);
          if(layout.inset!=null)num(layout.inset,0,4);
        }
        if(o.fitType!=null&&(o.kind!=='text'||typeof o.fitType!=='boolean'))bad();
        if(o.wordSpacing!==undefined){
          const m=o.wordSpacing;
          if(!b.capture||o.kind!=='text'||!o.fitType||!m||typeof m!=='object'||Array.isArray(m)||
             typeof m.peer!=='string'||m.peer===o.id||!/^[A-Za-z0-9_-]{1,80}$/.test(m.peer)||
             Object.keys(m).length!==3)bad();
          num(m.x,0,6000);num(m.visible,0,6000);
        }
        if(o.baselineChoice!=null){
          const c=o.baselineChoice;
          if(!b.capture||o.kind!=='text'||!o.fitType||!c||typeof c!=='object'||
            !['keep','align'].includes(c.mode)||typeof c.peer!=='string'||c.peer===o.id||
            !/^[A-Za-z0-9_-]{1,80}$/.test(c.peer)||Object.keys(c).length!==5)bad();
          num(c.gap,0,6000);num(c.y,0,6000);num(c.observed,0,6000);
          if(Math.abs(c.y-c.observed)<=.5||Math.abs(c.y-c.observed)>3)bad();
        }
        if(o.styleSource!=null){
          const a=o.styleSource;
          if(!b.capture||!o.lift&&!o.fitType||o.kind!=='text'||o.direction||typeof a!=='object'||Array.isArray(a)||
              Object.keys(a).some(k=>!['x','y','w','h'].includes(k)))bad();
          num(a.x,0,b.capture.width);num(a.y,0,b.capture.height);
          num(a.w,1,b.capture.width-a.x);num(a.h,1,b.capture.height-a.y);
        }
        for(const key of ['explicitFont','explicitWeight','explicitSize','explicitTracking','explicitAlign','explicitFill'])
          if(o[key]!=null&&typeof o[key]!=='boolean')bad();
        if(o.stretch!=null&&typeof o.stretch!=='boolean')bad();
        if(o.number!=null&&(!Number.isInteger(o.number)||o.number<1||o.number>3000))bad();
        if(o.regionKind!=null&&!['button','image','shape','text'].includes(o.regionKind))bad();
        if(o.target!=null)str(o.target);
        if(o.instruction!=null)str(o.instruction);
        if(!['left','right','center'].includes(o.align))bad();
        if(o.direction!=null&&typeof o.direction!=='boolean')bad();
        if(o.privateNote!=null&&(typeof o.privateNote!=='boolean'||!o.direction))bad();
        if(o.column!=null)str(o.column);
        if(o.role!=null)str(o.role);str(o.name);str(o.text);str(o.font);str(o.align);
        for(let k of ['x','y','r','tracking','leading','radius'])num(o[k]);
        for(let k of ['size','w','h','weight'])num(o[k],.001);
        for(let k of ['px','py','opacity'])num(o[k],0,1);
        if(!['image','rect','ellipse','star','text','ink','arrow','note','heart','voice'].includes(o.kind))bad();
        if(!['Flow','Scale','Left','Right','Stretch','Center'].includes(o.rule))bad();
        if(o.kind==='image'&&(typeof o.src!=='string'||!photo.test(o.src)))bad();
        if(o.kind==='voice'&&!/^data:audio\/(webm|mp4|ogg);base64,[A-Za-z0-9+/]+=*$/.test(o.src))bad();
        if(['ink','arrow'].includes(o.kind)){
          if(!Array.isArray(o.points)||o.points.length<2||o.points.length>32000)bad();
          for(const p of o.points){num(p[0]);num(p[1])}
        }
      }
      if(b.ticket){
        num(b.ticket.gap,0,400);
        for(const role of ['button','place','date']){
          if(!b.items.find(o=>o.id===b.ticket[role]&&o.role===role))bad();
        }
      }
    }
    return doc;
  }
  // The working revision and the frozen original are a single portable
  // document. Artboard names and positions can change, source pixels cannot.
  function validateCopy(state){
    const doc=validate(state?.doc),original=validate(state.original);
    const invalid=()=>{throw Error('The document does not match its original. Your current work is unchanged.')};
    if(doc.id!==original.id||original.revision>doc.revision||
      (state.activeId!=null&&!doc.boards.some(b=>b.id===state.activeId)))invalid();
    const refs=new Set(),prior=new Map(original.boards.map(b=>[b.id,b]));
    for(const b of doc.boards){
      const base=prior.get(b.id);
      if(!base?.capture&&!b.capture)continue;
      const a=b.capture,p=base?.capture;
      if(!a||!p||refs.has(a.ref)||base.items.length!==1||base.items[0].id!==b.items[0].id||
         base.items[0].src!==b.items[0].src||Object.keys(a).length!==Object.keys(p).length||
         Object.keys(p).some(key=>!Object.hasOwn(a,key)||a[key]!==p[key]))invalid();
      refs.add(a.ref);
    }
    if(original.boards.some(b=>!doc.boards.some(a=>a.id===b.id)))invalid();
    return state;
  }
  function together(b,on=true){
    if(!on){delete b.ticket;return}
    const ref=k=>b.items.find(o=>o.role===k)?.id;
    const button=ref('button'),place=ref('place'),date=ref('date');
    if(!button||!place||!date)throw Error('Missing ticket layer');
    b.ticket={button,place,date,gap:26};
  }
  // Links refer to immutable source masks. Padding can overlap the edge,
  // but every occupied child pixel must be part of the same subject.
  function printed(a){return a?.photoMask&&!a.cover&&!a.overlay&&(a.kind==='text'||a.detail===true)}
  function insideMask(a,s,includes){
    if(!printed(a))return false;
    const data=atob(a.photoMask),w=a.w*s,h=a.h*s;
    let any=false;
    for(let i=0;i<w*h;i++){
      if(!(data.charCodeAt(i>>3)&(1<<(i&7))))continue;
      if(!includes(a.x*s+i%w,a.y*s+Math.floor(i/w)))return false;
      any=true;
    }
    return any;
  }
  function onSubject(parent,child,s){
    // A detected button or rectangular group can carry a complete
    // text mask on the same source. Keep protected cuts out of storage.
    const button=parent?.kind==='button'&&parent.carriesText===true&&!parent.repair&&!parent.clipped&&
      !parent.photoMask&&!parent.matte&&!child?.repair;
    if((parent?.kind==='group'||button)&&parent.method==='suggested'&&!parent.parentId&&
       !parent.surface&&!parent.track&&!parent.overlay&&!parent.cover&&
       child?.kind==='text'&&child.method==='suggested'&&parent.source===child.source){
      return child.x>=parent.x&&child.y>=parent.y&&child.x+child.w<=parent.x+parent.w&&
        child.y+child.h<=parent.y+parent.h&&insideMask(child,s,()=>true);
    }
    if(!parent?.photoMask||parent.kind!=='image'||parent.detail||parent.parentId||
       parent.overlay||parent.cover||parent.source!==child?.source||!printed(child))return false;
    const bits=atob(parent.photoMask),w=parent.w*s,h=parent.h*s;
    return insideMask(child,s,(x,y)=>{
      const u=x-parent.x*s,v=y-parent.y*s,i=v*w+u;
      return u>=0&&u<w&&v>=0&&v<h&&!!(bits.charCodeAt(i>>3)&(1<<(i&7)));
    });
  }
  function followFrame(o,from,to){
    const p=pivot(o),q=pivot(from),v=rotate(p.x-q.x,p.y-q.y,-from.r);
    const t=point(to,from.px+v.x/from.w,from.py+v.y/from.h);
    const sx=to.w/from.w,sy=to.h/from.h;
    o.w*=sx;o.h*=sy;o.r+=to.r-from.r;
    o.x=t.x-o.px*o.w;o.y=t.y-o.py*o.h;
    if(o.kind==='text'||o.kind==='note'){
      o.size*=Math.min(sx,sy);
      if(o.tracking)o.tracking*=Math.min(sx,sy);
    }
    return o;
  }
  // Preserve the local position of each child, including the gesture that
  // first lifted the parent. Live previews have already updated their children.
  function follow(b,prior){
    if(!prior)return;
    const oldById=new Map(prior.items.map(o=>[o.id,o]));
    const nextById=new Map(b.items.map(o=>[o.id,o]));
    const ticketButton=b.items.find(o=>o.role==='button');
    const samePose=(a,v)=>['x','y','w','h','r','px','py'].every(k=>a[k]===v[k]);
    for(const o of b.items){
      const link=o.lift?.parentId;
      if(o.lock&&!link)continue;
      const id=link||(o.direction?o.target:o.role==='label'?ticketButton?.id:null);
      if(!id)continue;
      let from=oldById.get(id),to=nextById.get(id),old=oldById.get(o.id);
      if(link&&!to){delete o.lift.parentId;continue}
      if(!to||!old||to.direction)continue;
      if(link){
        if(!samePose(old,o))continue;
        if(!from&&to.lift){
          const {x,y,w,h}=to.lift;
          from={...to,x,y,w,h,r:0};
        }
      }else if(JSON.stringify(old)!==JSON.stringify(o))continue;
      if(!from||samePose(from,to))continue;
      followFrame(o,from,to);
    }
  }
  const stack=(b,direction)=>b.items.filter(a=>!!a.direction===!!direction);
  function orderPlan(b,id,how,target){
    const o=b.items.find(v=>v.id===id);
    if(!o||o.lock||o.hidden||o.role==='source'||[b.ticket?.place,b.ticket?.date].includes(id))return;
    const items=stack(b,o.direction),from=items.indexOf(o);
    let to;
    if(['up','lower'].includes(how))to=from+(how==='up'?1:-1);
    else if(['above','below'].includes(how)){
      const index=items.findIndex(v=>v.id===target);
      if(index<0||index===from)return;
      to=index-(from<index?1:0)+(how==='above'?1:0);
    }else return;
    if(to===from||to<0||to>=items.length||items[to].role==='source')return;
    if(o.lift?.parentId&&to<=items.findIndex(v=>v.id===o.lift.parentId))return;
    if(items.some((child,i)=>child.lift?.parentId===id&&to>=i))return;
    return {o,items,from,to};
  }
  const canOrder=(...args)=>!!orderPlan(...args);
  // Number repeated names independently from paint order. Legacy documents
  // acquire numbers only on a real move, never while browsing a layer list.
  function siblings(items,o){
    return items.filter(a=>a.name===o.name&&!!a.direction===!!o.direction)
      .sort((a,b)=>(a.number??Infinity)-(b.number??Infinity));
  }
  function reorder(b,id,how,target){
    const plan=orderPlan(b,id,how,target);if(!plan)return false;
    const {items,from,to,o}=plan;
    const same=siblings(items,o);
    if(same.length>1)same.forEach((a,i)=>a.number=i+1);
    items.splice(from,1);items.splice(to,0,o);
    let n=0;b.items=b.items.map(v=>!!v.direction===!!o.direction?items[n++]:v);
    return true;
  }
  function history(){
    let undo=[],redo=[];
    return {
      push(doc){undo.push(doc);if(undo.length>45)undo.shift();redo=[]},
      back(doc){if(undo.length){redo.push(doc);return undo.pop()}return doc},
      forward(doc){if(redo.length){undo.push(doc);return redo.pop()}return doc},
      previous(){return undo.at(-1)},
      state(){return [undo.length,redo.length]}
    };
  }
  return {regionIndex,insideMask,onSubject,followFrame,siblings,stack,canOrder,reorder,follow,together,history,clamp,clone,round,uid,rotate,pivot,point,bounds,movePivot,resize,scaleAtPivot,size,project,snap,object,board,demo,validate,validateCopy,portableLift,restoreLift};
})();
if(typeof module!=='undefined')module.exports=KD;
