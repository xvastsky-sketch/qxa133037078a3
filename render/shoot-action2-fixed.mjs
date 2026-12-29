import puppeteer from 'puppeteer';
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:1080,height:1920});
page.on('pageerror',e=>console.log('ERR',e.message));
const base='http://127.0.0.1:8933/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/white-action2-fixed.bvh&cam=close&w=1080&h=1920&bg=8a8f98';
// main: smile + slight blink (wink-ish both) + mouth a
await page.goto(base+'&expr=smile:0.6,blink:0.15,a:0.15',{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
console.log('exprNames',await page.evaluate(()=>window.exprNames));
await page.evaluate(t=>window.renderFrame(t),0.5);
await page.screenshot({path:'/home/hatch/workspace/ajian-mazat-demo/out/white-action2.png'});
// expression proof sheet frames: neutral / blink / happy / aa
for (const [name,expr] of [['neutral',''],['blink','blink:1'],['happy','happy:1'],['aa','a:1']]){
  await page.evaluate(e=>{ // reset then set
    window.setExpr('blink:0,joy:0,smile:0,a:0,i:0,u:0,e:0,o:0');
    if(e) window.setExpr(e);
  },expr);
  await page.evaluate(t=>window.renderFrame(t),0.5);
  await page.screenshot({path:`/tmp/expr-${name}.png`});
}
await browser.close(); console.log('done');
