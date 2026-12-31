// Girths as a tape measure around the finished body would read. The sizes after body fullness is added.
// Places and method are the same as for the item sizes ("Items" in the body_gen README).
// Triangles are picked on the standard body; heights move with the same skin, so arms and other places are not caught

/** parts: parts to cut, low to high: heights with triangles, fits: which to use (by triangle center), at: middle of the place, from to to: heights tried (every 5mm), pick: longest or shortest. All places on the standard body (m) */
const TAPES = {
  bust_cm: { parts: ["body"], low: 1.1, high: 1.21, fits: (x, y) => Math.abs(x) < 0.125 || y < 1.15, at: [0.055, 1.165, 0.119], from: -4, to: 3, pick: Math.max },
  waist_cm: { parts: ["body"], low: 0.97, high: 1.1, fits: (x) => Math.abs(x) < 0.2, at: [0, 1.035, 0], from: -6, to: 6, pick: Math.min },
  hip_cm: { parts: ["body"], low: 0.77, high: 0.9, fits: (x) => Math.abs(x) < 0.25, at: [0, 0.83, 0], from: -6, to: 6, pick: Math.max },
  thigh_cm: { parts: ["body"], low: 0.7, high: 0.8, fits: (x) => x > 0, at: [0.075, 0.755, 0], from: 0, to: 0, pick: Math.max },
  calf_cm: { parts: ["body"], low: 0.3, high: 0.44, fits: (x) => x > 0, at: [0.054, 0.37, -0.01], from: -6, to: 6, pick: Math.max },
  neck_cm: { parts: ["head", "body"], low: 1.28, high: 1.35, fits: (x, y, z) => Math.hypot(x, z + 0.011) < 0.062, at: [0, 1.317, -0.011], from: 0, to: 0, pick: Math.min },
};

/** From standard body points base, picks the triangles used and the marker points for each height */
function plan({ parts, low, high, fits, at, from, to }, shape, base) {
  const corners = [], used = new Set();
  for (const part of parts) {
    const i = shape.part_name.indexOf(part);
    for (let t = shape.part_start[i]; t < shape.part_start[i + 1]; t++) {
      const f = shape.triangles.subarray(3 * t, 3 * t + 3), mean = [0, 1, 2].map((a) => (base[3 * f[0] + a] + base[3 * f[1] + a] + base[3 * f[2] + a]) / 3);
      if (!f.some((k) => base[3 * k + 1] > low && base[3 * k + 1] < high) || !fits(...mean)) continue;
      corners.push(...f);
      f.forEach((k) => used.add(k));
    }
  }
  const levels = [];
  for (let n = from; n <= to; n++) {
    const y = at[1] + 0.005 * n, far = (k) => Math.abs(base[3 * k + 1] - y);
    // if there is a point near the middle of the place (bust: the tip), only that one. Otherwise points all the way around
    const round = [...used].filter((k) => far(k) < 0.006), middle = round.filter((k) => Math.hypot(base[3 * k] - at[0], base[3 * k + 2] - at[2]) < 0.03);
    levels.push({ y, near: middle.length ? middle : round });
  }
  return { corners, levels };
}

/** Length of a taut loop (convex hull) around all the points */
function tight(q) {
  q.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (points) => {
    const line = [];
    for (const p of points) {
      while (line.length > 1) {
        const [a, b] = line.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        line.pop();
      }
      line.push(p);
    }
    return line.reduce((sum, p, i) => sum + (i && Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1])), 0);
  };
  return half(q) + half([...q].reverse());
}

function section(points, corners, y) {
  const out = [];
  for (let t = 0; t < corners.length; t += 3) for (let i = 0; i < 3; i++) {
    const a = 3 * corners[t + i], b = 3 * corners[t + ((i + 1) % 3)];
    if (points[a + 1] > y === points[b + 1] > y) continue;
    const s = (y - points[a + 1]) / (points[b + 1] - points[a + 1]);
    out.push([points[a] + s * (points[b] - points[a]), points[a + 2] + s * (points[b + 2] - points[a + 2])]);
  }
  return out;
}

const plans = new WeakMap();
/** Actual size (cm) of item name (a girth) on model person. base is standard body points with the same number of triangles. null if not a girth */
export function girth(name, person, base) {
  if (!Object.hasOwn(TAPES, name)) return null;
  const { shape, points } = person;
  if (!plans.has(shape)) plans.set(shape, {});
  const { corners, levels } = plans.get(shape)[name] ??= plan(TAPES[name], shape, base);
  return 100 * TAPES[name].pick(...levels.map(({ y, near }) => tight(section(points, corners, y + near.reduce((sum, k) => sum + points[3 * k + 1] - base[3 * k + 1], 0) / near.length))));
}
