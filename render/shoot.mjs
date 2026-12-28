import puppeteer from 'puppeteer';
import fs from 'fs';
const [url,outDir,fpsArg,startArg,countArg,wArg,hArg] = process.argv.slice(2);
const fps = parseFloat(fpsArg||'30');
fs.mkdirSync(outDir,{recursive:true});
const browser = await puppeteer.launch({
  args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page = await browser.newPage();
await page.setViewport({width:parseInt(wArg||'720'),height:parseInt(hArg||'1280')});
page.on('console',m=>console.log('[page]',m.text()));
page.on('pageerror',e=>console.log('[pageerror]',e.message));
await page.goto(url,{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
const dur = await page.evaluate('window.duration');
const mapped = await page.evaluate('window.mappedBones');
console.log('duration',dur,'mapped',mapped.length,mapped.join(','));
const n = Math.round(dur*fps);
const start = parseInt(startArg||'0');
const count = parseInt(countArg||'0') || (n-start);
for (let i=start;i<Math.min(n,start+count);i++){
  await page.evaluate(t=>window.renderFrame(t), i/fps);
  await page.screenshot({path:`${outDir}/f${String(i).padStart(4,'0')}.png`});
}
await browser.close();
console.log('frames',n);
