import fs from 'fs';
import { open } from './anime-body/web/library.js';
const base = new URL('./anime-body/web/lib/', import.meta.url);
const wasm = fs.readFileSync(new URL('body_convert.wasm', base));
const data = fs.readFileSync(new URL('body_gen.bin', base));
const lib = await open(wasm);
lib.load(data);
const values = {
  height_cm: 165, leg_length: 1.03, shoulder_width: 0.98,
  bust_cm: 74, waist_cm: 54, hip_cm: 83, thigh_cm: 48, calf_cm: 31,
  face_width_mm: -2, jaw_width_mm: -3, chin_length_mm: -1,
  eye_spacing_mm: 1, eye_height_mm: 1, eye_tilt_deg: 2,
  mouth_width_mm: 1, face_fat_pct: 5, body_fat_pct: 4,
};
const ranges = lib.ranges(values);
const clamped = {};
for (const [k, v] of Object.entries(values)) {
  const it = lib.items[k], r = ranges[k];
  const lo = Math.max(it.min, r.min), hi = Math.min(it.max, r.max);
  const c = Math.min(hi, Math.max(lo, v));
  if (c !== v) clamped[k] = { want: v, got: c, lo, hi };
  values[k] = c;
  console.log(k, 'std=' + it.std, 'want=' + v, 'used=' + c, 'range=[' + lo + ',' + hi + ']');
}
console.log('clamped', JSON.stringify(clamped));
console.log('items', Object.keys(lib.items).length, Object.keys(lib.items).join(','));
const glb = lib.save(values, 'light', null, true);
fs.writeFileSync(new URL('./anime-body-v3-020-underwear.glb', import.meta.url), glb);
console.log('glb bytes', glb.length);
const vrm = lib.save(values, 'light', { name: 'anime-body-v3-020', author: 'zh' }, true);
fs.writeFileSync(new URL('./anime-body-v3-020.vrm', import.meta.url), vrm);
console.log('vrm bytes', vrm.length);
fs.writeFileSync(new URL('./out/animebody-v3-020-params.json', import.meta.url),
  JSON.stringify({ version: '0.2.0', triangles: 'light', values, clamped }, null, 2));
