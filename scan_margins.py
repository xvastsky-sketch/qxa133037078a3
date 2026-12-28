#!/usr/bin/env python3
"""Margin scan for six-ellipsoid colliders on the standard 30-beat dance."""
import json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dance
import choreograph as ch

HERE = os.path.dirname(os.path.abspath(__file__))
MUSIC = os.path.expanduser(
    '~/workspace/proactivity/fingerdance-drive/atom-library/random-music-segment.wav')

def euler_to_q(z, x, y):
    qz = dance.qaxis([0, 0, 1], math.radians(z))
    qx = dance.qaxis([1, 0, 0], math.radians(x))
    qy = dance.qaxis([0, 1, 0], math.radians(y))
    return dance.qmul(qz, dance.qmul(qx, qy))

def signed_gap(p, center, radii):
    rel = p - center
    u = rel / radii
    d = np.linalg.norm(u)
    if d < 1e-9:
        return -float(radii.min())
    grad = rel / (radii ** 2) / d
    return float((d - 1.0) / max(np.linalg.norm(grad), 1e-9))

def hover_stats(root, joints, frames):
    gaps = []
    for fr in frames:
        local_q = {j.name: euler_to_q(*fr[j.name]) for j in joints}
        pos, world_q = dance.fk_positions(root, joints, local_q, fr['hips_pos'])
        colliders = dance.collider_set(pos, world_q)
        for side in ('left', 'right'):
            for kind, p in dance.hand_test_points(side, pos):
                if kind in ('elbow', 'forearm'):
                    continue
                g = min(signed_gap(p, c, r) for _n, c, r in colliders)
                gaps.append(g)
    gaps = np.array(gaps)
    near = gaps[(gaps > -0.01) & (gaps < 4.0)]
    return dict(near_points=int(len(near)),
                gap_median_cm=round(float(np.median(near)), 2) if len(near) else None,
                gap_p10_cm=round(float(np.percentile(near, 10)), 2) if len(near) else None,
                gap_min_cm=round(float(gaps.min()), 2))

def main():
    bpm, beats, seed = 129.2, 30.0, 20261228
    layout = ch.analyze_music(MUSIC, bpm, beats)
    weights = {'music_layout_weight': 1.0}
    traj, plan, _memory, _gate = ch.choreograph(bpm, beats, seed, weights=weights,
                                                 music_layout=layout)
    root, joints = dance.parse_bvh_hierarchy(os.path.join(HERE, 'out', 'hello-21.bvh'))
    sets = {
        'old_margins': {'elbow': 2.5, 'forearm': 2.5, 'wrist': 3.0,
                        'palm': 2.0, 'fingertip': 2.0},
        'suggested': {'elbow': 2.0, 'forearm': 2.0, 'wrist': 2.2,
                      'palm': 1.4, 'fingertip': 1.2},
        'suggested_x0.75': {'elbow': 1.5, 'forearm': 1.5, 'wrist': 1.65,
                            'palm': 1.05, 'fingertip': 0.9},
        'suggested_x0.5': {'elbow': 1.0, 'forearm': 1.0, 'wrist': 1.1,
                           'palm': 0.7, 'fingertip': 0.6},
        'minimal_0.3': {'elbow': 0.3, 'forearm': 0.3, 'wrist': 0.3,
                        'palm': 0.3, 'fingertip': 0.3},
    }
    results = {}
    for name, margins in sets.items():
        dance.COLLISION_MARGINS = margins
        frames, _env, _lim, stats = dance.traj_to_bvh_frames(
            traj, plan, bpm, root, joints, collision=True)
        hov = hover_stats(root, joints, frames)
        results[name] = dict(margins=margins, collision=stats, hover=hov)
        b, a = stats['before'], stats['after']
        print(f"{name}: pen {b['frames_penetrating']}->{a['frames_penetrating']}/{a['frames']} "
              f"depth {b['max_depth_cm']}->{a['max_depth_cm']}cm "
              f"corr mean {stats['correction_cm_mean']} p95 {stats['correction_cm_p95']} "
              f"max {stats['correction_cm_max']} hover med {hov['gap_median_cm']} "
              f"p10 {hov['gap_p10_cm']} min {hov['gap_min_cm']}")
    json.dump(results, open(os.path.join(HERE, 'out', 'margin-scan.json'), 'w'),
              ensure_ascii=False, indent=1)

if __name__ == '__main__':
    main()
