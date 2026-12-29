import puppeteer from 'puppeteer';
import fs from 'fs';
fs.mkdirSync('/tmp/wristfix-frames',{recursive:true});
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
page.on('pageerror',e=>console.log('ERR',e.message));
const url='http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/dance-wristfix-4s.bvh&cam=close&w=720&h=1280&bg=8a8f98&expr=smile:0.6,blink:0.15,a:0.15';
await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
for(const f of [15,25,35,45,70,89,105,120]){
 await page.evaluate(t=>window.renderFrame(t),f/30);
 await page.screenshot({path:`/tmp/wristfix-frames/f${String(f).padStart(3,'0')}.png`});
 console.log('shot',f);
}
// complex single: contact hold frame 35 at higher res via same page viewport
await page.setViewport({width:1080,height:1920});
await page.goto(url.replace('w=720&h=1280','w=1080&h=1920'),{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
await page.evaluate(t=>window.renderFrame(t),35/30);
await page.screenshot({path:'/home/hatch/workspace/ajian-mazat-demo/out/white-wristfix-action.png'});
await browser.close(); console.log('done');
