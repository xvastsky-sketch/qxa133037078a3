#!/usr/bin/env node
/* 五指聚拢类接触求参第二法: minimax(压最大对) + 方位序约束 I<=M<=R<=P 防交叉凑数。
   上轮平方和目标下 聚/五捏/O 方位角乱序(手指交叉), 本轮禁止。
   守卫同上轮: 单变量偏差<=28deg(拇指方位<=48), 目标指MCP<=72, 限位表内。
   腕位/掌向是刚体变换, 不改变同手指尖相对距, 故不纳入变量。本地零额度。 */
const fs = require('fs'), path = require('path');
global.window = global;
const el = () => ({ style: { setProperty() {} }, classList: { add() {}, toggle() {} },
  addEventListener() {}, appendChild() {}, append() {}, querySelectorAll: () => [],
  getContext: () => new Proxy({}, { get: (t, k) => k === 'canvas' ? {} : (() => {}) }),
  width: 0, height: 0, dataset: {}, children: [] });
global.document = { getElementById: () => el(), querySelectorAll: () => [],
  createElement: () => el(), addEventListener() {}, body: el() };
global.requestAnimationFrame = () => {}; global.performance = { now: () => 0 };
global.localStorage = { getItem: () => null, setItem() {} };
try { eval(fs.readFileSync(process.env.HOME +
  '/workspace/ts-spaces/shou-zhi-wu-dong-zuo-ku/assets/whitemodel.js', 'utf8')); }
catch (e) {}
if (!window.__sign) { console.error('__sign unavailable'); process.exit(1); }

const H = process.env.HOME + '/workspace/goals/goal-9/hidden_files/';
const v2 = JSON.parse(fs.readFileSync(H + '2026-12-31-sign102/handshapes-v2.json', 'utf8'));
const v3 = JSON.parse(fs.readFileSync(H + '2026-12-31-contact-fit/handshapes-v3.json', 'utf8'));
const KEYS = ['T', 'I', 'M', 'R', 'P'];
const LIMITS = [[[-65, 60], [72, 60, 70]], [[-28, 18], [90, 105, 72]],
  [[-18, 20], [90, 105, 72]], [[-15, 22], [90, 105, 72]], [[-14, 30], [90, 105, 72]]];
const IDS = ['CSL61-43', 'CSL61-50', 'CSL61-51'];
const PAIRS = [[0,1],[0,2],[0,3],[0,4]];
let evals = 0;
function tips(f, e) { evals++; return window.__sign.measure(f, e.hand.d, e.hand.p).tips; }
function dist(t, a, b) { return Math.hypot(t[a][0]-t[b][0], t[a][1]-t[b][1], t[a][2]-t[b][2]) * 1000; }
function pairDists(f, e) { const t = tips(f, e); return PAIRS.map(([a,b]) => dist(t,a,b)); }
function allPairStats(f, e) {
  const t = tips(f, e); let mn = 1e9, mx = 0;
  for (let a = 0; a < 5; a++) for (let b = a+1; b < 5; b++) {
    const d = dist(t,a,b); mn = Math.min(mn,d); mx = Math.max(mx,d);
  }
  return { cluster_diameter_mm: +mx.toFixed(1), min_pair_mm: +mn.toFixed(1) };
}
function cost(f, f0, e) {
  const ds = pairDists(f, e), mx = Math.max(...ds);
  let c = 1000 * Math.pow(Math.max(0, mx - 12), 2);
  for (const d of ds) c += 10 * Math.pow(Math.max(0, d - 12), 2)
    + 400 * Math.pow(Math.max(0, 8 - d), 2);
  let reg = 0;
  for (let j = 0; j < 5; j++) for (let k = 0; k < 4; k++)
    reg += Math.pow((f[j][k] - f0[j][k]) / 10, 2);
  return c + 0.5 * reg;
}
let F0 = null;
function clampVar(j, k, v, f) {
  const cap = (j === 0 && k === 0) ? 48 : 28;
  v = Math.min(F0[j][k] + cap, Math.max(F0[j][k] - cap, v));
  v = k === 0 ? Math.min(LIMITS[j][0][1], Math.max(LIMITS[j][0][0], v))
              : Math.min(LIMITS[j][1][k-1], Math.max(0, v));
  if (j > 0 && k === 1) v = Math.min(v, 72);
  if (k === 0 && j >= 1) { // 方位序 I<=M<=R<=P
    if (j > 1) v = Math.max(v, f[j-1][0]);
    if (j < 4) v = Math.min(v, f[j+1][0]);
  }
  return v;
}
function projectOrder(f) { // 把 I..P 方位角排序赋值, 作为有序起点
  const az = [1,2,3,4].map(j => f[j][0]).sort((a,b) => a-b);
  [1,2,3,4].forEach((j,i) => f[j][0] = az[i]);
  return f;
}
function descend(f, f0, e) {
  let best = cost(f, f0, e);
  for (const step of [4, 2, 1, 0.5, 0.25, 0.125]) {
    let improved = true, guard = 0;
    while (improved && guard++ < 10) {
      improved = false;
      for (let j = 0; j < 5; j++) for (let k = 0; k < 4; k++) for (const s of [step, -step]) {
        const old = f[j][k], nv = clampVar(j, k, old + s, f);
        if (nv === old) continue;
        f[j][k] = nv; const c = cost(f, f0, e);
        if (c < best - 1e-9) { best = c; improved = true; } else f[j][k] = old;
      }
    }
  }
  return { f, c: best };
}
// 确定性伪随机扰动(mulberry32, 固定种子可复现)
function rng(seed) { return function() { seed |= 0; seed = seed + 0x6D2B79F5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const results = [], fitted = {};
const t0 = Date.now();
for (const id of IDS) {
  const e2 = v2.entries.find(x => x.id === id);
  const e3 = v3.entries.find(x => x.id === id);
  const f0 = KEYS.map(k => [...e2.hand.fingers[k]]); F0 = f0;
  const fV3 = KEYS.map(k => [...e3.hand.fingers[k]]);
  const v3ds = pairDists(fV3, e2).map(v => +v.toFixed(1));
  const starts = [];
  starts.push(projectOrder(fV3.map(r => [...r])));
  starts.push(f0.map(r => [...r]));
  const rand = rng(20261231 + id.charCodeAt(7));
  for (let s = 0; s < 6; s++) {
    const f = projectOrder(fV3.map(r => [...r]));
    for (let j = 0; j < 5; j++) for (let k = 0; k < 4; k++)
      f[j][k] = clampVar(j, k, f[j][k] + (rand() * 2 - 1) * 10, f);
    starts.push(projectOrder(f));
  }
  let best = null;
  for (const st of starts) {
    const r = descend(st.map(r => [...r]), f0, e2);
    if (!best || r.c < best.c) best = r;
  }
  const f = best.f.map(r => r.map(v => +v.toFixed(2)));
  const ds = pairDists(f, e2).map(v => +v.toFixed(1));
  const az = [1,2,3,4].map(j => f[j][0]);
  const ordered = az.every((v,i) => i === 0 || az[i-1] <= v + 1e-9);
  const maxDelta = Math.max(...f.flatMap((r,j) => r.map((v,k) => Math.abs(v - f0[j][k]))));
  const atLimit = f.flatMap((r,j) => r.map((v,k) => k === 0
    ? (v <= LIMITS[j][0][0] + 0.01 || v >= LIMITS[j][0][1] - 0.01)
    : v >= LIMITS[j][1][k-1] - 0.01)).filter(Boolean).length;
  fitted[id] = f;
  results.push({ id, code: e2.code, v3_mm: v3ds, v3_max: Math.max(...v3ds),
    v3_azimuth: [1,2,3,4].map(j => fV3[j][0]),
    minimax_mm: ds, minimax_max: Math.max(...ds), gate20: Math.max(...ds) <= 20,
    azimuth: az, azimuth_ordered: ordered, max_delta_deg: +maxDelta.toFixed(1),
    at_limit_count: atLimit, ...allPairStats(f, e2), fitted: f });
  console.log(id, e2.code, 'v3', v3ds.join('/'), '-> minimax有序', ds.join('/'),
    Math.max(...ds) <= 20 ? 'PASS<=20' : 'REVIEW', 'az', az.join(','), 'maxΔ' + maxDelta.toFixed(1));
}
console.log('evals', evals, 'sec', ((Date.now()-t0)/1000).toFixed(1));

// v4: 三组换有序 minimax 参数(含别名 FS-CH/FS-O 同步), 其余不动
const v4 = JSON.parse(JSON.stringify(v3));
for (const e of v4.entries) {
  const srcId = fitted[e.id] ? e.id : (fitted[e.alias_of] ? e.alias_of : null);
  if (!srcId) continue;
  const f = fitted[srcId], r = results.find(x => x.id === srcId);
  KEYS.forEach((k,j) => { e.hand.fingers[k] = f[j]; });
  const fm = [[72,60,70],[90,105,72],[90,105,72],[90,105,72],[90,105,72]];
  e.hand.c = f.map((row,j) => +(row.slice(1).reduce((s,v,i) => s + v/fm[j][i], 0)/3).toFixed(3));
  e.hand.contact = { pairs: ['TI','TM','TR','TP'], target_mm: 12,
    fitted_mm: r.minimax_mm, gate20: r.gate20,
    opposition: +(f[0].slice(1).reduce((s,v,i) => s + v/fm[0][i], 0)/3).toFixed(3),
    azimuth_ordered: r.azimuth_ordered, cluster_diameter_mm: r.cluster_diameter_mm,
    min_pair_mm: r.min_pair_mm, fitted_from: srcId,
    method: '真网格__sign.measure minimax+方位序约束2026-12-31,多起点坐标下降' };
  e.note += '; 2026-12-31 minimax有序求参 fitted_mm=' + r.minimax_mm.join('/') +
    (r.gate20 ? ' 过20mm门禁' : ' 未过20mm门禁维持REVIEW') + ',方位序I<=M<=R<=P';
}
v4.format += ' | v4(2026-12-31): 五指聚拢3组 minimax+方位序约束重求参,别名同步canonical';
const OUT = path.dirname(__filename);
fs.writeFileSync(path.join(OUT, 'handshapes-v4.json'), JSON.stringify(v4, null, 1));
fs.writeFileSync(path.join(OUT, 'fit-minimax-results.json'),
  JSON.stringify({ evals, results }, null, 1));
console.log('wrote handshapes-v4.json + fit-minimax-results.json');
