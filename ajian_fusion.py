#!/usr/bin/env python3
"""Ajian Motion 6.3.1 fusion layer for the white-model finger dance.

Borrowed (MIT, Ajian-Motion/ajian-motion) ideas, reimplemented against
our BVH euler frames / local-quat lists:
  * check.py pop / fingers / follow criteria with watch-times
    (POP 1cm cubic deviation + 4x local median, FOLD 120deg digit,
    palm turns >=20deg while digit bases turn <=30% of it)
  * compose.py overlapping timed events with smootherstep gates:
    look (gaze leads, head lags, torso tilt follows), nod, blink,
    breath/sway idle底噪
  * compose.py free-hand delayed response to breath/sway/weight
    shift, so the idle arm has a purpose instead of hanging static
Character AC02 assets are NOT used (separate non-commercial terms);
only the MIT engine ideas. Zero video quota: pure numpy.
"""
import json, math
import numpy as np

# ---------- quaternion helpers (w, x, y, z) ----------
def qmul(a, b):
    w1, x1, y1, z1 = a; w2, x2, y2, z2 = b
    return np.array([w1*w2-x1*x2-y1*y2-z1*z2, w1*x2+x1*w2+y1*z2-z1*y2,
                     w1*y2-x1*z2+y1*w2+z1*x2, w1*z2+x1*y2-y1*x2+z1*w2])

def qaxis(axis, ang):
    axis = np.asarray(axis, float); n = np.linalg.norm(axis)
    if n < 1e-9 or abs(ang) < 1e-12:
        return np.array([1.0, 0, 0, 0])
    axis = axis / n
    return np.concatenate([[math.cos(ang / 2)], axis * math.sin(ang / 2)])

def euler_zxy_to_q(z, x, y):
    """BVH channels Zrotation Xrotation Yrotation (deg): R = Rz Rx Ry."""
    qz = qaxis([0, 0, 1], math.radians(z))
    qx = qaxis([1, 0, 0], math.radians(x))
    qy = qaxis([0, 1, 0], math.radians(y))
    return qmul(qz, qmul(qx, qy))

def q_to_R(q):
    w, x, y, z = q / (np.linalg.norm(q) + 1e-12)
    return np.array([
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

def q_angle_deg(q):
    return math.degrees(2 * math.acos(min(1.0, abs(q[0] / (np.linalg.norm(q) + 1e-12)))))

# ---------- BVH parse (hierarchy + motion, channel order honoured) ----------
class J:
    def __init__(self, name, offset, parent=None):
        self.name, self.offset, self.parent = name, np.array(offset, float), parent
        self.children = []
        if parent is not None:
            parent.children.append(self)

def parse_bvh(path):
    lines = open(path).read().splitlines()
    joints, stack, root, channels = [], [], None, {}
    i = 0
    while i < len(lines):
        toks = lines[i].strip().split(); i += 1
        if not toks:
            continue
        if toks[0] == 'MOTION':
            break
        if toks[0] in ('ROOT', 'JOINT'):
            name = toks[1]; off, chans = None, []
            while i < len(lines):
                t2 = lines[i].strip().split(); i += 1
                if t2 and t2[0] == 'OFFSET':
                    off = [float(v) for v in t2[1:4]]
                elif t2 and t2[0] == 'CHANNELS':
                    chans = t2[2:]; break
            parent = stack[-1] if stack else None
            j = J(name, off, parent)
            joints.append(j); stack.append(j); channels[name] = chans
            if root is None:
                root = j
        elif toks[0] == 'End':
            depth = 0
            while i < len(lines):
                t2 = lines[i].strip().split(); i += 1
                if t2 == ['{']:
                    depth += 1
                elif t2 == ['}']:
                    depth -= 1
                    if depth == 0:
                        break
        elif toks[0] == '}':
            if stack:
                stack.pop()
    n_frames, frame_time = None, 1 / 30
    while i < len(lines):
        toks = lines[i].strip().split(); i += 1
        if toks[:1] == ['Frames:']:
            n_frames = int(toks[1])
        elif toks[:2] == ['Frame', 'Time:']:
            frame_time = float(toks[2]); break
    order = []
    for j in joints:
        for c in channels[j.name]:
            order.append((j.name, c))
    frames = []
    for ln in lines[i:]:
        vals = ln.split()
        if len(vals) < len(order):
            continue
        fr = {}
        for (name, chan), v in zip(order, vals):
            fr.setdefault(name, {})[chan] = float(v)
        out = {}
        for name, d in fr.items():
            out[name] = (d.get('Zrotation', 0.0), d.get('Xrotation', 0.0),
                         d.get('Yrotation', 0.0))
        hp = fr.get(root.name, {})
        out['hips_pos'] = (hp.get('Xposition', 0.0), hp.get('Yposition', 0.0),
                           hp.get('Zposition', 0.0))
        frames.append(out)
        if n_frames and len(frames) >= n_frames:
            break
    return root, joints, frames, frame_time

def frames_to_local(frames):
    """Euler frame dicts -> (local quat dicts, hips positions)."""
    local_list, hips_list = [], []
    for fr in frames:
        local_list.append({k: euler_zxy_to_q(*v) for k, v in fr.items()
                           if k != 'hips_pos'})
        hips_list.append(tuple(fr['hips_pos']))
    return local_list, hips_list

def fk(root, joints, local_q, hips_pos):
    """World positions (cm) and world quats for one frame."""
    pos, wq = {}, {}
    def walk(j, parent_pos, parent_q):
        q = local_q.get(j.name, np.array([1.0, 0, 0, 0]))
        w = qmul(parent_q, q) if j.parent is not None else q
        p = (np.array(hips_pos, float) if j.parent is None
             else parent_pos + q_to_R(parent_q) @ j.offset)
        pos[j.name], wq[j.name] = p, w
        for c in j.children:
            walk(c, p, w)
    walk(root, np.zeros(3), np.array([1.0, 0, 0, 0]))
    return pos, wq

# ---------- Ajian check: pop / fingers / follow ----------
POP_CM = 1.0        # Ajian POP = .01 m
ALONE = 4.0         # times local median, fast smooth swing is not a pop
FOLD_DEG = 120.0
PALM_TURN_DEG = 20.0
FOLLOW_RATIO = 0.30
FINGER_WORDS = ('Index', 'Middle', 'Ring', 'Little', 'Thumb')

def _runs(mask):
    edge = np.flatnonzero(np.diff(np.r_[0, mask.astype(int), 0]))
    return list(zip(edge[::2], edge[1::2]))

def _median_filter_1d(x, size):
    if size <= 1:
        return x.copy()
    pad = size // 2
    xp = np.pad(x, ((pad, pad), (0, 0)), mode='edge')
    return np.stack([np.median(xp[k:k + size], axis=0)
                     for k in range(len(x))])

def ajian_checks(root, joints, frames, fps=30):
    """pop/fingers/follow on BVH euler frames; returns watch-times."""
    n = len(frames)
    names = [j.name for j in joints]
    local_list, hips_list = frames_to_local(frames)
    pos = np.zeros((n, len(names), 3))
    wq = {name: [] for name in names}
    for i in range(n):
        p, w = fk(root, joints, local_list[i], hips_list[i])
        for k, name in enumerate(names):
            pos[i, k] = p[name]; wq[name].append(w[name])
    found = []
    at = lambda i: round(i / fps, 3)
    # pop: distance from cubic through two frames before/after
    off = np.zeros((n, len(names)))
    if n >= 5:
        off[2:-2] = np.linalg.norm(
            -pos[:-4] + 4 * pos[1:-3] - 6 * pos[2:-2] + 4 * pos[3:-1] - pos[4:],
            axis=-1) / 6
    win = 2 * min((n - 1) // 2, round(0.125 * fps)) + 1
    usual = _median_filter_1d(off, win)
    alone = np.where(off >= ALONE * np.maximum(usual, 1e-9), off, 0)
    pop_max = float(alone.max()) if n else 0.0
    for a, b in _runs(alone.max(1) >= POP_CM):
        i = a + int(np.argmax(alone[a:b].max(1)))
        j = int(np.argmax(alone[i]))
        found.append(dict(kind='pop', at=at(i), frame=int(i), part=names[j],
                          value_cm=round(float(off[i, j]), 2),
                          text=f'{names[j]} sits {off[i, j]:.1f}cm from the '
                               f'path its neighbouring frames trace'))
    # fingers: digit local turn from rest
    fold_max, fold_part, fold_frame = 0.0, None, 0
    for name in names:
        if not any(w in name for w in FINGER_WORDS):
            continue
        angs = [q_angle_deg(local_list[i].get(name, np.array([1.0, 0, 0, 0])))
                for i in range(n)]
        k = int(np.argmax(angs))
        if angs[k] > fold_max:
            fold_max, fold_part, fold_frame = float(angs[k]), name, k
    if fold_max >= FOLD_DEG:
        found.append(dict(kind='fingers', at=at(fold_frame), frame=fold_frame,
                          part=fold_part, value_deg=round(fold_max, 1),
                          text=f'{fold_part} turns {fold_max:.0f}deg from rest'))
    # follow: palm turns, digit bases do not
    def turn_deg(qs, k):
        out = []
        for i in range(len(qs) - k):
            a, b = qs[i], qs[i + k]
            d = abs(float(a @ b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-12))
            out.append(math.degrees(2 * math.acos(min(1.0, d))))
        return np.array(out)
    follow_worst = {}
    steps = sorted({max(1, round(s * fps)) for s in (0.12, 0.24, 0.36, 0.60, 0.90)})
    for side in ('left', 'right'):
        hand = f'{side}Hand'
        if hand not in wq:
            continue
        bases = [f'{side}{f}Proximal' if f != 'Thumb' else f'{side}ThumbMetacarpal'
                 for f in FINGER_WORDS]
        worst = None
        for k in steps:
            if k >= n:
                continue
            palm = turn_deg(wq[hand], k)
            digits = np.median(np.stack([turn_deg(wq[b], k) for b in bases]), axis=0)
            bad = (palm >= PALM_TURN_DEG) & (digits <= palm * FOLLOW_RATIO)
            if not bad.any():
                continue
            i = int(np.argmax(np.where(bad, palm - digits, -1)))
            hit = (float(palm[i] - digits[i]), i, i + k,
                   float(palm[i]), float(digits[i]))
            if worst is None or hit[0] > worst[0]:
                worst = hit
        if worst:
            gap, a, b, palm_d, dig_d = worst
            follow_worst[hand] = round(gap, 1)
            found.append(dict(kind='follow', at=at(b), frame=int(b), part=hand,
                              span_s=[at(a), at(b)], palm_deg=round(palm_d, 1),
                              digits_deg=round(dig_d, 1),
                              text=f'{hand} turns {palm_d:.1f}deg but finger '
                                   f'bases only {dig_d:.1f}deg'))
    found.sort(key=lambda e: e['at'])
    return dict(frames=n, fps=fps, pop_max_cm=round(pop_max, 2),
                fold_max_deg=round(fold_max, 1), fold_part=fold_part,
                follow_gap_deg=follow_worst, found=found,
                watch=[f"{e['at']}s {e['kind']} {e['part']}" for e in found])

def ajian_checks_bvh(path):
    root, joints, frames, ft = parse_bvh(path)
    return ajian_checks(root, joints, frames, fps=round(1 / ft))

# ---------- Ajian compose: timed events, gaze phase, idle hand ----------
def _step(t, a, b):
    u = np.clip((t - a) / max(b - a, 1e-9), 0, 1)
    return u * u * u * (10 + u * (-15 + 6 * u))

def compile_events(n, fps, events, breath_period_s=3.6):
    """Events: look{yaw,pitch,roll} nod{amount,cycles} blink smile,
    each {kind, at, duration} in seconds. Returns channel arrays (deg
    unless noted): gaze leads head, tilt follows (compose.py phase)."""
    t = np.arange(n) / fps
    dur = max(t[-1], 1e-9) if n > 1 else 1.0
    ch = {k: np.zeros(n) for k in
          ('gaze_yaw', 'gaze_pitch', 'head_yaw', 'head_pitch', 'head_roll',
           'tilt', 'nod', 'blink', 'smile')}
    ch['breath'] = np.sin(2 * np.pi * t / breath_period_s)
    ch['sway'] = np.sin(4 * np.pi * t / breath_period_s + 0.7)
    for ev in events or []:
        kind, at, span = ev['kind'], float(ev['at']), float(ev['duration'])
        end = at + span
        def gate(lag=0.0, f=0.31):
            return (_step(t, at + lag * span, at + (f + lag) * span)
                    - _step(t, end - (f - lag) * span, end + lag * span))
        u = np.clip((t - at) / span, 0, 1)
        if kind == 'look':
            y = float(np.clip(ev.get('yaw', 25), -68, 68))
            p = float(np.clip(ev.get('pitch', 0), -20, 40))
            # gaze first (negative lag), overshoot settle; head lags;
            # torso tilt follows last at 0.34 gain (compose.py)
            ch['gaze_yaw'] -= y / 47 * (gate(-min(0.14, at / span * 0.94), 0.14)
                                        - 0.82 * gate(0, 0.36))
            ch['gaze_pitch'] += p / 30 * gate(-0.10, 0.16)
            ch['head_yaw'] += y * gate(0, 0.36)
            ch['head_pitch'] += p * gate()
            ch['head_roll'] += float(np.clip(ev.get('roll', 0), -15, 15)) * gate()
            ch['tilt'] += 0.34 * y * gate(min(0.072, max(dur - end, 0) / span * 0.91), 0.38)
        elif kind == 'nod':
            cycles = int(ev.get('cycles', 1))
            ch['nod'] += float(np.clip(ev.get('amount', 10), 2, 22)) \
                * np.sin(np.pi * cycles * u) ** 2
        elif kind == 'blink':
            ch['blink'] = np.maximum(ch['blink'], gate(0, 0.45))
        elif kind == 'smile':
            ch['smile'] += float(np.clip(ev.get('amount', 0.34), 0, 0.6)) * gate()
    ch['blink'] = np.clip(ch['blink'], 0, 1)
    return ch

def auto_events(duration_s, bpm=120.0, contact_side_at=None):
    """Default event score for a finger-dance clip: blink ~every 3.1s,
    look alternating / toward contact side every 4 beats, nod on
    8-beat downbeats. contact_side_at: fn(t)->'left'|'right'|None."""
    ev, beat = [], 60.0 / max(bpm, 1)
    t = 1.2
    while t < duration_s - 0.3:
        ev.append(dict(kind='blink', at=round(t, 3), duration=0.22))
        t += 3.1
    k, t = 0, 0.4
    while t < duration_s - 1.0:
        side = contact_side_at(t) if contact_side_at else None
        yaw = (-22 if side == 'left' else 22 if side == 'right'
               else (20 if k % 2 == 0 else -20))
        ev.append(dict(kind='look', at=round(t, 3),
                       duration=round(min(4 * beat, duration_s - t - 0.2), 3),
                       yaw=yaw, pitch=2, roll=3 if yaw > 0 else -3))
        k += 1; t += 4 * beat
    t = 8 * beat
    while t < duration_s - 0.8:
        ev.append(dict(kind='nod', at=round(t, 3), duration=round(2 * beat, 3),
                       amount=7, cycles=1))
        t += 8 * beat
    return ev

def _delay(x, frames):
    if frames <= 0:
        return x
    return np.concatenate([np.full(frames, x[0]), x[:-frames]])

def apply_events(local_list, hips_list, ch, fps=30, idle_weight=None,
                 head_gain=0.55, breath_gain=1.0, idle_gain=1.0):
    """Overlay events on local-quat frames in place. Head split
    neck 35% / head 65%; breath into chest+hips; idle arm delayed
    response (0.18s lag) weighted per side (idle_weight dict of
    arrays 0..1; default both 0.35). Returns stats."""
    n = len(local_list)
    if idle_weight is None:
        idle_weight = {s: np.full(n, 0.35) for s in ('left', 'right')}
    breath_d = _delay(ch['breath'], round(0.18 * fps))
    sway_d = _delay(ch['sway'], round(0.18 * fps))
    for i in range(n):
        lq = local_list[i]
        yaw = math.radians(ch['head_yaw'][i] * head_gain)
        pitch = math.radians((ch['head_pitch'][i] + ch['nod'][i]) * head_gain)
        roll = math.radians(ch['head_roll'][i] * head_gain)
        tilt = math.radians(ch['tilt'][i] * 0.5)
        # torso: breath pitch + sway roll + look tilt follow
        if 'chest' in lq:
            lq['chest'] = qmul(qaxis([1, 0, 0],
                                     math.radians(0.9 * ch['breath'][i] * breath_gain)),
                               lq['chest'])
            lq['chest'] = qmul(qaxis([0, 0, 1],
                                     math.radians(0.8 * ch['sway'][i] * breath_gain)
                                     + tilt * 0.4), lq['chest'])
        if 'spine' in lq:
            lq['spine'] = qmul(qaxis([0, 0, 1],
                                     math.radians(0.5 * ch['sway'][i] * breath_gain)),
                               lq['spine'])
        for name, frac in (('neck', 0.35), ('head', 0.65)):
            if name in lq:
                q = qmul(qaxis([0, 1, 0], yaw * frac),
                         qmul(qaxis([1, 0, 0], pitch * frac),
                              qaxis([0, 0, 1], roll * frac)))
                lq[name] = qmul(q, lq[name])
        # idle hand delayed response: upper/lower arm + wrist small
        # counter-sway, compose.py free-hand idea scaled to degrees
        for side in ('left', 'right'):
            w = float(idle_weight[side][i]) * idle_gain
            if w < 0.02:
                continue
            s = 1 if side == 'right' else -1
            up = f'{side}UpperArm'; lo = f'{side}LowerArm'; ha = f'{side}Hand'
            if up in lq:
                lq[up] = qmul(qaxis([0, 0, 1],
                                    math.radians(s * (1.6 * breath_d[i]
                                                      + 1.2 * sway_d[i]) * w)),
                              lq[up])
                lq[up] = qmul(qaxis([1, 0, 0],
                                    math.radians(1.1 * sway_d[i] * w)), lq[up])
            if lo in lq:
                lq[lo] = qmul(qaxis([1, 0, 0],
                                    math.radians(1.8 * breath_d[i] * w)), lq[lo])
            if ha in lq:
                lq[ha] = qmul(qaxis([0, 0, 1],
                                    math.radians(s * 2.2 * sway_d[i] * w)),
                              lq[ha])
        hp = list(hips_list[i])
        hp[1] += 0.22 * ch['breath'][i] * breath_gain  # cm, compose root bob
        hips_list[i] = tuple(hp)
    return dict(head_yaw_max_deg=round(float(np.abs(ch['head_yaw']).max()), 1),
                gaze_max=round(float(np.abs(ch['gaze_yaw']).max()), 3),
                blink_frames=int((ch['blink'] > 0.5).sum()),
                nod_max_deg=round(float(ch['nod'].max()), 1),
                idle_weight_mean={s: round(float(np.mean(idle_weight[s])), 3)
                                  for s in idle_weight})

def expr_track(ch, fps=30):
    """Per-frame expression weights for tripo.html ?exprtrack= :
    blink + gaze look morphs + smile. Gaze leads head by design."""
    out = []
    for i in range(len(ch['blink'])):
        gy, gp = float(ch['gaze_yaw'][i]), float(ch['gaze_pitch'][i])
        out.append(dict(
            blink=round(float(ch['blink'][i]), 3),
            lookLeft=round(max(0.0, -gy), 3), lookRight=round(max(0.0, gy), 3),
            lookUp=round(max(0.0, -gp), 3), lookDown=round(max(0.0, gp), 3),
            smile=round(float(np.clip(0.35 + ch['smile'][i], 0, 1)), 3)))
    return dict(fps=fps, frames=out)

def idle_weights_from_wrist_speed(root, joints, local_list, hips_list, fps=30,
                                  contact_side=None):
    """Slow hand = idle hand. contact_side: dict frame->side locked in
    contact (that side weight 0, other 1)."""
    n = len(local_list)
    wrist = {s: [] for s in ('left', 'right')}
    for i in range(n):
        p, _ = fk(root, joints, local_list[i], hips_list[i])
        for s in wrist:
            wrist[s].append(p[f'{s}Hand'])
    out = {}
    for s in wrist:
        v = np.linalg.norm(np.diff(np.array(wrist[s]), axis=0), axis=1) * fps
        v = np.concatenate([[v[0] if len(v) else 0], v])
        # smooth 0.3s, idle when wrist slower than ~25cm/s
        k = max(1, round(0.3 * fps))
        vs = np.convolve(v, np.ones(k) / k, mode='same')
        out[s] = np.clip(1 - vs / 55.0, 0.05, 1.0)
    if contact_side:
        for i, side in contact_side.items():
            if 0 <= i < n:
                out[side][i] = 0.0
                other = 'right' if side == 'left' else 'left'
                out[other][i] = max(out[other][i], 0.85)
    return out

if __name__ == '__main__':
    import sys
    print(json.dumps(ajian_checks_bvh(sys.argv[1]), ensure_ascii=False, indent=1))
