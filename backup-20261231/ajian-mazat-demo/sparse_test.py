#!/usr/bin/env python3
"""Sparse key-pose model (Ajian 6.3.1, 636k params, synthetic-trained)
measured on our finger-dance BVH: rebuild from 7/13/21 keys, compare
wrist/head world positions vs original and vs linear interpolation
baseline. Zero video quota, Node inference local."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                'ajian-motion'))
import ajian_fusion as af

HERE = os.path.dirname(os.path.abspath(__file__))

def bvh_to_poses(path):
    root, joints, frames, ft = af.parse_bvh(path)
    local, hips = af.frames_to_local(frames)
    names = [j.name for j in joints]
    poses = []
    for lq, hp in zip(local, hips):
        row = [hp[0] / 100, hp[1] / 100, hp[2] / 100]
        for name in names:
            w, x, y, z = lq[name]
            row += [x, y, z, w]  # Ajian XYZW
        poses.append(row)
    return dict(duration=len(frames) * ft, poses=poses), root, joints, frames, ft

def world_pos(root, joints, poses):
    """poses rows (root m + XYZW quats) -> dict name -> (n,3) cm via FK
    on our BVH offsets (same 51-joint order as Ajian ids)."""
    names = [j.name for j in joints]
    out = {n: [] for n in names}
    for row in poses:
        lq = {}
        for k, name in enumerate(names):
            x, y, z, w = row[3 + 4 * k:7 + 4 * k]
            lq[name] = np.array([w, x, y, z])
        p, _ = af.fk(root, joints, lq,
                     (row[0] * 100, row[1] * 100, row[2] * 100))
        for name in names:
            out[name].append(p[name])
    return {n: np.array(v) for n, v in out.items()}

def resample_poses(poses, n):
    x = np.array(poses, float)
    t = np.linspace(0, len(x) - 1, n)
    a = np.clip(t.astype(int), 0, len(x) - 2)
    y = x[a] + (t - a)[:, None] * (x[a + 1] - x[a])
    q = y[:, 3:].reshape(n, -1, 4)
    q /= np.linalg.norm(q, axis=2, keepdims=True)
    return y

def main(bvh='out/dance-fistfix-4s.bvh'):
    from motion import rebuild
    track, root, joints, frames, ft = bvh_to_poses(os.path.join(HERE, bvh))
    # Ajian sparse assumes planted feet (ankle ptp <=5.2cm); our hips
    # sway/bounce moves static legs. Freeze root translation for the
    # test input (upper-body quats untouched) and note the limitation.
    p0 = track['poses'][0][:3]
    names = [j.name for j in joints]
    hi = names.index('hips')
    for row in track['poses']:
        row[:3] = p0
        # counter-rotate upper legs against hips rotation so ankles
        # stay planted (legs are static in our half-body pipeline)
        x, y, z, w = row[3 + 4 * hi:7 + 4 * hi]
        inv = [-x, -y, -z, w]
        for leg in ('leftUpperLeg', 'rightUpperLeg'):
            k = names.index(leg)
            row[3 + 4 * k:7 + 4 * k] = inv
    print(f'{bvh}: {len(frames)} frames {track["duration"]:.2f}s')
    results = {}
    for keys in (7, 13, 21):
        out = rebuild(track, keys=keys, fps=30)
        n = len(out['poses'])
        orig = resample_poses(track['poses'], n)
        po = world_pos(root, joints, orig)
        pr = world_pos(root, joints, out['poses'])
        # linear-interp baseline: keys at rebuild grid, lerp poses
        grid = out['inputTicks']
        base41 = resample_poses(track['poses'], 41)
        keys_poses = base41[grid].copy()
        qk = keys_poses[:, 3:].reshape(len(grid), -1, 4)
        for a in range(1, len(grid)):  # quat sign continuity
            flip = (qk[a] * qk[a - 1]).sum(1) < 0
            qk[a, flip] *= -1
        lin = np.stack([np.interp(np.linspace(0, 40, n), grid,
                                  keys_poses[:, c])
                        for c in range(base41.shape[1])], axis=1)
        q = lin[:, 3:].reshape(n, -1, 4)
        q /= np.linalg.norm(q, axis=2, keepdims=True)
        pl = world_pos(root, joints, lin)
        def err(pa, pb, name):
            d = np.linalg.norm(pa[name] - pb[name], axis=1)
            return round(float(d.mean()), 2), round(float(d.max()), 2)
        arm = float(np.linalg.norm(po['leftUpperArm'][0] - po['leftHand'][0]))
        r = dict(keys=keys, grid=grid, arm_cm=round(arm, 1))
        for name in ('leftHand', 'rightHand', 'head', 'leftIndexDistal',
                     'rightIndexDistal'):
            r[name] = dict(sparse_cm=err(po, pr, name),
                           linear_cm=err(po, pl, name))
        r['wrist_mean_cm'] = round((r['leftHand']['sparse_cm'][0]
                                    + r['rightHand']['sparse_cm'][0]) / 2, 2)
        r['wrist_linear_mean_cm'] = round(
            (r['leftHand']['linear_cm'][0]
             + r['rightHand']['linear_cm'][0]) / 2, 2)
        results[str(keys)] = r
        print(json.dumps(r, ensure_ascii=False))
    json.dump(results, open(os.path.join(HERE, 'out', 'sparse-test-stats.json'),
                            'w'), ensure_ascii=False, indent=1)
    return results

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'out/dance-fistfix-4s.bvh')
