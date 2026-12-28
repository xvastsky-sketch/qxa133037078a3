import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
for (const mode of ['old','new','negnew','x','y','z','negz','palmn']) {
  const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
  await page.goto(`http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-underwear.glb&bvh=../out/probe-axis-${mode}.bvh&cam=half&w=720&h=1280`,{waitUntil:'networkidle0',timeout:60000});
  await page.waitForFunction('window.ready===true',{timeout:60000});
  await page.evaluate(t=>window.renderFrame(t),0.5);
  await page.screenshot({path:`/tmp/axis-${mode}.png`});
  await page.close();
}
await browser.close(); console.log('done');
