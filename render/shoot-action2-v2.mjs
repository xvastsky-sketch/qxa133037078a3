import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:1080,height:1920});
page.on('pageerror',e=>console.log('ERR',e.message));
for (const v of process.argv[2].split(',')){
  const base=`http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/white-action2-v2${v}.bvh&cam=close&w=1080&h=1920&bg=8a8f98&expr=smile:0.6,blink:0.15,a:0.15`;
  await page.goto(base,{waitUntil:'networkidle0',timeout:60000});
  await page.waitForFunction('window.ready===true',{timeout:60000});
  await page.evaluate(t=>window.renderFrame(t),0.5);
  await page.screenshot({path:`/home/hatch/workspace/ajian-mazat-demo/out/white-action2-v2${v}.png`});
  console.log('shot',v);
}
await browser.close(); console.log('done');
