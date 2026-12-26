async function gestures(page,f){
  const locator=key=>f.locator('[data-do="'+key+'"]:visible').first();
  const click=key=>locator(key).click();
  const pos=async (x,y)=>{
    const r=await f.locator('#art').boundingBox();
    const p=await f.evaluate(([x,y])=>({x:cam.x+(current().left+x)*cam.z,y:cam.y+(current().top+y)*cam.z}),[x,y]);
    return {x:r.x+p.x,y:r.y+p.y};
  };
  const tap=async(x,y,shift=false)=>{
    const p=await pos(x,y);if(shift)await page.keyboard.down('Shift');
    await page.mouse.click(p.x,p.y);if(shift)await page.keyboard.up('Shift');
  };
  const drag=async (x,y,a,b,options={})=>{
    const from=await pos(x,y),to=await pos(a,b);
    if(options.alt)await page.keyboard.down('Alt');
    await page.mouse.move(from.x,from.y);await page.mouse.down();
    await page.mouse.move(to.x,to.y,{steps:options.steps||6});
    if(options.cancel)await page.keyboard.press('Escape');
    await page.mouse.up();if(options.alt)await page.keyboard.up('Alt');
  };
  return {locator,click,pos,tap,drag,read:fn=>f.evaluate(fn)};
}
module.exports={gestures};
