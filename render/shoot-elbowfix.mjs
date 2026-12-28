import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
await page.goto('http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-underwear.glb&bvh=../out/probe-fingeraxis-elbow-fix.bvh&cam=half&w=720&h=1280',{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
for (const f of [10,30,60,90,115,130]) {
  await page.evaluate(t=>window.renderFrame(t),f/30);
  await page.screenshot({path:`/tmp/elbowfix-f${f}.png`});
}
await browser.close(); console.log('done');
