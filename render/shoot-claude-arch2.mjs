import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
for(const ang of [0,45]){
 const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
 page.on('pageerror',e=>console.log('ERR',e.message));
 const url=`http://127.0.0.1:8945/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/dance-claude-arch2-cheek_palm.bvh&cam=close&w=720&h=1280&bg=8a8f98&angle=${ang}&expr=smile:0.6,blink:0.15,a:0.15`;
 await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
 await page.waitForFunction('window.ready===true',{timeout:60000});
 for(const f of [18,32]){
  await page.evaluate(t=>window.renderFrame(t),f/30);
  await page.screenshot({path:`./out/claude-arch2-cheek-f${f}-${ang}deg.png`});
  console.log('shot',ang,f);
 }
 await page.close();
}
await browser.close();
