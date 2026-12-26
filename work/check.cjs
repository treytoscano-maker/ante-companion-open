const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url'),{gestures}=require('../tests/host/gestures.cjs');
const fs=require('node:fs');
const errors=[],hello=async(p,file)=>{
 p.setDefaultTimeout(4100);
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,410))});
 p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('Unexpected network request')});
 await p.goto(pathToFileURL(path.resolve('dist/Quick-Edit.html')).href);
 await p.evaluate(()=>document.fonts.ready);
 const [take]=await Promise.all([p.waitForEvent('filechooser'),p.click('#intake [data-do=tool-image]')]);
 await take.setFiles(file);
 await p.waitForFunction(()=>current().capture&&Picker.status().status!=='searching'&&!sheet.open);
 await p.evaluate(()=>document.fonts.ready);
 return gestures(p,p.mainFrame());
};
const state=p=>p.evaluate(()=>({mode:tool,count:Select.members().length,items:current().items.slice(1).map(o=>[o.kind,Math.round(o.x),Math.round(o.y),Math.round(o.w),Math.round(o.h),o.lift?.repair]),pick:Picker.pending?.kind,revision:doc.revision}));
const check=(v,s)=>{assert(v,s);console.log('PASS',s)};
(async()=>{
const b=await chromium.launch({args:['--disable-background-networking']});
try{
 const page=width=>b.newPage({viewport:{width,height:width<500?780:910},offline:true,reducedMotion:'reduce'});
 const p=await page(1400);
 const g=await hello(p,'app/assets/sample.png');
 console.log(await state(p));
 console.log(await p.evaluate(()=>Picker.status().regions.slice(0,40).map(a=>[a.kind,a.x,a.y,a.w,a.h,a.label?'label':'',a.surface?.shape||''].join(' ')).join('\n')));
 await p.screenshot({path:'evidence/ready.png'});
 if(process.argv[2]) await require('./'+process.argv[2])({p,g,page,hello,state,check});
 assert.deepStrictEqual(errors,[]);
}finally{await b.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
