// Clothes that only the screen puts on the model. They are made on the standard body (a GLB without bones); every person gets a copy that follows how their body differs from it. The library, its data and the exported files know nothing of them

const HANG = 60, LOOSE = 0.006, STAY = 0.06; // passes for garments that hang loosely, which are those whose middle distance to the skin is over LOOSE (m). Within STAY of a hem it fades, so that collars and sleeves stay where they are
const SMOOTH = 4, KEEP = 0.003, ROUNDS = 4; // passes that even out the movement over the cloth. Distance to the skin that is kept (m; less only where the clothes themselves are closer), and how often it is restored
const HEM = 0.025, REACH = 0.045; // skin is drawn up to this far inside a hem, so that no gap shows there. Farthest that clothes lie over the skin they cover (m)
const CELL = 0.02, CLOSE = 0.008; // size of the cells for finding near points. How much farther than the nearest point a corner of the nearest triangle may be (m)

/** Tables of the clothes: points joined where the images split them, triangles by part, and the picture */
export function read(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset), size = v.getUint32(12, true), g = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + size))), bin = bytes.subarray(28 + size);
  const view = (i, more = 0, length = g.bufferViews[i].byteLength) => { const at = (g.bufferViews[i].byteOffset ?? 0) + more; return bin.slice(at, at + length); };
  const table = (i) => {
    const a = g.accessors[i], T = { 5125: Uint32Array, 5126: Float32Array }[a.componentType], n = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    return new T(view(a.bufferView, a.byteOffset, n * T.BYTES_PER_ELEMENT).buffer);
  };
  const parts = g.nodes.filter((n) => n.mesh !== undefined).map((n) => { const m = g.meshes[n.mesh], p = m.primitives[0]; return { garment: m.name.split(" / ")[0], index: table(p.indices), ...Object.fromEntries(Object.entries(p.attributes).map(([k, i]) => [k, table(i)])) }; });
  const first = new Map(), point = [], points = [], garment = [], triangles = [], garments = [...new Set(parts.map((p) => p.garment))];
  for (const p of parts) {
    const from = point.length;
    for (let i = 0; i < p.POSITION.length; i += 3) {
      const q = [...p.POSITION.subarray(i, i + 3)], key = garments.indexOf(p.garment) + ":" + q.map((x) => Math.round(1e5 * x)).join();
      if (!first.has(key)) { first.set(key, garment.length); points.push(...q); garment.push(garments.indexOf(p.garment)); }
      point.push(first.get(key));
    }
    for (const k of p.index) triangles.push(from + k);
  }
  const all = (name, T, size) => { const o = new T(size * point.length); parts.reduce((at, p) => { o.set(p[name], at); return at + p[name].length; }, 0); return o; };
  const uv = all("TEXCOORD_0", Float32Array, 2).map((x, i) => (i % 2 ? 1 - x : x)), shade = all("COLOR_0", Float32Array, 4).map((x, i, a) => (i % 4 === 3 ? a[i - 3] : 0)); // pictures are turned over, as for the body. The shade goes where the shader looks for it
  return { points: Float32Array.from(points), garment, garments: garments.length, point: Uint32Array.from(point), triangles: Uint32Array.from(triangles), normals: all("NORMAL", Float32Array, 3), uv, shade, picture: view(g.images[0].bufferView) };
}

/** Ties every point of the clothes to the nearest place on the standard body (with the fewest triangles; finer meshes begin with the same points) */
export function tie(c, body) {
  const count = c.points.length / 3, corners = c.triangles.map((k) => c.point[k]), around = Array.from({ length: count }, () => new Map());
  for (let i = 0; i < corners.length; i++) { const first = i - i % 3; for (let j = first; j < first + 3; j++) if (j !== i) around[corners[i]].set(corners[j], (around[corners[i]].get(corners[j]) ?? 0) + 1); }
  const start = new Uint32Array(count + 1), hem = [], skin = skinOf(body), find = grid(body.points, new Set(skin)), beside = new Map();
  around.forEach((s, i) => { start[i + 1] = start[i] + s.size; if ([...s.values()].includes(1)) hem.push(i); });
  for (let i = 0; i < skin.length; i++) { const t = i - i % 3; if (!beside.has(skin[i])) beside.set(skin[i], []); beside.get(skin[i]).push(t); }
  const near = new Uint32Array(3 * count), share = new Float32Array(3 * count), gap = new Float32Array(count), edge = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = c.points.subarray(3 * i, 3 * i + 3), [, d] = find(p), seen = new Set();
    let best = Infinity;
    find(p, d + CLOSE, (k) => { for (const t of beside.get(k)) seen.add(t); });
    for (const t of seen) {
      const [q, away] = closest(p, body.points, skin, t);
      if (away < best) { best = away; near.set(skin.subarray(t, t + 3), 3 * i); share.set(q, 3 * i); }
    }
    edge[i] = Math.sqrt(hem.reduce((m, k) => (c.garment[k] === c.garment[i] ? Math.min(m, (c.points[3 * k] - p[0]) ** 2 + (c.points[3 * k + 1] - p[1]) ** 2 + (c.points[3 * k + 2] - p[2]) ** 2) : m), Infinity));
  }
  const tied = { ...c, corners, start, next: Uint32Array.from(around.flatMap((s) => [...s.keys()])), rest: directions(c.points, corners), near, share, edge, body: body.points }, { place, out } = under(tied, body.points, body.normals);
  for (let i = 0; i < count; i++) gap[i] = away(c.points, place, out, i);
  const loose = Array.from({ length: c.garments }, (_, g) => gap.filter((_, i) => c.garment[i] === g).sort()).map((all) => all[all.length >> 1] > LOOSE);
  return { ...tied, gap, loose, ...follow(tied, body) };
}

/** Bones of the clothes: those of the skin that each point is tied to, evened out a little over the cloth. The 4 strongest of each point */
function follow(c, { bone_index: index, bone_weight: weight }) {
  const bones = index.reduce((m, b) => Math.max(m, b), 0) + 1, count = c.near.length / 3, ids = new Uint8Array(4 * c.point.length), shares = new Float32Array(ids.length);
  let all = new Float32Array(bones * count);
  for (let j = 0; j < c.near.length; j++) for (let k = 4 * c.near[j]; k < 4 * c.near[j] + 4; k++) all[bones * Math.floor(j / 3) + index[k]] += c.share[j] * weight[k];
  all = spread(c, all, bones); // more would pull tight clothes into the skin where a pose bends it sharply
  c.point.forEach((p, i) => {
    const own = all.subarray(bones * p, bones * (p + 1)), top = [...own.keys()].sort((a, b) => own[b] - own[a]).slice(0, 4), sum = top.reduce((s, b) => s + own[b], 0);
    top.forEach((b, k) => { ids[4 * i + k] = b; shares[4 * i + k] = own[b] / sum; });
  });
  return { bone_index: ids, bone_weight: shares };
}

/** Points and normals of the clothes on a person, before posing */
export function fit(c, { points, normals }) {
  const count = c.gap.length, { place, out } = under(c, points, normals), was = under(c, c.body).place;
  const body = place.map((v, i) => v - was[i]);
  let move = body;
  for (let r = 0; r < SMOOTH; r++) move = spread(c, move, 3);
  // a loose garment hangs across the hollows that the body gets, such as under the bust: evened out much more, but never moved less far out than the skin
  const free = c.garment.map((g) => c.loose[g]);
  let hung = move;
  for (let r = 0; r < HANG; r++) {
    hung = spread(c, hung, 3, free);
    for (let i = 0; i < count; i++) if (free[i]) { const less = away(move, hung, out, i); if (less > 0) for (let a = 0; a < 3; a++) hung[3 * i + a] += less * out[3 * i + a]; }
  }
  move = move.map((v, i) => { const k = Math.floor(i / 3); return c.loose[c.garment[k]] ? v + Math.min(1, c.edge[k] / STAY) * (hung[i] - v) : v; });
  const now = move.map((v, i) => v + c.points[i]);
  for (let r = 1; r <= ROUNDS; r++) {
    const own = Float32Array.from({ length: count }, (_, i) => Math.max(0, Math.min(KEEP, c.gap[i]) - away(now, place, out, i)));
    let push = own;
    // the points around go along, so that no step appears in the cloth. Not in the last round, which only makes sure
    for (let s = 0; s < 4 && r < ROUNDS; s++) push = spread(c, push, 1).map((v, i) => Math.max(v, own[i]));
    for (let i = 0; i < 3 * count; i++) now[i] += push[Math.floor(i / 3)] * out[i];
  }
  const after = directions(now, c.corners), P = new Float32Array(3 * c.point.length), N = new Float32Array(P.length);
  c.point.forEach((k, i) => {
    const n = [0, 1, 2].map((a) => c.normals[3 * i + a] + after[3 * k + a] - c.rest[3 * k + a]), l = Math.hypot(...n) || 1;
    for (let a = 0; a < 3; a++) { P[3 * i + a] = now[3 * k + a]; N[3 * i + a] = n[a] / l; }
  });
  return { points: P, normals: N };
}

/** Marks the triangles of the standard body that lie well under the clothes. They are not drawn, so skin cannot come through when a pose folds the cloth */
export function covered(c, body) {
  const find = Array.from({ length: c.garments }, (_, g) => grid(c.points, c.garment.flatMap((own, i) => (own === g ? [i] : [])))), under = new Uint8Array(body.points.length / 3), hidden = new Uint8Array(body.triangles.length / 3), t = body.triangles;
  for (const k of new Set(skinOf(body))) {
    const p = body.points.subarray(3 * k, 3 * k + 3), n = body.normals.subarray(3 * k, 3 * k + 3);
    under[k] = +find.some((f) => { const [i, d] = f(p, REACH); return i >= 0 && c.edge[i] > HEM && [0, 1, 2].reduce((sum, a) => sum + (c.points[3 * i + a] - p[a]) * n[a], 0) > 0.2 * d; });
  }
  for (let i = 0; i < hidden.length; i++) hidden[i] = under[t[3 * i]] & under[t[3 * i + 1]] & under[t[3 * i + 2]];
  return hidden;
}

/** Corners of the triangles of the body from the neck down */
const skinOf = ({ triangles, part_name: names, part_start: start }) => triangles.slice(3 * start[names.indexOf("body")], 3 * start[names.indexOf("body") + 1]);
/** Place on the body that each point of the clothes is tied to, and the direction out of the skin there */
function under(c, points, normals) {
  const place = new Float32Array(c.near.length), out = new Float32Array(place.length);
  for (let i = 0; i < place.length; i += 3) {
    for (let j = i; j < i + 3; j++) for (let a = 0; a < 3; a++) { place[i + a] += c.share[j] * points[3 * c.near[j] + a]; if (normals) out[i + a] += c.share[j] * normals[3 * c.near[j] + a]; }
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    for (let a = 0; a < 3; a++) out[i + a] /= l;
  }
  return { place, out };
}
const away = (p, place, out, i) => { let d = 0; for (let k = 3 * i; k < 3 * i + 3; k++) d += (p[k] - place[k]) * out[k]; return d; };
/** Moves each value halfway to the average of the points around it. With only, a mark for each point, the others stay */
function spread({ start, next }, v, size, only) {
  const o = v.slice();
  for (let i = 0; i < start.length - 1; i++) {
    if (only && !only[i]) continue;
    const from = start[i], end = start[i + 1], half = 0.5 / (end - from);
    if (size === 3) {
      let x = 0, y = 0, z = 0;
      for (let j = from; j < end; j++) { const k = 3 * next[j]; x += v[k]; y += v[k + 1]; z += v[k + 2]; }
      o[3 * i] = v[3 * i] / 2 + x * half; o[3 * i + 1] = v[3 * i + 1] / 2 + y * half; o[3 * i + 2] = v[3 * i + 2] / 2 + z * half;
    } else for (let a = 0; a < size; a++) {
      let sum = 0;
      for (let j = from; j < end; j++) sum += v[size * next[j] + a];
      o[size * i + a] = v[size * i + a] / 2 + sum * half;
    }
  }
  return o;
}
/** Directions of the points: area-weighted average of the triangles around them */
function directions(p, corners) {
  const o = new Float32Array(p.length);
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [3 * corners[i], 3 * corners[i + 1], 3 * corners[i + 2]];
    for (let k = 0; k < 3; k++) { const s = (k + 1) % 3, t = (k + 2) % 3, n = (p[b + s] - p[a + s]) * (p[c + t] - p[a + t]) - (p[b + t] - p[a + t]) * (p[c + s] - p[a + s]); o[a + k] += n; o[b + k] += n; o[c + k] += n; }
  }
  for (let i = 0; i < o.length; i += 3) { const l = Math.hypot(o[i], o[i + 1], o[i + 2]) || 1; for (let k = 0; k < 3; k++) o[i + k] /= l; }
  return o;
}
/** Finds points near a place: find(p, most) gives [number or -1, distance] of the nearest one within most; with each, calls each(number) for all within most */
function grid(points, list) {
  const cells = new Map(), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512, cell = (v) => Math.floor(v / CELL);
  for (const k of list) { const at = key(...points.subarray(3 * k, 3 * k + 3).map(cell)); if (!cells.has(at)) cells.set(at, []); cells.get(at).push(k); }
  return (p, most = 0.2, each) => {
    const [x, y, z] = p.map(cell), rings = Math.ceil(most / CELL);
    let best = -1, near = most;
    for (let r = 0; r <= rings && (each || (r - 1) * CELL <= near); r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k += Math.max(Math.abs(i), Math.abs(j)) === r ? 1 : 2 * r) {
      for (const q of cells.get(key(x + i, y + j, z + k)) ?? []) {
        const d = Math.hypot(points[3 * q] - p[0], points[3 * q + 1] - p[1], points[3 * q + 2] - p[2]);
        if (each) { if (d <= most) each(q); } else if (d < near) { near = d; best = q; }
      }
    }
    return [best, near];
  };
}
/** Closest place to p in triangle t: shares of its corners, and the distance squared */
function closest(p, points, corners, t) {
  const [a, b, c] = [0, 1, 2].map((j) => points.subarray(3 * corners[t + j], 3 * corners[t + j] + 3)), dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], minus = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const u = minus(b, a), v = minus(c, a), w = minus(p, a), uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), wu = dot(w, u), wv = dot(w, v), whole = uu * vv - uv * uv, y = (vv * wu - uv * wv) / whole, z = (uu * wv - uv * wu) / whole;
  const far = (q) => { const d = [0, 1, 2].map((i) => q[0] * a[i] + q[1] * b[i] + q[2] * c[i] - p[i]); return dot(d, d); }, cut = (x) => Math.min(1, Math.max(0, x));
  if (y >= 0 && z >= 0 && y + z <= 1) { const q = [1 - y - z, y, z]; return [q, far(q)]; }
  const s = cut(wu / uu), r = cut(wv / vv), e = minus(c, b), m = cut(dot(minus(p, b), e) / dot(e, e));
  return [[1 - s, s, 0], [1 - r, 0, r], [0, 1 - m, m]].map((q) => [q, far(q)]).reduce((x, q) => (q[1] < x[1] ? q : x));
}
