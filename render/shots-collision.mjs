import puppeteer from 'puppeteer';
const frames=[0,34,76,120,166,170,222,286,340,394,412];
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
for(const [tag,bvh] of [['base','../out/baseline-nocollision-30beat.bvh'],['coll','../out/dance-white-blender-collision-30beat.bvh']]){
  const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
  const url=`http://127.0.0.1:8932/render/tripo.html?glb=../white-model-blender.glb&bvh=${bvh}&cam=half&w=720&h=1280&cammove=beat&bpm=129.2`;
  await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
  await page.waitForFunction('window.ready===true',{timeout:60000});
  for(const f of frames){ await page.evaluate(t=>window.renderFrame(t),f/30);
    await page.screenshot({path:`/tmp/shot-${tag}-${f}.png`}); }
  await page.close();
}
await browser.close(); console.log('done');
