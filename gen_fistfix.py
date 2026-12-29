#!/usr/bin/env python3
"""Generate demo-motion BVH + stats for cheek-rest fist validation."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dance as D
import choreograph as ch

def gen(tag, jaw=None):
    if jaw:
        D.JAW_CONTACT.update(jaw)
    traj, plan, _mem, gate = ch.choreograph(135.0, 10, 20261228, weights={})
    root, joints = D.parse_bvh_hierarchy(os.path.join(D.HERE, 'out', 'hello-21.bvh'))
    frames, env, _lim, coll, fing = D.traj_to_bvh_frames(
        traj, plan, 135.0, root, joints, collision=True, demo_motion=True)
    bvh = os.path.join(D.HERE, 'out', f'dance-{tag}-4s.bvh')
    D.write_bvh(bvh, root, joints, frames, 1.0 / D.FPS)
    stats = dict(frames=len(frames), jaw_contact=D.JAW_CONTACT,
                 collision=coll, fingers=fing)
    path = os.path.join(D.HERE, 'out', f'{tag}-stats.json')
    json.dump(stats, open(path, 'w'), ensure_ascii=False, indent=1, default=str)
    m = fing['motion']
    print(tag, 'frames', len(frames),
          'pen', coll['after']['frames_penetrating'], coll['after']['max_depth_cm'],
          'gap_hold_mean', m.get('contact_gap_hold_mean_cm'),
          'palm_dot_min', m.get('palm_dot_min'),
          'accept', m.get('contact_acceptance'),
          'templates', fing['templates'])
    return bvh, stats

if __name__ == '__main__':
    gen(sys.argv[1] if len(sys.argv) > 1 else 'fistfix')
