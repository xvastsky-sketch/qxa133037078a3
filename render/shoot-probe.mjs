import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
for (const name of ['rest','cur','neg','zplus','zminus']) {
 for (const ang of [0,50]) {
  const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
  const url=`http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-underwear.glb&bvh=../out/probe-${name}.bvh&cam=full&w=720&h=1280&angle=${ang}`;
  await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
  await page.waitForFunction('window.ready===true',{timeout:60000});
  await page.evaluate(()=>window.renderFrame(0));
  await page.screenshot({path:`/tmp/probe-${name}-${ang}.png`});
  await page.close();
 }
}
await browser.close(); console.log('done');
