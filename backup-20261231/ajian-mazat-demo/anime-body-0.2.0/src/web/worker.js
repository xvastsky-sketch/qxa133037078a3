// Model building and export. Runs in a separate thread so the screen stays responsive
import { covered, fit, read, tie } from "./clothes.js";
import { open, PERSON, SHAPE, LOOK, IRISES, NAMES } from "./library.js";
import { reason } from "./words.js";

let library, clothes;
const sent = new Set();

/** What the clothes need to know about the standard body */
const body = (triangles) => library.build({}, triangles, ["points", "normals", "triangles", "part_name", "part_start", "bone_index", "bone_weight"]);

const DO = {
  /** worn: file of the clothes to put on the models on the screen. Returns its tables that are the same for everybody */
  async open({ wasm, data, worn }) {
    library = await open(wasm);
    library.load(new Uint8Array(data));
    clothes = tie(read(worn), body("light"));
    const { picture, uv, shade, bone_index, bone_weight, triangles } = clothes;
    return { picture, uv: uv.slice(), shade: shade.slice(), bone_index: bone_index.slice(), bone_weight: bone_weight.slice(), triangles: triangles.slice() };
  },
  /** Per-person tables, plus shape if first for that number of triangles, look if first of all, and the picture of the irises if asked for */
  build({ values, triangles, irises }) {
    const first = !sent.has(triangles), start = !sent.size;
    // the tables that everybody shares have the highlights; the view leaves them out (view.js)
    const all = library.build({ ...values, iris_highlight: 1 }, triangles, [...PERSON, ...(first ? [...SHAPE, ...NAMES] : []), ...(start ? LOOK : []), ...(irises ? [IRISES] : [])]);
    sent.add(triangles);
    const some = (names) => Object.fromEntries(names.map((n) => [n, all[n]]));
    return { triangles, ...some(PERSON), clothes: fit(clothes, all), shape: first ? { ...some([...SHAPE, ...NAMES]), covered: covered(clothes, body(triangles)) } : null, look: start ? some(LOOK) : null, irises: irises ? all[IRISES] : null };
  },
  save: ({ values, triangles, vrm, inner }) => library.save(values, triangles, vrm, inner),
};

const buffers = (v) => (ArrayBuffer.isView(v) ? [v.buffer] : v && typeof v === "object" ? Object.values(v).flatMap(buffers) : []);
let last = Promise.resolve();
self.onmessage = ({ data: { id, what, ...rest } }) => {
  last = last.then(async () => {
    try {
      const result = await DO[what](rest);
      self.postMessage({ id, result }, buffers(result));
    } catch (e) {
      self.postMessage({ id, error: reason(e) });
    }
  });
};
