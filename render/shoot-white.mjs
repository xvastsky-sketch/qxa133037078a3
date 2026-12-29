import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
page.on('pageerror',e=>console.log('ERR',e.message));
const shots=[
 ['old-half','../anime-body-v3-underwear.glb','half'],
 ['white-half','../anime-body-v3-white.glb','half'],
 ['old-full','../anime-body-v3-underwear.glb','full'],
 ['white-full','../anime-body-v3-white.glb','full'],
];
for(const [name,glb,cam] of shots){
 const url=`http://127.0.0.1:8933/render/tripo.html?glb=${glb}&bvh=../out/dance-throatfix-4s.bvh&cam=${cam}&w=720&h=1280&pose=rest`;
 await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
 await page.waitForFunction('window.ready===true',{timeout:60000});
 await page.evaluate(()=>window.renderFrame(0));
 await page.screenshot({path:`/tmp/white-${name}.png`});
 console.log(name,'done');
}
await browser.close();
