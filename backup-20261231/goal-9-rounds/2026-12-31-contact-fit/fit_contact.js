#!/usr/bin/env node
/* 接触类离线求参: 在空间真网格引擎(window.__sign.measure)口径上坐标下降,
   只动拇指+接触对选中指, 非接触指不动; 目标指尖中心距~12mm(指腹贴合),
   <8mm 视为互穿代理惩罚, 门禁 <=20mm。本地零额度。 */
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
catch (e) { /* initShelf 等 UI 初始化失败不影响 __sign(已赋值) */ }
if (!window.__sign) { console.error('__sign unavailable'); process.exit(1); }

const SRC = process.env.HOME +
  '/workspace/goals/goal-9/hidden_files/2026-12-31-sign102/handshapes-v2.json';
const d = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const KEYS = ['T', 'I', 'M', 'R', 'P'];
const LIMITS = [[[-65, 60], [72, 60, 70]], [[-28, 18], [90, 105, 72]],
  [[-18, 20], [90, 105, 72]], [[-15, 22], [90, 105, 72]], [[-14, 30], [90, 105, 72]]];
// 接触对语义(指序 T=0,I=1,M=2,R=3,P=4); 兰花指=拇指-中指相触
const PAIRS = {
  'CSL61-12': [[0, 1]], 'CSL61-13': [[0, 1]], 'CSL61-17': [[0, 4]],
  'CSL61-25': [[0, 1], [0, 2]], 'CSL61-43': [[0, 1], [0, 2], [0, 3], [0, 4]],
  'CSL61-50': [[0, 1], [0, 2], [0, 3], [0, 4]],
  'CSL61-51': [[0, 1], [0, 2], [0, 3], [0, 4]], 'CSL61-54': [[0, 1]],
  'CSL61-57': [[0, 2]],
};
const TARGET = 12, FLOOR = 8;
function tips(f, e) { return window.__sign.measure(f, e.hand.d, e.hand.p).tips; }
function dist(t, a, b) { return Math.hypot(t[a][0]-t[b][0], t[a][1]-t[b][1], t[a][2]-t[b][2]) * 1000; }
function cost(f, f0, pairs, e) {
  const t = tips(f, e); let c = 0;
  for (const [a, b] of pairs) {
    const dd = dist(t, a, b);
    c += Math.pow(Math.max(0, dd - TARGET), 2) + 4 * Math.pow(Math.max(0, FLOOR - dd), 2);
  }
  let reg = 0;
  for (let j = 0; j < 5; j++) for (let k = 0; k < 4; k++)
    reg += Math.pow((f[j][k] - f0[j][k]) / 10, 2);
  return c + 1.2 * reg;
}
// 语义守卫: 单变量偏差上限(拇指方位放宽到对掌所需48°), 目标指MCP<=72防蜷成拳
let F0 = null;
const clampVar = (j, k, v) => {
  const cap = (j === 0 && k === 0) ? 48 : 28;
  v = Math.min(F0[j][k] + cap, Math.max(F0[j][k] - cap, v));
  v = k === 0 ? Math.min(LIMITS[j][0][1], Math.max(LIMITS[j][0][0], v))
              : Math.min(LIMITS[j][1][k - 1], Math.max(0, v));
  if (j > 0 && k === 1) v = Math.min(v, 72);
  return v;
};

const results = [], fitted = {};
const t0 = Date.now(); let evals = 0;
for (const e of d.entries) {
  if (!PAIRS[e.id]) continue;
  const pairs = PAIRS[e.id];
  const f0 = KEYS.map(k => [...e.hand.fingers[k]]);
  const f = f0.map(r => [...r]); F0 = f0;
  const before = pairs.map(([a, b]) => +dist(tips(f, e), a, b).toFixed(1));
  const vars = [...new Set(pairs.flat())];
  let best = cost(f, f0, pairs, e); evals++;
  for (const step of [8, 4, 2, 1, 0.5]) {
    let improved = true, guard = 0;
    while (improved && guard++ < 12) {
      improved = false;
      for (const j of vars) for (let k = 0; k < 4; k++) for (const s of [step, -step]) {
        const old = f[j][k], nv = clampVar(j, k, old + s);
        if (nv === old) continue;
        f[j][k] = nv; const c = cost(f, f0, pairs, e); evals++;
        if (c < best - 1e-9) { best = c; improved = true; } else f[j][k] = old;
      }
    }
  }
  const t = tips(f, e);
  const after = pairs.map(([a, b]) => +dist(t, a, b).toFixed(1));
  const maxDelta = Math.max(...f.flatMap((r, j) => r.map((v, k) => Math.abs(v - f0[j][k]))));
  const gate = after.every(v => v <= 20);
  fitted[e.id] = f.map(r => r.map(v => +v.toFixed(1)));
  results.push({ id: e.id, code: e.code, morph: e.morphology,
    pairs: pairs.map(([a, b]) => KEYS[a] + KEYS[b]), before_mm: before,
    after_mm: after, gate20: gate, max_delta_deg: +maxDelta.toFixed(1),
    fitted: fitted[e.id] });
  console.log(e.id, e.code, before.join('/'), '->', after.join('/'),
    gate ? 'PASS<=20' : 'REVIEW', 'maxΔ' + maxDelta.toFixed(1) + '°');
}
console.log('evals', evals, 'sec', ((Date.now() - t0) / 1000).toFixed(1));

// v3: 接触类(含别名同步 canonical 拟合值)写回 fingers/c/contact; 其余不动
const v3 = JSON.parse(JSON.stringify(d));
for (const e of v3.entries) {
  const srcId = fitted[e.id] ? e.id : (fitted[e.alias_of] ? e.alias_of : null);
  if (!srcId) continue;
  const f = fitted[srcId], r = results.find(x => x.id === srcId);
  KEYS.forEach((k, j) => { e.hand.fingers[k] = f[j]; });
  const fm = [[72, 60, 70], [90, 105, 72], [90, 105, 72], [90, 105, 72], [90, 105, 72]];
  e.hand.c = f.map((row, j) => +(row.slice(1).reduce((s, v, i) => s + v / fm[j][i], 0) / 3).toFixed(3));
  // opposition 0..1: 拇指三节弯曲均值归一(对掌程度代理, 与拟合参数同源可复算)
  const opposition = +(f[0].slice(1).reduce((s, v, i) => s + v / fm[0][i], 0) / 3).toFixed(3);
  e.hand.contact = { pairs: r.pairs, target_mm: TARGET, fitted_mm: r.after_mm,
    gate20: r.gate20, opposition, fitted_from: srcId,
    method: '真网格__sign.measure坐标下降2026-12-31,仅拇指+接触指,非接触指不动' };
  e.note += '; 2026-12-31接触求参 fitted_mm=' + r.after_mm.join('/') +
    (r.gate20 ? ' 过20mm门禁' : ' 未过20mm门禁维持REVIEW');
}
v3.format += ' | v3(2026-12-31): 接触类9组离线求参+contact/opposition字段,别名同步canonical';
const OUT = path.dirname(__filename);
fs.writeFileSync(path.join(OUT, 'handshapes-v3.json'), JSON.stringify(v3, null, 1));
fs.writeFileSync(path.join(OUT, 'fit-results.json'),
  JSON.stringify({ evals, results }, null, 1));
console.log('wrote handshapes-v3.json + fit-results.json');
