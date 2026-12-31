// Screen and controls
import { open } from "./library.js";
import { read, address, query, keep } from "./local.js";
import { GIRTHS, SHORT, GROUPS, LABELS, PEOPLE, FACES, SHRINK, SIDES, IRIS, DRAWINGS, HIGHLIGHT, COLOURS, PLACES, POSE_NAMES, kind } from "./people.js";
import { POSES, moves, placed, room } from "./pose.js";
import { girth } from "./tape.js";
import { CREDIT, TERMS } from "./terms.js";
import { View, camera, seen, lowest } from "./view.js";
import { language, put, readPage, reason, say, speak, Trouble } from "./words.js";

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; };
const ANGLES = [[0, ["Front", "正面"]], [45, ["Angled", "斜め"]], [90, ["Side", "横"]], [180, ["Back", "後ろ"]]];
const CHOICES = {
  language: [["Language", "言語"], [["en", "English"], ["ja", "日本語"]]],
  view: [["View", "画面の切り替え"], [["one", ["One person", "1人を見る"]], ["all", ["All 10", "10人を並べる"]]]],
  both: [["Views", "見る向き"], [[true, ["Two views", "2つ並べる"]], [false, ["One, larger", "1つを大きく"]]]],
  compare: [["Compare with standard", "標準と比べる"], [["none", ["Off", "しない"]], ["side", ["Side by side", "横に並べる"]], ["shadow", ["Overlay", "影を重ねる"]]]],
  angle: [["Angle", "向き"], ANGLES],
  range: [["Framing", "見る範囲"], [["body", ["Body", "全身"]], ["face", ["Face", "顔"]], ["eyes", ["Eyes", "目"]]]],
  look: [["Display", "見せ方"], [["skin", ["Skin", "肌"]], ["gray", ["Gray", "灰色"]], ["net", ["Mesh", "網"]]]],
  inner: [["Underwear", "インナー"], [[true, ["On", "あり"]], [false, ["Off", "なし"]]]],
  wear: [["Wearing", "着るもの"], [["clothes", ["Clothes", "衣装"]], ["inner", ["Underwear", "インナー"]], ["none", ["Nothing", "なし"]]]], // S.inner is what the file gets
  triangles: [["Triangles", "三角形の数"], [["light", ["Light (~80k)", "軽量(約8万)"]], ["standard", ["Standard (~150k)", "標準(約15万)"]], ["original", ["Original (~530k)", "オリジナル(約53万)"]]]],
  which: [["Eyes to move", "動かす目"], [["right", ["Right only", "右目だけ"]], ["both", ["Both", "両目"]], ["left", ["Left only", "左目だけ"]]]],
  format: [["Format", "形式"], [["vrm", "VRM 1.0"], ["glb", "GLB"]]],
};
const TABS = { body: [["Body", "体"], "body"], face: [["Face", "顔"], "face"], eyes: [["Eyes", "目"], "eyes"], expression: [["Expression", "表情"], "face"] }; // name, and the framing that goes with it
const FACE_OF = { ...Object.fromEntries(FACES.flatMap(([group, , list]) => Object.keys(list).map((k) => [k, group]))), [SHRINK[0]]: "iris" };

// ---- loading

function helper() {
  const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" }), waiting = new Map();
  let count = 0;
  worker.onmessage = ({ data: { id, result, error } }) => { const [done, failed] = waiting.get(id); waiting.delete(id); if (error) failed(new Trouble(error)); else done(result); };
  worker.onerror = (e) => { for (const [, failed] of waiting.values()) failed(e.message ? new Error(e.message) : new Trouble(["Could not start the calculation", "計算を始められません"])); waiting.clear(); };
  return (what, rest = {}, give = []) => new Promise((done, failed) => { waiting.set(++count, [done, failed]); worker.postMessage({ id: count, what, ...rest }, give); });
}

let library, ask, view, ITEMS, NAMES;
const standard = () => Object.fromEntries(NAMES.map((n) => [n, ITEMS[n].std]));
const samples = [];
/** The body gets thinner by making all six girths smaller, down to this (%), and thicker by body_fat_pct. The screen shows one scale for both: 0 is standard */
const THINNEST = -10;
const thins = [];
/** How far a sample person is on the thin side of that scale: what most of its girths have in common */
const thinOf = (i) => thins[i] ??= (() => { const v = valuesOf(i), all = GIRTHS.map((n) => 100 * (v[n] / ITEMS[n].std - 1)).sort((a, b) => a - b); return v.body_fat_pct > 0 ? 0 : Math.min(0, Math.max(THINNEST, Math.round(5 * (all[2] + all[3])) / 10)); })();
/** Values of a sample person as it comes, before anyone changes it */
const valuesOf = (i) => ({ ...(samples[i] ??= { ...standard(), ...PEOPLE[i].values(ITEMS) }) });

// ---- current state

const S = {
  person: 0, values: null, thin: 0, view: "one", tab: "body", yaw: 0, pitch: 0, range: "body", scale: 1, shift: [0, 0], compare: "none", both: true, look: "skin", inner: true, clothes: true, triangles: "light", pose: "stand",
  others: {}, undo: null, // what was changed on the people not shown now; what the last reset took away
  touched: null, warning: "", faces: {}, saving: false, saveOpen: false, saveNote: "", format: "vrm", name: "", author: "",
  which: "both", apart: false, side: "left", // which eyes the expressions move; do the irises have a color each, and whose is being changed
};
const LINKED = { view: "one", tab: "body", yaw: 0, pitch: 0, range: "body", compare: "none", both: true, look: "skin", inner: true, clothes: true, triangles: "light", pose: "stand", which: "both" };

/** What is set for each person separately: the four tabs on the right. The rest of S is the same for all 10 */
const OWN = ["values", "thin", "faces", "which", "apart"];
const ownOf = (state) => Object.fromEntries(OWN.map((k) => [k, state[k]]));
const fresh = (i) => ({ values: valuesOf(i), thin: thinOf(i), faces: {}, which: "both", apart: false });
const stateOf = (i) => (i === S.person ? S : S.others[i] ?? fresh(i));
/** Everyone's changes, with those of the person shown now */
const everyone = () => ({ ...S.others, [S.person]: ownOf(S) });
/** How thick the body is on the scale of the screen */
const thickness = ({ values, thin } = S) => values.body_fat_pct || thin;
/** The girth that goes with this thickness: that of the sample, thinner by as much as the whole body, but not beyond the range of the item */
const goesWith = (n, i = S.person, thin = stateOf(i).thin) => Math.min(ITEMS[n].max, Math.max(ITEMS[n].min, valuesOf(i)[n] * (1 + thin / 100) / (1 + thinOf(i) / 100)));
/** Is an item changed on a person? A girth is not, as long as it goes with the thickness */
const differs = (n, i = S.person) => { const { values, thin } = stateOf(i); return n === "body_fat_pct" && Math.abs(thin - thinOf(i)) > 1e-6 || Math.abs(values[n] - (GIRTHS.includes(n) ? goesWith(n, i) : valuesOf(i)[n])) > 1e-6; };

function link() {
  const q = new URLSearchParams({ person: S.person + 1 }), own = valuesOf(S.person);
  for (const n of NAMES) if (S.values[n] !== own[n]) q.set(n, S.values[n]); // rounding would push a value at the end of its range outside
  if (S.thin !== thinOf(S.person)) q.set("thin", S.thin);
  const now = { ...S, range: likely() };
  for (const [k, v] of Object.entries(LINKED)) if (now[k] !== v) q.set(k, typeof now[k] === "number" ? Math.round(now[k]) : now[k]);
  for (const [k, amount] of Object.values(S.faces)) q.set("face." + k, amount);
  return String(q);
}
function follow(text) {
  const q = new URLSearchParams(text), person = Number(q.get("person"));
  if (S.values) S.others = everyone();
  S.person = PEOPLE[person - 1] ? person - 1 : 0;
  Object.assign(S, LINKED, fresh(S.person), { undo: null, scale: 1, shift: [0, 0], touched: null, warning: "", saveNote: "" });
  for (const [k, text] of q) {
    const v = Number(text);
    if (NAMES.includes(k) && Number.isFinite(v)) S.values[k] = Math.min(ITEMS[k].max, Math.max(ITEMS[k].min, ["iris_detail", "iris_highlight"].includes(k) ? Math.round(v) : v));
    else if (k === "thin") { if (Number.isFinite(v)) S.thin = Math.min(0, Math.max(THINNEST, v)); }
    else if (k.startsWith("face.")) { const face = k.slice(5); if (Object.hasOwn(FACE_OF, face) && v >= 0 && v <= 100) S.faces[FACE_OF[face]] = [face, v]; }
    else if (k === "yaw" || k === "pitch") { if (Number.isFinite(v)) S[k] = v; }
    else if (k === "clothes") S.clothes = text !== "false";
    else if (k === "pose") { if (Object.hasOwn(POSES, text)) S.pose = text; }
    else if (k === "tab") { if (Object.hasOwn(TABS, text)) S.tab = text; }
    else if (Object.hasOwn(LINKED, k)) { const now = (k === "triangles" && { 70000: "light", 140000: "standard", 0: "original" }[text]) || text, found = CHOICES[k][1].find(([value]) => String(value) === now); // links of 0.1.0 have numbers
       if (found) S[k] = found[0]; }
  }
  if (S.values.body_fat_pct > 0) S.thin = 0;
  if (q.has("person") && !PEOPLE[person - 1]) S.warning = ["The person in the link is no longer there. The standard body is used instead.", "リンクの人は、今の見本にいません。代わりに標準体型を使っています。"];
  const outside = beyond(S.values);
  if (outside) { Object.assign(S, { values: valuesOf(S.person), thin: thinOf(S.person) }); S.warning = [`A value in the link was out of range (${LABELS[outside][0]}).`, `リンクの値が、作れる範囲の外でした（${LABELS[outside][1]}）。`]; }
  S.apart = IRIS.left.some((n, i) => S.values[n] !== S.values[IRIS.right[i]]);
}
/** An item that is out of range, by itself or in the current combination */
function beyond(values) {
  const alone = NAMES.find((n) => values[n] < ITEMS[n].min || values[n] > ITEMS[n].max); // the library takes no such value
  if (alone) return alone;
  const ranges = library.ranges(values);
  return NAMES.find((n) => values[n] < ranges[n].min - 1e-9 || values[n] > ranges[n].max + 1e-9);
}

let message = ["Loading…", "読み込んでいます…"];
/** Notice over the model */
function tell(words) { message = words; $("message").textContent = say(message); }
function change(more) { Object.assign(S, OWN.some((k) => k in more) && { undo: null }, more); show(); }
function setItem(name, value) {
  if (name === "body_fat_pct") return setThickness(value);
  const { min, max } = library.ranges(S.values)[name], now = Math.min(max, Math.max(min, value)), [side, other] = IRIS.left.includes(name) ? [IRIS.left, IRIS.right] : [IRIS.right, IRIS.left], pair = S.apart ? null : other[side.indexOf(name)];
  change({ values: { ...S.values, [name]: now, ...(pair && { [pair]: now }) }, touched: name, warning: "" });
  remake();
}
/** at(share) for the largest share (0 to 1) of a change that keeps the values in range. share 0: as it is now */
function reach(at) {
  let good = 0, bad = 1;
  for (let n = 0; n < 12; n++) { const half = (good + bad) / 2; if (beyond(at(half).values)) bad = half; else good = half; }
  return at(good);
}
/** Makes the whole body thinner or thicker. What was changed on single parts stays, in % */
function setThickness(value) {
  const from = thickness(), to = Math.min(ITEMS.body_fat_pct.max, Math.max(THINNEST, value));
  const at = (t) => { const thin = Math.min(0, t), k = (1 + thin / 100) / (1 + S.thin / 100); return { thin, values: { ...S.values, body_fat_pct: Math.max(0, t), ...Object.fromEntries(GIRTHS.map((n) => [n, k === 1 ? S.values[n] : differs(n) ? k * S.values[n] : goesWith(n, S.person, thin)])) } }; };
  let next = at(to), warning = "";
  if (beyond(next.values)) {
    // as far as the parts that were changed allow
    next = reach((share) => at(from + share * (to - from)));
    warning = ["The parts that differ do not let it go further.", "部位の差があるため、今はここまでです。"];
  }
  change({ ...next, touched: "body_fat_pct", warning });
  remake();
}
/** Color [hue, saturation, brightness] of the iris that is being changed, or of both */
function paint(colour) {
  const values = { ...S.values };
  for (const [side] of SIDES) if (!S.apart || side === S.side) IRIS[side].forEach((n, i) => { values[n] = colour[i]; });
  change({ values, touched: null, warning: "" });
  remake();
}
const irisOf = (side) => IRIS[side].map((n) => S.values[n]);
/** Shows another person, as they were left */
function choose(i, more = {}) { change({ others: everyone(), ...ownOf(stateOf(i)), person: i, touched: null, warning: "", ...more }); remake(); }
/** Takes changes back to the sample. said: what was reset, for the notice with "Undo" */
function reset(said, more) {
  const from = document.activeElement?.closest(".back-to"); // it is disabled now, so the keyboard goes on to "Undo", and back
  change({ ...more, undo: { said, from, others: S.others, ...ownOf(S) }, touched: null, warning: "" });
  if (from) [...document.querySelectorAll(".undo")].find((b) => b.offsetParent)?.focus();
  remake();
}
const resetPerson = () => reset([PEOPLE[S.person].name[0], `${PEOPLE[S.person].name[1]}を`], fresh(S.person));
const resetAll = () => reset(["All 10 people", "10人とも"], { others: {}, ...fresh(S.person) });
function resetTab(tab) {
  const [[en, ja]] = TABS[tab], [name, namae] = PEOPLE[S.person].name, own = valuesOf(S.person);
  reset([`${en} of ${name}`, `${namae}の${ja}を`], tab === "expression" ? { faces: {}, which: "both" } : { values: { ...S.values, ...Object.fromEntries(namesOf(tab).map((n) => [n, own[n]])) }, ...(tab === "eyes" && { apart: false }), ...(tab === "body" && { thin: thinOf(S.person) }) });
}
function resetParts() {
  const at = (share) => ({ values: { ...S.values, ...Object.fromEntries(GIRTHS.map((n) => [n, share === 1 ? goesWith(n) : S.values[n] + share * (goesWith(n) - S.values[n])])) } }), all = at(1), over = beyond(all.values);
  const next = over ? reach(at) : all;
  // a press that moves nothing keeps the "Undo" of the one before
  if (!over || GIRTHS.some((n) => Math.abs(next.values[n] - S.values[n]) > .01)) reset(["Differences of the parts", "部位の差を"], next);
  if (over) change({ warning: ["Other items do not let the parts go back all the way.", "ほかの項目の値のため、部位の差は途中までしか戻せません。"] });
}
function undo() {
  const { said, from, ...before } = S.undo;
  change({ ...before, undo: null, touched: null, warning: "" });
  if (from) (from.disabled || !from.offsetParent ? document.querySelector("header [data-choice=view] [aria-pressed=true]") : from).focus();
  remake();
}
/** Notice of what the last reset took away */
const undone = () => [`Reset: ${S.undo.said[0]}`, `${S.undo.said[1]}戻しました`];

// ---- model

const made = { now: null, standard: new Map(), all: [], drawings: [], plain: null }; // all: the 10 people as they are now, for the small pictures and the 10-person view. plain: see measurePlain()
const shapes = new Map();
let last = Promise.resolve(), dressed; // dressed: done when the view has the clothes
/** One after the other, so that nobody clears the pictures of irises that another is about to use */
const person = (values, triangles) => (last = last.catch(() => {}).then(() => built(values, triangles)));
async function built(values, triangles) {
  await dressed;
  const key = NAMES.filter((n) => /^iris_(left|right|detail)/.test(n)).map((n) => values[n]).join(), model = await ask("build", { values, triangles, irises: !view.hasIrises(key) });
  if (model.irises) await view.setIrises(key, model.irises);
  if (model.look) { inside.look = model.look; await view.setLook(model.look); }
  if (model.shape) shapes.set(triangles, view.setShape(triangles, model.shape));
  await shapes.get(triangles);
  return view.add({ ...model, key, from: values, hidden: values.iris_highlight ? [] : ["glint"] });
}
let wanted = 0, running = null, resting;
/** Rebuild the model for the current values. If they change during the calculation, only the last ones are built again. Can be awaited until the last is done */
function remake() {
  wanted++;
  S.saveNote = "";
  return running ??= (async () => {
    let done;
    do {
      done = wanted;
      const { values, triangles } = S;
      try {
        if (!made.standard.has(triangles)) { if (made.now) tell(["Building…", "作っています…"]); made.standard.set(triangles, await person(standard(), triangles)); }
        const next = await person(values, triangles);
        if (made.now) view.remove(made.now);
        made.now = next;
        tell("");
        show();
      } catch (e) {
        const [en, ja] = reason(e);
        tell([`Could not build the model. ${en}`, `モデルを作れませんでした。${ja}`]);
      }
    } while (done !== wanted);
    running = null;
    clearTimeout(resting);
    resting = setTimeout(() => { measurePlain(); drawPeople(); }, 300); // not at every step of a slider
  })();
}
/** Girth (cm) of the finished body. Without fullness it is the item itself. While the next model is being built, what the item has changed since is added */
function finished(name) {
  const p = made.now, value = S.values[name];
  return S.values.body_fat_pct && p ? ((p.tape ??= {})[name] ??= girth(name, p, made.standard.get(p.triangles).points)) + value - p.from[name] : value;
}
const plainKey = () => JSON.stringify({ ...S.values, ...Object.fromEntries(GIRTHS.map((n) => [n, goesWith(n)])) });
/** Measures the same body with all parts as they go with its thickness, to say by how much a part differs */
async function measurePlain() {
  const key = plainKey();
  if (!S.values.body_fat_pct || made.plain?.key === key || !GIRTHS.some((n) => differs(n))) return;
  if (!made.standard.has("light")) made.standard.set("light", await person(standard(), "light")); // the screen may show more triangles
  const p = await person(JSON.parse(key), "light"), base = made.standard.get("light");
  made.plain = { key, sizes: Object.fromEntries(GIRTHS.map((n) => [n, girth(n, p, base.points)])) };
  view.remove(p);
  show();
}
/** By how much (cm) a part differs from what goes with the thickness */
const apartFrom = (n) => (S.values.body_fat_pct && made.plain?.key === plainKey() ? finished(n) - made.plain.sizes[n] : S.values[n] - goesWith(n));
let asked = 0;
/** Brings the finished girth to cm. With fullness the item is found by building and measuring */
async function setFinished(name, cm) {
  if (!S.values.body_fat_pct) return setItem(name, cm);
  const mine = ++asked;
  for (let n = 0; n < 4 && mine === asked; n++) {
    const before = S.values[name], off = cm - finished(name);
    if (Math.abs(off) < 0.05) return;
    setItem(name, before + off);
    if (S.values[name] === before) return;
    const wants = S.values;
    await running;
    if (S.values !== wants) return; // something else was changed meanwhile
  }
}

/** Bone movement. Lowers the model so the lowest point touches the floor */
function bonesOf(p, pose) {
  if (p.pose !== pose) {
    p.pose = pose;
    p.bones = moves(pose, p.shape, p.bone_place, room(pose, p));
    if (POSES[pose]) { const y = lowest(p, p.bones); for (const [, t] of p.bones) t[1] -= y; }
  }
  return p.bones;
}
const STOPS = ["eyes", "face", "body"]; // from near to far
/** What a framing shows: middle, vertical length (m) and distance of the camera */
function framing(p, range, pose, wide, beside = S.compare === "side" && S.view === "one") {
  if (range === "face") {
    const i = p.shape.bone_name.indexOf("head"), [r, t] = bonesOf(p, pose)[i], q = [p.bone_place[3 * i], p.bone_place[3 * i + 1] + 0.079, p.bone_place[3 * i + 2] + 0.012];
    return { at: [0, 1, 2].map((k) => r[3 * k] * q[0] + r[3 * k + 1] * q[1] + r[3 * k + 2] * q[2] + t[k]), high: 0.355 * Math.max(1, 0.85 / wide), far: 1.6 };
  }
  if (range === "eyes") {
    const at = middle(p, irisPoints(p), p.points, bonesOf(p, pose));
    return { at: [at[0], at[1] + 0.006, at[2]], high: Math.max(0.095, 0.16 / wide), far: 1.6 };
  }
  const low = beside ? -0.12 : -0.06, high = pose === "arms_up" ? 2.35 : 1.89, across = pose === "arms_out" ? 1.75 : 1.15;
  return { at: [0, (low + high) / 2, 0], high: Math.max(high - low, across / wide), far: 5 };
}
/** scale over 1 goes nearer than the framing. Under 1 it goes back, on the way to the next framing */
function cameraOf(p, range, pose, wide, extra = {}) {
  const { yaw, pitch, scale = 1, shift = [0, 0], beside } = extra, near = framing(p, range, pose, wide, beside), next = STOPS[STOPS.indexOf(range) + 1];
  let { at, far } = near;
  if (scale < 1 && next) {
    const to = framing(p, next, pose, wide, beside), share = Math.min(1, -Math.log(scale) / Math.log(to.high / near.high));
    at = at.map((v, k) => v + share * (to.at[k] - v));
    far *= (to.far / far) ** share;
  }
  return camera({ yaw, pitch, at: [at[0], at[1] + shift[1], at[2]], side: shift[0], high: near.high / scale, far });
}
const heights = () => Object.fromEntries(STOPS.map((r) => [r, framing(made.now, r, S.pose, part).high]));
/** How near a framing can be brought: from each of them to the same place */
const nearest = (range) => { const high = made.now && heights(); return high ? NEAREST * high[range] / high.eyes : NEAREST; };
/** The framing that is most like what is on the screen, for where only framings are kept: links and the 10 people */
function likely() {
  const next = STOPS[STOPS.indexOf(S.range) + 1], high = made.now && heights();
  return high && next && high[S.range] / S.scale > Math.sqrt(high[S.range] * high[next]) ? next : S.range;
}
/** Brings the camera nearer (times over 1) or takes it back, by way of the framings: whole body, face, eyes */
function approach(times) {
  const high = heights(), now = Math.min(high.body, high[S.range] / S.scale / times), range = STOPS.findLast((r) => high[r] <= now * (1 + 1e-6)) ?? "eyes";
  change({ range, scale: Math.min(nearest(range), high[range] / now), shift: [0, 0] });
}
/** Points of the irises of both eyes, or of one */
function irisPoints(p, side) {
  const s = p.shape, i = s.part_name.indexOf("iris"), all = s.irises ??= [...new Set(s.triangles.subarray(3 * s.part_start[i], 3 * s.part_start[i + 1]))];
  return side ? all.filter((k) => p.points[3 * k] > 0 === (side === "left")) : all;
}
/** Middle of some points, after posing */
function middle(p, list, points, bones) {
  const all = list.map((k) => placed(k, points, p.shape.bone_index, p.shape.bone_weight, bones));
  return [0, 1, 2].map((a) => all.reduce((sum, q) => sum + q[a], 0) / all.length);
}
/** Place of the touched item (m, after posing). Located on the standard body, using the same point */
function placeOf(name, p) {
  const place = PLACES[name], s = p.shape;
  if (!place) return null;
  if (place.bone) { const i = s.bone_name.indexOf(place.bone), [r, t] = p.bones[i], q = p.bone_place.subarray(3 * i, 3 * i + 3); return [0, 1, 2].map((k) => r[3 * k] * q[0] + r[3 * k + 1] * q[1] + r[3 * k + 2] * q[2] + t[k]); }
  const marks = s.marks ??= {}, base = made.standard.get(p.triangles).points;
  if (!marks[name]) {
    const points = new Set(place.part ? irisPoints(p) : ["head", "body"].flatMap((part) => { const i = s.part_name.indexOf(part); return [...s.triangles.subarray(3 * s.part_start[i], 3 * s.part_start[i + 1])]; }));
    // smaller is better. The marker is a front point near the middle of the body (left leg at leg height)
    const y = (k) => base[3 * k + 1], x = (k) => Math.abs(base[3 * k]), z = (k) => base[3 * k + 2], leg = place.y < 0.8;
    const fit = place.top ? (k) => -y(k) : place.nose ? (k) => -z(k) : place.part ? null : place.chin ? (k) => (x(k) < 0.004 && z(k) > 0.06 && y(k) > 1.3 ? y(k) : 9) : (k) => Math.abs(y(k) - place.y) + 0.05 * (leg ? Math.abs(base[3 * k] - 0.07) : x(k)) - 0.05 * z(k);
    marks[name] = fit ? [[...points].reduce((a, b) => (fit(b) < fit(a) ? b : a))] : [...points];
  }
  return middle(p, marks[name], p.now ?? p.points, p.bones);
}

// ---- drawing

const sharp = () => Math.min(2, devicePixelRatio || 1);
function fitted(canvas) {
  const w = Math.round(canvas.clientWidth * sharp()), h = Math.round(canvas.clientHeight * sharp());
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return w && h ? w / h : 0;
}
const facesOf = ({ faces, which }) => Object.fromEntries(Object.values(faces).map(([k, amount]) => [["eyes", "iris"].includes(FACE_OF[k]) && which !== "both" ? `${k}.${which}` : k, amount / 100]));
const NEAREST = 14;
/** Two views next to each other: from where the camera is, and from behind on the other side. Only for the whole body, where there is room */
const two = () => S.both && S.compare !== "side" && S.view === "one" && S.range === "body" && $("stage").clientWidth >= 560;
const halved = () => S.compare === "side" || two();
const BEHIND = 135;
let planned = false, tall = 1, part = 1; // tall: length that fits the screen height when not zoomed in (m). part: width of one model's picture, by its height
function redraw() {
  if (planned) return;
  planned = true;
  requestAnimationFrame(() => { planned = false; if (S.view === "one") drawOne(); else drawAll(); });
}
function drawOne() {
  const canvas = $("picture"), wide = fitted(canvas), p = made.now;
  $("line").hidden = true;
  for (const [side] of SIDES) $("eye-" + side).hidden = true;
  for (const b of $("sizes").children) b.hidden = true;
  if (!p || !wide) return;
  const base = made.standard.get(p.triangles), side = S.compare === "side", pair = two();
  part = halved() ? wide / 2 : wide;
  const shot = (q, yaw = S.yaw) => { view.setFaces(q, facesOf(S)); return { person: q, bones: bonesOf(q, S.pose), cam: cameraOf(q, S.range, S.pose, part, { ...S, yaw }) }; };
  const whole = (yaw) => ({ ...shot(p, yaw), ...(S.compare === "shadow" && { ghost: shot(base, yaw) }) });
  const mine = whole(S.yaw), shots = side ? [{ ...shot(base), left: 0, width: 0.5 }, { ...mine, left: 0.5, width: 0.5 }] : pair ? [{ ...mine, left: 0, width: 0.5 }, { ...whole(S.yaw + BEHIND), left: 0.5, width: 0.5 }] : [mine];
  view.draw(canvas, shots, S);
  tall = mine.cam.high * S.scale;
  const w = canvas.clientWidth / (halved() ? 2 : 1), h = canvas.clientHeight, sized = !S.saveOpen && S.tab === "body" && S.range === "body";
  if (sized) sizes(p, mine.cam, w, h, side ? w : 0);
  // whose color is whose: names below the eyes
  if (!S.saveOpen && S.tab === "eyes" && S.apart && S.range === "eyes" && Math.cos(S.yaw * Math.PI / 180) > 0.5) for (const [name] of SIDES) {
    const q = middle(p, irisPoints(p, name), p.points, p.bones), [x, y] = seen(mine.cam, [q[0], q[1] - 0.027, q[2]], w, h), tag = $("eye-" + name);
    tag.hidden = x < 0 || x > w || y < 0 || y > h;
    tag.classList.toggle("now", S.side === name);
    Object.assign(tag.style, { left: `${(side ? w : 0) + x}px`, top: `${y}px` });
  }
  // next to the large eyes, a line across them would only be in the way
  const at = !S.saveOpen && S.tab !== "expression" && S.range !== "eyes" && S.touched && !(sized && [...GIRTHS, "body_fat_pct"].includes(S.touched)) && placeOf(S.touched, p);
  if (!at) return;
  const [x, y] = seen(mine.cam, at, w, h), half = Math.min(w / 2 - 60, (S.range === "face" ? 0.52 : 0.3) * h);
  if (y < 0 || y > h) return;
  Object.assign($("line").style, { left: `${(side ? w : 0) + Math.max(0, Math.min(w - 2 * half - 90, x - half))}px`, width: `${2 * half}px`, top: `${y}px` });
  $("line").firstChild.textContent = `${say(LABELS[S.touched]).replace(/ ?[（(].*/, "")} ${written(S.touched, GIRTHS.includes(S.touched) ? finished(S.touched) : S.values[S.touched])}${say(kind(S.touched).unit)}`;
  $("line").hidden = false;
}
/** The finished girths next to the body, each at its height. left: where the picture of this person begins (px) */
function sizes(p, cam, w, h, left) {
  let free = 0;
  GIRTHS.forEach((name, i) => {
    const [x, y] = seen(cam, placeOf(name, p), w, h), b = $("sizes").children[i], to = Math.min(w - (two() ? 44 : 104), x + 0.26 * h), top = Math.max(free, y - 13), now = S.touched === name;
    b.hidden = y < 0 || y > h;
    if (b.hidden) return;
    free = top + 27;
    b.lastChild.textContent = written(name, finished(name));
    b.setAttribute("aria-label", say([`${LABELS[name][0]} ${written(name, finished(name))} cm, change`, `${LABELS[name][1]} ${written(name, finished(name))}cm を調整する`]));
    b.classList.toggle("now", now);
    Object.assign(b.style, { left: `${left + to}px`, top: `${top}px` });
    b.style.setProperty("--reach", `${now ? Math.max(20, to - x + 0.2 * h) : 24}px`);
  });
}
function drawAll() {
  made.all.forEach((p, i) => {
    const canvas = $("cards").children[i].firstChild, wide = fitted(canvas);
    if (!p || !wide) return;
    view.setFaces(p, facesOf(stateOf(i)));
    view.draw(canvas, [{ person: p, bones: bonesOf(p, "stand"), cam: cameraOf(p, S.range, "stand", wide, { yaw: S.yaw, pitch: S.pitch }) }], { look: S.look, inner: S.inner, clothes: S.clothes, back: [0.961, 0.965, 0.976] });
  });
}
/** Small pictures for lists. The 10 people on the left, and expressions */
function drawSmall(p, canvas, cam, back) {
  canvas.width = 2 * canvas.clientWidth || 60;
  canvas.height = 2 * canvas.clientHeight || 104;
  view.draw(canvas, [{ person: p, bones: bonesOf(p, "stand"), cam: cam(canvas.width / canvas.height) }], { back });
}
let drawing = null;
/** Builds again those of the 10 people that changed since the last time. Can be awaited */
function drawPeople() {
  return drawing ??= (async () => {
    for (let i = 0; i < PEOPLE.length; i++) {
      const { values } = stateOf(i), key = JSON.stringify(values);
      if (made.all[i]?.values === key) continue;
      const p = Object.assign(await person(values, "light"), { values: key });
      if (made.all[i]) view.remove(made.all[i]);
      made.all[i] = p;
      drawSmall(p, $("people").children[i].firstChild, (wide) => cameraOf(p, "body", "stand", wide * 2, { beside: false }), [1, 1, 1]);
      redraw();
      i = -1; // someone may have changed meanwhile
    }
  })().finally(() => { drawing = null; });
}
/** How wide the pictures of the expressions were when they were drawn */
let facesDrawn = 0;
function drawFaces() {
  const p = made.standard.values().next().value, wide = document.querySelector("[data-face] canvas").clientWidth;
  if (facesDrawn === wide || !p || !wide) return;
  facesDrawn = wide;
  for (const button of document.querySelectorAll("[data-face]")) {
    view.setFaces(p, { [button.dataset.face]: 1 });
    const group = FACE_OF[button.dataset.face], i = p.shape.bone_name.indexOf("head"), eye = middle(p, irisPoints(p, "left"), p.points, bonesOf(p, "stand"));
    drawSmall(p, button.firstChild, () => camera({ at: group === "mouth" ? [0, p.bone_place[3 * i + 1] + 0.018, 0.05] : [eye[0], eye[1] + (group === "brows" ? 0.012 : 0), eye[2]], high: { mouth: 0.095, eyes: 0.047, brows: 0.065 }[group], far: 1.6 }), [0.957, 0.965, 0.976]);
  }
  view.setFaces(p, {});
}

/** Small pictures of the drawings of the iris */
function drawDrawings() {
  const cards = document.querySelectorAll(".drawings canvas");
  if (made.drawings.length < DRAWINGS.length || !cards[0].clientWidth) return;
  made.drawings.splice(0).forEach((p, i) => {
    drawSmall(p, cards[i], () => camera({ at: middle(p, irisPoints(p, "left"), p.points, bonesOf(p, "stand")), high: 0.03, far: 1.6 }), [0.957, 0.965, 0.976]);
    view.remove(p);
  });
}

// ---- screen

const digits = (name, v) => (Math.abs(v) < 5e-7 ? 0 : v).toFixed(kind(name).digits).replace("-", "−");
const written = (name, v) => (kind(name).signed && Number(v.toFixed(kind(name).digits)) > 0 ? "+" : "") + digits(name, v);
const rows = {}, updates = [];
const namesOf = (tab) => GROUPS[tab].flatMap(([, names]) => names);
/** How many places of a tab, or of all tabs, are changed on a person. The colors of the irises count as one */
function changes(tab, i = S.person) {
  if (!tab) return Object.keys(TABS).reduce((sum, t) => sum + changes(t, i), 0);
  if (i !== S.person && !S.others[i]) return 0;
  const { faces, which, apart } = stateOf(i), changed = (n) => differs(n, i);
  return tab === "expression" ? Object.keys(faces).length + (which !== "both") : GROUPS[tab].reduce((sum, [, names]) => sum + (IRIS.left.every((n) => names.includes(n)) ? +(apart || names.some(changed)) : names.filter(changed).length), 0);
}
/** Color on the screen. Hue in degrees, saturation and brightness in % */
const css = ([h, s, v]) => { const l = v * (1 - s / 200), m = Math.min(l, 100 - l); return `hsl(${h} ${m ? 100 * (v - l) / m : 0}% ${l}%)`; };

function choices() {
  for (const place of document.querySelectorAll("[data-choice]")) {
    const key = place.dataset.choice;
    segment(place, ...CHOICES[key], (value) => key === "language" ? language() === value : key === "wear" ? worn() === value : key === "angle" ? turnedTo(S.yaw) === value && Math.abs(S.pitch) < 0.5 : S[key] === value && !(key === "range" && S.scale < 1), (value) => pick(key, value));
    if (key === "language") CHOICES.language[1].forEach(([value], i) => { place.children[i].lang = value; });
  }
}
/** Buttons side by side, one of which is on */
function segment(place, label, list, on, pressed) {
  place.className = "choice";
  place.setAttribute("role", "group");
  put(place, "aria-label", label);
  for (const [value, text] of list) {
    const button = put(make("button", { type: "button", onclick: () => pressed(value) }), "textContent", text);
    updates.push(() => button.setAttribute("aria-pressed", on(value)));
    place.append(button);
  }
  return place;
}
const turnedTo = (yaw) => { const a = ((Math.round(yaw) % 360) + 360) % 360; return a; };
const worn = () => (S.clothes ? "clothes" : S.inner ? "inner" : "none");
function pick(key, value) {
  if (key === "language") { speak(value); tell(message); show(); }
  else if (key === "angle") change({ yaw: value, pitch: 0 });
  else if (key === "wear") value !== worn() && change({ clothes: value === "clothes", inner: value !== "none", saveNote: "" });
  else if (key === "range") change({ range: value, scale: 1, shift: [0, 0] });
  else if (key === "view") change({ view: value, range: likely(), saveOpen: false, scale: 1, shift: [0, 0] });
  else change({ [key]: value, saveNote: "", ...(key === "both" && value && { compare: S.compare === "side" ? "none" : S.compare, range: "body", scale: 1, shift: [0, 0] }) });
  if (key === "triangles") remake();
}

/** The rails of the six girths have one scale, so that all handles stand in line while the parts go with the thickness: a third of the rail is thinner, two thirds are thicker. This is how much a third is, for all six to fit */
const third = () => Math.ceil(100 * Math.max(...GIRTHS.map((n) => Math.max(1 - ITEMS[n].min / goesWith(n), (ITEMS[n].max / goesWith(n) - 1) / 2)))) / 100;
function row(name) {
  const { unit, step } = kind(name), item = ITEMS[name], part_ = GIRTHS.includes(name), label = LABELS[name], id = "item-" + name, part = (c) => make("i", { className: c });
  const number = make("input", { type: "text", inputMode: "decimal", className: "number", id, autocomplete: "off" }), back = make("button", { type: "button", className: "back" });
  const range = make("input", { type: "range", min: part_ ? 0 : item.min, max: part_ ? 3 : item.max, step: "any" }), moved = part("moved"), low = part("cut"), high = part("cut"), std = part("standard"), over = part("over"), rail = part("rail");
  put(range, "aria-label", label);
  if (part_) over.append(rail);
  over.append(moved, low, high, std);
  const all = make("div", { className: "row" }, make("div", {}, put(make("label", { htmlFor: id }), "textContent", label), back, number, put(make("span", { className: "unit" }), "textContent", unit)), make("div", { className: "slider" }, ...(part_ ? [] : [rail]), over, range));
  const touch = () => { if (S.touched !== name) change({ touched: name, warning: "" }); };
  number.onfocus = range.onfocus = range.onpointerdown = touch;
  const sample = () => (part_ ? goesWith(name) : valuesOf(S.person)[name]), shown = (v) => (part_ ? v + finished(name) - S.values[name] : v);
  const onRail = (v) => (part_ ? 1 + (v / sample() - 1) / third() : v), offRail = (x) => (part_ ? sample() * (1 + (x - 1) * third()) : x);
  if (part_) back.className = "back words";
  range.oninput = () => { const v = offRail(Number(range.value)), own = sample(); setItem(name, Math.abs(v - own) < (part_ ? 4 : 0.6) * step ? own : Math.round(v / step) * step); range.value = onRail(S.values[name]); };
  range.onkeydown = (e) => {
    const steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (!steps) return;
    e.preventDefault();
    setItem(name, (Math.round(S.values[name] / step) + steps) * step);
  };
  back.onclick = () => { setItem(name, sample()); if (back.disabled) range.focus({ preventScroll: true }); };
  number.onchange = () => {
    const text = number.value.trim(), v = text === "" ? NaN : Number(text.replace("−", "-").replace("＋", "+")), r = library.ranges(S.values)[name];
    // also accept an end value rounded to the digits on screen
    const slack = 0.5 * 10 ** -kind(name).digits + 1e-9;
    if (v >= shown(r.min) - slack && v <= shown(r.max) + slack) (part_ ? setFinished : setItem)(name, v);
    else change({ touched: name, warning: [`"${text}" cannot be used, so the value stays as it was.`, `「${text}」は使えないので、前の値のままにしました。`] });
    number.value = written(name, shown(S.values[name]));
  };
  number.onkeydown = (e) => { if (e.key === "Enter") number.blur(); };
  const at = (v) => (part_ ? Math.min(100, Math.max(0, 100 / 3 * onRail(v))) : 100 * (v - item.min) / (item.max - item.min)), near = 0.5 * step, side = SIDES.map(([s]) => s).find((s) => IRIS[s].includes(name)), channel = side && IRIS[side].indexOf(name);
  if (side) all.classList.add("tint");
  rows[name] = (r) => {
    const v = S.values[name], own = sample(), changed = Math.abs(v - own) > 1e-6;
    // the rail shows the colors that it leads to
    if (side) all.querySelector(".rail").style.background = `linear-gradient(90deg, ${(channel ? [item.min, item.max] : [0, 60, 120, 180, 240, 300, 360]).map((x) => css(channel ? irisOf(side).with(channel, x) : [x, 70, 90])).join(", ")})`;
    all.classList.toggle("changed", changed);
    all.classList.toggle("touched", S.touched === name);
    const size = shown(v);
    if (document.activeElement !== number || size !== number.shown) number.value = written(name, size);
    number.shown = size;
    range.value = onRail(v);
    range.setAttribute("aria-valuetext", written(name, size) + say(unit));
    // the other items may not let it go all the way back
    const to = Math.min(r.max, Math.max(r.min, own)), [goal, end] = [own, to].map((v) => [unit].flat().map((u) => written(name, shown(v)) + u));
    back.disabled = Math.abs(v - to) <= 1e-6;
    back.title = say(Math.abs(to - own) <= 1e-6 ? [`Reset ${label[0]} to ${goal[0]}`, `${label[1]}を ${goal.at(-1)} に戻す`]
      : [`Bring ${label[0]} to ${end[0]}, as near to the sample (${goal[0]}) as the other items allow`, `${label[1]}を ${end.at(-1)} にする（見本は ${goal.at(-1)}。ほかの項目のため、今はここまで）`]);
    back.setAttribute("aria-label", back.title);
    if (part_) {
      const d = apartFrom(name), much = (d < 0 ? "−" : "+") + Math.abs(d).toFixed(1);
      back.hidden = !changed;
      back.textContent = say([`Undo ${much}`, `${much} を戻す`]);
    }
    moved.style.left = at(Math.min(v, own)) + "%";
    moved.style.width = Math.abs(at(v) - at(own)) + "%";
    std.style.left = at(own) + "%";
    const ends = [at(item.min), at(item.max)];
    if (part_) Object.assign(rail.style, { left: ends[0] + "%", right: 100 - ends[1] + "%" });
    low.style.left = ends[0] + "%";
    low.style.width = (r.min - item.min > near ? at(r.min) - ends[0] : 0) + "%";
    high.style.right = 100 - ends[1] + "%";
    high.style.width = (item.max - r.max > near ? ends[1] - at(r.max) : 0) + "%";
  };
  return all;
}

/** One slider for the whole body, from thin to full. It comes first and is the largest: the parts are changed from what it gives */
function thick() {
  const max = ITEMS.body_fat_pct.max, at = (v) => 100 * (v - THINNEST) / (max - THINNEST), part = (c) => make("i", { className: c }), label = LABELS.body_fat_pct;
  const range = put(make("input", { type: "range", min: THINNEST, max, step: "any" }), "aria-label", label), back = make("button", { type: "button", className: "back" }), moved = part("moved"), std = part("standard"), over = part("over");
  over.append(moved, std);
  const all = make("div", { className: "row thick" }, make("div", {}, put(make("h2"), "textContent", label), put(make("span"), "textContent", ["changes all parts together", "全部の部位が一緒に変わる"]), back), make("div", { className: "slider" }, part("rail"), over, range),
    make("div", { className: "words" }, ...[[THINNEST, ["Thin", "細い"]], [0, ["Standard", "標準"]], [30, ["Thick", "太め"]], [max, ["Full", "ふくよか"]]].map(([v, words]) => { const b = put(make("button", { type: "button", onclick: () => setThickness(v) }), "textContent", words); b.style.setProperty("--at", at(v) / 100); return b; })));
  const sample = () => valuesOf(S.person).body_fat_pct || thinOf(S.person);
  range.onfocus = range.onpointerdown = () => { if (S.touched !== "body_fat_pct") change({ touched: "body_fat_pct", warning: "" }); };
  range.oninput = () => { const v = Number(range.value), near = [sample(), 0].find((x) => Math.abs(v - x) < 0.8); setThickness(near ?? Math.round(v)); range.value = thickness(); };
  range.onkeydown = (e) => { const steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key]; if (steps) { e.preventDefault(); setThickness(Math.round(thickness()) + steps); } };
  back.onclick = () => { setThickness(sample()); if (back.disabled) range.focus({ preventScroll: true }); };
  rows.body_fat_pct = () => {
    const v = thickness(), own = sample();
    all.classList.toggle("changed", differs("body_fat_pct"));
    all.classList.toggle("touched", S.touched === "body_fat_pct");
    range.value = v;
    range.setAttribute("aria-valuetext", signed(v));
    back.disabled = !differs("body_fat_pct");
    back.title = say([`Reset ${label[0]} to the sample`, `${label[1]}を見本に戻す`]);
    back.setAttribute("aria-label", back.title);
    moved.style.left = at(Math.min(v, own)) + "%";
    moved.style.width = Math.abs(at(v) - at(own)) + "%";
    std.style.left = at(own) + "%";
  };
  return all;
}
/** Thickness in numbers: 0 is standard */
const signed = (v) => (Math.round(v) > 0 ? "+" : Math.round(v) < 0 ? "−" : "") + Math.abs(Math.round(v));

/** Name of a sample person, with its number and how many places were changed */
function named(i) {
  const mark = make("i");
  updates.push(() => { const n = changes(null, i); mark.textContent = n ? say([n, `変更 ${n}`]) : ""; mark.title = n ? say([`${n} changed`, `自分で変えた所 ${n}`]) : ""; });
  return make("b", {}, put(make("span"), "textContent", PEOPLE[i].name.map((name) => `${i + 1}　${name}`)), mark);
}

function build() {
  choices();
  $("people").append(...PEOPLE.map((p, i) => {
    const b = make("button", { type: "button", onclick: () => choose(i) }, make("canvas"), make("span", {}, named(i), put(make("small"), "textContent", p.what)));
    updates.push(() => b.setAttribute("aria-pressed", S.person === i));
    return b;
  }));
  $("cards").append(...PEOPLE.map((p, i) => make("button", { type: "button", onclick: (e) => { if (!dragged || !e.detail) choose(i, { view: "one" }); } }, make("canvas"), named(i), put(make("small"), "textContent", [`${p.what[0]}. Look at: ${p.check[0]}`, `${p.what[1]}。確かめる所: ${p.check[1]}`]))));
  for (const [tab, [label, range]] of Object.entries(TABS)) {
    const count = make("span"), b = make("button", { type: "button", onclick: () => change({ tab, range, scale: 1, shift: [0, 0], touched: null, warning: "" }) }, put(make("b"), "textContent", label), count);
    updates.push(() => {
      b.setAttribute("aria-pressed", S.tab === tab);
      count.textContent = changes(tab) || "";
      $(tab).hidden = S.tab !== tab;
    });
    $("tabs").append(b);
  }
  for (const [tab, groups] of Object.entries(GROUPS)) for (const [title, names] of groups) {
    const head = make("div", { className: "group" }, make("h2", {}, put(make("span"), "textContent", title)));
    if (names === GIRTHS) {
      const clear = put(make("button", { type: "button", onclick: resetParts }), "textContent", ["Clear all differences", "部位の差を全部なくす"]);
      updates.push(() => { clear.style.visibility = GIRTHS.some((n) => differs(n)) ? "" : "hidden"; });
      head.firstChild.append(put(make("small"), "textContent", ["on the finished body", "できた体の寸法"]));
      head.append(clear);
    }
    $(tab).append(head);
    if (names.includes("iris_detail")) {
      head.append(make("span", {}, put(make("span"), "textContent", LABELS.iris_highlight), segment(make("span"), LABELS.iris_highlight, HIGHLIGHT, (value) => S.values.iris_highlight === value, (value) => { change({ values: { ...S.values, iris_highlight: value }, touched: null, warning: "" }); remake(); })));
      $(tab).append(drawings());
    }
    else if (names.includes(IRIS.left[0])) colours(head);
    else $(tab).append(...names.map((n) => (n === "body_fat_pct" ? thick() : row(n))));
  }
  for (const [group, title, list] of FACES) {
    const range = make("input", { type: "range", min: 0, max: 100, step: 1 }), name = make("b"), out = make("output"), amount = make("label", { className: "amount" }, name, make("span", { className: "slider" }, make("i", { className: "rail" }), range), out);
    const grid = make("div", { className: "faces" }, ...Object.entries(list).map(([key, label]) => {
      const b = make("button", { type: "button", onclick: () => { const faces = { ...S.faces }; if (faces[group]?.[0] === key) delete faces[group]; else faces[group] = [key, 100]; change({ faces, range: S.range === "body" ? "face" : S.range }); } }, make("canvas"), put(make("span"), "textContent", label));
      b.dataset.face = key;
      updates.push(() => b.setAttribute("aria-pressed", S.faces[group]?.[0] === key));
      return b;
    }));
    range.oninput = () => change({ faces: { ...S.faces, [group]: [S.faces[group][0], Number(range.value)] } });
    updates.push(() => { const now = S.faces[group]; amount.hidden = !now; if (now) { name.textContent = say(list[now[0]]); range.value = now[1]; out.textContent = now[1] + "%"; } });
    $("expression").append(make("div", { className: "group" }, put(make("h2"), "textContent", title)), grid, amount);
    if (group === "eyes") $("expression").append(shrinking(), make("div", { className: "which" }, put(make("span"), "textContent", CHOICES.which[0]), segment(make("span"), ...CHOICES.which, (value) => S.which === value, (value) => change({ which: value }))));
  }
  $("expression").prepend(put(make("p"), "textContent", ["Mix one each from mouth, eyes and eyebrows. Press the same one again to remove it.", "口・目・眉から1つずつ選んで混ぜます。同じものをもう一度押すと外れます。"]));
  $("sizes").append(...GIRTHS.map((name) => make("button", { type: "button", onclick: () => { change({ touched: name, warning: "" }); document.querySelector(`#item-${name}`).closest(".row").querySelector("[type=range]").focus({ preventScroll: true }); } }, put(make("span"), "textContent", SHORT[name]), make("span"))));
  $("pose").append(...Object.keys(POSES).map((name) => put(make("option", { value: name }), "textContent", POSE_NAMES[name])));
  $("pose").onchange = () => change({ pose: $("pose").value });
  $("reset-tab").onclick = () => resetTab(S.tab);
  $("reset-person").onclick = resetPerson;
  for (const b of document.querySelectorAll(".reset-all")) b.onclick = resetAll;
  for (const b of document.querySelectorAll(".undo")) b.onclick = undo;
  $("copy").onclick = copy;
  $("open-save").onclick = () => change({ saveOpen: !S.saveOpen, view: "one", saveNote: "" });
  $("close-save").onclick = () => change({ saveOpen: false });
  for (const key of ["name", "author"]) $("vrm-" + key).oninput = (e) => change({ [key]: e.target.value, saveNote: "" });
  put($("terms-link"), "href", TERMS);
  put($("credit"), "textContent", CREDIT.map((lines) => lines.join("\n")));
  $("copy-credit").onclick = copyCredit;
  $("do-save").onclick = save;
  $("nearer").onclick = () => made.now && stepBy(1);
  $("farther").onclick = () => made.now && stepBy(-1);
  updates.push(() => { $("nearer").disabled = S.scale >= nearest(S.range) * (1 - 1e-6); $("farther").disabled = S.range === "body" && S.scale <= 1; });
  hands($("picture"), true);
  hands($("cards"), false);
  new ResizeObserver(redraw).observe($("stage"));
  new ResizeObserver(redraw).observe($("cards"));
  addEventListener("hashchange", () => {
    // going back or forward in the browser only shows that person again, so nothing that was changed since is lost. After a reload there is nothing to keep, and the link counts
    const text = query(), seen = history.state?.seen === performance.timeOrigin, person = Number(new URLSearchParams(text).get("person")) - 1;
    if (!text) return;
    if (seen) return choose(PEOPLE[person] ? person : 0);
    follow(text);
    history.replaceState({ seen: performance.timeOrigin }, "");
    show();
    remake();
  });
}

/** The drawings of the iris, chosen by their pictures */
function drawings() {
  const grid = make("div", { className: "faces drawings", role: "group" }, ...DRAWINGS.map((label, value) => {
    const b = make("button", { type: "button", onclick: () => { change({ values: { ...S.values, iris_detail: value }, touched: null, warning: "" }); remake(); } }, make("canvas"), put(make("span"), "textContent", label));
    updates.push(() => b.setAttribute("aria-pressed", S.values.iris_detail === value));
    return b;
  }));
  return put(grid, "aria-label", LABELS.iris_detail);
}
/** Colors of the irises: the same or one each, a choice of colors, and three sliders. head: the title of the group */
function colours(head) {
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.5), standard_ = IRIS.left.map((n) => ITEMS[n].std);
  head.append(segment(make("span"), ["Colors of the two eyes", "左右の色"], [[false, ["Same", "左右同じ"]], [true, ["One each", "左右別"]]], (value) => S.apart === value, (value) => { if (value) return change({ apart: true }); S.apart = false; paint(irisOf(S.side)); }));
  const sides = put(make("div", { className: "sides", role: "group" }, ...SIDES.map(([side, label]) => {
    const dot = make("i"), b = make("button", { type: "button", onclick: () => change({ side, touched: null, warning: "" }) }, dot, put(make("span"), "textContent", label));
    updates.push(() => { b.setAttribute("aria-pressed", S.side === side); dot.style.background = css(irisOf(side)); });
    return b;
  })), "aria-label", ["Eye to color", "色を変える目"]);
  updates.push(() => { sides.hidden = !S.apart; });
  const swatches = put(make("div", { className: "swatches", role: "group" }, ...COLOURS.map(([label, colour]) => {
    const own = colour ?? standard_, dot = make("i"), b = make("button", { type: "button", onclick: () => paint(own) }, dot);
    dot.style.background = css(own);
    put(b, "aria-label", label);
    put(b, "title", label);
    updates.push(() => b.setAttribute("aria-pressed", same(own, irisOf(S.side))));
    return b;
  })), "aria-label", ["Colors to choose from", "色見本"]);
  $("eyes").append(sides, swatches, ...SIDES.map(([side, label]) => {
    const block = put(make("div", { role: "group" }, ...IRIS[side].map(row)), "aria-label", label);
    updates.push(() => { block.hidden = S.side !== side; });
    return block;
  }));
}
function shrinking() {
  const [key, label] = SHRINK, range = make("input", { type: "range", min: 0, max: 100, step: 1 }), out = make("output");
  range.oninput = () => { const faces = { ...S.faces }; if (Number(range.value)) faces.iris = [key, Number(range.value)]; else delete faces.iris; change({ faces, range: S.range === "body" ? "face" : S.range }); };
  updates.push(() => { range.value = S.faces.iris?.[1] ?? 0; out.textContent = range.value + "%"; });
  return make("label", { className: "amount shrink" }, put(make("b"), "textContent", label), make("span", { className: "slider" }, make("i", { className: "rail" }), range), out);
}

/** Bring everything shown in line with the current state */
function show() {
  updates.forEach((f) => f());
  const all = S.view === "all", ranges = library.ranges(S.values), changed = changes();
  $("one").hidden = all;
  $("all").hidden = !all;
  $("items").hidden = S.saveOpen;
  $("save").hidden = !S.saveOpen;
  $("open-save").setAttribute("aria-expanded", S.saveOpen);
  for (const n of NAMES) rows[n]?.(ranges[n]);
  $("title").textContent = `${S.person + 1}　${say(PEOPLE[S.person].name)}`;
  $("changed").textContent = say(S.undo ? undone() : changed ? [`${changed} changed`, `自分で変えた所 ${changed}`] : ["Same as the sample", "見本のままです"]);
  $("about-all").textContent = say(S.undo ? undone() : ["Angle and framing change for all 10 together. Click a person to open them.", "向きと見る範囲は、10人が一緒に変わります。押すと、その人を大きく開きます。"]);
  for (const b of document.querySelectorAll(".undo")) b.hidden = !S.undo;
  $("reset-tab").lastChild.textContent = say([`Reset ${TABS[S.tab][0][0].toLowerCase()}`, `${TABS[S.tab][0][1]}だけ戻す`]);
  $("reset-tab").disabled = !changes(S.tab);
  $("reset-person").lastChild.textContent = say(["Reset this person", `${PEOPLE[S.person].name[1]}を全部戻す`]);
  $("reset-person").disabled = !changed;
  const none = PEOPLE.every((_, i) => !changes(null, i));
  for (const b of document.querySelectorAll(".reset-all")) b.disabled = none;
  $("caption-left").textContent = S.compare === "side" ? say(["Standard", "標準体型"]) : "";
  $("caption-right").textContent = S.compare === "side" ? say(["This person", "この人"]) : "";
  $("pose").value = S.pose;
  notes(ranges);
  const vrm = S.format === "vrm", missing = vrm ? [[["a model name", "モデルの名前"], S.name], [["an author", "作者"], S.author]].filter(([, v]) => !v.trim()).map(([k]) => k) : [];
  $("vrm").hidden = !vrm;
  $("format-note").textContent = say(vrm ? ["For avatar apps and games.", "アバター用のアプリやゲームで使う形式です。"] : ["Opens in most 3D software.", "多くの3Dソフトで開ける形式です。"]);
  $("save-note").textContent = say(missing.length ? [`Enter ${missing.map(([en]) => en).join(" and ")} to save.`, `あと ${missing.map(([, ja]) => ja).join("・")} を入れると書き出せます。`] : S.saveNote || ["Includes bones, expressions, terms and credit.", "骨と表情、利用条件と表記も入ります。"]);
  $("save-note").classList.toggle("warn", !!missing.length);
  $("do-save").textContent = say(S.saving ? ["Building…", "作っています…"] : vrm ? ["Save VRM", "VRM を保存"] : ["Save GLB", "GLB を保存"]);
  $("do-save").disabled = S.saving || !!missing.length;
  drawFaces();
  drawDrawings();
  redraw();
}
function notes(ranges) {
  const n = S.touched, made_ = (k) => (GIRTHS.includes(k) ? finished(k) : S.values[k]), more = n ? made_(n) - S.values[n] : 0, by = n && n !== "body_fat_pct" && S.tab !== "expression" ? library.narrowedBy(S.values, n) : null, cuts = [];
  if (by) {
    const near = 0.5 * kind(n).step;
    const cut = (en, ja, end, other) => {
      const at = other && (other === "body_fat_pct" ? signed(thickness()) : `${written(other, made_(other))}`), unit = other && kind(other).unit, one = (k) => say([unit].flat()[k] ?? unit);
      cuts.push([`${en} ${digits(n, end + more)}${other ? ` (${LABELS[other][0]} is ${at}${one(0)})` : ""}`, `${ja} ${digits(n, end + more)} まで${other ? `（${LABELS[other][1]}が ${at}${one(1)} のため）` : ""}`]);
    };
    if (ranges[n].min - ITEMS[n].min > near) cut("at least", "下は", ranges[n].min, by.min);
    if (ITEMS[n].max - ranges[n].max > near) cut("at most", "上は", ranges[n].max, by.max);
  }
  $("note").textContent = say(S.tab === "expression" ? ["Left and right are those of the model.", "右目・左目は、モデルから見た左右です。"] : S.tab === "eyes" && S.apart && (!n || IRIS.left.includes(n) || IRIS.right.includes(n)) ? { right: ["Now changing the color of the right eye. Left and right are those of the model.", "今は右の目の色を変えています。左右は、モデルから見た左右です。"], left: ["Now changing the color of the left eye. Left and right are those of the model.", "今は左の目の色を変えています。左右は、モデルから見た左右です。"] }[S.side] : n === "body_fat_pct" ? [`Now ${signed(thickness())}. Standard is 0; it goes from ${signed(THINNEST)} to ${signed(ITEMS[n].max)}.`, `今は ${signed(thickness())}。標準を 0 として、${signed(THINNEST)}〜${signed(ITEMS[n].max)} の間で動きます。`] : n ? [0, 1].map((k) => `${LABELS[n][k]}${[": full range ", " 全体の範囲 "][k]}${digits(n, ITEMS[n].min + more)}${["–", "〜"][k]}${written(n, ITEMS[n].max + more)}${[kind(n).unit].flat()[k] ?? kind(n).unit}`) : S.tab === "body" ? ["For the parts, the vertical line is where they go with the thickness of the body. Striped parts are out of reach now.", "部位の縦の線は、体の太さどおりの位置です。斜線は今は動かせない所です。"] : ["The vertical line marks the sample, where the arrows go back to. Striped parts are out of reach now.", "縦の線が見本の値で、矢印のボタンでそこへ戻ります。斜線は今は動かせない所です。"]);
  $("why").textContent = [say(S.warning), cuts.length ? say([`For now, ${cuts.map(([en]) => en).join(", ")}.`, `今は、${cuts.map(([, ja]) => ja).join("、")}`]) : ""].join(" ").trim();
}

let copied;
const COPY = ["Copy link to this", "この状態のリンクをコピー"];
async function copy() {
  const url = address(link());
  history.replaceState({ seen: performance.timeOrigin }, "", "#" + url.split("#")[1]);
  let text = ["Copied", "コピーしました"];
  try { await navigator.clipboard.writeText(url); } catch { text = ["Could not copy. Use the address bar", "コピーできません。アドレス欄から写してください"]; }
  $("copy").textContent = say(text);
  clearTimeout(copied);
  copied = setTimeout(() => { $("copy").textContent = say(COPY); }, 3000);
}
let creditCopied;
async function copyCredit() {
  let text = ["Copied", "コピー済み"];
  try { await navigator.clipboard.writeText(say(CREDIT).join("\n")); } catch {
    // if the browser cannot copy, select the text so it can be copied by hand
    getSelection().selectAllChildren($("credit"));
    text = ["Copy by hand", "手で写す"];
  }
  $("copy-credit").textContent = say(text);
  clearTimeout(creditCopied);
  creditCopied = setTimeout(() => { $("copy-credit").textContent = say(["Copy", "コピー"]); }, 3000);
}
async function save() {
  const vrm = S.format === "vrm" ? { name: S.name.trim(), author: S.author.trim() } : null;
  change({ saving: true, saveNote: "" });
  let saveNote;
  try {
    const bytes = await ask("save", { values: S.values, triangles: S.triangles, inner: S.inner, vrm });
    await keep((vrm?.name || say(PEOPLE[S.person].name)).replace(/[\\/:*?"<>|]/g, "_") + (vrm ? ".vrm" : ".glb"), bytes);
    saveNote = ["Saved. When you publish, include the credit above.", "書き出しました。公開するときは、上の表記を書いてください。"];
  } catch (e) {
    const [en, ja] = reason(e);
    saveNote = [`Could not save. ${en}`, `書き出せませんでした。${ja}`];
  }
  change({ saving: false, saveNote });
}

let dragged = false;
const stepBy = (nearer) => (S.shift.some(Boolean) && (nearer > 0 || S.scale > 1.25) ? change({ scale: Math.min(nearest(S.range), S.scale * 1.25 ** nearer) }) : approach(1.25 ** nearer));
/** Drag to rotate. In the one-person view, the wheel zooms from the whole body to the eyes, + and − too, and right-drag or Shift-drag moves. Arrow keys also rotate */
function hands(place, near) {
  let from = null;
  place.addEventListener("pointerdown", (e) => { dragged = false; from = [e.clientX, e.clientY, near && (e.button === 2 || e.shiftKey)]; if (near) place.setPointerCapture(e.pointerId); });
  addEventListener("pointermove", (e) => {
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (!dragged && Math.hypot(dx, dy) < 4) return;
    dragged = true;
    [from[0], from[1]] = [e.clientX, e.clientY];
    if (from[2]) { const m = tall / S.scale / place.clientHeight; change({ shift: [S.shift[0] - dx * m, S.shift[1] + dy * m] }); }
    else change({ yaw: S.yaw - 0.5 * dx, pitch: near ? Math.max(-85, Math.min(85, S.pitch + 0.4 * dy)) : S.pitch });
  });
  for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => { from = null; });
  if (!near) return;
  place.addEventListener("contextmenu", (e) => e.preventDefault());
  place.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.deltaY > 0 ? S.scale <= 1 : S.scale < 1) { if (made.now) approach(Math.exp(-0.0015 * e.deltaY)); return; }
    const box = place.getBoundingClientRect(), w = box.width / (halved() ? 2 : 1), base = tall / box.height;
    const scale = Math.max(1, Math.min(nearest(S.range), S.scale * Math.exp(-0.0015 * e.deltaY))), x = ((e.clientX - box.left) % w) - w / 2, y = e.clientY - box.top - box.height / 2, k = base * (1 / S.scale - 1 / scale);
    change({ scale, shift: scale === 1 ? [0, 0] : [S.shift[0] + x * k, S.shift[1] - y * k] });
  }, { passive: false });
  place.addEventListener("keydown", (e) => {
    const nearer = { "+": 1, ";": 1, "=": 1, "-": -1 }[e.key];
    if (nearer && !e.ctrlKey && !e.metaKey && made.now) { e.preventDefault(); return stepBy(nearer); }
    const step = { ArrowLeft: [15, 0], ArrowRight: [-15, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (!step) return;
    e.preventDefault();
    change({ yaw: S.yaw + step[0], pitch: Math.max(-85, Math.min(85, S.pitch + step[1])) });
  });
}

// ---- start

async function start() {
  readPage();
  tell(message);
  const [wasm, data, worn] = await Promise.all([read("body_convert.wasm"), read("body_gen.bin"), read("clothes.glb")]);
  library = await open(wasm);
  ITEMS = library.items;
  NAMES = Object.keys(ITEMS);
  view = new View();
  view.canvas.addEventListener("webglcontextlost", () => { tell(["3D drawing stopped. Reload the page.", "3D の描画が止まりました。ページを読み込み直してください。"]); });
  ask = helper();
  dressed = ask("open", { wasm: wasm.buffer, data: data.buffer, worn }, [data.buffer]).then((clothes) => view.setClothes(clothes));
  follow(query());
  history.replaceState({ seen: performance.timeOrigin }, "");
  build();
  show();
  await dressed;
  await remake();
  await drawPeople();
  drawFaces();
  made.drawings = await Promise.all(DRAWINGS.map((_, k) => person({ ...standard(), iris_detail: k }, "light")));
  drawDrawings();
}
/** For the checks (check.mjs) to look inside */
export const inside = { S, made, get view() { return view; }, get items() { return ITEMS; }, change, choose, resetAll, drawPeople, setItem, remake, person, valuesOf, bonesOf, link, shown: () => cameraOf(made.now, S.range, S.pose, part, S), get busy() { return !!running; }, look: null, ready: null };
globalThis.page = inside;
inside.ready = start().catch((e) => { tell(reason(e)); throw e; });
