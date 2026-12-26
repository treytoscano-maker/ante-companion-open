// Generate receiver cases from the same final-state writer as Done.
const engine=require('../app/engine.js'),changes=require('../app/changes.js');
const base=engine.board('Example',1024,620);base.capture={scale:1};
const cases=[];
for(const [dx,dy,dw,dh,text,goal] of [
 [0,52.1,0,0,'','Keep the badges level unless explicitly offset.'],
 [0,52.1,0,0,'','Favor asymmetric alignment.'],
 [42,-24,0,0,'','Keep the margins unchanged.'],
 [-17,0,0,0,'',''],
 [0,0,42,10,'','Preserve the aspect ratio unless explicitly resized.'],
 [13,-6,25,0,'','Preserve the original white lettering.'],
 [0,0,0,0,'Get updates','Keep the header brief.'],
 [10,2,0,0,'Explore trails','Avoid unrelated copy edits.']
]){
 const start={x:322,y:234,w:166,h:25};
 const final={x:start.x+dx,y:start.y+dy,w:start.w+dw,h:start.h+dh,text:text||'Field notes'};
 const item=engine.object(text?'text':'image','White lettering',final.x,final.y,final.w,final.h,
   {lift:{...start,kind:'text'},...(text?{text}:{})});
 const edited={...base,items:[item]};
 const note=changes.describe(edited,base,1024,{compact:true});
 cases.push({start:{...start,text:'Field notes'},prompt:note+(goal?' Project guidance unless the edit overrides it. '+goal:''),final});
}
console.log(JSON.stringify(cases,null,2));
