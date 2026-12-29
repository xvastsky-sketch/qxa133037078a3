import puppeteer from 'puppeteer';
import fs from 'fs';
fs.mkdirSync('/tmp/ajianfusion-frames', {recursive: true});
const browser = await puppeteer.launch({args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader']});
const page = await browser.newPage();
await page.setViewport({width: 540, height: 960});
page.on('pageerror', e => console.log('ERR', e.message));
const base = 'http://127.0.0.1:8946/render/tripo.html?glb=../anime-body-v3-white.glb&cam=close&w=540&h=960&bg=8a8f98';
const variants = [
  ['before', base + '&bvh=../out/dance-fistfix-4s.bvh&expr=smile:0.6,blink:0.15'],
  ['after', base + '&bvh=../out/dance-ajianfusion-4s.bvh&exprtrack=../out/dance-ajianfusion-expr.json'],
];
for (const [tag, url] of variants) {
  await page.goto(url, {waitUntil: 'networkidle0', timeout: 60000});
  await page.waitForFunction('window.ready===true', {timeout: 60000});
  console.log(tag, 'exprTrack', await page.evaluate(() => !!window.exprTrack));
  for (const f of [12, 36, 70, 105]) {  // 36 = blink peak (1.2s)
    const applied = await page.evaluate(t => {
      window.renderFrame(t);
      return window.exprTrack ? window.applyExprTrack(t) : null;
    }, f / 30);
    await page.screenshot({path: `/tmp/ajianfusion-frames/${tag}-f${f}.png`});
    console.log(tag, f, JSON.stringify(applied));
  }
}
await browser.close();
console.log('done');
