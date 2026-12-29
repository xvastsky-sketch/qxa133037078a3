"""从目标模型 GLB 读：①骨架偏移(在渲染用的那套臂长上求解) ②各骨的真网格表面。
用法: python model.py anime.glb model.npz"""
import sys, json, struct, numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import map_coordinates
from body import unit

def read_glb(path):
    b = open(path, 'rb').read(); n = struct.unpack_from('<I', b, 12)[0]
    g = json.loads(b[20:20+n]); blob = b[20+n+8:]
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]
        dt = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a['componentType']]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0); item = np.dtype(dt).itemsize
        stride = v.get('byteStride') or k * item
        raw = np.frombuffer(blob, np.uint8, stride*(a['count']-1) + k*item, off)
        rows = np.stack([raw[j*stride:j*stride+k*item] for j in range(a['count'])])
        arr = rows.copy().view(dt).reshape(a['count'], k)
        if a.get('normalized'): arr = arr / np.iinfo(dt).max
        return arr
    return g, acc

def export(glb, out, bones=('head', 'neck', 'chest', 'spine'), min_w=0.5, spacing_cm=0.25):
    g, acc = read_glb(glb); skin = g['skins'][0]; joints = skin['joints']
    names = [g['nodes'][j]['name'] for j in joints]
    ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    bind = {n: np.linalg.inv(m)[:3, 3] for n, m in zip(names, ibm)}       # 米
    mirror = np.array([-100.0, 100.0, 100.0])                            # 与 tripo.html 的镜像一致
    tris = {b: [] for b in bones}
    for node in g['nodes']:
        if 'skin' not in node or 'mesh' not in node: continue
        for pr in g['meshes'][node['mesh']]['primitives']:
            at = pr['attributes']; V = acc(at['POSITION']).astype(float)
            J = acc(at['JOINTS_0']).astype(int); W = acc(at['WEIGHTS_0']).astype(float)
            F = acc(pr['indices']).reshape(-1, 3).astype(int)
            for bn in bones:
                if bn not in names: continue
                w = (W * (J == names.index(bn))).sum(1)
                keep = F[(w[F] > min_w).all(1)]
                if len(keep): tris[bn].append((V[keep] - bind[bn]) * mirror)
    data = {'bone_names': np.array(names),
            'bone_pos': np.array([bind[n] * mirror for n in names])}
    rng = np.random.default_rng(0)
    for bn, lst in tris.items():
        if not lst: continue
        T = np.concatenate(lst)[:, ::-1]                                  # 镜像后翻转绕序
        cr = np.cross(T[:, 1]-T[:, 0], T[:, 2]-T[:, 0]); area = np.linalg.norm(cr, axis=1) / 2
        m = int(min(60000, max(2000, area.sum() / spacing_cm**2)))
        i = rng.choice(len(T), m, p=area/area.sum())
        r1, r2 = np.sqrt(rng.random(m))[:, None], rng.random(m)[:, None]
        pts = (1-r1)*T[i, 0] + r1*(1-r2)*T[i, 1] + r1*r2*T[i, 2]
        data[f'{bn}_p'] = pts; data[f'{bn}_n'] = unit(cr[i])
    np.savez(out, **data)

class MeshSurface:
    """与 Ellipsoid 同接口(sdf/anchor/bone)。要求面法向朝外。"""
    def __init__(self, npz, bone):
        d = np.load(npz); self.bone = bone
        self.p, self.n = d[f'{bone}_p'], d[f'{bone}_n']; self.tree = cKDTree(self.p)
        self.c = (self.p.min(0) + self.p.max(0)) / 2
        # 预计算体素 SDF：求解器要查询上百万次
        self.h, self.lo = 0.5, self.p.min(0) - 6
        ax = [np.arange(a, b + self.h, self.h) for a, b in zip(self.lo, self.p.max(0) + 6)]
        g = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
        self.grid = self._exact(g.reshape(-1, 3)).reshape(g.shape[:3])
    def sdf(self, q):
        x = (q.reshape(-1, 3) - self.lo) / self.h
        xc = np.clip(x, 0, np.array(self.grid.shape) - 1)
        v = map_coordinates(self.grid, xc.T, order=1) + np.linalg.norm(x - xc, axis=1) * self.h
        return v.reshape(q.shape[:-1])
    def _exact(self, q):
        _, i = self.tree.query(q.reshape(-1, 3), k=6)
        v = q.reshape(-1, 1, 3) - self.p[i]; nb = unit(self.n[i].mean(1))
        plane = np.sum(v[:, 0] * nb, -1); dist = np.linalg.norm(v[:, 0], axis=-1)
        return np.where(dist < 1.0, plane, np.copysign(dist, plane)).reshape(q.shape[:-1])
    def anchor(self, azim, elev):
        a, e = np.radians([azim, elev])
        d = np.array([np.sin(a)*np.cos(e), np.sin(e), np.cos(a)*np.cos(e)])
        v = self.p - self.c; t = v @ d
        perp = np.linalg.norm(v - np.outer(t, d), axis=1)
        hit = (t > 0) & (perp < .6)
        if hit.any():
            i = np.flatnonzero(hit)[t[hit].argmax()]
        else:
            score = unit(v) @ d
            cand = np.flatnonzero((t > 0) & (self.n @ d > 0.3))
            i = cand[score[cand].argmax()] if len(cand) else int(score.argmax())
        near = self.tree.query_ball_point(self.p[i], 1.0)
        return self.p[i], unit(self.n[near].mean(0))

def use_model_skeleton(sk, npz):
    """把 BVH 偏移换成模型真实骨长；返回同一个 sk。"""
    d = np.load(npz); pos = dict(zip(d['bone_names'], d['bone_pos']))
    scale = pos['hips'][1] / sk['root_pos'][0, 1]; sk['root_pos'] = sk['root_pos'] * scale
    changed = {}
    for n in sk['names']:
        p = sk['parent'][n]
        if p and n in pos and p in pos:
            new = pos[n] - pos[p]
            changed[n] = float(np.linalg.norm(new) - np.linalg.norm(sk['off'][n])); sk['off'][n] = new
    # 写 BVH 时 OFFSET 必须同步，否则渲染端 align 与求解不一致
    out, cur = [], None
    end = False
    for ln in sk['header'].splitlines():
        t = ln.split()
        if t and t[0] in ('ROOT', 'JOINT'): cur = t[1]
        if t and t[0] == 'End': end = True
        if t and t[0] == 'OFFSET' and not end and cur in changed:
            ln = ln[:ln.index('OFFSET')] + 'OFFSET %.6f %.6f %.6f' % tuple(sk['off'][cur])
        if t and t[0] == '}' and end: end = False
        out.append(ln)
    sk['header'] = '\n'.join(out) + '\n'
    sk['M'] = sk['M'].copy(); sk['M'][:, :3] = sk['root_pos']
    worst = sorted(changed.items(), key=lambda kv: -abs(kv[1]))[:6]
    print('骨长差(cm, 模型-BVH):', {k: round(v, 1) for k, v in worst})
    return sk

if __name__ == '__main__':
    export(sys.argv[1], sys.argv[2])
