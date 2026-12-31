// Poses: builds matrices that move points from per-bone rotations. Axes follow the body (+x its left, +y up, +z forward)

/** Directions to the next joint with arms and legs lowered naturally (left side). Arms 45 degrees down to the side, legs straight down */
const H = Math.SQRT1_2;
const HANG = { UpperArm: [H, -H, 0], LowerArm: [H, -H, 0], UpperLeg: [0, -1, 0], LowerLeg: [0, -1, 0] };
const NEXT = { UpperArm: "LowerArm", LowerArm: "Hand", UpperLeg: "LowerLeg", LowerLeg: "Foot" };

const both = (part, ...turns) => ({ ["left" + part]: turns, ["right" + part]: turns.map(([axis, d]) => [axis, axis === "x" ? d : -d]) });
/** Rotations (axis, degrees) applied from left to right. For arms and legs, from the lowered form */
export const POSES = {
  stand: null,
  arms_out: null,
  arms_up: { ...both("Shoulder", ["z", 18]), ...both("UpperArm", ["z", 95]), ...both("LowerArm", ["z", 25], ["x", -20]), neck: [["y", 20]], head: [["y", 10]] },
  walk: {
    leftUpperLeg: [["x", -28]], leftLowerLeg: [["x", 12]], rightUpperLeg: [["x", 22]], rightLowerLeg: [["x", 38]], rightFoot: [["x", 20]],
    leftUpperArm: [["z", -32], ["x", 28]], rightUpperArm: [["z", 32], ["x", -28]], leftLowerArm: [["x", -40]], rightLowerArm: [["x", -45]],
    chest: [["y", -8]], upperChest: [["y", -6]], hips: [["y", 6]],
  },
  sit: { ...both("UpperLeg", ["x", -88]), ...both("LowerLeg", ["x", 88]), ...both("UpperArm", ["z", -30], ["x", -35]), ...both("LowerArm", ["x", -55]) },
  squat: {
    ...both("UpperLeg", ["y", 18], ["x", -110]), ...both("LowerLeg", ["x", 125]), ...both("Foot", ["x", -22]), ...both("UpperArm", ["x", -60]), ...both("LowerArm", ["x", -20]),
    spine: [["x", 15]], chest: [["x", 12]], upperChest: [["x", 8]], neck: [["x", -15]], hips: [["x", 8]],
  },
};

// a matrix is 9 numbers, row by row
const ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const times = (a, b) => a.map((_, i) => { const r = 3 * Math.floor(i / 3), c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
const back = (m) => [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => m[i]);
export const turned = (m, v) => [0, 3, 6].map((r) => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]);
const minus = (a, b) => a.map((v, i) => v - b[i]);
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
function turn([axis, degrees]) {
  const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180);
  return { x: [1, 0, 0, 0, c, -s, 0, s, c], y: [c, 0, s, 0, 1, 0, -s, 0, c], z: [c, -s, 0, s, c, 0, 0, 0, 1] }[axis];
}
/** Smallest rotation that turns direction a onto direction b */
function align(a, b) {
  const [u, w] = [unit(a), unit(b)], [x, y, z] = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const K = [0, -z, y, z, 0, -x, -y, x, 0], K2 = times(K, K), k = 1 / (1 + u[0] * w[0] + u[1] * w[1] + u[2] * w[2]);
  return ONE.map((v, i) => v + K[i] + k * K2[i]);
}

/** Rotation of only the twist of m around the x axis, times share (what a twist helper bone copies. See body_gen_table in body_gen.h) */
export function rolled(m, share) {
  const a = 2 * Math.atan2(m[7] - m[5], 1 + m[0] + m[4] + m[8]) * 180 / Math.PI;
  return turn(["x", share * (a > 180 ? a - 360 : a < -180 ? a + 360 : a)]);
}

/** [rotation, offset] per bone. Point p moves to rotation*p+offset. Takes the model's bone table, joint positions, and widening angles for fuller people (room) */
export function moves(pose, { bone_name: names, bone_parent: parent, bone_twist_of: of, bone_twist_share: share }, place, wider = {}) {
  const joint = names.map((_, i) => [...place.slice(3 * i, 3 * i + 3)]), at = Object.fromEntries(names.map((n, i) => [n, i]));
  const G = [], A = [], R = [], t = [], P = POSES[pose] && widened(POSES[pose], wider);
  names.forEach((name, i) => {
    const side = /^(left|right)/.exec(name)?.[0] ?? "", part = name.slice(side.length), up = parent[i];
    const limb = NEXT[part] && minus(joint[at[side + NEXT[part]]], joint[i]);
    const hang = NEXT[part] && (side === "left" ? HANG[part] : [-HANG[part][0], HANG[part][1], HANG[part][2]]);
    const above = up < 0 ? ONE : R[up];
    if (P) {
      const own = (P[name] ?? []).reduce((m, r) => times(m, turn(r)), ONE);
      G[i] = up < 0 ? own : times(G[up], own);
      A[i] = limb ? align(limb, hang) : part === "Hand" ? A[at[side + "LowerArm"]] : ONE;
      const moved = NEXT[part] || ["Hand", "Foot", "Toes", "Shoulder", "hips", "spine", "chest", "upperChest", "neck", "head"].includes(part);
      R[i] = moved ? times(G[i], A[i]) : above;
    } else {
      R[i] = pose === "stand" && part.endsWith("Arm") ? times(align(turned(above, limb), turned(turn(["z", (wider[side + "UpperArm"]?.z ?? 0) + (part === "LowerArm" && wider[side + part]?.z || 0)]), hang)), above) : above;
    }
    if (of[i] >= 0) R[i] = times(above, rolled(times(back(R[parent[of[i]]]), R[of[i]]), share[i]));
    const from = up < 0 ? joint[i] : turned(R[up], joint[i]).map((v, k) => v + t[up][k]);
    t[i] = minus(from, turned(R[i], joint[i]));
  });
  return R.map((r, i) => [r, t[i]]);
}
/** Per-bone angles of pose P plus wider ({ bone: { axis: degrees } }). On a bone not rotated on that axis, it becomes the outermost rotation */
function widened(P, wider) {
  const o = { ...P };
  for (const [name, more] of Object.entries(wider)) for (const [axis, d] of Object.entries(more)) {
    const own = o[name] ?? [];
    o[name] = own.some(([a]) => a === axis) ? own.map(([a, v]) => [a, a === axis ? v + d : v]) : [[axis, d], ...own];
  }
  return o;
}

const ROOM = { near: [0.05, 0.15], soft: 0.042, most: 40, back: 0.7, steps: 6 }; // places nearer to shoulder or elbow than this range (m) may overlap (up to soft m at the nearest). Arm widening limit (degrees), share given back by the forearm, slices per arm bone
const LEGS = { sit: { open: 16, down: 12 }, squat: { open: 14, down: 12 } }, BELLY = [0.08, 0.05]; // limits for opening and lowering legs (degrees). From where, and over how much more, a belly ahead of the hips (ratio to height) reaches the limit
const ease = (v) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
/** Angles (degrees) to open arms and legs by thickness { bone: angle }. For arms, the smallest that does not sink into torso or legs. 0 on the standard body. person is a View.add model */
export function room(pose, person) {
  if (pose !== "stand" && !POSES[pose] || pose === "arms_up") return {};
  const { points, bone_place: place, shape: s } = person, { limbs, body, belly } = s.limbs ??= limbsOf(s), at = (name) => s.bone_name.indexOf(name), wider = {};
  if (LEGS[pose]) {
    const hip = 3 * at("leftUpperLeg"), high = place[3 * at("head") + 1], out = belly.reduce((m, k) => Math.max(m, points[3 * k + 2]), -1) - place[hip + 2], full = ease((out / high - BELLY[0]) / BELLY[1]), y = full * LEGS[pose].open, x = full * LEGS[pose].down;
    if (full) Object.assign(wider, { leftUpperLeg: { y, x }, rightUpperLeg: { y: -y, x }, leftLowerLeg: { x: -x }, rightLowerLeg: { x: -x } });
  }
  const still = moves(pose, s, place, wider), moved = body.map((k) => placed(k, points, s.bone_index, s.bone_weight, still));
  for (const [side, sign] of [["left", 1], ["right", -1]]) {
    const rings = slices(person, side, limbs[side]), upper = at(side + "UpperArm"), frame = still[s.bone_parent[upper]][0];
    const d = Math.min(ROOM.most, Math.max(0, clear(rings, moved, still, frame, upper, place, sign)));
    if (!d) continue;
    // give the forearm back down by what the upper arm opened. Stop where it hits torso or legs
    wider[side + "UpperArm"] = { z: sign * d };
    const own = widened(POSES[pose] ?? {}, wider)[side + "UpperArm"].reduce((m, r) => times(m, turn(r)), frame);
    const e = Math.max(-ROOM.back * d, clear(rings.slice(ROOM.steps), moved, moves(pose, s, place, wider), own, at(side + "LowerArm"), place, sign));
    if (e < 0) wider[side + "LowerArm"] = { z: sign * e };
  }
  return wider;
}
/** How far arm slices rings must swing out (sideways) around joint to clear body points moved. Negative: room to move in. frame is the upper bone direction that sets the axes */
function clear(rings, moved, bones, frame, joint, place, sign) {
  const go = (i, p) => turned(bones[i][0], p).map((v, a) => v + bones[i][1][a]), origin = go(joint, place.slice(3 * joint, 3 * joint + 3));
  // seen from the joint: distance, angle from down to out, front/back
  const seen = (p) => { const d = minus(p, origin), [x, y, z] = [0, 1, 2].map((a) => frame[a] * d[0] + frame[a + 3] * d[1] + frame[a + 6] * d[2]); return [Math.hypot(x, y), Math.atan2(sign * x, -y), z]; };
  const Q = moved.map(seen);
  let need = -Math.PI;
  for (const { bone, centre, thick } of rings) {
    const [far, angle, z] = seen(go(bone, centre)), radius = thick - ROOM.soft * (1 - ease((far - ROOM.near[0]) / (ROOM.near[1] - ROOM.near[0])));
    if (radius <= 0) continue;
    for (const [q, b, h] of Q) {
      const d2 = radius * radius - (h - z) * (h - z);
      if (d2 > 0 && Math.abs(q - far) < radius) need = Math.max(need, b + Math.acos(Math.min(1, (q * q + far * far - d2) / (2 * q * far))) - angle);
    }
  }
  return need * 180 / Math.PI;
}
/** Point numbers room looks at. Chosen by bone weights only, so the same for any body. Even on finer meshes, only the leading points shared with the light one (same angles, no extra time) */
function limbsOf(s) {
  const limbs = { left: [[], [], []], right: [[], [], []] }, body = [], belly = [], part = s.bone_name.map((n) => {
    const side = /^(left|right)/.exec(n)?.[0], own = n.slice(side?.length ?? 0).replace(/(Twist|Swing)\d$/, "");
    return !side || own === "Shoulder" ? (/hips|spine|hest/.test(n) || side ? "body" : "") : own === "UpperArm" ? side + 0 : own === "LowerArm" ? side + 1 : /Leg/.test(own) ? "leg" : /Foot|Toes|Eye/.test(own) ? "" : side + 2;
  });
  for (let k = 0; k < Math.min(39000, s.bone_index.length / 4); k++) {
    const w = {};
    for (let j = 4 * k; j < 4 * k + 4; j++) if (s.bone_weight[j]) { const p = part[s.bone_index[j]]; w[p] = (w[p] ?? 0) + s.bone_weight[j]; if (/^(hips|spine)$/.test(s.bone_name[s.bone_index[j]])) w.low = (w.low ?? 0) + s.bone_weight[j]; }
    if ((w.body ?? 0) + (w.leg ?? 0) > 0.97) body.push(k);
    if (w.low > 0.7) belly.push(k);
    for (const side of ["left", "right"]) for (let i = 0; i < 3; i++) if (w[side + i] > 0.9) limbs[side][i].push(k);
  }
  return { limbs, body, belly };
}
/** Arm slices (before bending): moving bone, center, mean distance from center to skin. Upper arm, forearm and hand are each split evenly */
function slices({ points, bone_place: place, shape: s }, side, lists) {
  const o = [], joint = (n) => { const i = 3 * s.bone_name.indexOf(side + n); return place.slice(i, i + 3); };
  [["UpperArm", "LowerArm", 1], ["LowerArm", "Hand", 1], ["Hand", "MiddleProximal", 1.9]].forEach(([from, to, long], i) => {
    const a = joint(from), way = minus(joint(to), a).map((v) => v * long), l2 = way.reduce((m, v) => m + v * v, 0), wide = 0.6 / ROOM.steps;
    const at = lists[i].map((k) => { const p = points.subarray(3 * k, 3 * k + 3), t = way.reduce((m, v, c) => m + v * (p[c] - a[c]), 0) / l2; return [p, t]; });
    for (let j = 0.5; j < ROOM.steps; j++) {
      const near = at.map(([p, t]) => [p, Math.exp(-(((t - j / ROOM.steps) / wide) ** 2))]).filter(([, w]) => w > 1e-4), sum = near.reduce((m, [, w]) => m + w, 0), centre = [0, 0, 0];
      for (const [p, w] of near) for (let c = 0; c < 3; c++) centre[c] += w / sum * p[c];
      let thick = 0;
      for (const [p, w] of near) { const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], along = (d[0] * way[0] + d[1] * way[1] + d[2] * way[2]) / l2; thick += w / sum * Math.hypot(...d.map((v, c) => v - along * way[c])); }
      if (sum) o.push({ bone: s.bone_name.indexOf(side + from), centre, thick });
    }
  });
  return o;
}
/** Model point k as moved by the bone movement bones */
export function placed(k, points, index, weight, bones) {
  const p = points.subarray(3 * k, 3 * k + 3), o = [0, 0, 0];
  for (let j = 4 * k; j < 4 * k + 4; j++) {
    if (!weight[j]) continue;
    const [r, t] = bones[index[j]], q = turned(r, p);
    for (let a = 0; a < 3; a++) o[a] += weight[j] * (q[a] + t[a]);
  }
  return o;
}
