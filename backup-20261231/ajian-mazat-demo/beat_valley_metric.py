#!/usr/bin/env python3
"""Beat-valley metric: is the wrist slowest on the beat? (task C)

For each beat point, look at wrist speed in a +/-window frame
neighbourhood (default +/-3) and record the offset (in frames) of
the speed valley (minimum) from the beat frame. A dance is "on the
beat" when the median absolute offset is <= 1 frame.

Definitions (fixed here so numbers are comparable across runs):
- wrist speed at frame i = ||pos[i] - pos[i-1]|| (cm/frame, BVH
  space); speed[0] is undefined and never selected.
- valley = argmin speed inside [beat-window, beat+window] clipped
  to [1, n_frames-1]; ties break toward the beat (smallest
  |offset|, then earlier frame), so a flat/static wrist counts as
  on-beat rather than arbitrarily early.
- offset is signed (valley_frame - beat_frame); summaries report
  signed median/mean plus absolute median/mean/p90/max and the
  fraction with |offset| <= 1. Pass = median |offset| <= 1 frame
  (signed median alone could hide symmetric early/late scatter).

Reusable entry points:
  beat_valley_offsets(wrist_pos, beat_frames, window=3)
      wrist_pos: (n_frames, n_hands, 3) array-like, cm.
      returns per-hand list of dicts + combined summary.
  summarize_offsets(offsets) -> dict
  wrist_positions_from_frames(frames, root, joints)
      FK wrist (leftHand/rightHand) positions from dance.py
      traj_to_bvh_frames() output (euler ZXY dicts + hips_pos).

CLI (numeric only, no render, zero video quota): regenerates the
30-beat plan/trajectory through the exact dance.py main() path
(estimate_beat -> analyze_music -> choreograph -> traj_to_bvh_frames)
and reports the metric on BVH FK wrist positions:
  python3 beat_valley_metric.py \
      --music <workspace>/proactivity/fingerdance-drive/atom-library/random-music-segment.wav \
      --seed 20261229 --beats 30 --out out/beat-valley-30beat.json

Limitation: FK wrists come from the conversion layer (IK, collision
correction, motion targets, temporal smoothing), not the raw atom
2D trajectory; that is deliberate -- it measures what the rendered
white model actually does. It does not measure finger/gesture
landing, only wrist speed valleys at integer beat points.
"""
import argparse
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def wrist_speeds(wrist_pos):
    """(n, hands, 3) -> (n, hands) cm/frame; row 0 = NaN (undefined)."""
    pos = np.asarray(wrist_pos, dtype=float)
    if pos.ndim == 2:
        pos = pos[:, None, :]
    speed = np.full(pos.shape[:2], np.nan)
    if len(pos) > 1:
        speed[1:] = np.linalg.norm(np.diff(pos, axis=0), axis=2)
    return speed


def summarize_offsets(offsets):
    """Distribution summary for signed frame offsets."""
    o = np.asarray(offsets, dtype=float)
    if len(o) == 0:
        return dict(n=0)
    a = np.abs(o)
    return dict(
        n=int(len(o)),
        median_signed=round(float(np.median(o)), 3),
        mean_signed=round(float(np.mean(o)), 3),
        median_abs=round(float(np.median(a)), 3),
        mean_abs=round(float(np.mean(a)), 3),
        p90_abs=round(float(np.percentile(a, 90)), 3),
        max_abs=int(a.max()),
        frac_abs_le_1=round(float((a <= 1).mean()), 3),
        pass_median_abs_le_1=bool(np.median(a) <= 1),
    )


def beat_valley_offsets(wrist_pos, beat_frames, window=3,
                        hand_names=('left', 'right')):
    """Valley offset per beat per hand.

    Returns dict with 'per_hand' {name: [ {beat_frame, valley_frame,
    offset, valley_speed_cm_per_frame}, ... ]}, 'summary' per hand
    plus 'combined', and the speed array shape for provenance.
    Beats whose window has no valid speed frame are skipped and
    listed in 'skipped_beat_frames'.
    """
    pos = np.asarray(wrist_pos, dtype=float)
    if pos.ndim == 2:
        pos = pos[:, None, :]
    n, n_hands = pos.shape[:2]
    speed = wrist_speeds(pos)
    per_hand = {hand_names[h]: [] for h in range(n_hands)}
    skipped = []
    for bf in beat_frames:
        bf = int(round(bf))
        lo, hi = max(1, bf - window), min(n - 1, bf + window)
        if lo > hi:
            skipped.append(bf)
            continue
        for h in range(n_hands):
            cand = [(speed[i, h], abs(i - bf), i) for i in range(lo, hi + 1)
                    if np.isfinite(speed[i, h])]
            if not cand:
                continue
            v, _d, valley = min(cand)
            per_hand[hand_names[h]].append(dict(
                beat_frame=bf, valley_frame=int(valley),
                offset=int(valley - bf),
                valley_speed_cm_per_frame=round(float(v), 4)))
    summary = {name: summarize_offsets([r['offset'] for r in rows])
               for name, rows in per_hand.items()}
    summary['combined'] = summarize_offsets(
        [r['offset'] for rows in per_hand.values() for r in rows])
    return dict(window=int(window), n_frames=int(n),
                skipped_beat_frames=skipped,
                per_hand=per_hand, summary=summary)


def _euler_zxy_to_q(euler_deg):
    """Inverse of dance.q_to_euler_zxy: R = Rz(a) Rx(b) Ry(c)."""
    import dance as d
    a, b, c = (math.radians(x) for x in euler_deg)
    q = d.qmul(d.qaxis([0, 0, 1], a), d.qaxis([1, 0, 0], b))
    return d.qmul(q, d.qaxis([0, 1, 0], c))


def wrist_positions_from_frames(frames, root, joints):
    """(n, 2, 3) left/right Hand world positions (cm) via FK."""
    import dance as d
    out = []
    for frame in frames:
        local_q = {name: _euler_zxy_to_q(euler)
                   for name, euler in frame.items() if name != 'hips_pos'}
        pos, _wq = d.fk_positions(root, joints, local_q, frame['hips_pos'])
        out.append([pos['leftHand'], pos['rightHand']])
    return np.asarray(out, dtype=float)


def regenerate_30beat(music, seed=20261229, beats=30.0, bpm_override=None):
    """Exact dance.py main() numeric path, stopping before render.

    Returns dict(bpm, phase, plan, frames, root, joints, gate).
    """
    import dance as d
    import choreograph as ch
    bpm, phase, conf = d.estimate_beat(music)
    if bpm_override:
        bpm = bpm_override
    layout = ch.analyze_music(music, bpm, beats)
    weights = {'music_layout_weight': 1.0}  # main() default when no --weights
    traj, plan, _memory, gate = ch.choreograph(
        bpm, beats, seed, weights=weights, music_layout=layout)
    root, joints = d.parse_bvh_hierarchy(os.path.join(HERE, 'out', 'hello-21.bvh'))
    frames, env, limit_stats, collision_stats, finger_stats = \
        d.traj_to_bvh_frames(traj, plan, bpm, root, joints,
                             collision=True, demo_motion=False,
                             ajian_events=True)
    return dict(bpm=float(bpm), phase=float(phase), beat_conf=float(conf),
                plan=plan, frames=frames, env=env, root=root, joints=joints,
                gate=gate, traj_shape=list(traj.shape),
                limit_clamps={k: [v[0], round(v[1], 1)]
                              for k, v in limit_stats.items()})


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--music', required=True)
    ap.add_argument('--seed', type=int, default=20261229)
    ap.add_argument('--beats', type=float, default=30.0)
    ap.add_argument('--bpm', type=float, default=None,
                    help='override estimated BPM (default: estimate_beat)')
    ap.add_argument('--window', type=int, default=3)
    ap.add_argument('--out', default=os.path.join(HERE, 'out',
                                                  'beat-valley-30beat.json'))
    args = ap.parse_args()

    import dance as d
    r = regenerate_30beat(os.path.expanduser(args.music), seed=args.seed,
                          beats=args.beats, bpm_override=args.bpm)
    bpm, plan, frames = r['bpm'], r['plan'], r['frames']
    wrist = wrist_positions_from_frames(frames, r['root'], r['joints'])
    frames_per_beat = 60.0 / bpm * d.FPS

    # Primary: interior integer beats 1..beats-1 (full +/-window on
    # both sides). Supplementary: all beats 0..beats (edge windows
    # truncated) and atom landing beats (start+beats, deduplicated).
    n_beats = int(round(args.beats))
    primary = beat_valley_offsets(
        wrist, [b * frames_per_beat for b in range(1, n_beats)],
        window=args.window)
    all_beats = beat_valley_offsets(
        wrist, [b * frames_per_beat for b in range(0, n_beats + 1)],
        window=args.window)
    landings = sorted({round(p['start_beat'] + p['beats'], 6) for p in plan})
    atom_land = beat_valley_offsets(
        wrist, [b * frames_per_beat for b in landings], window=args.window)

    report = dict(
        metric='beat_valley_wrist_speed',
        definition='valley = argmin wrist speed in beat_frame +/- window; '
                   'pass = median |offset| <= 1 frame',
        window_frames=args.window, fps=d.FPS,
        source=dict(music=os.path.expanduser(args.music), seed=args.seed,
                    effective_seed=r['gate'].get('effective_seed'),
                    beats=args.beats, bpm=round(bpm, 4),
                    phase_s=round(r['phase'], 4),
                    beat_conf=round(r['beat_conf'], 4),
                    frames_per_beat=round(frames_per_beat, 4),
                    n_frames=len(frames), traj_shape=r['traj_shape'],
                    atoms=len(plan),
                    plan=[{k: p[k] for k in
                           ('atom_id', 'gesture', 'beats', 'start_beat')}
                          for p in plan],
                    trajectory='BVH FK leftHand/rightHand from regenerated '
                               'traj_to_bvh_frames (IK+collision+motion '
                               'targets+smoothing), no render'),
        primary_interior_beats=primary,
        supplementary_all_beats=all_beats,
        supplementary_atom_landings=dict(landing_beats=landings,
                                         **atom_land),
    )
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, 'w') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    s = primary['summary']
    print(f"bpm={bpm:.2f} phase={r['phase']:.3f}s seed={args.seed} "
          f"effective={r['gate'].get('effective_seed')} atoms={len(plan)} "
          f"frames={len(frames)} frames/beat={frames_per_beat:.2f}")
    for name in ('left', 'right', 'combined'):
        v = s[name]
        print(f"{name}: n={v['n']} median_abs={v['median_abs']} "
              f"mean_abs={v['mean_abs']} p90_abs={v['p90_abs']} "
              f"max_abs={v['max_abs']} frac<=1={v['frac_abs_le_1']} "
              f"median_signed={v['median_signed']} "
              f"pass={v['pass_median_abs_le_1']}")
    a = atom_land['summary']['combined']
    print(f"atom_landings combined: n={a['n']} median_abs={a['median_abs']} "
          f"mean_abs={a['mean_abs']} p90_abs={a['p90_abs']} "
          f"max_abs={a['max_abs']} frac<=1={a['frac_abs_le_1']}")
    print(f"wrote {args.out}")


if __name__ == '__main__':
    main()
