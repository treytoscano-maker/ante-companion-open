const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve(process.env.KODO_EVIDENCE || '.local-dev/evidence');
fs.mkdirSync(out,{recursive:true});
const check=(v,text)=>{assert.ok(v,text);console.log('PASS  '+text)};
async function run(fn) {
 const browser=await chromium.launch({args:['--disable-background-networking']});
 const page=await browser.newPage({viewport:{width:1500,height:940},acceptDownloads:true,reducedMotion:'reduce'});
 const errors=[],external=[];
 page.setDefaultTimeout(10000);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,480))});
 page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(new URL(r.url()).origin)});
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,220))});
 try{
   await page.goto(pathToFileURL(path.resolve('dist/Quick-Edit.html')).href);
   await page.waitForSelector('iframe');
   const frame=()=>page.frames().find(f=>f.parentFrame()&&f.name()===page._activeName)||page.frames()[1];
   const panel=()=>page.frameLocator('iframe:visible');
   const shot=async name=>{await page.waitForTimeout(120);await page.screenshot({path:path.join(out,name+'.jpg'),quality:90})};
   await fn({page,browser,frame,panel,shot,check,out});
   assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
   console.log('PASS  No remote page requests or uncaught errors.');
 }catch(e){await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e}
 finally{await browser.close()}
}
module.exports={run,check,out};
