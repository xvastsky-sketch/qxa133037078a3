import puppeteer from 'puppeteer';
import fs from 'fs';
const tag = process.argv[2] || 'fistfix';
const browser = await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page = await browser.newPage(); await page.setViewport({width:1080,height:1920});
page.on('pageerror', e=>console.log('ERR', e.message));
const url = `http://127.0.0.1:8934/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/dance-${tag}-4s.bvh&cam=close&w=1080&h=1920&bg=8a8f98&expr=smile:0.6,blink:0.15,a:0.15`;
await page.goto(url, {waitUntil:'networkidle0', timeout:60000});
await page.waitForFunction('window.ready===true', {timeout:60000});
const frames = [25,30,35,40];
const probes = {};
for (const f of frames) probes[f] = await page.evaluate(t=>window.meshProbe(t), f/30);
await page.evaluate(t=>window.renderFrame(t), 35/30);
await page.screenshot({path:`/home/hatch/workspace/ajian-mazat-demo/out/white-${tag}-action.png`});
// contact sheet frames
await page.setViewport({width:720,height:1280});
await page.goto(url.replace('w=1080&h=1920','w=720&h=1280'), {waitUntil:'networkidle0', timeout:60000});
await page.waitForFunction('window.ready===true', {timeout:60000});
fs.mkdirSync('/tmp/fistfix-frames',{recursive:true});
for (const f of [15,25,35,45,70,89,105,120]) {
  await page.evaluate(t=>window.renderFrame(t), f/30);
  await page.screenshot({path:`/tmp/fistfix-frames/f${String(f).padStart(3,'0')}.png`});
}
await browser.close();
fs.writeFileSync(`/home/hatch/workspace/ajian-mazat-demo/out/${tag}-meshprobe.json`, JSON.stringify(probes,null,1));
for (const f of frames) {
  const p = probes[f];
  console.log('frame', f, 'headverts', p.head_vertices);
  for (const side of ['left','right']) {
    const s = p.sides[side];
    console.log(' ', side, Object.entries(s).map(([k,v])=>`${k}:${v.min_signed_cm}cm vis${v.visible_ratio}`).join(' '));
  }
}
