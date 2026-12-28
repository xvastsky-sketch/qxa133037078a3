import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
for (const g of ['0.65','0.8','0.9','1.0']) {
  const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
  const url=`http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-underwear.glb&bvh=../out/gain-${g}.bvh&cam=half&w=720&h=1280&cammove=beat&bpm=129.2`;
  await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
  await page.waitForFunction('window.ready===true',{timeout:60000});
  for (const f of [10,50,90,110]) {
    await page.evaluate(t=>window.renderFrame(t),f/30);
    await page.screenshot({path:`/tmp/gain-${g}-f${f}.png`});
  }
  await page.close();
}
await browser.close(); console.log('done');
