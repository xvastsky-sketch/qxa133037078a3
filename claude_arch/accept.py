"""验收：时序、接触间隙、穿透。与求解器独立计算。"""
import numpy as np
from body import *

def report(sk, surfaces, contacts=()):
    P, R = fk(sk); out = {}
    for s in ('left', 'right'):
        W = P[f'{s}Hand']
        step = np.linalg.norm(np.diff(W, axis=0), axis=1)
        rot = max(np.degrees((sk['local'][n][1:] * sk['local'][n][:-1].inv()).magnitude()).max()
                  for n in (f'{s}UpperArm', f'{s}LowerArm', f'{s}Hand'))
        hp, hr, _ = hand_points(sk, s)
        pen = 0.0
        for srf in surfaces:
            pts = np.stack([W + R[f'{s}Hand'].apply(hp[:, k]) for k in range(hp.shape[1])], 1)
            loc = np.einsum('tij,tpi->tpj', R[srf.bone].as_matrix(), pts - P[srf.bone][:, None])
            pen = max(pen, float((hr - srf.sdf(loc)).max()))
        out[s] = dict(wrist_step_max_cm=round(float(step.max()), 1), rot_max_deg_f=round(float(rot)),
                      max_penetration_cm=round(pen, 2))
    for c in contacts:
        s = c['side']; lp, ln, rad = patches(sk, s)[c['patch']]
        hold = c['w'] > .99
        cp = P[f'{s}Hand'] + R[f'{s}Hand'].apply(lp)
        loc = R[c['surface'].bone].inv().apply(cp - P[c['surface'].bone])
        gap = (c['surface'].sdf(loc) - rad - c.get('gap', 0))[hold]
        out[s]['surface_gap_hold_cm'] = [round(float(gap.min()), 2), round(float(gap.max()), 2)]
    return out

GATES = dict(wrist_step_max_cm=6.0, rot_max_deg_f=30, max_penetration_cm=0.3, gap=(-0.3, 0.5))

def worst(sk, surfaces, side):
    """最深穿透发生在哪一帧、哪个点、哪个面。"""
    P, R = fk(sk); hp, hr, ix = hand_points(sk, side); names = list(ix)
    best = (-1e9,)
    for srf in surfaces:
        for k in range(hp.shape[1]):
            p = P[f'{side}Hand'] + R[f'{side}Hand'].apply(hp[:, k])
            d = hr[k] - srf.sdf(R[srf.bone].inv().apply(p - P[srf.bone]))
            t = int(d.argmax())
            if d[t] > best[0]: best = (float(d[t]), t, names[k], srf.bone)
    return best

def verdict(rep):
    bad = []
    for side, r in rep.items():
        for k in ('wrist_step_max_cm', 'rot_max_deg_f', 'max_penetration_cm'):
            if r[k] > GATES[k]: bad.append(f'{side}.{k}={r[k]}>{GATES[k]}')
        g = r.get('surface_gap_hold_cm')
        if g and (g[0] < GATES['gap'][0] or g[1] > GATES['gap'][1]): bad.append(f'{side}.gap={g}')
    return 'PASS' if not bad else 'FAIL ' + '; '.join(bad)
