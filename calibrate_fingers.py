#!/usr/bin/env python3
"""Finger gain calibration against real hand landmarks in the atom library.

Data: atoms.npz traj_rel (79515,59,2) 2D only, shoulder-width units.
Hand landmarks 21/hand: wrist + 4 pts/finger (MCP,PIP,DIP,tip).
Model: per-finger 3-segment chain with v3/BVH segment lengths (cm).
For each sample hand we take true 2D joint bend angles, apply a gain
(per joint / per finger), forward-kinematics in the hand plane and
compare predicted DIP (and tip) against the landmark DIP (tip),
scaled to cm by matching wrist->middle-MCP length to the model.
Abduction: MCP direction angle relative to middle-finger MCP axis,
gain fit the same way on MCP->PIP direction. Thumb separate.
"""
import json, math, os
import numpy as np

ATOM = os.path.expanduser(
    '~/workspace/proactivity/fingerdance-drive/atom-library/atoms.npz')
CHAINS = {'Thumb': (1, 2, 3, 4), 'Index': (5, 6, 7, 8),
          'Middle': (9, 10, 11, 12), 'Ring': (13, 14, 15, 16),
          'Little': (17, 18, 19, 20)}
# BVH segment lengths cm (proximal, intermediate, distal) from hello-21 offsets
# landmark-median segment lengths (cm, scaled) isolate gain from the
# model's longer anime fingers; model segs are ~1.45x these.
SEG = {'Thumb': (2.74, 2.24, 2.09), 'Index': (2.72, 1.60, 1.58),
       'Middle': (2.76, 1.67, 1.40), 'Ring': (2.53, 1.50, 1.27),
       'Little': (1.95, 1.11, 1.03)}
# wrist->MCP model distance cm (middle), from BVH offsets
WRIST_MCP_CM = 6.84

def bend_angles(pts):
    """pts: wrist + 4 chain pts -> 3 bend angles rad (at MCP,PIP,DIP)."""
    out = []
    for a, b, c in zip(pts[:-2], pts[1:-1], pts[2:]):
        v1, v2 = b - a, c - b
        cosang = np.clip(v1 @ v2 / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-9), -1, 1)
        out.append(math.acos(cosang))
    return np.array(out)

def signed_turns(pts):
    out = []
    for a, b, c in zip(pts[:-2], pts[1:-1], pts[2:]):
        v1, v2 = b - a, c - b
        out.append(math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1 @ v2))
    return np.array(out)

def fk(base, init_dir, bends, segs, sign):
    """2D FK; returns joint positions [MCP,PIP,DIP,tip]."""
    ang = math.atan2(init_dir[1], init_dir[0])
    p = np.array(base, float); pts = [p.copy()]
    for k in range(3):
        ang += sign * bends[k]
        p = p + segs[k] * np.array([math.cos(ang), math.sin(ang)])
        pts.append(p.copy())
    return pts

def main():
    z = np.load(ATOM)
    traj, scores = z['traj_rel'], z['scores']
    rng = np.random.default_rng(7)
    idx = rng.choice(len(traj), 3000, replace=False)
    # collect per finger: bends, sign, base(MCP cm), init_dir, target DIP/tip cm
    data = {f: [] for f in CHAINS}
    abd = {f: [] for f in CHAINS}
    for i in idx:
        for hand_slice, score_slice in ((slice(17, 38), slice(17, 38)),
                                        (slice(38, 59), slice(38, 59))):
            hand = traj[i, hand_slice].astype(float)
            sc = scores[i, score_slice]
            if np.median(sc) < 0.5:
                continue
            wrist = hand[0]
            scale = WRIST_MCP_CM / max(np.linalg.norm(hand[9] - wrist), 1e-6)
            if not (20 < scale < 80):
                continue
            mid_axis = hand[9] - wrist
            mid_axis = mid_axis / np.linalg.norm(mid_axis)
            for fname, chain in CHAINS.items():
                pts = np.vstack([wrist, hand[list(chain)]])
                if np.any(np.linalg.norm(np.diff(pts, axis=0), axis=1) < 1e-4):
                    continue
                bends = bend_angles(pts)
                turns = signed_turns(pts)
                sign = np.sign(np.sum(turns)) or 1.0
                base = (pts[1] - wrist) * scale
                init = pts[1] - wrist
                init = init / np.linalg.norm(init)
                dip = (pts[3] - wrist) * scale
                tip = (pts[4] - wrist) * scale
                data[fname].append((bends, sign, base, init, dip, tip))
                # abduction: MCP axis angle vs middle axis
                axis = pts[1] - wrist
                axis = axis / np.linalg.norm(axis)
                ang = math.atan2(mid_axis[0] * axis[1] - mid_axis[1] * axis[0],
                                 mid_axis @ axis)
                abd[fname].append(ang)
    report = {}
    gains_grid = np.arange(0.4, 1.31, 0.05)
    for fname in CHAINS:
        rows = data[fname]
        segs = SEG[fname]
        # global gain + per-joint gain (coordinate descent), target DIP
        def err(gains, target=4):  # target index in fk pts: 2=DIP? pts=[MCP,PIP,DIP,tip]
            errs = []
            for bends, sign, base, init, dip, tip in rows:
                pts = fk(base, init, bends * np.array(gains), segs, sign)
                tgt = dip if target == 2 else tip
                errs.append(np.linalg.norm(pts[target] - tgt))
            return float(np.mean(errs))
        best_g, best_e = None, 1e9
        for g in gains_grid:
            e = err([g, g, g], 2)
            if e < best_e:
                best_g, best_e = float(g), e
        gains = [best_g] * 3
        for _ in range(3):
            for k in range(3):
                for g in gains_grid:
                    trial = gains.copy(); trial[k] = float(g)
                    e = err(trial, 2)
                    if e < best_e:
                        gains, best_e = trial, e
        report[fname] = dict(
            samples=len(rows),
            global_gain=best_g,
            dip_err_cm_at_global=round(err([best_g] * 3, 2), 3),
            dip_err_cm_at_1=round(err([1, 1, 1], 2), 3),
            dip_err_cm_at_065=round(err([0.65] * 3, 2), 3),
            tip_err_cm_at_global=round(err([best_g] * 3, 3), 3),
            tip_err_cm_at_1=round(err([1, 1, 1], 3), 3),
            per_joint_gains=[round(g, 2) for g in gains],
            dip_err_cm_per_joint=round(best_e, 3),
            abduction_deg_mean=round(float(np.degrees(np.mean(abd[fname]))), 1),
            abduction_deg_std=round(float(np.degrees(np.std(abd[fname]))), 1),
        )
        print(fname, report[fname])
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       'out', 'finger-calibration.json')
    json.dump(report, open(out, 'w'), ensure_ascii=False, indent=1)
    print('wrote', out)

if __name__ == '__main__':
    main()
