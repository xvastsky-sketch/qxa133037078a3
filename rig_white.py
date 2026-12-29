#!/usr/bin/env python3
"""Auto-rig Tripo white-model GLB (no skeleton) with Ajian/VRM humanoid 51 joints.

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
    knuckle = wrist + u * .045
    fingers = {  # name: (spread offset, length)
        'Index': (-.0165, .046), 'Middle': (-.0055, .052),
        'Ring': (.0055, .047), 'Little': (.0165, .036)}
    for fname, (so, flen) in fingers.items():
        base = knuckle + v * so
        fan = v * so * .35
        j(f'{side}{fname}Proximal', f'{side}Hand', base)
        j(f'{side}{fname}Intermediate', f'{side}{fname}Proximal', base + u * flen * .42 + fan * .4)
        j(f'{side}{fname}Distal', f'{side}{fname}Intermediate', base + u * flen * .74 + fan * .75)
    # thumb: medial (-v), slightly forward
    tdir = u * .75 - v * .55 + np.array([0, 0, .35]); tdir /= np.linalg.norm(tdir)
    tbase = wrist + u * .010 - v * .017 + np.array([0, 0, .008])
    j(f'{side}ThumbMetacarpal', f'{side}Hand', tbase)
    j(f'{side}ThumbProximal', f'{side}ThumbMetacarpal', tbase + tdir * .020)
    j(f'{side}ThumbDistal', f'{side}ThumbProximal', tbase + tdir * .036)
    j(f'{side}UpperLeg', 'hips', [sx * .052, .515, -.005])
    j(f'{side}LowerLeg', f'{side}UpperLeg', [sx * .052, .285, -.015])
    j(f'{side}Foot', f'{side}LowerLeg', [sx * .052, .062, -.025])
    j(f'{side}Toes', f'{side}Foot', [sx * .054, .028, .038])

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
    if 'Proximal' in n or 'Intermediate' in n or 'Distal' in n or 'Metacarpal' in n: RADIUS[n] = .011
    elif 'Hand' in n: RADIUS[n] = .026
    elif 'Arm' in n or 'Shoulder' in n: RADIUS[n] = .040
    elif 'Leg' in n: RADIUS[n] = .055
    elif 'Foot' in n or 'Toes' in n: RADIUS[n] = .035
    elif n == 'head': RADIUS[n] = .065
    elif n == 'neck': RADIUS[n] = .045
    else: RADIUS[n] = .085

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
        cand = [f'{side}Hand', f'{side}LowerArm'] + \
               [n for n in names if n.startswith(side) and any(k in n for k in
                ('Index', 'Middle', 'Ring', 'Little', 'Thumb'))]
    elif abs(xi) > .085 and yi > .55 and min(D[i, ni[f'{side}UpperArm']],
                                             D[i, ni[f'{side}LowerArm']]) < .045:
        cand = [f'{side}Shoulder', f'{side}UpperArm', f'{side}LowerArm',
                f'{side}Hand', 'chest']
    elif yi < .545:
        cand = ['hips', 'spine', f'{side}UpperLeg', f'{side}LowerLeg',
                f'{side}Foot', f'{side}Toes']
        if abs(xi) < .030:
            cand += [f'{other}UpperLeg']
    else:
        cand = ['hips', 'spine', 'chest', 'neck',
                'leftShoulder', 'rightShoulder']
        if yi > .72:
            cand += [f'{side}UpperArm']
    mask[i, [ni[c] for c in cand]] = 1
W = W * mask
W /= W.sum(1, keepdims=True)

# Laplacian smoothing over mesh graph
tri = idx.reshape(-1, 3)
r = np.concatenate([tri[:, 0], tri[:, 1], tri[:, 2], tri[:, 1], tri[:, 2], tri[:, 0]])
c = np.concatenate([tri[:, 1], tri[:, 2], tri[:, 0], tri[:, 0], tri[:, 1], tri[:, 2]])
A = sparse.csr_matrix((np.ones(len(r)), (r, c)), shape=(len(pos), len(pos)))
L = laplacian(A, normed=True)
for _ in range(6):
    W = W - 0.35 * (L @ W)
    W = np.clip(W, 0, None) * mask
    W /= W.sum(1, keepdims=True)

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
    'asset': {'version': '2.0', 'generator': 'rig_white.py (Tripo white model + local auto-rig)'},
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
open('white-model-rigged.glb', 'wb').write(out)
print('wrote white-model-rigged.glb', len(out), 'bytes')
json.dump({n: J[n][1].tolist() for n in names}, open('out/white-model-joints.json', 'w'), indent=1)
