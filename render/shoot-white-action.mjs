import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:1080,height:1920});
page.on('pageerror',e=>console.log('ERR',e.message));
// white-underwear final model, throatfix BVH (托腮 f8-55 hold~22-40, 推胸 f62-118 peak 86-92)
// half-body static cam, mid-gray bg so white underwear/skin keep contrast
const url='http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/dance-throatfix-4s.bvh&cam=close&w=1080&h=1920&bg=8a8f98';
await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
for(const f of [89]){
  await page.evaluate(t=>window.renderFrame(t),f/30);
  await page.screenshot({path:`/tmp/white-action-f${f}.png`});
  console.log('f'+f,'done');
}
await browser.close();
