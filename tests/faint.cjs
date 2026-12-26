const assert=require('node:assert/strict');
module.exports=async({page,frame,wait,btn,state,drag,box})=>{
 const result=await frame.evaluate(async()=>{
   const c=document.createElement('canvas');c.width=1024;c.height=620;
   const g=c.getContext('2d',{willReadFrequently:true});
   function render(bg,mode){
     g.fillStyle=bg;g.fillRect(0,0,c.width,c.height);
     g.fillStyle='white';g.font='bold 32px Arial';
     if(mode==='letters')g.fillText('Field notes',320,258);
     if(mode==='blank')g.fillRect(320,204,200,34);
     if(mode==='noise')for(let i=0;i<245;i++)g.fillRect(300+i%175,200+i*71%80,1,1);
     if(mode==='gradient'){const grad=g.createLinearGradient(0,0,1000,0);grad.addColorStop(0,bg);grad.addColorStop(1,'#fff');g.fillStyle=grad;g.fillRect(0,0,1024,620)}
     return findRegions(g.getImageData(0,0,1024,620).data,1024,620).filter(q=>q.faint);
   }
   const controls=['blank','noise','gradient'].map(k=>render('#f9f6ee',k).length);
   const positives=['#fcf9f5','#fffaf0','#f9f6ee','#fdfbf9','#f5efe5'].map(bg=>render(bg,'letters'));
   render('#fcf9f5','letters');
   await InPlace.load(c.toDataURL());
   return {controls,positives}
 });
 console.log(JSON.stringify(result));
 assert.deepEqual(result.controls,[0,0,0]);
 assert(result.positives.every(a=>a.length===1&&a[0].w>130));
 await wait(()=>Picker.status().status!=='searching');
 const point=()=>frame.evaluate(()=>{const r=Picker.status().regions.find(r=>r.faint);return {x:cam.x+(current().left+r.x+r.w/2)*cam.z,y:cam.y+(current().top+r.y+r.h/2)*cam.z}});
 const p=await point();
 await page.mouse.click(box.x+p.x,box.y+p.y);
 await wait(()=>Picker.pending?.faint);
 await btn('zoom').click();
 await wait(()=>Lens.factor>2);
 const q=await point(),z=(await state()).z;
 await page.screenshot({path:'evidence/cream.png'});
 await page.keyboard.down('Control');await drag(q.x,q.y,0,Math.round(52*z));await page.keyboard.up('Control');
 await wait(()=>current().items.some(o=>o.lift));
 await frame.evaluate(()=>Promise.all(current().items.filter(o=>o.src).map(o=>picture(o.src).decode())));
 const counts=await frame.evaluate(()=>{
   const b=current(),o=b.items.find(o=>o.lift);
   const c=document.createElement('canvas');c.width=1024;c.height=620;
   const g=c.getContext('2d',{willReadFrequently:true});
   renderBoard(g,b,b.width);
   const d=g.getImageData(0,0,1024,620).data;
   let residual=0,letters=0,elsewhere=0;
   for(let i=0;i<d.length;i+=4){
     if(d[i]===252&&d[i+1]===249&&d[i+2]===245)continue;
     const x=i/4%1024,y=Math.floor(i/4096);
     if(x<310||x>520)elsewhere++;
     else if(y<270)residual++;else if(y<330)letters++;else elsewhere++;
   }
   return {residual,letters,elsewhere,dy:o.y-o.lift.y,dx:o.x-o.lift.x}
 });
 console.log('Moved via real canvas drag',counts);
 assert(Math.abs(counts.dy-52)<1&&Math.abs(counts.dx)<1);
 assert(counts.letters>800&&counts.elsewhere===0&&counts.residual===0);
 await btn('zoom').click();await btn('undo').click();await wait(()=>current().items.length===1);
 await btn('redo').click();await wait(()=>current().items.length===2);
};
