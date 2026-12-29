#!/usr/bin/env node
// Rig white-model with Mesh2Motion's own SkinningAlgorithm (MIT, github.com/Mesh2Motion/mesh2motion-app).
// Skeleton: Mesh2Motion human rig structure/names, joint positions injected from
// out/white-model-joints-v2.json (fitted by rig_white_v2.py) instead of manual dragging.
// Mesh: same geometry as white-model-rigged-v2.glb (incl. 1.08 hand scale) so only weights differ.
// Exported bones renamed to Ajian/VRM names so render/tripo.html BVH retarget works unchanged.
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const S = 1.65;

// ---------- prepare Mesh2Motion solver sources for headless node ----------
const runDir = '/tmp/m2m-run';
fs.rmSync(runDir, { recursive: true, force: true });
const srcLib = path.join(HERE, 'mesh2motion/src/lib');
const files = [
  'Utilities.ts', 'RigConfig.ts', 'AssetManifest.ts',
  'enums/SkeletonType.ts',
  'solvers/SkinningAlgorithm.ts', 'solvers/WeightCalculator.ts',
  'solvers/WeightSmoother.ts', 'solvers/WeightNormalizer.ts',
  'solvers/ExtremityWeightCorrector.ts', 'solvers/HeadWeightCorrector.ts',
  'solvers/BoneClassifier.ts',
];
const threePath = path.join(HERE, 'render/node_modules/three/build/three.module.js');
for (const f of files) {
  let code = fs.readFileSync(path.join(srcLib, f), 'utf8');
  code = code
    .replaceAll("from 'three'", `from '${threePath}'`)
    .replace(/from '(\.[^']*?)\.js'/g, "from '$1.ts'")
    .replace(/from '(\.[^']*?)'(?!\.ts)/g, (m, p) => (p.endsWith('.json')||p.endsWith('.ts')) ? m : `from '${p}.ts'`)
    .replace(/from '(\.[^']*?\.json)'/g, "from '$1' with { type: 'json' }");
  const dest = path.join(runDir, 'lib', f);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, code);
}
// interfaces (type-only, but Utilities imports two as values)
for (const f of fs.readdirSync(path.join(srcLib, 'interfaces'))) {
  const dest = path.join(runDir, 'lib/interfaces', f);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let code = fs.readFileSync(path.join(srcLib, 'interfaces', f), 'utf8');
  code = code.replaceAll("from 'three'", `from '${threePath}'`)
    .replace(/from '(\.[^']*?)\.js'/g, "from '$1.ts'")
    .replace(/from '(\.[^']*?)'(?!\.ts)/g, (m, p) => (p.endsWith('.json')||p.endsWith('.ts')) ? m : `from '${p}.ts'`);
  fs.writeFileSync(dest, code);
}
fs.mkdirSync('/tmp/static/assets', { recursive: true });
for (const f of ['manifest.json', 'props_manifest.json'])
  fs.copyFileSync(path.join(HERE, 'mesh2motion/static/assets', f), path.join('/tmp/static/assets', f));

const THREE = await import(threePath);
const { default: SkinningAlgorithm } = await import(pathToFileURL(path.join(runDir, 'lib/solvers/SkinningAlgorithm.ts')).href);
const { SkeletonType } = await import(pathToFileURL(path.join(runDir, 'lib/enums/SkeletonType.ts')).href);

// ---------- load mesh geometry from local v2 rigged GLB ----------
function loadGlb(file) {
  const d = fs.readFileSync(file);
  const clen = d.readUInt32LE(12);
  const g = JSON.parse(d.subarray(20, 20 + clen).toString());
  const off = 20 + clen, blen = d.readUInt32LE(off);
  const bin = d.subarray(off + 8, off + 8 + blen);
  const acc = i => {
    const a = g.accessors[i], bv = g.bufferViews[a.bufferView];
    const dt = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
    return new dt(bin.buffer, bin.byteOffset + start, a.count * n);
  };
  return { g, acc };
}
const { g, acc } = loadGlb(path.join(HERE, 'white-model-rigged-v2.glb'));
const prim = g.meshes[0].primitives[0];
const pos = acc(prim.attributes.POSITION), nrm = acc(prim.attributes.NORMAL),
      uv = acc(prim.attributes.TEXCOORD_0), idx = acc(prim.indices);
console.log('verts', pos.length / 3, 'tris', idx.length / 3);

// ---------- Mesh2Motion human skeleton, positions from fitted joints ----------
const J = JSON.parse(fs.readFileSync(path.join(HERE, 'out/white-model-joints-v2.json'), 'utf8'));
const P = k => J[k].map(v => v * S);
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const ext = (tip, prev, f = 0.8) => tip.map((v, i) => v + (v - prev[i]) * f);

// [m2mName, parent, worldPos, exportName]
const spec = [];
const add = (name, parent, p, exp) => spec.push([name, parent, p, exp || name]);
add('root', null, [0, 0, 0]);
add('pelvis', 'root', P('hips'), 'hips');
add('spine_01', 'pelvis', P('spine'), 'spine');
add('spine_02', 'spine_01', mid(P('spine'), P('chest')));
add('spine_03', 'spine_02', P('chest'), 'chest');
add('neck_01', 'spine_03', P('neck'), 'neck');
add('head', 'neck_01', P('head'));
add('head_leaf', 'head', [0, 0.99 * S, 0.005 * S]);
for (const [side, s] of [['left', 'l'], ['right', 'r']]) {
  add(`clavicle_${s}`, 'spine_03', P(`${side}Shoulder`), `${side}Shoulder`);
  add(`upperarm_${s}`, `clavicle_${s}`, P(`${side}UpperArm`), `${side}UpperArm`);
  add(`lowerarm_${s}`, `upperarm_${s}`, P(`${side}LowerArm`), `${side}LowerArm`);
  add(`hand_${s}`, `lowerarm_${s}`, P(`${side}Hand`), `${side}Hand`);
  const fingers = [['thumb', 'Thumb', ['Metacarpal', 'Proximal', 'Distal']],
                   ['index', 'Index', ['Proximal', 'Intermediate', 'Distal']],
                   ['middle', 'Middle', ['Proximal', 'Intermediate', 'Distal']],
                   ['ring', 'Ring', ['Proximal', 'Intermediate', 'Distal']],
                   ['pinky', 'Little', ['Proximal', 'Intermediate', 'Distal']]];
  for (const [m2m, aj, segs] of fingers) {
    let parent = `hand_${s}`;
    segs.forEach((seg, i) => {
      add(`${m2m}_0${i + 1}_${s}`, parent, P(`${side}${aj}${seg}`), `${side}${aj}${seg}`);
      parent = `${m2m}_0${i + 1}_${s}`;
    });
    add(`${m2m}_04_leaf_${s}`, parent,
        ext(P(`${side}${aj}${segs[2]}`), P(`${side}${aj}${segs[1]}`)));
  }
  add(`thigh_${s}`, 'pelvis', P(`${side}UpperLeg`), `${side}UpperLeg`);
  add(`calf_${s}`, `thigh_${s}`, P(`${side}LowerLeg`), `${side}LowerLeg`);
  add(`foot_${s}`, `calf_${s}`, P(`${side}Foot`), `${side}Foot`);
  add(`ball_${s}`, `foot_${s}`, P(`${side}Toes`), `${side}Toes`);
  add(`ball_leaf_${s}`, `ball_${s}`, ext(P(`${side}Toes`), P(`${side}Foot`)));
}
console.log('bones', spec.length);

const boneObjs = {};
for (const [name, parent, p] of spec) {
  const b = new THREE.Bone();
  b.name = name;
  const pp = parent ? spec.find(s => s[0] === parent)[2] : [0, 0, 0];
  b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
  boneObjs[name] = b;
  if (parent) boneObjs[parent].add(b);
}
boneObjs.root.updateMatrixWorld(true);

// ---------- run Mesh2Motion skinning ----------
const geom = new THREE.BufferGeometry();
geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
geom.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
const solver = new SkinningAlgorithm(boneObjs.root, SkeletonType.Human);
solver.set_geometry(geom);
const [skinIdx, skinWt] = solver.calculate_indexes_and_weights();
console.log('weights done', skinIdx.length / 4, 'verts');

// stats
const boneNames = [];
boneObjs.root.traverse(b => { if (b.isBone) boneNames.push(b.name); });
const used = new Map();
let maxW = 0, rigid = 0;
for (let i = 0; i < skinWt.length / 4; i++) {
  const w = skinWt.slice(i * 4, i * 4 + 4);
  maxW += Math.max(...w); if (Math.max(...w) > 0.9) rigid++;
  for (let k = 0; k < 4; k++) if (w[k] > 0.001)
    used.set(boneNames[skinIdx[i * 4 + k]], (used.get(boneNames[skinIdx[i * 4 + k]]) || 0) + 1);
}
// solver indices follow traverse order; remap to spec order for GLB joints
const remap = boneNames.map(n => spec.findIndex(s => s[0] === n));
for (let i = 0; i < skinIdx.length; i++) skinIdx[i] = remap[skinIdx[i]];
console.log('bone order == spec order:', JSON.stringify(boneNames) === JSON.stringify(spec.map(s => s[0])), 'remapped');
console.log('maxW mean', (maxW / (skinWt.length / 4)).toFixed(3),
            'verts >0.9 single-bone', (rigid / (skinWt.length / 4)).toFixed(3));
console.log('bones receiving weights:', used.size, [...used.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}:${c}`).join(' '));

// ---------- write GLB (export names = Ajian) ----------
const chunks = [];
function addChunk(arr, comp, typ, target) {
  chunks.push([Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength),
               { componentType: comp, count: arr.length / ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[typ]), type: typ }, target]);
  return chunks.length - 1;
}
const aPos = addChunk(new Float32Array(pos), 5126, 'VEC3', 34962);
chunks[aPos][1].min = [0, 1, 2].map(k => Math.min(...Array.from({ length: pos.length / 3 }, (_, i) => pos[i * 3 + k])));
chunks[aPos][1].max = [0, 1, 2].map(k => Math.max(...Array.from({ length: pos.length / 3 }, (_, i) => pos[i * 3 + k])));
const aNrm = addChunk(new Float32Array(nrm), 5126, 'VEC3', 34962);
const aUv = addChunk(new Float32Array(uv), 5126, 'VEC2', 34962);
const aJnt = addChunk(new Uint8Array(skinIdx), 5121, 'VEC4', 34962);
const aWt = addChunk(new Float32Array(skinWt), 5126, 'VEC4', 34962);
const aIdx = addChunk(new Uint32Array(idx), 5125, 'SCALAR', 34963);
const ibm = new Float32Array(spec.length * 16);
spec.forEach(([, , p], i) => {
  const m = new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]);
  ibm.set(m.elements, i * 16);
});
const aIbm = addChunk(ibm, 5126, 'MAT4');

let binOut = Buffer.alloc(0); const views = [], accessors = [];
for (const [b, a, target] of chunks) {
  const pad = (4 - binOut.length % 4) % 4;
  binOut = Buffer.concat([binOut, Buffer.alloc(pad)]);
  const v = { buffer: 0, byteOffset: binOut.length, byteLength: b.length };
  if (target) v.target = target;
  views.push(v);
  accessors.push({ ...a, bufferView: views.length - 1 });
  binOut = Buffer.concat([binOut, b]);
}
const nodes = spec.map(([name, parent, p, exp]) => {
  const pp = parent ? spec.find(s => s[0] === parent)[2] : [0, 0, 0];
  return { name: exp, translation: p.map((v, i) => v - pp[i]), children: [] };
});
spec.forEach(([, parent], i) => { if (parent) nodes[spec.findIndex(s => s[0] === parent)].children.push(i); });
nodes.forEach(n => { if (!n.children.length) delete n.children; });
const meshNode = nodes.length;
nodes.push({ name: 'white-model', mesh: 0, skin: 0 });
const gltf = {
  asset: { version: '2.0', generator: 'Mesh2Motion SkinningAlgorithm (MIT) + fitted joints from rig_white_v2.py' },
  scene: 0,
  scenes: [{ nodes: [0, meshNode] }],
  nodes,
  meshes: [{ name: 'white-model', primitives: [{
    attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv, JOINTS_0: aJnt, WEIGHTS_0: aWt },
    indices: aIdx, material: 0 }] }],
  materials: [{ name: 'matte-grey', doubleSided: true,
    pbrMetallicRoughness: { baseColorFactor: [0.85, 0.855, 0.87, 1], roughnessFactor: 0.9, metallicFactor: 0 } }],
  skins: [{ name: 'mesh2motion-human', joints: spec.map((_, i) => i), skeleton: 0, inverseBindMatrices: aIbm }],
  accessors, bufferViews: views,
  buffers: [{ byteLength: binOut.length }],
};
let js = Buffer.from(JSON.stringify(gltf));
js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
binOut = Buffer.concat([binOut, Buffer.alloc((4 - binOut.length % 4) % 4)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + 8 + js.length + 8 + binOut.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binOut.length, 0); bh.writeUInt32LE(0x004E4942, 4);
const out = Buffer.concat([head, jh, js, bh, binOut]);
fs.writeFileSync(path.join(HERE, 'white-model-mesh2motion.glb'), out);
console.log('wrote white-model-mesh2motion.glb', out.length, 'bytes');
