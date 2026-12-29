#!/usr/bin/env python3
"""V2 repair round of rig_white.py (v1 kept untouched).

Fixes vs v1, measured from the mesh:
1. Armpit webbing: chest removed from arm-zone candidates, upperArm removed
   from torso-zone candidates, smaller gaussian radii, less Laplacian
   smoothing, plus a rigid-ish partition at the armpit crease
   (x_cut(y), 0.020-wide smoothstep) capping arm-group weight on the torso
   side and chest-group weight on the arm side; shoulder capped at 0.38
   so the deltoid contour keeps a blend instead of collapsing.
2. Fingers: v1 had index/little reversed (palms forward => thumb/index on
   the lateral +v side; thumb bone sat on the little-finger side). Fan
   re-centred to the measured finger band (centre v=-0.006), joints moved
   to finger thickness centre (w offset), thumb rebuilt on +v/front,
   finger radius 0.011->0.0085, finger-zone weight sharpening (power 1.6),
   hand/lowerArm suppressed beyond the knuckle, finger sector mask.
3. Hand scale 1.08 about the wrist with a smooth ramp (mesh + finger/thumb
   joints together; uniform scale keeps normals valid).
Output: white-model-rigged-v2.glb, out/white-model-joints-v2.json.

Auto-rig Tripo white-model GLB (no skeleton) with Ajian/VRM humanoid 51 joints.

Joint positions fitted from mesh slice statistics (A-pose, height normalized to 1,
front +Z, model-left = +X). Weights: per-zone candidate bones, gaussian falloff
on distance to bone segment, Laplacian smoothing over mesh graph, top-4 kept.
Output: white-model-rigged.glb (height scaled to 1.65 m, matte grey material).
"""
import struct, json
import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import laplacian

S = 1.65  # metres

# ---------- load GLB ----------
data = open('white-model.glb', 'rb').read()
clen = struct.unpack('<I', data[12:16])[0]
g = json.loads(data[20:20 + clen])
off = 20 + clen
blen = struct.unpack('<I', data[off:off + 4])[0]
binbuf = data[off + 8:off + 8 + blen]

def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    dt = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    return np.frombuffer(binbuf, dtype=dt, count=a['count'] * n,
                         offset=bv.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n)

prim = g['meshes'][0]['primitives'][0]
pos = acc(prim['attributes']['POSITION']).astype(np.float64)
nrm = acc(prim['attributes']['NORMAL']).astype(np.float64)
uv = acc(prim['attributes']['TEXCOORD_0']).astype(np.float64)
idx = acc(prim['indices']).ravel().astype(np.int64)
print('verts', len(pos), 'tris', len(idx) // 3, 'bbox', pos.min(0), pos.max(0))

# ---------- skeleton (normalized units) ----------
J = {}   # name -> (parent, position)
def j(name, parent, p): J[name] = (parent, np.array(p, float))

j('hips', None, [0, .525, 0])
j('spine', 'hips', [0, .600, -.005])
j('chest', 'spine', [0, .695, -.005])
j('neck', 'chest', [0, .825, 0])
j('head', 'neck', [0, .875, .005])

for side, sx in (('left', 1), ('right', -1)):
    j(f'{side}Shoulder', 'chest', [sx * .035, .790, -.010])
    j(f'{side}UpperArm', f'{side}Shoulder', [sx * .090, .775, -.012])
    j(f'{side}LowerArm', f'{side}UpperArm', [sx * .152, .628, -.002])
    wrist = np.array([sx * .202, .522, .022])
    j(f'{side}Hand', f'{side}LowerArm', wrist)
    # hand axis (wrist -> middle fingertip) and spread axis, mirrored per side
    u = np.array([sx * .361, -.898, .252]); u /= np.linalg.norm(u)
    v = np.array([sx * .928, .373, 0.]); v -= u * (v @ u); v /= np.linalg.norm(v)
    w = np.cross(u, v)
    HS = 1.08  # hand scale about wrist (mesh verts ramped the same way below)
    woff = -sx * w * .004  # finger thickness centre (joints sat ~4mm front in v1)
    knuckle = wrist + u * (.045 * HS) + woff
    # palms forward: index/thumb on lateral +v side (v1 had this reversed);
    # centres/lengths from measured fingertip reach per v-bin, band centre -0.006
    fingers = {  # name: (spread offset, length)
        'Index': (.011, .045), 'Middle': (-.001, .050),
        'Ring': (-.013, .047), 'Little': (-.024, .040)}
    for fname, (so, flen) in fingers.items():
        base = knuckle + v * (so * HS)
        fan = v * so * .30
        j(f'{side}{fname}Proximal', f'{side}Hand', base)
        j(f'{side}{fname}Intermediate', f'{side}{fname}Proximal', base + u * flen * HS * .42 + fan * .4)
        j(f'{side}{fname}Distal', f'{side}{fname}Intermediate', base + u * flen * HS * .74 + fan * .75)
    # thumb: lateral (+v) and forward (+Z = sx*w), tip measured u~.045 v~.028
    front = sx * w
    def hp(a, b, c):  # hand-local (u,v,front) -> world, scaled about wrist
        return wrist + (u * a + v * b + front * c) * HS
    j(f'{side}ThumbMetacarpal', f'{side}Hand', hp(.008, .014, .004))
    j(f'{side}ThumbProximal', f'{side}ThumbMetacarpal', hp(.026, .023, .009))
    j(f'{side}ThumbDistal', f'{side}ThumbProximal', hp(.040, .027, .011))
    j(f'{side}UpperLeg', 'hips', [sx * .052, .515, -.005])
    j(f'{side}LowerLeg', f'{side}UpperLeg', [sx * .052, .285, -.015])
    j(f'{side}Foot', f'{side}LowerLeg', [sx * .052, .062, -.025])
    j(f'{side}Toes', f'{side}Foot', [sx * .054, .028, .038])

# hand mesh scale: ramp 1.0->1.08 along hand axis u in [-0.01, 0.03], about wrist
for side, sx in (('left', 1), ('right', -1)):
    wrist = J[f'{side}Hand'][1]
    u = np.array([sx * .361, -.898, .252]); u /= np.linalg.norm(u)
    rel = pos - wrist
    a = rel @ u
    m = (pos[:, 0] * sx > .14) & (np.linalg.norm(rel, axis=1) < .115) & (pos[:, 1] < .60)
    t = np.clip((a[m] + .01) / .04, 0, 1); t = t * t * (3 - 2 * t)
    pos[m] = wrist + rel[m] * (1 + .08 * t)[:, None]
    print(side, 'hand verts scaled', int(m.sum()))

names = list(J.keys())
assert len(names) == 51, len(names)
children = {n: [c for c in names if J[c][0] == n] for n in names}
# segment end: first child pos, or extrapolated tip for leaves
TIP = {'head': [0, .99, .005]}
seg_end = {}
for n in names:
    if children[n]:
        seg_end[n] = J[children[n][0]][1]
    elif n in TIP:
        seg_end[n] = np.array(TIP[n], float)
    else:  # finger/toe leaf: extend from parent direction
        p = J[n][1]; pp = J[J[n][0]][1]
        seg_end[n] = p + (p - pp) * .8

RADIUS = {}
for n in names:
    if 'Proximal' in n or 'Intermediate' in n or 'Distal' in n or 'Metacarpal' in n: RADIUS[n] = .0085
    elif 'Hand' in n: RADIUS[n] = .019
    elif 'Arm' in n: RADIUS[n] = .034
    elif 'Shoulder' in n: RADIUS[n] = .032
    elif 'Leg' in n: RADIUS[n] = .055
    elif 'Foot' in n or 'Toes' in n: RADIUS[n] = .035
    elif n == 'head': RADIUS[n] = .065
    elif n == 'neck': RADIUS[n] = .045
    else: RADIUS[n] = .075

def seg_dist(p, a, b):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + np.outer(t, ab)), axis=1)

D = np.stack([seg_dist(pos, J[n][1], seg_end[n]) for n in names], axis=1)
W = np.exp(-(D / np.array([RADIUS[n] for n in names])) ** 2)

# ---------- anatomical zone masks ----------
ni = {n: i for i, n in enumerate(names)}
mask = np.zeros_like(W)
x, y = pos[:, 0], pos[:, 1]
for i in range(len(pos)):
    xi, yi = x[i], y[i]
    side = 'left' if xi >= 0 else 'right'
    other = 'right' if side == 'left' else 'left'
    cand = []
    d_wrist = np.linalg.norm(pos[i] - J[f'{side}Hand'][1])
    if yi > .835:
        cand = ['head', 'neck']
    elif (d_wrist < .085 and abs(xi) > .155) or (abs(xi) > .180 and yi < .60):
        cand = [f'{side}Hand', f'{side}LowerArm', f'{side}UpperArm'] + \
               [n for n in names if n.startswith(side) and any(k in n for k in
                ('Index', 'Middle', 'Ring', 'Little', 'Thumb'))]
    elif abs(xi) > .085 and yi > .55 and min(D[i, ni[f'{side}UpperArm']],
                                             D[i, ni[f'{side}LowerArm']]) < .045:
        cand = [f'{side}Shoulder', f'{side}UpperArm', f'{side}LowerArm',
                f'{side}Hand']
    elif yi < .545:
        cand = ['hips', 'spine', f'{side}UpperLeg', f'{side}LowerLeg',
                f'{side}Foot', f'{side}Toes']
        if abs(xi) < .030:
            cand += [f'{other}UpperLeg']
    else:
        cand = ['hips', 'spine', 'chest', 'neck',
                'leftShoulder', 'rightShoulder']
    mask[i, [ni[c] for c in cand]] = 1
W = W * mask
W /= W.sum(1, keepdims=True)

# Laplacian smoothing over mesh graph
tri = idx.reshape(-1, 3)
r = np.concatenate([tri[:, 0], tri[:, 1], tri[:, 2], tri[:, 1], tri[:, 2], tri[:, 0]])
c = np.concatenate([tri[:, 1], tri[:, 2], tri[:, 0], tri[:, 0], tri[:, 1], tri[:, 2]])
A = sparse.csr_matrix((np.ones(len(r)), (r, c)), shape=(len(pos), len(pos)))
L = laplacian(A, normed=True)
for _ in range(4):
    W = W - 0.30 * (L @ W)
    W = np.clip(W, 0, None) * mask
    W /= W.sum(1, keepdims=True)

# --- armpit rigid-ish partition + hand sharpening (v2) ---
def cap_group(W, rows, cols, cap):
    tot = W[np.ix_(rows, cols)].sum(1)
    over = tot > cap
    if over.any():
        scale = np.ones(len(rows)); scale[over] = cap[over] / tot[over]
        W[np.ix_(rows, cols)] *= scale[:, None]
    return W

for side, sx in (('left', 1), ('right', -1)):
    ax = pos[:, 0] * sx
    # armpit band only (exclude forearm outer / hand): ax<.13, or shoulder height
    rows = np.where((pos[:, 1] >= .60) & (pos[:, 1] <= .87) & (ax > .02)
                    & ((ax < .13) | (pos[:, 1] > .72)) & (ax < .17))[0]
    x_cut = .084 - .22 * np.maximum(0, pos[rows, 1] - .72)
    f = np.clip((ax[rows] - x_cut) / .020 + .5, 0, 1); f = f * f * (3 - 2 * f)
    # constructive group totals (caps alone rebound: torso-branch verts have no
    # arm candidate to absorb weight, renormalising made shoulder 0.94)
    arm_cols = [ni[f'{side}UpperArm'], ni[f'{side}LowerArm']]
    chest_cols = [ni['chest'], ni['spine'], ni['hips']]
    sh_col = ni[f'{side}Shoulder']
    other_cols = [c for c in range(len(names))
                  if c not in arm_cols + chest_cols + [sh_col]]
    sub = W[rows].copy()
    t_arm = .95 * f
    t_chest = .95 * (1 - f)
    t_sh = np.minimum(sub[:, sh_col], .25)
    # shoulder-top contour: give deltoid/trap verts a real shoulder blend
    top = np.clip((pos[rows, 1] - .76) / .08, 0, 1)
    t_sh = np.maximum(t_sh, .40 * top)
    t_other = np.minimum(sub[:, other_cols].sum(1), .20)
    tot = t_arm + t_chest + t_sh + t_other
    for cols, target, default in ((arm_cols, t_arm / tot, [.8, .2]),
                                  (chest_cols, t_chest / tot, [.75, .15, .10]),
                                  (other_cols, t_other / tot, None)):
        orig = sub[:, cols]; osum = orig.sum(1)
        share = np.where(osum[:, None] > 1e-9, orig / np.maximum(osum[:, None], 1e-9), 0)
        if default is not None:
            share[osum <= 1e-9] = default
        if cols is arm_cols:  # band is upper arm: damp lowerArm share, more
            # near armpit (y>.72), less near elbow (y<.62) to avoid a cliff
            # at the band boundary where natural share is ~0.5
            damp = .25 + .55 * np.clip((.72 - pos[rows, 1]) / .10, 0, 1)
            la = share[:, 1].copy(); share[:, 1] = la * damp
            share[:, 0] += la - share[:, 1]
        if cols is chest_cols:  # chest dominates over spine/hips in this band
            share = .65 * np.eye(len(cols))[0] + .35 * share
        sub[:, cols] = share * target[:, None]
    sub[:, sh_col] = t_sh / tot
    sub = sub / sub.sum(1, keepdims=True)
    # taper partition strength at band boundaries (shoulder top fold/cliff)
    alpha = np.minimum(1 - .65 * np.clip((pos[rows, 1] - .74) / .11, 0, 1),
                       np.clip((.165 - ax[rows]) / .035, 0, 1))
    alpha = np.minimum(alpha, np.clip((pos[rows, 1] - .585) / .03, 0, 1))
    W[rows] = alpha[:, None] * sub + (1 - alpha[:, None]) * W[rows]
    W[rows] /= W[rows].sum(1, keepdims=True)
    print(side, 'armpit partition rows', len(rows),
          'arm-group w on torso side (f<0.1) mean',
          round(float(W[rows[f < .1]][:, ni[f'{side}UpperArm']].mean()), 4) if (f < .1).any() else None,
          'chest w on arm side (f>0.9) mean',
          round(float(W[rows[f > .9]][:, ni['chest']].mean()), 4) if (f > .9).any() else None)

FINGER_C = {'Index': .011, 'Middle': -.001, 'Ring': -.013, 'Little': -.024}
for side, sx in (('left', 1), ('right', -1)):
    wrist = J[f'{side}Hand'][1]
    u = np.array([sx * .361, -.898, .252]); u /= np.linalg.norm(u)
    v = np.array([sx * .928, .373, 0.]); v -= u * (v @ u); v /= np.linalg.norm(v)
    rel = pos - wrist; a = rel @ u; b = rel @ v
    rows = np.where((np.linalg.norm(rel, axis=1) < .115) & (pos[:, 0] * sx > .14)
                    & (pos[:, 1] < .60))[0]
    palm = rows[a[rows] > .020]  # sharpen fingers only, keep palm volume blend
    W[palm] = W[palm] ** 1.6
    beyond = rows[a[rows] > .042]
    W[beyond, ni[f'{side}Hand']] *= .55
    W[beyond, ni[f'{side}LowerArm']] *= .30
    # sector mask beyond knuckle: zero a finger only if another is nearer by
    # >0.012 (edge verts of the outer fingers must keep their own finger)
    centres = np.array([FINGER_C[k] * 1.08 for k in FINGER_C])
    beyond_rows = rows[a[rows] > .045]
    dist_c = np.abs(b[beyond_rows][:, None] - centres[None, :])
    for fi, fname in enumerate(FINGER_C):
        far = beyond_rows[dist_c[:, fi] > dist_c.min(1) + .012]
        for seg in ('Proximal', 'Intermediate', 'Distal'):
            W[far, ni[f'{side}{fname}{seg}']] = 0
    # cap forearm/upperArm in hand with a ramp along hand axis (hard cap made
    # a wrist cliff: Hand 0.92 next to LowerArm 0.76, 18x edge stretch)
    hand_col = ni[f'{side}Hand']
    ramp = np.clip(-a[rows] / .05, 0, 1)
    for col, cap0 in ((ni[f'{side}LowerArm'], .08), (ni[f'{side}UpperArm'], .02)):
        cap = cap0 + (1.0 - cap0) * ramp
        excess = np.maximum(0, W[rows, col] - cap)
        W[rows, col] -= excess; W[rows, hand_col] += excess
    W[rows] /= W[rows].sum(1, keepdims=True)
    fz = rows[a[rows] > .055]
    print(side, 'hand rows', len(rows), 'finger-zone top1 mean',
          round(float(np.sort(W[fz], axis=1)[:, -1].mean()), 3), 'n', len(fz))

# top-4
top = np.argsort(-W, axis=1)[:, :4]
wt = np.take_along_axis(W, top, axis=1)
wt /= wt.sum(1, keepdims=True)
print('weight stats: max mean', wt[:, 0].mean().round(3),
      'verts >0.9 single-bone', (wt[:, 0] > .9).mean().round(3))

# ---------- write rigged GLB ----------
pos_m = (pos * S).astype(np.float32)
chunks = []  # (bytes, accessor dict, bufferView target)
def add(arr, comp, typ, target=None):
    b = arr.tobytes()
    chunks.append((b, {'componentType': comp, 'count': len(arr), 'type': typ}, target))
    return len(chunks) - 1

acc_pos = add(pos_m, 5126, 'VEC3', 34962)
chunks[acc_pos][1]['min'] = pos_m.min(0).tolist()
chunks[acc_pos][1]['max'] = pos_m.max(0).tolist()
acc_nrm = add(nrm.astype(np.float32), 5126, 'VEC3', 34962)
acc_uv = add(uv.astype(np.float32), 5126, 'VEC2', 34962)
acc_jnt = add(top.astype(np.uint8), 5121, 'VEC4', 34962)
acc_wt = add(wt.astype(np.float32), 5126, 'VEC4', 34962)
acc_idx = add(idx.astype(np.uint32), 5125, 'SCALAR', 34963)
ibm = np.zeros((51, 4, 4), np.float32)
for i, n in enumerate(names):
    m = np.eye(4)
    m[:3, 3] = -J[n][1] * S
    ibm[i] = m.T  # glTF MAT4 is column-major
acc_ibm = add(ibm.reshape(51, 16), 5126, 'MAT4')

bin_out = b''; views = []; accessors = []
for b, a, target in chunks:
    pad = (4 - len(bin_out) % 4) % 4
    bin_out += b'\0' * pad
    v = {'buffer': 0, 'byteOffset': len(bin_out), 'byteLength': len(b)}
    if target: v['target'] = target
    views.append(v)
    a = dict(a); a['bufferView'] = len(views) - 1
    accessors.append(a)
    bin_out += b

nodes = []
node_of = {}
for n in names:  # parents precede children in insertion order
    parent, p = J[n]
    local = p - (J[parent][1] if parent else 0)
    node_of[n] = len(nodes)
    nodes.append({'name': n, 'translation': (local * S).tolist(), 'children': []})
for n in names:
    if J[n][0]:
        nodes[node_of[J[n][0]]]['children'].append(node_of[n])
for nd in nodes:
    if not nd['children']:
        del nd['children']
mesh_node = len(nodes)
nodes.append({'name': 'white-model', 'mesh': 0, 'skin': 0})

gltf = {
    'asset': {'version': '2.0', 'generator': 'rig_white_v2.py (Tripo white model + local auto-rig, armpit/finger repair)'},
    'scene': 0,
    'scenes': [{'nodes': [node_of['hips'], mesh_node]}],
    'nodes': nodes,
    'meshes': [{'name': 'white-model', 'primitives': [{
        'attributes': {'POSITION': acc_pos, 'NORMAL': acc_nrm, 'TEXCOORD_0': acc_uv,
                       'JOINTS_0': acc_jnt, 'WEIGHTS_0': acc_wt},
        'indices': acc_idx, 'material': 0}]}],
    'materials': [{'name': 'matte-grey', 'doubleSided': True,
                   'pbrMetallicRoughness': {'baseColorFactor': [.85, .855, .87, 1],
                                            'roughnessFactor': .9, 'metallicFactor': 0}}],
    'skins': [{'name': 'humanoid51', 'joints': [node_of[n] for n in names],
               'skeleton': node_of['hips'], 'inverseBindMatrices': acc_ibm}],
    'accessors': accessors, 'bufferViews': views,
    'buffers': [{'byteLength': len(bin_out)}],
}
js = json.dumps(gltf).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
bin_out += b'\0' * ((4 - len(bin_out) % 4) % 4)
out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_out))
out += struct.pack('<II', len(js), 0x4E4F534A) + js
out += struct.pack('<II', len(bin_out), 0x004E4942) + bin_out
open('white-model-rigged-v2.glb', 'wb').write(out)
print('wrote white-model-rigged-v2.glb', len(out), 'bytes')
json.dump({n: J[n][1].tolist() for n in names}, open('out/white-model-joints-v2.json', 'w'), indent=1)
