// Draws the model (WebGL 2). Draws to one offscreen surface, then copies to the on-screen canvas. For the skin materials, see "Images and materials" in the body_gen README

import { placed } from "./pose.js";
import { Trouble } from "./words.js";

const LIGHT = [-0.3, 0.45, 0.85]; // direction the light comes from (as the viewer sees it)
const IRISES = 8;      // pictures of irises that are kept
const BONES = 80;      // only bones with weights are sent (setShape). 3 uniforms per bone. With the other uniforms, 256 is the most usable everywhere

const VERTEX = `#version 300 es
layout(location=0) in vec3 point; layout(location=1) in vec3 normal; layout(location=2) in vec4 tangent; layout(location=3) in vec2 uv; layout(location=4) in uvec4 bone; layout(location=5) in vec4 weight; layout(location=6) in vec4 shade;
uniform vec4 bones[${3 * BONES}]; uniform mat3 turn; uniform vec3 at; uniform vec4 lens; uniform vec2 depth;
out vec3 N; out vec4 T; out vec2 U; out vec3 V; out vec4 S;
void main() {
  vec4 m[3];
  for (int r = 0; r < 3; r++) { m[r] = vec4(0); for (int k = 0; k < 4; k++) m[r] += weight[k] * bones[3 * int(bone[k]) + r]; }
  vec3 p = turn * (vec3(dot(m[0], vec4(point, 1)), dot(m[1], vec4(point, 1)), dot(m[2], vec4(point, 1))) - at);
  N = turn * vec3(dot(m[0].xyz, normal), dot(m[1].xyz, normal), dot(m[2].xyz, normal));
  T = vec4(turn * vec3(dot(m[0].xyz, tangent.xyz), dot(m[1].xyz, tangent.xyz), dot(m[2].xyz, tangent.xyz)), tangent.w);
  S = vec4(turn * vec3(dot(m[0].xyz, shade.xyz), dot(m[1].xyz, shade.xyz), dot(m[2].xyz, shade.xyz)), shade.w);
  U = uv; V = vec3(0, 0, lens.z) - p;
  gl_Position = vec4((p.xy - vec2(lens.w, 0)) * lens.xy, (depth.x * V.z + depth.y) / lens.z, V.z / lens.z);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 N; in vec4 T; in vec2 U; in vec3 V; in vec4 S; out vec4 o;
uniform sampler2D colour, bumps, shine, matcap;
uniform int look, picture; uniform bool inner; uniform vec4 flat_;
uniform vec3 light, shadow, band, shadow2, gloss; uniform vec2 edge, edge2; uniform float range;
vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 1e-9), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float ramp(float v, vec2 e, float more) { float lo = max(e.x - e.y / 2. - more, 0.), hi = min(e.x + e.y / 2., 1.); return clamp((v - lo) / (hi - lo), 0., 1.); }
void main() {
  if (look == 3) { o = flat_; return; }
  vec3 c = picture == 0 && !inner ? vec3(1) : texture(colour, U).rgb;
  if (picture == 3) { // clothes
    float l = clamp(dot(normalize(gl_FrontFacing ? N : -N), normalize(light)) * .5 + .5, 0., 1.);
    o = vec4(look == 1 ? vec3(.16 + .72 * l * l) : srgb(c * S.w * (.35 + .95 * l * l)), 1); return;
  }
  if (look == 0 && picture == 2) { o = vec4(srgb(c), 1); return; }
  vec3 n = normalize(N), t = normalize(T.xyz - n * dot(n, T.xyz)), b = texture(bumps, U).xyz * 2. - 1.;
  n = normalize(t * b.x + cross(n, t) * T.w * b.y + n * b.z);
  float l = clamp(dot(n, normalize(light)) * .5 + .5, 0., 1.);
  if (look == 1) {
    if (!gl_FrontFacing && picture == 2) l = 1. - l;
    o = vec4(vec3(.16 + .72 * l * l) * (picture == 2 ? .45 + .55 * srgb(c).g : 1.), 1); return;
  }
  // only the skin shadow is decided with a direction moved toward the smooth one
  l = clamp(dot(normalize(mix(n, normalize(S.xyz), S.w)), normalize(light)) * .5 + .5, 0., 1.);
  float first = ramp(l, edge, 0.), second = ramp(l, edge2, 0.), rim = ramp(l, edge, range);
  vec3 dark = c * linear(shadow);
  dark = min(mix(c * linear(shadow2), dark, second), c);
  dark += (c - dark) * rim * linear(band);
  vec3 skin = mix(dark, c, first), v = normalize(V), up = normalize(vec3(0, 1, 0) - v * v.y), right = cross(up, v);
  skin = srgb(skin * texture(matcap, vec2(dot(n, right), dot(n, up)) * .5 + .5).rgb);
  if (picture == 1) skin = mix(skin, gloss, texture(shine, U).r * first);
  o = vec4(skin, 1);
}`;

const COLOURS = ["colour_body", "colour_head"], BUMPS = ["normal_body", "normal_head", "normal_parts"];

/** View angle (degrees) and place viewed. high is the vertical length drawn (m) */
export const camera = ({ yaw = 0, pitch = 0, at = [0, 0, 0], high = 1, far = 1.6, side = 0 }) => {
  const [a, b] = [yaw, pitch].map((d) => d * Math.PI / 180), [s, c, u, v] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b)];
  return { turn: [c, 0, -s, -u * s, v, -u * c, v * s, u, v * c], at, high, far, side };
};
/** Where point p appears in a w×h picture */
export function seen(cam, p, w, h) {
  const d = p.map((v, i) => v - cam.at[i]), [x, y, z] = [0, 3, 6].map((r) => cam.turn[r] * d[0] + cam.turn[r + 1] * d[1] + cam.turn[r + 2] * d[2]), f = h / cam.high / (1 - z / cam.far);
  return [w / 2 + (x - cam.side) * f, h / 2 - y * f];
}

export class View {
  #shapes = new Map(); #irises = new Map(); #textures = {}; #uniforms = {}; #skin; #clothes = null;

  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = this.gl = this.canvas.getContext("webgl2", { antialias: true, stencil: true, alpha: false });
    if (!gl) throw new Trouble(["This browser cannot draw 3D (WebGL 2 is not available).", "このブラウザでは 3D を描けません（WebGL 2 が使えません）。"]);
    const program = this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Could not prepare the 3D drawing: " + [gl.getProgramInfoLog(program), ...gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s))].join(" "));
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(program, i).name.replace("[0]", "");
      this.#uniforms[name] = gl.getUniformLocation(program, name);
    }
    gl.useProgram(program);
    ["colour", "bumps", "shine", "matcap"].forEach((name, i) => gl.uniform1i(this.#uniforms[name], i));
    gl.enable(gl.DEPTH_TEST);
  }

  #buffer(target, data) { const gl = this.gl, b = gl.createBuffer(); gl.bindVertexArray(null); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; }
  async #texture(bytes, format, type, kind = "image/png") {
    const gl = this.gl, picture = await createImageBitmap(new Blob([bytes], { type: kind }), { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const texture = gl.createTexture(), sharp = gl.getExtension("EXT_texture_filter_anisotropic");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, type, gl.UNSIGNED_BYTE, picture);
    picture.close();
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  }

  /** Images and materials of the library. Once, at the start */
  async setLook(look) {
    const gl = this.gl;
    for (const name of [...COLOURS, "matcap"]) this.#textures[name] = await this.#texture(look[name], gl.SRGB8_ALPHA8, gl.RGBA);
    this.#textures.light = await this.#texture(look.light, gl.R8, gl.RED);
    const c = (i) => look.skin_colour.slice(3 * i, 3 * i + 3), [border, blur, range, border2, blur2] = look.skin_number;
    this.#skin = { shadow: c(0), band: c(1), shadow2: c(2), gloss: c(3), edge: [border, blur], edge2: [border2, blur2], range };
  }

  /** Clothes to draw on every model (clothes.js): the tables that are the same for everybody. Once, before setShape */
  async setClothes({ picture, uv, shade, bone_index, bone_weight, triangles }) {
    const gl = this.gl, texture = await this.#texture(picture, gl.SRGB8_ALPHA8, gl.RGBA, "image/webp");
    this.#clothes = { texture, bone_index, bone_weight, triangles, uvAt: this.#buffer(gl.ARRAY_BUFFER, uv), shadeAt: this.#buffer(gl.ARRAY_BUFFER, shade), weightAt: this.#buffer(gl.ARRAY_BUFFER, bone_weight), corners: this.#buffer(gl.ELEMENT_ARRAY_BUFFER, triangles) };
  }

  /** Pictures of the irises, by their colors and drawing (key). The first one stays; of the others, the oldest that nobody uses go */
  hasIrises(key) { return this.#irises.has(key); }
  async setIrises(key, png) {
    const texture = await this.#texture(png, this.gl.SRGB8_ALPHA8, this.gl.RGBA);
    if (this.#irises.has(key)) { this.gl.deleteTexture(texture); return; }
    this.#irises.set(key, { texture, used: 0 });
    const [, ...free] = [...this.#irises].filter(([k, i], at) => !at || (!i.used && k !== key));
    for (const [k, i] of free.slice(0, Math.max(0, this.#irises.size - IRISES))) { this.gl.deleteTexture(i.texture); this.#irises.delete(k); }
  }

  /** Tables shared by each number of triangles. Once, before using a model of that number */
  async setShape(triangles, shape) {
    const gl = this.gl, buffer = (target, data) => this.#buffer(target, data), clothes = this.#clothes, small = (index, weight) => index.map((b, i) => (weight[i] ? at[b] : 0));
    const bumps = [];
    for (const name of BUMPS) bumps.push(await this.#texture(shape[name], gl.RGBA8, gl.RGBA));
    // some helper bones have no weights and only move the bones below them
    const used = [...new Set(shape.bone_index.filter((_, i) => shape.bone_weight[i]))].sort((a, b) => a - b), at = [];
    used.forEach((b, i) => { at[b] = i; });
    if (used.length > BONES) throw new Error(`${used.length} weighted bones; the limit is ${BONES}`);
    this.#shapes.set(triangles, {
      ...shape, bumps, uvAt: buffer(gl.ARRAY_BUFFER, shape.uv), shadeAt: buffer(gl.ARRAY_BUFFER, shape.shade), used, boneAt: buffer(gl.ARRAY_BUFFER, small(shape.bone_index, shape.bone_weight)), weightAt: buffer(gl.ARRAY_BUFFER, shape.bone_weight), corners: buffer(gl.ELEMENT_ARRAY_BUFFER, shape.triangles),
      ...(clothes && { clothBoneAt: buffer(gl.ARRAY_BUFFER, small(clothes.bone_index, clothes.bone_weight)), dressed: dressed(shape, buffer.bind(null, gl.ELEMENT_ARRAY_BUFFER)) }),
    });
  }
  shape(triangles) { return this.#shapes.get(triangles); }

  /** Turns one person into a drawable form. model.key: which picture of the irises it has; model.hidden: names of parts that are not drawn */
  add(model) {
    const gl = this.gl, shape = this.#shapes.get(model.triangles), own = [], wear = this.#clothes, array = this.#array(own, model, shape.uvAt, shape.boneAt, shape.weightAt, shape.shadeAt, shape.corners);
    const cloth = wear && this.#array(own, model.clothes, wear.uvAt, shape.clothBoneAt, wear.weightAt, wear.shadeAt, wear.corners);
    this.#irises.get(model.key).used++;
    return { ...model, shape, array, cloth, own, face: "" };
  }
  #array(own, tables, uvAt, boneAt, weightAt, shadeAt, corners) {
    const gl = this.gl, array = gl.createVertexArray();
    gl.bindVertexArray(array);
    const read = (place, buffer, size, type) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(place);
      if (type === gl.UNSIGNED_BYTE) gl.vertexAttribIPointer(place, size, type, 0, 0);
      else gl.vertexAttribPointer(place, size, type, false, 0, 0);
    };
    [["points", 3], ["normals", 3], ["tangents", 4]].forEach(([name, size], place) => {
      if (!tables[name]) return;
      const b = gl.createBuffer();
      own.push(b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, tables[name], gl.DYNAMIC_DRAW);
      read(place, b, size, gl.FLOAT);
    });
    read(3, uvAt, 2, gl.FLOAT);
    read(4, boneAt, 4, gl.UNSIGNED_BYTE);
    read(5, weightAt, 4, gl.FLOAT);
    read(6, shadeAt, 4, gl.FLOAT);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, corners);
    gl.bindVertexArray(null);
    return array;
  }
  remove(person) {
    person.own.forEach((b) => this.gl.deleteBuffer(b));
    this.gl.deleteVertexArray(person.array);
    if (person.cloth) this.gl.deleteVertexArray(person.cloth);
    this.#irises.get(person.key).used--;
  }

  /** Applies expressions. faces is { name: 0 to 1 }; "name.left" and "name.right" move only the points on that side of the model. Moves points, and changes normals only by how the moved triangles turned */
  setFaces(person, faces) {
    const key = JSON.stringify(faces);
    if (person.face === key) return;
    person.face = key;
    const gl = this.gl, { shape } = person, on = Object.entries(faces).filter(([, v]) => v), points = person.points.slice(), normals = person.normals.slice();
    if (on.length) {
      for (const [face, amount] of on) {
        const [name, side] = face.split("."), e = shape.expression_name.indexOf(name);
        for (let i = person.expression_start[e]; i < person.expression_start[e + 1]; i++) {
          const k = 3 * person.expression_point[i];
          if (!side || person.points[k] > 0 === (side === "left")) for (let a = 0; a < 3; a++) points[k + a] += amount * person.expression_move[3 * i + a];
        }
      }
      const { list, same, corners } = person.moving ??= moving(shape, person), before = directions(person.points, corners, same, list.length), after = directions(points, corners, same, list.length);
      list.forEach((k, i) => {
        const n = [0, 1, 2].map((a) => normals[3 * k + a] + after[3 * same[i] + a] - before[3 * same[i] + a]), l = Math.hypot(...n);
        if (l > 1e-6) n.forEach((v, a) => { normals[3 * k + a] = v / l; });
      });
    }
    [points, normals].forEach((data, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, person.own[i]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); });
    person.now = points;
  }

  /**
   * Draws to canvas. shots is [{ person, bones, cam, ghost }]; left and width are the place in the canvas (0 to 1). ghost is a person { person, bones } drawn only as a shadow behind
   * look is "skin", "gray" or "net" (mesh). clothes: whether the models wear them, if setClothes was called. light is the direction the light comes from (changed by checks)
   */
  draw(canvas, shots, { look = "skin", inner = true, clothes = true, back = [0.925, 0.933, 0.949], light = LIGHT } = {}) {
    const gl = this.gl, W = canvas.width, H = canvas.height, U = this.#uniforms, vec = (name, v) => gl["uniform" + v.length + "fv"](U[name], v);
    if (this.canvas.width < W || this.canvas.height < H) { this.canvas.width = Math.max(W, this.canvas.width); this.canvas.height = Math.max(H, this.canvas.height); }
    gl.enable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, W, H);
    gl.scissor(0, 0, W, H);
    gl.clearColor(...back, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    vec("light", light);
    for (const [name, v] of Object.entries(this.#skin)) if (name === "range") gl.uniform1f(U.range, v); else vec(name, v);
    gl.uniform1i(U.inner, +(inner || clothes && !!this.#clothes)); // under the clothes there is always underwear
    for (const { person, bones, cam, ghost, left = 0, width = 1 } of shots) {
      const w = Math.round(width * W), f = 2 / cam.high, near = Math.max(0.02, cam.far - 1.3), end = cam.far + 1.3;
      gl.viewport(Math.round(left * W), 0, w, H);
      gl.scissor(Math.round(left * W), 0, w, H);
      gl.uniformMatrix3fv(U.turn, true, cam.turn);
      vec("at", cam.at);
      gl.uniform4f(U.lens, f * H / w, f, cam.far, cam.side);
      gl.uniform2f(U.depth, (end + near) / (end - near), -2 * end * near / (end - near));
      if (ghost) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 0, 255);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.disable(gl.DEPTH_TEST);
        this.#flat([0.69 * back[0], 0.69 * back[1], 0.69 * back[2], 1]);
        this.#place(ghost);
        gl.drawElements(gl.TRIANGLES, ghost.person.shape.triangles.length, gl.UNSIGNED_INT, 0);
        if (clothes) this.#wear(ghost.person);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.STENCIL_TEST);
      }
      this.#place({ person, bones });
      const drawn = clothes && person.shape.dressed || person.shape;
      this.#solid(person, look === "skin" ? 0 : 1, drawn);
      if (look === "net") this.#net(person, drawn);
      if (clothes) this.#wear(person, look);
    }
    gl.bindVertexArray(null);
    canvas.getContext("2d").drawImage(this.canvas, 0, this.canvas.height - H, W, H, 0, 0, W, H);
  }
  #flat(colour) { this.gl.uniform1i(this.#uniforms.look, 3); this.gl.uniform4fv(this.#uniforms.flat_, colour); }
  #place({ person, bones }) {
    const rows = new Float32Array(12 * BONES);
    person.shape.used.map((i) => bones[i]).forEach(([r, t], i) => [0, 1, 2].forEach((k) => rows.set([r[3 * k], r[3 * k + 1], r[3 * k + 2], t[k]], 12 * i + 4 * k)));
    this.gl.uniform4fv(this.#uniforms.bones, rows);
    this.gl.bindVertexArray(person.array);
  }
  /** Draws the clothes, where #place was called for the person. Without look, in the color of #flat */
  #wear({ cloth, shape }, look) {
    const gl = this.gl, wear = this.#clothes;
    if (!cloth) return;
    gl.bindVertexArray(cloth);
    if (look) {
      gl.uniform1i(this.#uniforms.look, look === "skin" ? 0 : 1);
      gl.uniform1i(this.#uniforms.picture, 3);
      gl.bindTexture(gl.TEXTURE_2D, wear.texture);
    }
    gl.drawElements(gl.TRIANGLES, wear.triangles.length, gl.UNSIGNED_INT, 0);
    if (look === "net") this.#lines(wear.net ??= this.#buffer(gl.ELEMENT_ARRAY_BUFFER, edges(wear.triangles)), wear.corners, [[0, wear.triangles.length / 3]], cloth);
  }
  #solid({ shape, key, hidden = [] }, look, { part_start: start, corners }) {
    const gl = this.gl, colours = [...COLOURS.map((name) => this.#textures[name]), this.#irises.get(key).texture], bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    gl.uniform1i(this.#uniforms.look, look);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, corners);
    bind(2, this.#textures.light);
    bind(3, this.#textures.matcap);
    shape.part_picture.forEach((picture, i) => {
      if (hidden.includes(shape.part_name[i])) return;
      gl.uniform1i(this.#uniforms.picture, picture);
      bind(0, colours[picture]);
      bind(1, shape.bumps[picture]);
      // skin draws front faces only; single sheets such as eyelashes and eyebrows draw both sides
      if (picture === 2) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
      const [from, to] = start.subarray(i, i + 2);
      gl.drawElements(gl.TRIANGLES, 3 * (to - from), gl.UNSIGNED_INT, 12 * from);
    });
    gl.disable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shape.corners);
  }
  #net({ shape, hidden = [], array }, drawn) {
    this.#lines(drawn.net ??= this.#buffer(this.gl.ELEMENT_ARRAY_BUFFER, edges(drawn.triangles)), shape.corners, shape.part_name.flatMap((name, i) => (hidden.includes(name) ? [] : [drawn.part_start.subarray(i, i + 2)])), array);
  }
  /** Draws the edges of the triangles [from, to] on top of the surface of array */
  #lines(net, corners, ranges, array) {
    const gl = this.gl;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, net);
    this.#flat([0.12, 0.31, 0.82, 1]);
    // draw lines slightly in front of the surface
    gl.depthRange(0, 0.9995);
    gl.depthFunc(gl.LEQUAL);
    for (const [from, to] of ranges) gl.drawElements(gl.LINES, 6 * (to - from), gl.UNSIGNED_INT, 24 * from);
    gl.depthRange(0, 1);
    gl.depthFunc(gl.LESS);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, corners);
  }
}

/** Pairs of points along the edges of triangles t */
function edges(t) {
  const lines = new Uint32Array(2 * t.length);
  for (let i = 0; i < t.length; i++) { lines[2 * i] = t[i]; lines[2 * i + 1] = t[i % 3 === 2 ? i - 2 : i + 1]; }
  return lines;
}
/** The triangles without those under the clothes (shape.covered), and where each part starts among them */
function dressed({ triangles, covered, part_start: parts }, buffer) {
  const left = triangles.filter((_, i) => !covered[Math.floor(i / 3)]), start = new Uint32Array(parts.length);
  for (let i = 1; i < parts.length; i++) { start[i] = start[i - 1]; for (let t = parts[i - 1]; t < parts[i]; t++) start[i] += +!covered[t]; }
  return { triangles: left, part_start: start, corners: buffer(left) };
}

/** Triangles containing points that expressions move, and those points. Points split at one place, as at image seams, share a number in same */
function moving(shape, person) {
  const moved = new Uint8Array(person.points.length / 3), corners = [], number = new Map(), first = new Map(), list = [], same = [];
  for (const k of person.expression_point) moved[k] = 1;
  const t = shape.triangles, key = (k) => [person.points, person.normals].map((a) => [0, 1, 2].map((i) => Math.round(1e6 * a[3 * k + i]) / (a === person.normals ? 1e4 : 1) | 0)).join();
  for (let i = 0; i < t.length; i += 3) {
    if (!moved[t[i]] && !moved[t[i + 1]] && !moved[t[i + 2]]) continue;
    for (let j = i; j < i + 3; j++) {
      if (!number.has(t[j])) {
        const where = key(t[j]);
        if (!first.has(where)) first.set(where, list.length);
        number.set(t[j], list.length);
        same.push(first.get(where));
        list.push(t[j]);
      }
      corners.push(t[j], number.get(t[j]));
    }
  }
  return { list, same, corners };
}
/** Point directions (area-weighted average of the surrounding triangle directions) */
function directions(points, corners, same, count) {
  const sum = new Float64Array(3 * count), p = (i, a) => points[3 * corners[i] + a];
  for (let i = 0; i < corners.length; i += 6) {
    const u = [0, 1, 2].map((a) => p(i + 2, a) - p(i, a)), v = [0, 1, 2].map((a) => p(i + 4, a) - p(i, a));
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let j = 1; j < 6; j += 2) for (let a = 0; a < 3; a++) sum[3 * same[corners[i + j]] + a] += n[a];
  }
  for (let i = 0; i < sum.length; i += 3) { const l = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1; for (let a = 0; a < 3; a++) sum[i + a] /= l; }
  return sum;
}

/** Height of the lowest point (m). Used to lower the posed model so the feet touch the ground */
export function lowest(person, bones) {
  let y = Infinity;
  const step = person.points.length > 3e5 ? 7 : 1;
  for (let k = 0; k < person.points.length / 3; k += step) y = Math.min(y, placed(k, person.points, person.shape.bone_index, person.shape.bone_weight, bones)[1]);
  return y;
}
