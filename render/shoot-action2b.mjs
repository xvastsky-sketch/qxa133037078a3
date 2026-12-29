import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:540,height:960});
for(const b of [26,30,34,38]){
 const url=`http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/white-action2-b${b}.bvh&cam=close&w=540&h=960&bg=8a8f98`;
 await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
 await page.waitForFunction('window.ready===true',{timeout:60000});
 await page.evaluate(t=>window.renderFrame(t),0.5);
 await page.screenshot({path:`/tmp/action2-b${b}.png`}); console.log(b);
}
await browser.close();
