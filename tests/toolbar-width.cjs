'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),url=require('node:url'),path=require('node:path');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:636,height:50},offline:true,reducedMotion:'reduce'});
    await page.goto(url.pathToFileURL(path.resolve('native/Tools.html')).href);
    fs.mkdirSync('evidence/toolbar',{recursive:true});
    const fail=[];
    for(const width of [636,628,629,584,585,498,499,415,416,360,361,320,330,335,336,375,400,401,402,425,457,458,461,462,480,530,540,541,560,575,599,600,610,620,625,635,640,641,680,720]){
      await page.setViewportSize({width,height:50});
      for(const zoom of [1,15.9]){
        const problems=await page.evaluate(zoom=>{
          applyState({zoom,tool:'select',same:true});
          const bad=[],width=innerWidth;
          let right=0;
          for(const b of document.querySelectorAll('button')){
            const r=b.getBoundingClientRect();
            if(!r.width)continue;
            if(r.right>width-4||r.left<right||r.height<32||r.width<23||b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1)bad.push(b.dataset.id);
            right=r.right;
          }
          for(const id of ['select','group','text','region','ante','done','hide','comment','zoom']){
            const b=buttons[id];
            if(!b.offsetWidth||!b.getAttribute('aria-label'))bad.push('missing '+id);
            const s=b.querySelector('span');
            if(s&&width>=636&&!s.offsetWidth)bad.push('label '+id);
          }
          return bad;
        },zoom);
        if(problems.length)fail.push({width,zoom,problems});
        if([636,320,540].includes(width))await page.screenshot({path:'evidence/toolbar/'+width+'-'+zoom+'.png',omitBackground:true});
      }
    }
    if(fail.length)console.log(JSON.stringify(fail));
    assert.equal(fail.length,0);
    console.log('PASS  Toolbar fits 40 widths at 1× and 15.9× with full labels at 636.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
