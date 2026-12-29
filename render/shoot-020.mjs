import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
page.on('pageerror',e=>console.log('ERR',e.message));
const shots=[
 ['old-rest','../anime-body-v3-white.glb','full','rest',0],
 ['new-rest','../anime-body-v3-020-white.glb','full','rest',0],
 ['old-half','../anime-body-v3-white.glb','half','',30],
 ['new-half','../anime-body-v3-020-white.glb','half','',30],
];
for(const [name,glb,cam,pose,frame] of shots){
 const url=`http://127.0.0.1:8933/render/tripo.html?glb=${glb}&bvh=../out/dance-fistfix-4s.bvh&cam=${cam}&w=720&h=1280&bg=8a8f98${pose?'&pose='+pose:''}&expr=smile:0.6,blink:0.15`;
 await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
 await page.waitForFunction('window.ready===true',{timeout:60000});
 const expr=await page.evaluate(()=>window.exprNames);
 await page.evaluate((f)=>window.renderFrame(f),frame);
 await page.screenshot({path:`/tmp/020-${name}.png`});
 console.log(name,'done morphs',expr.length);
}
await browser.close();
