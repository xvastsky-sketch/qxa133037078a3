// Calls the generation and conversion libraries (body_convert.wasm) from JavaScript. Functions are described in body_gen/include/body_gen.h and body_convert/include/body_convert.h
import { CREDIT, NAME, TERMS } from "./terms.js";
import { Trouble } from "./words.js";

/** How fine the mesh is, as in body_gen.h */
const FINE = { original: 0, light: 1, standard: 2 };
const NUMBERS = { f32: Float32Array, u32: Uint32Array, i32: Int32Array, u8: Uint8Array };

/** Model tables: number type and count of numbers per row */
const TABLES = {
  points: ["f32", 3], normals: ["f32", 3], shade: ["f32", 4], tangents: ["f32", 4], bone_place: ["f32", 3], expression_move: ["f32", 3],
  uv: ["f32", 2], triangles: ["u32", 3], bone_index: ["u8", 4], bone_weight: ["f32", 4], bone_parent: ["i32", 1], bone_twist_of: ["i32", 1], bone_twist_share: ["f32", 1],
  part_picture: ["u8", 1], part_start: ["u32", 1], expression_start: ["u32", 1], expression_point: ["u32", 1],
  normal_body: ["u8", 1], normal_head: ["u8", 1], normal_parts: ["u8", 1],
  colour_body: ["u8", 1], colour_head: ["u8", 1], colour_parts: ["u8", 1], light: ["u8", 1], matcap: ["u8", 1],
  skin_colour: ["f32", 3], skin_number: ["f32", 1],
};
/** Tables that differ per person, per number of triangles, and never */
export const PERSON = ["points", "normals", "tangents", "bone_place", "expression_start", "expression_point", "expression_move"];
export const SHAPE = ["uv", "shade", "triangles", "bone_index", "bone_weight", "bone_parent", "bone_twist_of", "bone_twist_share", "part_picture", "part_start", "normal_body", "normal_head", "normal_parts"];
/** The picture with the irises. Asked for only when their colors or drawing are new */
export const IRISES = "colour_parts";
export const LOOK = ["colour_body", "colour_head", "light", "matcap", "skin_colour", "skin_number"];
export const NAMES = ["part_name", "bone_name", "expression_name"];

export async function open(wasm) {
  const c = (await WebAssembly.instantiate(wasm, {})).instance.exports;
  // memory moves after long processing, so read it from c.memory.buffer every time
  const words = (at) => {
    const bytes = new Uint8Array(c.memory.buffer);
    return new TextDecoder().decode(bytes.slice(at, bytes.indexOf(0, at)));
  };
  const failed = () => new Error(words(c.body_gen_error()));
  /** Puts bytes in library memory and calls use(address) */
  const lend = (bytes, use) => {
    const at = c.body_gen_alloc(bytes.length);
    if (!at) throw new Trouble(["Not enough memory", "メモリが足りません"]);
    try {
      new Uint8Array(c.memory.buffer, at, bytes.length).set(bytes);
      return use(at);
    } finally {
      c.body_gen_alloc_free(at, bytes.length);
    }
  };
  const text = (s, use) => lend(new TextEncoder().encode(s + "\0"), use);
  /** Calls a function that returns three numbers */
  const three = (call) => lend(new Uint8Array(24), (at) => {
    if (call(at, at + 8, at + 16)) throw failed();
    return [...new Float64Array(c.memory.buffer.slice(at, at + 24))];
  });
  const withParams = (values, use) => {
    const params = c.body_gen_params_new();
    const set = (name, value) => { if (text(name, (at) => c.body_gen_set(params, at, value))) throw failed(); };
    try {
      for (const [name, value] of Object.entries(values)) set(name, value);
      return use(params, set);
    } finally {
      c.body_gen_params_free(params);
    }
  };
  const get = (params, name) => { const [value, min, max] = text(name, (at) => three((...to) => c.body_gen_get(params, at, ...to))); return { value, min, max }; };

  /** Item list { name: { name, std, min, max } }. In the library's order */
  const items = Object.fromEntries(words(c.body_gen_item_names()).split("\n").map((name) => {
    const [std, min, max] = text(name, (at) => three((...to) => c.body_gen_item(at, ...to)));
    return [name, { name, std, min, max }];
  }));

  let library = 0;
  const withModel = (values, triangles, use) => withParams(values, (params) => {
    if (!Object.hasOwn(FINE, triangles)) throw new Error(`triangles must be light, standard or original (the value given is ${triangles})`);
    const model = c.body_gen_build(library, params, FINE[triangles]);
    if (!model) throw failed();
    try { return use(model); } finally { c.body_gen_model_free(model); }
  });

  return {
    items,
    /** Range each item can move in while the others are at values */
    ranges: (values) => withParams(values, (params) => Object.fromEntries(Object.keys(items).map((n) => [n, get(params, n)]))),
    /** Which item narrows the range of item name. { min: name or null, max: name or null } */
    narrowedBy: (values, name) => withParams(values, (params, set) => {
      const now = get(params, name), by = { min: null, max: null };
      for (const other of Object.values(items)) {
        if (other.name === name || /^iris_(left|right|detail|highlight)/.test(other.name)) continue; // colors, drawings and highlights narrow nothing
        const small = 0.001 * (other.max - other.min), v = values[other.name];
        set(other.name, v + small > other.max ? v - small : v + small);
        const then = get(params, name);
        for (const end of ["min", "max"]) if (now[end] !== items[name][end] && Math.abs(then[end] - now[end]) > 1e-9) by[end] = other.name;
        set(other.name, v);
      }
      return by;
    }),
    /** Reads the contents of body_gen.bin. Call once, before build and save */
    load(data) {
      library = lend(data, (at) => c.body_gen_load(at, data.length));
      if (!library) throw failed();
    },
    /** Builds one person and returns copies of the named tables. triangles is "light", "standard" or "original" */
    build: (values, triangles, names) => withModel(values, triangles, (model) => Object.fromEntries(names.map((name) => [name, lend(new Uint8Array(4), (rows) => {
      const at = text(name, (n) => c.body_gen_table(model, n, rows));
      if (!at) throw failed();
      if (NAMES.includes(name)) return words(at).split("\n");
      const [kind, columns] = TABLES[name];
      return new NUMBERS[kind](c.memory.buffer, at, new Uint32Array(c.memory.buffer, rows, 1)[0] * columns).slice();
    })]))),
    /** Makes the file contents. vrm is { name, author }, or null for GLB. Also writes the terms and credit */
    save: (values, triangles, vrm, inner) => withModel(values, triangles, (model) => lend(new Uint8Array(4), (size) => text(`${CREDIT[0].join(" ")} Terms: ${TERMS[0]}`, (copyright) => {
      const file = vrm
        ? text(vrm.name, (name) => text(`${vrm.author}\n${NAME}`, (authors) => text(TERMS[0], (terms) => {
          // only the author may use it, violent/sexual not flagged, corporate commercial use OK, political/religious and antisocial not flagged, credit required, no redistribution, modification OK
          const meta = new Uint32Array([name, authors, 1, 1, 1, 3, 1, 1, 1, 1, 2, 0, copyright, 0, 0, 0, terms]);
          return lend(new Uint8Array(meta.buffer), (at) => c.body_convert_vrm1(model, at, +inner, size));
        })))
        : c.body_convert_glb(model, copyright, +inner, size);
      if (!file) throw new Error(words(c.body_convert_error()));
      const length = new Uint32Array(c.memory.buffer, size, 1)[0];
      try { return new Uint8Array(c.memory.buffer, file, length).slice(); } finally { c.body_convert_free(file, length); }
    }))),
  };
}
