import puppeteer from 'puppeteer';
import fs from 'fs';
fs.mkdirSync('/tmp/anime-fix-frames',{recursive:true});
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
page.on('console',m=>console.log('PAGE',m.text())); page.on('pageerror',e=>console.log('ERR',e.message));
const url='http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-underwear.glb&bvh=../out/dance-animebody-v3-underwear-fix30.bvh&cam=half&w=720&h=1280&cammove=beat&bpm=129.2';
await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
console.log('mapped',await page.evaluate(()=>window.mappedBones.length),await page.evaluate(()=>window.mappedBones.join(',')));
for(let f=0;f<120;f++){await page.evaluate(t=>window.renderFrame(t),f/30);
 await page.screenshot({path:`/tmp/anime-fix-frames/f${String(f).padStart(3,'0')}.png`});}
await browser.close(); console.log('done');
