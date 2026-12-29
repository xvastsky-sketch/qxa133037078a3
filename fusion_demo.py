#!/usr/bin/env python3
"""Apply Ajian event layer to an existing BVH -> out/dance-ajianfusion-4s.bvh
+ expr sidecar + before/after Ajian QC stats. Zero video quota."""
import json, os
import ajian_fusion as af
import dance

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'out', 'dance-fistfix-4s.bvh')
FPS = 30

def main():
    root, joints, frames, ft = af.parse_bvh(SRC)
    before = af.ajian_checks(root, joints, frames, fps=FPS)
    local, hips = af.frames_to_local(frames)
    n = len(frames)
    events = af.auto_events(n / FPS, bpm=120)
    ch = af.compile_events(n, FPS, events)
    idle = af.idle_weights_from_wrist_speed(root, joints, local, hips, fps=FPS)
    stats = af.apply_events(local, hips, ch, fps=FPS, idle_weight=idle)
    stats['events'] = len(events)
    out_frames = []
    for lq, hp in zip(local, hips):
        fr = {name: dance.q_to_euler_zxy(q) for name, q in lq.items()}
        fr['hips_pos'] = hp
        out_frames.append(fr)
    # dance.write_bvh expects its Joint type; hierarchy is identical
    # shape (name/offset/parent/children) so duck-typing works.
    dance.write_bvh(os.path.join(HERE, 'out', 'dance-ajianfusion-4s.bvh'),
                    root, joints, out_frames, 1 / FPS)
    json.dump(af.expr_track(ch, fps=FPS),
              open(os.path.join(HERE, 'out', 'dance-ajianfusion-expr.json'), 'w'))
    after = af.ajian_checks(root, joints, out_frames, fps=FPS)
    # gaze-lead check: gaze peak frame vs head yaw peak frame, first look
    import numpy as np
    g = np.abs(ch['gaze_yaw']); h = np.abs(ch['head_yaw'])
    lead = dict(gaze_peak_frame=int(g.argmax()), head_peak_frame=int(h.argmax()),
                gaze_max=round(float(g.max()), 3),
                head_yaw_max_deg=round(float(h.max()), 1),
                blink_max=round(float(ch['blink'].max()), 3),
                blink_frames=int((ch['blink'] > 0.5).sum()))
    report = dict(event_stats=stats, gaze_lead=lead,
                  qc_before={k: before[k] for k in
                             ('pop_max_cm', 'fold_max_deg', 'follow_gap_deg')},
                  qc_after={k: after[k] for k in
                            ('pop_max_cm', 'fold_max_deg', 'follow_gap_deg')},
                  watch_after=after['watch'])
    json.dump(report, open(os.path.join(HERE, 'out', 'ajianfusion-stats.json'),
                           'w'), ensure_ascii=False, indent=1)
    print(json.dumps(report, ensure_ascii=False, indent=1))

if __name__ == '__main__':
    main()
