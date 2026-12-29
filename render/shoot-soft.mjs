import puppeteer from 'puppeteer';
import fs from 'fs';
const OUT='/home/hatch/workspace/ajian-mazat-demo/out';
fs.mkdirSync('/tmp/soft-frames',{recursive:true});
const browser=await puppeteer.launch({args:['--no-sandbox','--disable-gpu-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(); await page.setViewport({width:720,height:1280});
page.on('pageerror',e=>console.log('ERR',e.message));
const base='http://127.0.0.1:8941/render/tripo.html?glb=../anime-body-v3-white.glb&bvh=../out/dance-fistfix-4s.bvh&cam=close&w=720&h=1280&bg=8a8f98&expr=smile:0.6,blink:0.15,a:0.15';
await page.goto(base,{waitUntil:'networkidle0',timeout:60000});
await page.waitForFunction('window.ready===true',{timeout:60000});
// pass 1: probe displacement over the whole clip, sequential frames
const rows=await page.evaluate(()=>{
  const out=[];
  for(let f=0;f<=132;f++){ window.renderFrame(f/30); const p=window.softProbe();
    out.push({f,magL:p.disp_mag_cm_L,magR:p.disp_mag_cm_R,dispL:p.disp_cm_L,dispR:p.disp_cm_R,
      maskL:p.mask_vertices_L,maskR:p.mask_vertices_R,maskMax:p.mask_max}); }
  return out;
});
const maxRow=rows.reduce((a,b)=>b.magL>a.magL?b:a);
const mean=rows.reduce((s,r)=>s+r.magL,0)/rows.length;
console.log('mask',rows[0].maskL,rows[0].maskR,rows[0].maskMax,'max',JSON.stringify(maxRow),'meanL',mean.toFixed(2));
// pass 2: same page; renderFrame(0) resets the spring (t goes backwards)
const shots=[0,15,30,45,60,75,90,105,120,maxRow.f];
for(let f=0;f<=132;f++){
  await page.evaluate(t=>window.renderFrame(t),f/30);
  if(shots.includes(f)) await page.screenshot({path:`/tmp/soft-frames/f${String(f).padStart(3,'0')}.png`});
}
fs.copyFileSync(`/tmp/soft-frames/f${String(maxRow.f).padStart(3,'0')}.png`,`${OUT}/soft-maxframe.png`);
// soft off at same frame for A/B (toggle zeroes the uniforms)
await page.evaluate(()=>window.softToggle(false));
await page.evaluate(t=>window.renderFrame(t),maxRow.f/30);
await page.screenshot({path:`${OUT}/soft-off-maxframe.png`});
const stats={bvh:'dance-fistfix-4s.bvh',frames:133,fps:30,
  mask_vertices_L:rows[0].maskL,mask_vertices_R:rows[0].maskR,mask_max:rows[0].maskMax,
  max_frame:maxRow.f,max_mag_cm_L:maxRow.magL,max_mag_cm_R:maxRow.magR,
  max_disp_cm_L:maxRow.dispL,mean_mag_cm_L:+mean.toFixed(2),
  samples:rows.filter((_,i)=>i%15===0).map(r=>({f:r.f,magL:r.magL,magR:r.magR}))};
fs.writeFileSync(`${OUT}/soft-stats.json`,JSON.stringify(stats,null,2));
await browser.close(); console.log('done',JSON.stringify(stats));
