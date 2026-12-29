"""骨架 IO、FK、表面(SDF)、手部接触片。单位 cm，BVH 坐标(+X=角色右, +Y 上, +Z 前)。"""
import numpy as np
from scipy.spatial.transform import Rotation as Rot

FINGERS = ('Thumb', 'Index', 'Middle', 'Ring', 'Little')
TIP = dict(Thumb=2.86, Index=2.27, Middle=2.48, Ring=2.33, Little=1.89)

def segs(f):
    return ('Metacarpal', 'Proximal', 'Distal') if f == 'Thumb' else ('Proximal', 'Intermediate', 'Distal')

def load_bvh(path):
    head, motion = open(path).read().split('MOTION')
    names, parent, off, stack, end = [], {}, {}, [], False
    for ln in head.splitlines():
        t = ln.split()
        if not t: continue
        if t[0] in ('ROOT', 'JOINT'):
            n = t[1]; names.append(n); parent[n] = stack[-1] if stack else None; stack.append(n)
        elif t[0] == 'End': end = True
        elif t[0] == 'OFFSET' and not end: off[stack[-1]] = np.array(t[1:4], float)
        elif t[0] == '}':
            if end: end = False
            else: stack.pop()
    M = np.array([l.split() for l in motion.strip().splitlines()[2:]], float)
    loc = {n: Rot.from_euler('ZXY', M[:, 3+3*i:6+3*i], degrees=True) for i, n in enumerate(names)}
    return dict(names=names, parent=parent, off=off, local=loc, root_pos=M[:, :3], M=M,
                header=head, T=len(M))

def save_bvh(path, sk):
    M = sk['M'].copy()
    for i, n in enumerate(sk['names']):
        M[:, 3+3*i:6+3*i] = sk['local'][n].as_euler('ZXY', degrees=True)
    with open(path, 'w') as f:
        f.write(sk['header'] + 'MOTION\nFrames: %d\nFrame Time: 0.0333333\n' % len(M))
        np.savetxt(f, M, fmt='%.4f')

def fk(sk):
    P, R = {}, {}
    for n in sk['names']:                      # 父节点总在前
        p = sk['parent'][n]
        if p is None:
            P[n], R[n] = sk['root_pos'], sk['local'][n]
        else:
            P[n] = P[p] + R[p].apply(sk['off'][n]); R[n] = R[p] * sk['local'][n]
    return P, R

class Ellipsoid:
    """头/躯干代理面。换成网格 SDF 时只需实现同名两个方法。"""
    def __init__(self, bone, center, radii):
        self.bone, self.c, self.r = bone, np.array(center, float), np.array(radii, float)
    def sdf(self, p):                          # p: (...,3) 骨骼局部
        q = p - self.c
        k0 = np.linalg.norm(q / self.r, axis=-1); k1 = np.linalg.norm(q / self.r**2, axis=-1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    def anchor(self, azim, elev, origin=None):
        """从中心按方位角/仰角打射线取表面点和法向。azim: +右(+X)，0=正前。"""
        a, e = np.radians([azim, elev])
        d = np.array([np.sin(a)*np.cos(e), np.sin(e), np.cos(a)*np.cos(e)])
        p = d / np.linalg.norm(d / self.r)
        n = p / self.r**2
        return p + self.c, n / np.linalg.norm(n)

def default_surfaces():
    return [Ellipsoid('head', (0, 7.1, 1.1), (9.2, 12.6, 10.7)),
            Ellipsoid('neck', (0, 4.5, .5), (4.8, 6.0, 4.8)),
            Ellipsoid('chest', (0, -1.3, 4.2), (11.2, 10.0, 11.3)),
            Ellipsoid('chest', (0, -3.4, 4.2), (11.8, 16.0, 8.9)),
            Ellipsoid('spine', (0, 3.3, 3.4), (13.1, 8.0, 9.4))]

def unit(v): return v / np.linalg.norm(v, axis=-1, keepdims=True)

def palm_frame(sk, side):
    """静止姿态下的手指方向与掌心法向(朝身体中线)。"""
    o = sk['off']
    mid = unit(o[f'{side}MiddleProximal'])
    n = unit(np.cross(o[f'{side}IndexProximal'] - o[f'{side}LittleProximal'], mid))
    if (side == 'left') != (n[0] > 0): n = -n
    return mid, n

def hand_points(sk, side):
    """手腕局部坐标下的手指关节与指尖 (T,15+5,3)，只取决于手指姿态。"""
    T = sk['T']; out, rad, idx = [], [], {}
    for f in FINGERS:
        P = np.zeros((T, 3)); R = Rot.identity(T)
        chain = []
        for s in segs(f):
            n = f'{side}{f}{s}'
            P = P + R.apply(sk['off'][n]); R = R * sk['local'][n]; chain.append(P)
        d = unit(sk['off'][f'{side}{f}{segs(f)[-1]}'])
        chain.append(P + R.apply(d * TIP[f]))
        for k, p in enumerate(chain):
            idx[f, k] = len(out); out.append(p); rad.append(.9 if f == 'Thumb' else .75)
    return np.stack(out, 1), np.array(rad), idx

def patches(sk, side):
    """接触片 = (手局部点 (T,3), 外法向 (T,3), 半径)。随手型自动变化，无固定 pad_len。"""
    mid, n = palm_frame(sk, side)
    pts, _, ix = hand_points(sk, side)
    T = sk['T']; mp = sk['off'][f'{side}MiddleProximal']
    N = np.tile(n, (T, 1))
    knuck = np.mean([pts[:, ix[f, 1]] for f in FINGERS[1:]], 0)
    return {'heel': (np.tile(mp * .3, (T, 1)), N, 1.3),
            'palm': (np.tile(mp * .75, (T, 1)), N, 1.2),
            'back': (np.tile(mp * .75, (T, 1)), -N, 1.2),
            'knuckle': (knuck, N, .8),
            'pads': (np.mean([pts[:, ix[f, 2]] for f in FINGERS[1:3]], 0), N, .75)}
