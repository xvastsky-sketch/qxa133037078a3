import fs from 'fs';
import { open } from './anime-body/web/library.js';

const base = new URL('./anime-body/web/lib/', import.meta.url);
const wasm = fs.readFileSync(new URL('body_convert.wasm', base));
const data = fs.readFileSync(new URL('body_gen.bin', base));
const lib = await open(wasm);
lib.load(data);

const values = {
  height_cm: 165,
  leg_length: 1.03,
  shoulder_width: 0.98,
  bust_cm: 74,
  waist_cm: 54,
  hip_cm: 83,
  thigh_cm: 48,
  calf_cm: 31,
  face_width_mm: -2,
  jaw_width_mm: -3,
  chin_length_mm: -1,
  eye_spacing_mm: 1,
  eye_height_mm: 1,
  eye_tilt_deg: 2,
  mouth_width_mm: 1,
  face_fat_pct: 5,
  body_fat_pct: 4,
};

// report item ranges and coupled ranges, clamp if needed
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

const glbRaw = lib.save(values, 70000, null, true);
const vrm = lib.save(values, 70000, { name: 'anime-body-v3', author: 'zh' }, true);
fs.writeFileSync(new URL('./anime-body-v3.vrm', import.meta.url), vrm);
console.log('vrm bytes', vrm.length);

// white-model GLB: matte light gray, drop baseColor textures, keep normal maps
function whiten(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLen)));
  for (const m of json.materials || []) {
    m.pbrMetallicRoughness = m.pbrMetallicRoughness || {};
    delete m.pbrMetallicRoughness.baseColorTexture;
    m.pbrMetallicRoughness.baseColorFactor = [0.85, 0.85, 0.87, 1];
    m.pbrMetallicRoughness.metallicFactor = 0;
    m.pbrMetallicRoughness.roughnessFactor = 0.95;
    delete m.emissiveTexture;
    if (m.emissiveFactor) m.emissiveFactor = [0, 0, 0];
  }
  let js = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (js.length % 4)) % 4;
  const jsonChunk = new Uint8Array(js.length + pad).fill(0x20);
  jsonChunk.set(js);
  const rest = buf.subarray(20 + jsonLen);
  const out = new Uint8Array(20 + jsonChunk.length + rest.length);
  out.set(buf.subarray(0, 20));
  new DataView(out.buffer).setUint32(8, out.length, true);
  new DataView(out.buffer).setUint32(12, jsonChunk.length, true);
  out.set(jsonChunk, 20);
  out.set(rest, 20 + jsonChunk.length);
  return out;
}
const glb = Buffer.from(glbRaw);
fs.writeFileSync(new URL('./anime-body-v3-underwear.glb', import.meta.url), glb);
console.log('glb bytes', glb.length, 'raw', glbRaw.length);
fs.writeFileSync(new URL('./out/animebody-v3-params.json', import.meta.url),
  JSON.stringify({ values, clamped }, null, 2));
