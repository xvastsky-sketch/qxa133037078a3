#!/usr/bin/env python3
"""Music-driven 3D finger-dance: music in, dancing VRM model out.

Pipeline: estimate BPM/beat phase -> atom-library choreography
(choreograph.py: anti-jump layers + music-structure layout) ->
conversion layer (2D landmark trajectory -> 51-joint BVH rotations:
arm IK by segment-direction alignment, torso sway, fingers from
measured landmark curl blended with gesture-label presets) ->
three.js/three-vrm render (render/ pipeline) -> ffmpeg mux music.

Usage:
  python3 dance.py <music> --seed N --seconds 4 --out out.mp4
  python3 dance.py <music> --beats 30 --weights gesture --out dance.mp4

Local compute only, zero video-generation quota. Character Mika.vrm
is Mazat CC BY 4.0 (attribute Mazat). Ajian Motion engine MIT.
"""
import argparse, json, math, os, subprocess, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ATOM_DIR = os.path.expanduser('<workspace>/proactivity/fingerdance-drive/atom-library')
sys.path.insert(0, ATOM_DIR); sys.path.insert(0, HERE)
import choreograph as ch  # noqa: E402
import qc as qcmod  # noqa: E402
import motion_targets as mt  # noqa: E402  (GPT geometry reference, audited: numpy only)
import ajian_fusion as af  # noqa: E402  (Ajian MIT: events/check/idle-hand)

FPS = 30
SHOULDER_CM = 38.0  # traj unit = shoulder width -> cm scale

# ---------- quaternion helpers (w, x, y, z) ----------
def qmul(a, b):
    w1, x1, y1, z1 = a; w2, x2, y2, z2 = b
    return np.array([w1*w2-x1*x2-y1*y2-z1*z2, w1*x2+x1*w2+y1*z2-z1*y2,
                     w1*y2-x1*z2+y1*w2+z1*x2, w1*z2+x1*y2-y1*x2+z1*w2])

def qinv(q):
    return np.array([q[0], -q[1], -q[2], -q[3]]) / (q @ q)

def qaxis(axis, ang):
    axis = np.asarray(axis, float); n = np.linalg.norm(axis)
    if n < 1e-9 or abs(ang) < 1e-12:
        return np.array([1.0, 0, 0, 0])
    axis = axis / n
    return np.concatenate([[math.cos(ang / 2)], axis * math.sin(ang / 2)])

def qfromto(a, b):
    a = a / (np.linalg.norm(a) + 1e-12); b = b / (np.linalg.norm(b) + 1e-12)
    d = float(np.clip(a @ b, -1, 1))
    if d > 0.99999:
        return np.array([1.0, 0, 0, 0])
    if d < -0.99999:
        axis = np.cross(a, [1, 0, 0])
        if np.linalg.norm(axis) < 0.1:
            axis = np.cross(a, [0, 1, 0])
        return qaxis(axis, math.pi)
    return qaxis(np.cross(a, b), math.acos(d))

def qslerp(a, b, t):
    if a @ b < 0:
        b = -b
    d = float(np.clip(a @ b, -1, 1))
    if d > 0.9995:
        q = a + t * (b - a); return q / np.linalg.norm(q)
    th = math.acos(d)
    return (math.sin((1 - t) * th) * a + math.sin(t * th) * b) / math.sin(th)

def q_to_euler_zxy(q):
    """Decompose R = Rz * Rx * Ry (BVHLoader multiplies channels in order)."""
    w, x, y, z = q / np.linalg.norm(q)
    R = np.array([
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    # R = Rz(a) Rx(b) Ry(c): R[2,1] = sin(b) ... derive from matrix form
    sb = float(np.clip(R[2, 1], -1, 1))
    b = math.asin(sb)
    if abs(math.cos(b)) > 1e-6:
        a = math.atan2(-R[0, 1], R[1, 1])
        c = math.atan2(-R[2, 0], R[2, 2])
    else:
        a = math.atan2(R[1, 0], R[0, 0]); c = 0.0
    return math.degrees(a), math.degrees(b), math.degrees(c)  # Z, X, Y

# ---------- BVH hierarchy template (Ajian 51 joints) ----------
class Joint:
    def __init__(self, name, offset, parent=None):
        self.name, self.offset, self.parent = name, np.array(offset, float), parent
        self.children = []
        if parent is not None:
            parent.children.append(self)

def parse_bvh_hierarchy(path):
    lines = open(path).read().splitlines()
    joints, stack, i = [], [], 0
    root = None
    while i < len(lines):
        toks = lines[i].strip().split(); i += 1
        if not toks:
            continue
        if toks[0] == 'MOTION':
            break
        if toks[0] in ('ROOT', 'JOINT'):
            name = toks[1]
            # next non-empty: { then OFFSET
            off = None
            while i < len(lines):
                t2 = lines[i].strip().split(); i += 1
                if t2 and t2[0] == 'OFFSET':
                    off = [float(v) for v in t2[1:4]]; break
            parent = stack[-1] if stack else None
            j = Joint(name, off, parent)
            joints.append(j); stack.append(j)
            if root is None:
                root = j
        elif toks[0] == 'End':
            # consume { OFFSET ... }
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
    return root, joints

def write_bvh(path, root, joints, frames, frame_time):
    """frames: list of dict name->(euler_zxy_deg) plus 'hips_pos'."""
    out = ['HIERARCHY']
    def emit(j, depth):
        pad = '  ' * depth
        kind = 'ROOT' if j.parent is None else 'JOINT'
        out.append(f'{pad}{kind} {j.name}')
        out.append(f'{pad}{{')
        out.append(f'{pad}  OFFSET {j.offset[0]:.6f} {j.offset[1]:.6f} {j.offset[2]:.6f}')
        if j.parent is None:
            out.append(f'{pad}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation')
        else:
            out.append(f'{pad}  CHANNELS 3 Zrotation Xrotation Yrotation')
        for c in j.children:
            emit(c, depth + 1)
        if not j.children:
            out.append(f'{pad}  End Site')
            out.append(f'{pad}  {{')
            out.append(f'{pad}    OFFSET 0.000000 4.000000 0.000000')
            out.append(f'{pad}  }}')
        out.append(f'{pad}}}')
    emit(root, 0)
    out.append('MOTION')
    out.append(f'Frames: {len(frames)}')
    out.append(f'Frame Time: {frame_time:.7f}')
    order = [j.name for j in joints]
    for fr in frames:
        vals = []
        px, py, pz = fr['hips_pos']
        vals += [f'{px:.4f}', f'{py:.4f}', f'{pz:.4f}']
        for name in order:
            z, x, y = fr.get(name, (0.0, 0.0, 0.0))
            vals += [f'{z:.4f}', f'{x:.4f}', f'{y:.4f}']
        out.append(' '.join(vals))
    open(path, 'w').write('\n'.join(out) + '\n')

# ---------- music beat estimate (same method as atom-library build) ----------
def estimate_beat(path, sr=22050, hop=512):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vn', '-ac', '1',
                        '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True)
    x = np.frombuffer(p.stdout, dtype=np.float32).astype(np.float64)
    if len(x) < sr:
        return 120.0, 0.0, 0.0
    n = len(x) // hop
    frames = x[:n * hop].reshape(n, hop)
    e = np.log1p(np.mean(frames ** 2, axis=1) * 1e4)
    d = np.diff(np.abs(frames), axis=1)
    hf = np.log1p(np.mean(np.maximum(d, 0) ** 2, axis=1) * 1e4)
    env = np.maximum(np.diff(e, prepend=e[0]), 0) + 0.7 * np.maximum(np.diff(hf, prepend=hf[0]), 0)
    env -= env.mean()
    fps_e = sr / hop
    ac = np.correlate(env, env, 'full')[len(env) - 1:]
    lags = np.arange(len(ac)) / fps_e
    lo, hi = 60 / 180, 60 / 70
    m = (lags >= lo) & (lags <= hi)
    if not m.any() or ac[m].max() <= 0:
        return 120.0, 0.0, 0.0
    lag = lags[m][np.argmax(ac[m])]
    # triplet trap: 129 BPM read as 86 (=129*2/3); if 1.5x tempo has
    # comparable autocorrelation, prefer it (dance music 90-160)
    if 60 / lag < 95:
        lag15 = lag / 1.5
        i15 = int(round(lag15 * fps_e))
        i1 = int(round(lag * fps_e))
        if 0 < i15 < len(ac) and ac[i15] > 0.55 * ac[i1]:
            lag = lag15
    while 60 / lag < 90:
        lag /= 2
    while 60 / lag > 160:
        lag *= 2
    bpm = 60 / lag
    conf = float(ac[m].max() / (ac[0] + 1e-9))
    period = lag * fps_e
    best, best_ph = -1e18, 0.0
    for ph in np.linspace(0, period, 48, endpoint=False):
        idx = np.arange(ph, len(env), period).astype(int)
        s = env[idx].sum()
        if s > best:
            best, best_ph = s, ph
    return float(bpm), float(best_ph / fps_e), conf

# ---------- conversion layer: 2D traj + gesture plan -> BVH frames ----------
# traj frame: 59x2, torso-relative, unit=shoulder width, y down.
# body COCO: 0 nose 3/4 ears 5/6 shoulders(L/R) 7/8 elbows 9/10 wrists
# 11/12 hips 13/14 knees 15/16 ankles; hands 17:38 left, 38:59 right (21 pts)
FINGER_CHAINS = {  # hand landmark chains: thumb,index,middle,ring,little
    'Thumb': (1, 2, 3, 4), 'Index': (5, 6, 7, 8), 'Middle': (9, 10, 11, 12),
    'Ring': (13, 14, 15, 16), 'Little': (17, 18, 19, 20)}
# gesture presets: per-finger curl degrees (proximal, intermediate, distal)
GESTURE_PRESETS = {
    '比心': {'Thumb': (35, 20, 10), 'Index': (40, 45, 30), 'Middle': (85, 95, 60),
             'Ring': (90, 100, 65), 'Little': (90, 100, 65)},
    '托腮': {'Thumb': (15, 10, 5), 'Index': (35, 40, 26), 'Middle': (45, 50, 33),
             'Ring': (55, 60, 40), 'Little': (60, 65, 43)},
    # cheek-rest fist: full curl, thumb folded hard (generic fist
    # thumb 45/55/35 hung long beside the cheek in render)
    '托腮握拳': {'Thumb': (35, 45, 30), 'Index': (75, 100, 65),
                 'Middle': (75, 100, 65), 'Ring': (75, 100, 65),
                 'Little': (72, 98, 64)},
    '比耶': {'Thumb': (55, 40, 25), 'Index': (5, 5, 5), 'Middle': (5, 5, 5),
             'Ring': (95, 105, 70), 'Little': (95, 105, 70)},
    '合掌': {'Thumb': (15, 10, 5), 'Index': (5, 5, 5), 'Middle': (5, 5, 5),
             'Ring': (5, 5, 5), 'Little': (8, 8, 5)},
    '交叉': {'Thumb': (30, 20, 10), 'Index': (20, 25, 15), 'Middle': (25, 30, 15),
             'Ring': (80, 90, 60), 'Little': (85, 95, 60)},
    '挥手': {'Thumb': (10, 8, 5), 'Index': (5, 5, 5), 'Middle': (5, 5, 5),
             'Ring': (8, 8, 5), 'Little': (10, 10, 5)},
    '指天': {'Thumb': (60, 45, 30), 'Index': (3, 3, 3), 'Middle': (95, 105, 70),
             'Ring': (95, 105, 70), 'Little': (95, 105, 70)},
    '猫爪': {'Thumb': (30, 25, 15), 'Index': (55, 65, 45), 'Middle': (55, 65, 45),
             'Ring': (55, 65, 45), 'Little': (55, 65, 45)},
}
NEUTRAL_CURL = (18, 22, 14)
# three fallbacks when gesture classification is uncertain
FALLBACK_PRESETS = {
    '自然张开': {f: (6, 8, 5) for f in FINGER_CHAINS},
    '自然半弯': {f: NEUTRAL_CURL for f in FINGER_CHAINS},
    '握拳': {'Thumb': (45, 55, 35), 'Index': (70, 95, 60),
             'Middle': (72, 98, 62), 'Ring': (72, 98, 62),
             'Little': (70, 95, 60)},
}
OPEN_CURL = (4, 5, 3)
THUMB_FIST_OPPOSITION_DEG = 0.0
# P0: motion semantics separated from hand shape. A motion defines the
# spatial target; hand_shape only picks the finger template.
MOTION_DEFS = {
    # contact semantics are explicit: jaw = palm UP under the jaw,
    # cheek = palm IN against the cheek. Palm normal must oppose the
    # anchor outward normal; validation below auto-flips backhands.
    # cheek-rest is a FIST against the jaw angle / cheek band (user
    # 2026-12-29: open fingers buried in the cheek; generated fist
    # read correctly). Open-finger template + low midline anchor was
    # the burial cause, not the atom.
    '托腮': dict(kind='contact', anchor='jaw', contact_mode='jaw_angle_fist',
                 hand_shape='托腮握拳', gap_cm=0.3),
    '贴脸': dict(kind='contact', anchor='cheek', contact_mode='cheek_palm_in',
                 hand_shape='自然张开', gap_cm=0.2),
    '捧脸': dict(kind='contact', anchor='cheek', contact_mode='cheek_palm_in',
                 hand_shape='自然张开', gap_cm=0.2, both=True),
    '推胸': dict(kind='push_front', hand_shape='自然张开', travel_cm=24.0,
                 chest_cm=3.0, chest_lead_beats=0.125),
}
for _g in GESTURE_PRESETS:
    MOTION_DEFS.setdefault(_g, dict(kind='gesture', hand_shape=_g))
# Jaw-angle fist contact (head-local cm, ax=-1 left / +1 right in
# Ajian +X-own-right space): anchor raised +1.8cm and moved out
# +1.0cm vs the old under-jaw point (7.0,-2.8,4.8) into the jaw
# angle / lower cheek band, so the fist sits beside the cheek
# instead of fingers spearing into it. Back of hand against the
# cheek, palm facing out/forward: face_contact sets palm=-normal,
# so normal points in/up/back. Palm-in fist folded fingers into
# the cheek mesh (signed dist -3.5cm, mesh probe); palm-out folds
# them toward camera, visible. tangent = metacarpal direction.
JAW_CONTACT = dict(anchor=(8.8, -1.2, 6.0), normal=(-0.55, 0.35, -0.75),
                   tangent=(0.20, 1.0, 0.15), pad_len=4.5)
def motion_hand_shape(label):
    d = MOTION_DEFS.get(label)
    return d['hand_shape'] if d else label
# single source of truth for finger caps; JOINT_LIMITS derives from this
FINGER_CAPS = {'Thumb': (50, 70, 60)}
for _f in ('Index', 'Middle', 'Ring', 'Little'):
    FINGER_CAPS[_f] = (75, 100, 65)
# Landing overshoot peak (hark ruling, task C): non-contact atoms
# rebound s=1.06 -> 1.04 -> 1.02 -> 1.0 over the 3 frames after landing.
# Contact atoms (kind='contact': 托腮/贴脸/捧脸) get NO overshoot:
# s is capped at 1.0 in gesture_envelope. Rationale: contact targets
# sit on the face surface, so any extra push along the approach
# normal drives palm/fingers into the face and breaks the
# penetration gate; tangential elasticity is not worth that risk.
# Pipeline order: envelope strength -> finger template interpolation
# (overshoot applied here, capped at ENVELOPE_OVERSHOOT) ->
# link_curl/FINGER_CAPS -> clamp_joint (JOINT_LIMITS). Overshoot is
# therefore applied BEFORE the joint caps, and fist-class templates
# already at/near caps are truncated by them, never past them.
ENVELOPE_OVERSHOOT = 1.06

def smooth(x, k=5):
    if len(x) < k:
        return x
    ker = np.ones(k) / k
    pad = np.pad(x, ((k // 2, k // 2),) + ((0, 0),) * (x.ndim - 1), mode='edge')
    return np.stack([np.convolve(pad[:, j], ker, mode='valid')
                     if x.ndim == 2 else np.convolve(pad, ker, mode='valid')
                     for j in range(x.shape[1])], axis=1) if x.ndim == 2 else x

# calibrated vs atom-library landmarks (out/finger-calibration.json)
# optimum ~1.0 in 2D DIP error, but rendered A/B (out/finger-gain-
# compare.jpg, after curl-axis sign fix) 1.0 over-curls into claw;
# 0.8 keeps gesture readable without twist. PIP x1.1, thumb x0.95.
FINGER_GAINS = {'Thumb': (0.76, 0.76, 0.76), 'Index': (0.8, 0.88, 0.8),
                'Middle': (0.8, 0.88, 0.8), 'Ring': (0.8, 0.88, 0.8),
                'Little': (0.8, 0.88, 0.8)}

def hand_confidence(hand, body_wrist=None):
    """0..1 from landmark validity: finite, non-degenerate segments,
    plausible hand size, wrist near body wrist. Zero landmarks -> 0."""
    hand = np.asarray(hand, dtype=float)
    if hand.shape != (21, 2) or not np.all(np.isfinite(hand)):
        return 0.0
    seg = []
    for chain in FINGER_CHAINS.values():
        pts = [hand[0]] + [hand[i] for i in chain]
        seg += [np.linalg.norm(b - a) for a, b in zip(pts[:-1], pts[1:])]
    seg = np.array(seg)
    if seg.max() < 1e-6 or (seg < 1e-4).mean() > 0.3:
        return 0.0
    size = np.linalg.norm(hand[9] - hand[0])  # wrist->middle MCP
    conf = 1.0
    if size < 0.03 or size > 0.8:
        conf *= 0.3
    conf *= float(np.clip(1.0 - (seg < 0.005).mean(), 0.2, 1.0))
    if body_wrist is not None and np.all(np.isfinite(body_wrist)):
        d = np.linalg.norm(hand[0] - body_wrist)
        if d > 0.35:
            conf *= max(0.1, 1.0 - (d - 0.35))
    return float(np.clip(conf, 0.0, 1.0))

def measured_curl(hand):
    """Per-finger joint curl (deg) from 21 hand landmarks, 2D angles.
    Degenerate/zero segments yield 0 curl, never acos(0)=90 claw."""
    out = {}
    for name, chain in FINGER_CHAINS.items():
        pts = [hand[0]] + [hand[i] for i in chain]
        curls = []
        for k, (a, b, c) in enumerate(zip(pts[:-2], pts[1:-1], pts[2:])):
            v1, v2 = b - a, c - b
            n1, n2 = np.linalg.norm(v1), np.linalg.norm(v2)
            if n1 < 1e-6 or n2 < 1e-6:
                curls.append(0.0)
                continue
            cosang = np.clip(v1 @ v2 / (n1 * n2), -1, 1)
            curls.append(float(np.clip(
                math.degrees(math.acos(cosang)) * FINGER_GAINS[name][k],
                0, FINGER_CAPS[name][k])))
        out[name] = tuple(curls)
    return out

def link_curl(curl, fname):
    """Anti-claw linkage: PIP <= MCP+40, DIP = 0.66*PIP, caps unified."""
    mcp, pip, _dip = curl
    caps = FINGER_CAPS[fname]
    mcp = float(np.clip(mcp, 0, caps[0]))
    pip = float(np.clip(min(pip, mcp + 40.0), 0, caps[1]))
    dip = float(np.clip(0.66 * pip, 0, caps[2]))
    return (mcp, pip, dip)

def conf_weight(conf):
    """Landmark trust: high .75-.90, low .10-.35, occluded 0-.10."""
    if conf >= 0.7:
        return 0.75 + 0.15 * (conf - 0.7) / 0.3
    if conf >= 0.35:
        return 0.10 + 0.25 * (conf - 0.35) / 0.35
    return 0.10 * conf / 0.35

class FingerModulator:
    """Template defines shape; landmark only modulates amplitude s
    along open->template. Low confidence: 1-3f hold-last, 4-9f blend
    to preset, >=10f preset/natural-half. Smoothing + rate limit +
    template hysteresis."""
    def __init__(self):
        self.state = {}  # side -> dict
    def _side(self, side):
        return self.state.setdefault(side, dict(
            s={f: 0.5 for f in FINGER_CHAINS}, template='自然半弯',
            low_streak=0, last_curl=None, palm_sign=0, flip_streak=0,
            held_hand_dir=None))
    def update(self, side, hand, body_wrist, label, strength):
        st = self._side(side)
        conf = hand_confidence(hand, body_wrist)
        meas = measured_curl(hand) if conf > 0 else None
        # template choice with hysteresis: known gesture wins when
        # envelope strong; else fallback by measured openness
        shape = motion_hand_shape(label)
        if (shape in GESTURE_PRESETS or shape in FALLBACK_PRESETS) and strength > 0.25:
            template = shape
        elif conf >= 0.35 and meas is not None:
            mean_curl = np.mean([np.mean(meas[f][:2]) for f in meas])
            cand = ('自然张开' if mean_curl < 18 else
                    '握拳' if mean_curl > 55 else '自然半弯')
            # hysteresis band: keep current fallback unless clearly out
            if st['template'] in FALLBACK_PRESETS and 14 < mean_curl < 62:
                template = st['template'] if cand == '自然半弯' else cand
            else:
                template = cand
        else:
            template = st['template'] if st['template'] in FALLBACK_PRESETS else '自然半弯'
        presets = GESTURE_PRESETS.get(template) or FALLBACK_PRESETS[template]
        if conf < 0.35:
            st['low_streak'] += 1
        else:
            st['low_streak'] = 0
        streak = st['low_streak']
        if streak >= 10:
            template = motion_hand_shape(label) if label in MOTION_DEFS else '自然半弯'
            presets = GESTURE_PRESETS.get(template) or FALLBACK_PRESETS[template]
        out = {}
        for fname in FINGER_CHAINS:
            tmpl = presets[fname]
            if meas is not None and conf >= 0.35:
                denom = max(np.mean(tmpl[:2]), 15.0)
                s_raw = float(np.clip(np.mean(meas[fname][:2]) / denom, 0, 1.4))
                s_lm = float(np.clip(0.8 * s_raw + 0.1, 0.0, 1.15))
            else:
                s_lm = st['s'][fname]
            w = conf_weight(conf)
            s_target = w * s_lm + (1 - w) * max(strength, 0.55)
            if 1 <= streak <= 3:
                s_target = st['s'][fname]  # hold-last
            elif 4 <= streak <= 9:
                a = (streak - 3) / 7.0
                s_target = (1 - a) * st['s'][fname] + a * max(strength, 0.55)
            # contact motions lock the template: landmark confidence
            # otherwise leaves only 10-25% template weight (Claude review)
            is_contact = label in MOTION_DEFS \
                and MOTION_DEFS[label]['kind'] == 'contact' \
                and strength > 0.25
            if is_contact:
                s_target = 1.0
            # smooth + rate limit (max 0.12/frame)
            prev = st['s'][fname]
            s_new = prev + float(np.clip(0.45 * (s_target - prev), -0.12, 0.12))
            if is_contact:
                # no overshoot on the face, even from a previous
                # non-contact rebound still decaying in st['s']
                s_new = min(s_new, 1.0)
            st['s'][fname] = s_new
            # Overshoot must reach the template interpolation (capped
            # at ENVELOPE_OVERSHOOT) so link_curl/FINGER_CAPS and the
            # downstream clamp_joint are what truncate it. The old
            # min(s_new, 1.0) here silently killed the rebound before
            # the caps ever saw it.
            s_eff = min(s_new, ENVELOPE_OVERSHOOT)
            curl = tuple(OPEN_CURL[k] + (tmpl[k] - OPEN_CURL[k]) * s_eff
                         for k in range(3))
            out[fname] = link_curl(curl, fname)
        st['template'] = template
        st['last_curl'] = out
        return out, conf, template, streak

def gesture_envelope(plan, n_frames, bpm):
    """Per-frame (gesture_label, strength): ramp into landing, hold, release.

    Strength peaks at ENVELOPE_OVERSHOOT (1.06) for ~3 frames after
    landing on non-contact atoms; contact atoms are capped at 1.0
    (no overshoot into the face -- see ENVELOPE_OVERSHOOT comment).
    """
    beat_s = 60.0 / bpm
    env = [('未分类', 0.0)] * n_frames
    for atom in plan:
        g = atom.get('gesture', '未分类')
        if g not in MOTION_DEFS:
            continue
        is_contact = MOTION_DEFS[g]['kind'] == 'contact'
        t0 = atom['start_beat'] * beat_s
        t1 = (atom['start_beat'] + atom['beats']) * beat_s
        # fingers form 2 frames before wrist landing (hark timing)
        land = t1 - 0.25 * beat_s - 2.0 / FPS
        for i in range(n_frames):
            t = i / FPS
            if t0 <= t <= t1 + 0.3 * beat_s:
                if t < land:
                    x = max(0.0, min(1.0, (t - t0) / max(land - t0, 1e-6)))
                    s = 1 - (1 - x) ** 3  # ease-out: fast approach, hard stop on beat
                elif t <= t1:
                    # 3-frame overshoot rebound 1.06 -> 1.04 -> 1.02
                    # -> 1.0, non-contact only; contact atoms hold at
                    # exactly 1.0 so the hand never pushes past the
                    # face anchor. Anchored to the first sampled frame
                    # at/after landing so the sampled peak is exactly
                    # 1.06 regardless of BPM phase (the old continuous
                    # 1+0.08*(1-dt/3) sampled anywhere in ~1.05..1.08).
                    # Overshoot is applied before FINGER_CAPS /
                    # clamp_joint downstream, which truncate it.
                    dt_f = i - math.ceil(land * FPS - 1e-9)
                    s = 1.0 if is_contact else 1.0 + (ENVELOPE_OVERSHOOT - 1.0) \
                        * max(0.0, 1 - dt_f / 3.0)
                else:
                    s = max(0.0, 1 - (t - t1) / (0.3 * beat_s))
                if s > env[i][1]:
                    env[i] = (g, float(s))
    return env


# ---------- joint limits (local rotation magnitude, degrees) ----------
# Anatomical caps applied to local quaternions before temporal smoothing.
# Elbow (LowerArm) flexion is >=0 by segment-angle construction; cap 150
# forbids over-flexion, direction alignment cannot hyperextend past 0.
JOINT_LIMITS = [
    ('hips', 30), ('spine', 35), ('chest', 35), ('neck', 50), ('head', 65),
    ('Shoulder', 40), ('UpperArm', 165), ('LowerArm', 150), ('Hand', 80),
    ('UpperLeg', 90), ('LowerLeg', 135), ('Foot', 55), ('Toes', 60),
    ('ThumbMetacarpal', FINGER_CAPS['Thumb'][0]),
    ('ThumbProximal', FINGER_CAPS['Thumb'][1]),
    ('ThumbDistal', FINGER_CAPS['Thumb'][2]),
    ('Proximal', FINGER_CAPS['Index'][0]),
    ('Intermediate', FINGER_CAPS['Index'][1]),
    ('Distal', FINGER_CAPS['Index'][2]),
]
def joint_limit(name):
    for key, lim in JOINT_LIMITS:
        if name == key or name.endswith(key):
            return lim
    return 180

def clamp_joint(q, max_deg):
    """Scale rotation toward identity if its angle exceeds max_deg.
    Returns (q, triggered, excess_deg)."""
    w = float(np.clip(abs(q[0]), 0, 1))
    ang = math.degrees(2 * math.acos(w))
    if ang <= max_deg or ang < 1e-6:
        return q, False, 0.0
    return qslerp(np.array([1.0, 0, 0, 0]), q, max_deg / ang), True, ang - max_deg

# ---------- body collision avoidance (torso SDF ellipsoids) ----------
# Skinning has no collision: the depth heuristic can place wrists /
# fingertips inside the torso. Colliders are ellipsoids sized from the
# white-model mesh cross-sections (cm): hips half-width 16.5, abdomen
# 13.5, chest 15, head 9.5; front surface z ~ +10..12. Points tested:
# elbow, forearm mid, wrist, palm, five fingertips per side. Push-out
# prefers the forward (+Z) exit (hands perform in front of the torso),
# falling back to the ellipsoid gradient for points behind the body.
# Correction moves the wrist target and re-solves the two-bone arm IK
# (elbow pole from the original elbow); hand world orientation and
# finger locals are preserved so gesture shape/readability survive.
# Six ellipsoids re-measured on anime-body v3 underwear mesh
# (74/54/83, 165cm). BVH space is cm, +Z forward; BVH has no
# upperChest joint, its chest joint is the corresponding segment,
# so the chest collider anchors there. Offsets are BVH-space.
COLLIDERS = [  # (name, anchor joint, centre offset cm, radii cm)
    ('hips', 'hips', (0, -6.2, 0), (17.0, 15.0, 10.3)),
    ('lower_abdomen', 'spine', (0, 3.3, 3.4), (13.1, 8.0, 9.4)),
    ('abdomen', 'chest', (0, -3.4, 4.2), (11.8, 16.0, 8.9)),
    ('chest', 'chest', (0, -1.3, 4.2), (11.2, 10.0, 11.3)),
    ('shoulders', 'neck', (0, -5.0, 2.0), (15.5, 8.0, 8.5)),
    # throat/neck: NOT contact-exempt. Without it the jaw-contact wrist
    # sat on the midline in front of the throat (x~-1.8cm rel head)
    # and the forearm crossed the neck (user screenshot 2026-12-29).
    ('neck', 'neck', (0, 4.5, 0.5), (4.8, 6.0, 4.8)),
    ('head', 'head', (0, 7.1, 1.1), (9.2, 12.6, 10.7)),
]
# margins after scan (out/margin-scan.json): suggested x0.75 keeps
# penetration 0/427 with min ellipsoid hover gap 0.87cm (~0.3cm to mesh,
# ellipsoids overhang mesh front by ~0.6cm); x0.5 also 0 but thinner
# safety, 0.3 flat fails (8 penetrating frames).
COLLISION_MARGINS = {'elbow': 1.5, 'upperarm': 1.5, 'forearm': 1.5,
                     'wrist': 1.65, 'palm': 1.05, 'fingertip': 0.9,
                     'fingermid': 0.9}
# distal joint -> fingertip extension, measured per finger on v3 mesh
FINGERTIP_EXT_CM = {'Thumb': 2.86, 'Index': 2.27, 'Middle': 2.48,
                    'Ring': 2.33, 'Little': 1.89}

def qrot(q, v):
    qv = q[1:]
    return v + 2.0 * np.cross(qv, np.cross(qv, v) + q[0] * v)

def q_to_R(q):
    w,x,y,z = q/np.linalg.norm(q)
    return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                     [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                     [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def R_to_q(R):
    return mt.qwxyz(np.asarray(R,float))

def wrist_frame_quat(rest_dir_hand, rest_palm_normal, middle_dir, spread_dir):
    """Full wrist frame (auto-solve, no guessed twist).

    Desired frame: middle-finger direction (wrist->middle MCP) +
    index->little spread direction. Palm normal = cross(spread,
    middle), matching the rest-geometry convention used for
    palm_normal. Returns (world_quat, palm_normal_world, quality)
    or None when the hand is edge-on / degenerate (spread too
    short vs middle length -> normal unreliable, caller holds last).
    """
    m = np.asarray(middle_dir, float); sp = np.asarray(spread_dir, float)
    lm, ls = np.linalg.norm(m), np.linalg.norm(sp)
    if lm < 1e-6 or ls < 1e-6:
        return None
    quality = float(ls / lm)
    if quality < 0.35:  # edge-on palm: spread collapses in 2D
        return None
    m = m / lm
    n = np.cross(sp / ls, m)
    ln = np.linalg.norm(n)
    if ln < 0.35:
        return None
    n = n / ln
    R = mt.palm_rotation(rest_dir_hand, rest_palm_normal, m, n)
    return R_to_q(R), n, quality

def palm_world_normal(world_q_hand, rest_palm_normal):
    return qrot(world_q_hand, np.asarray(rest_palm_normal, float))
# neutral 3D five points (nose, L/R eye, L/R ear), cm, head-local
FACE5_NEUTRAL = np.array([[0,0,4.5],[-3.2,2.2,2.0],[3.2,2.2,2.0],
                          [-7.0,1.0,-1.0],[7.0,1.0,-1.0]], float)
def head_pose_quats(traj):
    """P1: face5 weak-perspective head rotation per frame, smoothed,
    angle-clamped 60deg, hold-last on unreliable fits."""
    out=[]; prev=np.array([1.,0,0,0]); stats=dict(ok=0,held=0,yaw=[],resid=[])
    for i in range(len(traj)):
        b=traj[i,:17]; face=b[[0,1,2,3,4]].copy()
        # face5_weak already flips internally; flipping here too mirrored
        # yaw/roll (input yaw+30 -> output -30, Claude review)
        res=None
        try: res=mt.face5_weak(face, FACE5_NEUTRAL)
        except Exception: res=None
        if res is None or res[1]>0.45:
            q=prev; stats['held']+=1
        else:
            R,resid,cond=res; stats['ok']+=1; stats['resid'].append(resid)
            # gain decomposition: weak-perspective yaw is compressed;
            # amplify yaw x1.6 (cap 35deg), roll x1.3 (cap 20deg),
            # pitch cap 20deg (Claude review)
            f=R@np.array([0,0,1.])
            yaw=float(np.clip(1.6*math.atan2(f[0],f[2]),-0.61,0.61))
            pitch=float(np.clip(math.asin(np.clip(-f[1],-1,1)),-0.35,0.35))
            roll=float(np.clip(1.3*math.atan2(R[1,0],R[1,1]),-0.35,0.35))
            q=qmul(qaxis([0,1,0],yaw),
                   qmul(qaxis([1,0,0],pitch),qaxis([0,0,1],roll)))
            if q@prev<0: q=-q
            q=qslerp(prev,q,0.75); prev=q
            stats['yaw'].append(float(np.degrees(yaw)))
        out.append(q)
    stats['yaw_mean_abs']=round(float(np.mean(np.abs(stats['yaw']))),1) if stats['yaw'] else 0
    stats['yaw_max_abs']=round(float(np.max(np.abs(stats['yaw']))),1) if stats['yaw'] else 0
    stats['resid_mean']=round(float(np.mean(stats['resid'])),3) if stats['resid'] else None
    del stats['yaw'],stats['resid']
    return out,stats
def fk_positions(root, joints, local_q, hips_pos):
    """World positions/quaternions for one frame (BVH cm space)."""
    pos, world_q = {}, {}
    for j in joints:  # BVH order: parents precede children
        if j.parent is None:
            pos[j.name] = np.array(hips_pos, float)
            world_q[j.name] = local_q[j.name]
        else:
            pos[j.name] = pos[j.parent.name] + qrot(world_q[j.parent.name],
                                                     j.offset)
            world_q[j.name] = qmul(world_q[j.parent.name], local_q[j.name])
    return pos, world_q

def collider_set(pos, world_q):
    # oriented ellipsoids: axes follow anchor bone rotation (P1/P2)
    return [(name, pos[anchor] + qrot(world_q[anchor], np.array(off, float)),
             np.array(radii, float), q_to_R(world_q[anchor]))
            for name, anchor, off, radii in COLLIDERS]
def oriented_ellipsoid_push(p, center, radii, R, margin, prefer_forward=True):
    local = R.T @ (np.asarray(p,float)-center)
    push = ellipsoid_push(local, np.zeros(3), radii, margin,
                          prefer_forward=prefer_forward)
    return None if push is None else R @ push

def ellipsoid_push(p, center, radii, margin, prefer_forward=True):
    """Vector pushing p out of the margin-expanded ellipsoid, or None."""
    r = radii + margin
    rel = p - center
    u = rel / r
    d = float(np.linalg.norm(u))
    if d >= 1.0:
        return None
    # gradient step (linearised SDF)
    grad = (rel / (r * r)) / max(d, 1e-6)
    g2 = float(grad @ grad)
    push_grad = (1.0 - d) * grad / g2 if g2 > 1e-12 else np.array([0, 0, 5.0])
    # forward exit: hands belong in front of the torso
    rem = 1.0 - u[0] ** 2 - u[1] ** 2
    push = push_grad
    if rem > 0:
        z_exit = center[2] + r[2] * math.sqrt(rem)
        if z_exit > p[2]:
            push_fwd = np.array([0.0, 0.0, z_exit - p[2]])
            if prefer_forward and p[2] >= center[2] - 3.0 and \
                    np.linalg.norm(push_fwd) <= np.linalg.norm(push_grad) * 1.6 + 3.0:
                push = push_fwd
    n = np.linalg.norm(push)
    if n > 20.0:
        push = push * 20.0 / n
    return push

def hand_test_points(side, pos):
    """(kind, point) list: elbow/forearm/wrist/palm/fingertips."""
    elbow = pos[f'{side}LowerArm']; wrist = pos[f'{side}Hand']
    shoulder = pos[f'{side}UpperArm']
    # segment points too: a straight upper arm/forearm can cut through
    # the torso while both endpoint joints sit outside the ellipsoids
    pts = [('elbow', elbow),
           ('upperarm', shoulder + (elbow - shoulder) * 0.55),
           ('forearm', elbow + (wrist - elbow) / 3),
           ('forearm', elbow + (wrist - elbow) * 2 / 3),
           ('wrist', wrist), ('palm', pos[f'{side}MiddleProximal'])]
    for fname in FINGER_CHAINS:
        distal = pos[f'{side}{fname}Distal']
        mid = pos[f'{side}{fname}Intermediate'] if fname != 'Thumb' \
            else pos[f'{side}ThumbProximal']
        direction = distal - mid
        direction = direction / (np.linalg.norm(direction) + 1e-9)
        # intermediate joint too: fingertip-only checks miss mid-segment
        # penetration (Claude review acceptance)
        pts.append(('fingermid', mid))
        pts.append(('fingertip', distal + direction * FINGERTIP_EXT_CM[fname]))
    return pts

def deepest_push(pts, colliders, margins, skip_head=False):
    """Deepest (largest) push among points; returns (kind, push, depth).
    skip_head: contact hand (weight>0.5) palm/finger points are exempt
    from the head collider, else margin push-out destroys the contact
    (gap 0.4cm << palm margin 1.05cm). Head never uses prefer_forward."""
    best = (None, None, 0.0, None)
    for kind, p in pts:
        for _name, center, radii, R in colliders:
            # wrist included and shoulders too: measured hold gap was
            # 4.33cm with palm/fingertip-only exemption (wrist pushed
            # out of head/shoulders ellipsoids); forearm/elbow still
            # corrected so the arm cannot cut through the torso
            if _name in ('head', 'shoulders') and skip_head and kind in \
                    ('palm', 'fingertip', 'fingermid', 'wrist'):
                continue
            fwd = _name not in ('head', 'neck') and kind not in \
                ('elbow', 'forearm', 'upperarm')
            push = oriented_ellipsoid_push(p, center, radii, R, margins[kind],
                                  prefer_forward=fwd)
            if push is not None and np.linalg.norm(push) > best[2]:
                best = (kind, push, float(np.linalg.norm(push)), _name)
    return best

def penetration_stats(root, joints, local_list, hips_list, skip_map=None):
    """Frames/points inside unexpanded colliders. Contact-exempt
    head palm/finger points (skip_map frame->sides) counted separately:
    the jaw anchor sits inside the head ellipsoid by design."""
    zero = {k: 0.0 for k in COLLISION_MARGINS}
    frames_hit, points_hit, max_depth = 0, 0, 0.0
    exempt_points, exempt_max = 0, 0.0
    for idx, (local_q, hips_pos) in enumerate(zip(local_list, hips_list)):
        pos, world_q = fk_positions(root, joints, local_q, hips_pos)
        colliders = collider_set(pos, world_q)
        hit = False
        skip = (skip_map or {}).get(idx, ())
        for side in ('left', 'right'):
            for kind, p in hand_test_points(side, pos):
                for _n, center, radii, R in colliders:
                    push = oriented_ellipsoid_push(p, center, radii, R, zero[kind])
                    if push is not None:
                        depth = float(np.linalg.norm(push))
                        if _n in ('head', 'shoulders') and side in skip \
                                and kind in ('palm', 'fingertip',
                                             'fingermid', 'wrist'):
                            exempt_points += 1
                            exempt_max = max(exempt_max, depth)
                        else:
                            points_hit += 1; hit = True
                            max_depth = max(max_depth, depth)
                        break
        frames_hit += 1 if hit else 0
    return dict(frames=len(local_list), frames_penetrating=frames_hit,
                points_penetrating=points_hit,
                max_depth_cm=round(max_depth, 2),
                exempt_contact_points=exempt_points,
                exempt_contact_max_depth_cm=round(exempt_max, 2))

def collision_correct_frame(root, joints, by_name, rest_dir, local_q, hips_pos,
                            skip_head_sides=()):
    """Push both hands out of the torso; returns per-side correction cm."""
    corrections = {}
    for side in ('left', 'right'):
        pos, world_q = fk_positions(root, joints, local_q, hips_pos)
        hand_world = world_q[f'{side}Hand'].copy()
        shoulder = pos[f'{side}UpperArm'].copy()
        elbow_t = pos[f'{side}LowerArm'].copy()
        wrist_t = pos[f'{side}Hand'].copy()
        wrist_orig = wrist_t.copy()
        elbow_orig = elbow_t.copy()
        l1 = np.linalg.norm(by_name[f'{side}LowerArm'].offset)
        l2 = np.linalg.norm(by_name[f'{side}Hand'].offset)
        outward = np.array([-1.0, 0, 0]) if side == 'left' \
            else np.array([1.0, 0, 0])  # Ajian +X = own right
        for _ in range(40):  # move wrist/elbow pole; fingers untouched
            pos, world_q = fk_positions(root, joints, local_q, hips_pos)
            colliders = collider_set(pos, world_q)
            pts = hand_test_points(side, pos)
            skip = side in skip_head_sides
            elbow_push = deepest_push([pts[0]], colliders, COLLISION_MARGINS,
                                      skip_head=skip)
            hand_push = deepest_push(pts[1:], colliders, COLLISION_MARGINS,
                                     skip_head=skip)
            if elbow_push[1] is None and hand_push[1] is None:
                break
            if elbow_push[1] is not None:
                # pole push alone loses magnitude (pole is normalised and
                # the elbow sits on a fixed circle); also shift the wrist
                # out+forward so the whole circle leaves the torso.
                # Contact side: wrist is locked to the face anchor, only
                # the elbow pole moves (wrist shift cost 4.35cm gap).
                elbow_t = elbow_t + elbow_push[1] * 1.5
                if not skip:
                    wrist_t = wrist_t + elbow_push[1] * 0.5 \
                        + outward * 0.8 + np.array([0, 0, 0.6])
            if skip:
                # contact wrist is locked to the jaw anchor EXCEPT for
                # the neck/throat collider, which is never exempt:
                # push the wrist out of the throat, biased outward so
                # it leaves laterally under the jaw, not just forward
                neck_push = deepest_push(
                    pts[1:], [c for c in colliders if c[0] == 'neck'],
                    COLLISION_MARGINS, skip_head=False)
                if neck_push[1] is not None:
                    wrist_t = wrist_t + neck_push[1] + outward * 1.0
            elif hand_push[1] is not None:
                wrist_t = wrist_t + hand_push[1]
                if hand_push[0] in ('upperarm', 'forearm'):
                    wrist_t = wrist_t + outward * 0.6 \
                        + np.array([0, 0, 0.5])
            # keep wrist reachable; if the push made it unreachable, the
            # clamp pulls it back toward the torso, so side-shift along
            # the reachable sphere instead of only scaling down
            rel = wrist_t - shoulder
            dist = np.linalg.norm(rel)
            max_d = 0.98 * (l1 + l2)
            if dist > max_d and not skip:
                wrist_t = shoulder + rel * max_d / dist \
                    + outward * 1.2 + np.array([0, 0, 0.8])
                rel = wrist_t - shoulder
                wrist_t = shoulder + rel * max_d / np.linalg.norm(rel)
            # elbow pole: search the full circle around the shoulder-wrist
            # axis for the angle minimising arm-segment penetration,
            # with a small continuity penalty vs the current pole
            axis = wrist_t - shoulder
            axis_n = axis / (np.linalg.norm(axis) + 1e-9)
            d = float(np.clip(np.linalg.norm(axis), abs(l1 - l2) + 0.1,
                              l1 + l2 - 0.1))
            a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
            h = math.sqrt(max(l1 * l1 - a * a, 0.0))
            pole = elbow_t - shoulder
            pole = pole - axis_n * (pole @ axis_n)
            if np.linalg.norm(pole) < 1e-6:
                pole = np.array([0.0, -1.0, -0.3])
                pole = pole - axis_n * (pole @ axis_n)
            pole = pole / np.linalg.norm(pole)
            u = pole
            v = np.cross(axis_n, u)
            centre = shoulder + axis_n * a
            best = None
            for k in range(24):
                th = k * math.pi / 12
                cand_pole = u * math.cos(th) + v * math.sin(th)
                cand = centre + cand_pole * h
                cand_pts = [('elbow', cand),
                            ('upperarm', shoulder + (cand - shoulder) * 0.55),
                            ('forearm', cand + (wrist_t - cand) / 3),
                            ('forearm', cand + (wrist_t - cand) * 2 / 3)]
                score = 0.15 * abs(th if th <= math.pi else th - 2 * math.pi)
                for kind, p in cand_pts:
                    for _n, c, radii, R in colliders:
                        push = oriented_ellipsoid_push(
                            p, c, radii, R, COLLISION_MARGINS[kind],
                            prefer_forward=False)
                        if push is not None:
                            score += float(np.linalg.norm(push)) * 2.0
                if best is None or score < best[0]:
                    best = (score, cand, cand_pole)
            elbow_new = best[1]
            elbow_t = elbow_new.copy()
            # re-solve arm dirs; hand world orientation preserved
            upper_dir = (elbow_new - shoulder) / l1
            lower_dir = (wrist_t - elbow_new)
            lower_dir = lower_dir / (np.linalg.norm(lower_dir) + 1e-9)
            upper_world = qfromto(rest_dir[f'{side}UpperArm'], upper_dir)
            lower_world = qfromto(rest_dir[f'{side}LowerArm'], lower_dir)
            parent_world = world_q[f'{side}Shoulder']
            local_q[f'{side}UpperArm'] = qmul(qinv(parent_world), upper_world)
            local_q[f'{side}LowerArm'] = qmul(qinv(upper_world), lower_world)
            local_q[f'{side}Hand'] = qmul(qinv(lower_world), hand_world)
        pos_end, _ = fk_positions(root, joints, local_q, hips_pos)
        corrections[side] = float(max(
            np.linalg.norm(pos_end[f'{side}Hand'] - wrist_orig),
            np.linalg.norm(pos_end[f'{side}LowerArm'] - elbow_orig)))
    return corrections


def apply_motion_targets(root, joints, by_name, rest_dir, palm_normal,
                         local_list, hips_list, env, traj, bpm,
                         only_contact=False, head_bias=True):
    """P0/P2/P3: spatial targets via public solve_arm IK.
    Contact: head-local anchor, 2mm gap, approach/hold/release by
    envelope weight. Push: both palms +24cm forward, chest +3cm
    leading by 0.125 beat (hips/spine pitch + z shift)."""
    import dance as _self  # joint_limit/ellipsoid_push for mt.solve_arm
    stats = dict(contact_frames=0, contact_solved=0, push_frames=0,
                 push_solved=0, push_travel_cm=[], contact_gap_cm=[],
                 palm_dot=[], palm_flips_fixed=0, palm_backhand_after=0)
    # (frame, side) -> head-collider exemption for collision pass;
    # contact targets recorded for post-collision gap measurement
    skip_map, contact_targets = {}, []
    # lock contact side for the whole segment (per-frame choice can
    # jump hands mid-contact, Claude review)
    locked_side = {}
    _seg_label, _seg_side = None, None
    for _i, (_lab, _str) in enumerate(env):
        _md = MOTION_DEFS.get(_lab)
        if _md and _md['kind'] == 'contact' and _str > 0.02:
            if _lab != _seg_label:
                _nose = traj[_i, 0]
                _seg_side = 'left' if np.linalg.norm(traj[_i, 17] - _nose) \
                    <= np.linalg.norm(traj[_i, 38] - _nose) else 'right'
                _seg_label = _lab
            locked_side[_i] = _seg_side
        else:
            _seg_label, _seg_side = None, None
    prev = {}
    beat_frames = FPS * 60.0 / bpm
    for idx, (local_q, (label, strength)) in enumerate(zip(local_list, env)):
        mdef = MOTION_DEFS.get(label)
        if not mdef or strength <= 0.02 or mdef['kind'] == 'gesture':
            continue
        pos, world_q = fk_positions(root, joints, local_q, hips_list[idx])
        colliders = collider_set(pos, world_q)
        oriented = [(nm, c, R, r) for nm, c, r, R in colliders]
        def solve_side(side, wrist_t, R_hand):
            shoulder = pos[f'{side}UpperArm']
            lengths = (np.linalg.norm(by_name[f'{side}LowerArm'].offset),
                       np.linalg.norm(by_name[f'{side}Hand'].offset))
            guard = mt.arm_guard(shoulder, oriented,
                                 dict(elbow=0.5, upperarm=0.5, forearm=0.5, wrist=0.5))
            sol = mt.solve_arm(_self, side, rest_dir,
                               world_q[f'{side}Shoulder'], shoulder, wrist_t,
                               R_hand, lengths, pos[f'{side}LowerArm'],
                               previous=prev.get(side), extra_cost=guard)
            if sol is None:  # retry without guard (contact near head)
                sol = mt.solve_arm(_self, side, rest_dir,
                                   world_q[f'{side}Shoulder'], shoulder,
                                   wrist_t, R_hand, lengths,
                                   pos[f'{side}LowerArm'], previous=prev.get(side))
            if sol is None:
                # fallback: direction-alignment IK (existing pipeline
                # method) with elbow-circle choice; wrist orientation
                # preserved as world target
                try:
                    elbows = mt.elbow_candidates(
                        shoulder, wrist_t, lengths, pos[f'{side}LowerArm'])
                except Exception:
                    return None
                best = None
                for E in elbows:
                    score = np.linalg.norm(E - pos[f'{side}LowerArm'])
                    for kind, pt in [('elbow', E),
                                     ('forearm', E + (wrist_t - E) / 2)]:
                        for _nm, c, r, R in colliders:
                            push = oriented_ellipsoid_push(
                                pt, c, r, R, 0.5, prefer_forward=False)
                            if push is not None:
                                score += np.linalg.norm(push) * 3
                    if best is None or score < best[0]:
                        best = (score, E)
                E = best[1]
                up_w = qfromto(rest_dir[f'{side}UpperArm'],
                               (E - shoulder) / np.linalg.norm(E - shoulder))
                lo_w = qfromto(rest_dir[f'{side}LowerArm'],
                               (wrist_t - E) / np.linalg.norm(wrist_t - E))
                local_q[f'{side}UpperArm'] = qmul(
                    qinv(world_q[f'{side}Shoulder']), up_w)
                local_q[f'{side}LowerArm'] = qmul(qinv(up_w), lo_w)
                local_q[f'{side}Hand'] = qmul(qinv(lo_w), R_to_q(R_hand))
                return dict(local={}, elbow=E, fallback=True)
            for k, v in sol['local'].items():
                local_q[k] = v
            prev[side] = sol
            return sol
        if mdef['kind'] == 'contact':
            stats['contact_frames'] += 1
            sides = ('left', 'right') if mdef.get('both') else \
                (locked_side.get(idx, 'left'),)
            # cheek-rest bias (not for 捧脸): tilt head 12deg toward the
            # resting hand and turn face slightly away, exposing the
            # rested cheek; applied before reading R_head, then re-FK
            if head_bias and label == '托腮' and len(sides) == 1:
                _ax = -1.0 if sides[0] == 'left' else 1.0
                _w = float(np.clip(strength, 0, 1))
                _w = _w * _w * (3 - 2 * _w)
                th = math.radians(12) * (-_ax) * _w
                local_q['head'] = qmul(local_q['head'],
                    qmul(qaxis([0, 1, 0], th), qaxis([0, 0, 1], th)))
                pos, world_q = fk_positions(root, joints, local_q,
                                            hips_list[idx])
                colliders = collider_set(pos, world_q)
                oriented = [(nm, c, R, r) for nm, c, r, R in colliders]
            R_head = q_to_R(world_q['head'])
            for side in sides:
                sgn = 1.0 if side == 'left' else -1.0  # Ajian +X own right; left cheek -X? verified by anchor sign below
                # character left is -X in Ajian (own right +X)
                ax = -sgn
                if mdef['anchor'] == 'jaw':
                    # Fist at the jaw angle / cheek band (JAW_CONTACT):
                    # anchor up+out from the old under-jaw point,
                    # metacarpals run up along the cheek, curled
                    # fingers fold against the palm beside the cheek
                    # instead of pointing into it.
                    _jc = JAW_CONTACT
                    anchor = np.array([ax * _jc['anchor'][0],
                                       _jc['anchor'][1], _jc['anchor'][2]])
                    normal = np.array([ax * _jc['normal'][0],
                                       _jc['normal'][1], _jc['normal'][2]])
                    tangent = np.array([ax * _jc['tangent'][0],
                                        _jc['tangent'][1], _jc['tangent'][2]])
                    pad_len = _jc['pad_len']
                else:
                    anchor = np.array([ax * 7.6, 2.5, 3.5])
                    normal = np.array([ax * 0.85, 0.0, 0.5])
                    tangent = np.array([0.0, 1.0, 0.25])
                    pad_len = 7.5
                pad_local = rest_dir[f'{side}Hand'] * pad_len
                wrist_t, R_hand, pad_t = mt.face_contact(
                    pos['head'], R_head, anchor, normal, pad_local,
                    rest_dir[f'{side}Hand'], palm_normal[side], tangent,
                    gap_cm=mdef['gap_cm'])
                w = float(np.clip(strength, 0, 1))
                w = w * w * (3 - 2 * w)  # smoothstep approach/release
                cur_wrist = pos[f'{side}Hand']
                # approach arc: bulge forward mid-blend so the wrist
                # path does not cut through chest/abdomen ellipsoids
                blend_wrist = cur_wrist * (1 - w) + wrist_t * w \
                    + np.array([0, 0, 6.0 * math.sin(math.pi * w)])
                cur_R = q_to_R(world_q[f'{side}Hand'])
                blend_R = q_to_R(qslerp(R_to_q(cur_R), R_to_q(R_hand), w))
                if solve_side(side, blend_wrist, blend_R) is not None:
                    stats['contact_solved'] += 1
                    # Acceptance: palm normal must oppose anchor outward
                    # normal (jaw palm-up / cheek palm-in). Dot >= 0 is
                    # a backhand (hand reversed, fingers into face):
                    # auto-flip 180deg around the finger tangent axis,
                    # which keeps middle-finger direction and wrist
                    # position, reversing palm and thumb side.
                    if w > 0.5:
                        _pos2, _wq2 = fk_positions(root, joints, local_q,
                                                   hips_list[idx])
                        _desired = -(R_head @ (normal / np.linalg.norm(normal)))
                        _pn = palm_world_normal(_wq2[f'{side}Hand'],
                                                palm_normal[side])
                        _dot = float(_pn @ _desired)
                        if _dot < 0:
                            _tang = R_head @ (tangent / np.linalg.norm(tangent))
                            _flip = qaxis(_tang, math.pi)
                            _hand_w = qmul(_flip, _wq2[f'{side}Hand'])
                            local_q[f'{side}Hand'] = qmul(
                                qinv(_wq2[f'{side}LowerArm']), _hand_w)
                            stats['palm_flips_fixed'] += 1
                            _pos2, _wq2 = fk_positions(
                                root, joints, local_q, hips_list[idx])
                            _pn = palm_world_normal(_wq2[f'{side}Hand'],
                                                    palm_normal[side])
                            _dot = float(_pn @ _desired)
                        stats['palm_dot'].append(round(_dot, 3))
                        if _dot < 0:
                            stats['palm_backhand_after'] += 1
                    # gap measured after collision correction (caller);
                    # record target + exemption for the contact hand
                    contact_targets.append((idx, side, pad_t, pad_local))
                    if w > 0.5:
                        skip_map.setdefault(idx, set()).add(side)
        elif mdef['kind'] == 'push_front' and not only_contact:
            stats['push_frames'] += 1
            # chest leads: profile shifted earlier by 0.125 beat
            lead_idx = min(idx + int(round(mdef['chest_lead_beats'] * beat_frames)),
                           len(env) - 1)
            chest_w = env[lead_idx][1] if env[lead_idx][0] == '推胸' else strength
            # spine pitch forward + hips z: chest translation ~3cm
            pitch = math.radians(6.0) * chest_w
            local_q['spine'] = qmul(local_q['spine'], qaxis([1, 0, 0], pitch))
            local_q['chest'] = qmul(local_q['chest'], qaxis([1, 0, 0], -pitch * 0.6))
            hx, hy, hz = hips_list[idx]
            hips_list[idx] = (hx, hy, hz + mdef['chest_cm'] * chest_w * 0.5)
            pos, world_q = fk_positions(root, joints, local_q, hips_list[idx])
            for side in ('left', 'right'):
                cur = pos[f'{side}Hand']
                # palms face camera: hand dir up, palm normal +Z
                R_hand = mt.palm_rotation(rest_dir[f'{side}Hand'],
                                          palm_normal[side],
                                          np.array([0, 1.0, 0.15]),
                                          np.array([0, 0, 1.0]))
                travel = mdef['travel_cm'] * strength
                # start from chest-front base: pull wrist to front of chest
                base = pos['chest'] + np.array(
                    [(-11 if side == 'left' else 11), -2.0, 16.0])
                wrist_t = base * strength + cur * (1 - strength) \
                    + np.array([0, 0, travel * strength])
                sol = None
                for scale in (1.0, 0.85, 0.7, 0.55):
                    wt = cur + (wrist_t - cur) * scale
                    sol = solve_side(side, wt, R_hand)
                    if sol is not None:
                        stats['push_solved'] += 1
                        pos2, _ = fk_positions(root, joints, local_q, hips_list[idx])
                        stats['push_travel_cm'].append(round(float(
                            pos2[f'{side}Hand'][2] - pos['chest'][2]), 1))
                        break
    if stats['push_travel_cm']:
        stats['push_z_from_chest_max'] = max(stats['push_travel_cm'])
    if stats['palm_dot']:
        stats['palm_dot_min'] = min(stats['palm_dot'])
        stats['palm_dot_mean'] = round(float(np.mean(stats['palm_dot'])), 3)
    return stats, skip_map, contact_targets


def contact_finger_acceptance(root, joints, local_list, hips_list, env,
                              contact_targets):
    """Post-collision contact acceptance (hold frames only).

    Per phalanx segment of the contact hand, sample points and test
    against the oriented head ellipsoid (mesh proxy, same radii as
    COLLIDERS head):
    - visibility ratio: length-weighted fraction of samples outside
      the ellipsoid or in front of its front surface (camera +Z in
      head-local space). Buried fingers score low even when the pad
      gap reads 0 -- pad-gap-only acceptance missed the 2026-12-29
      fingers-in-cheek failure. Targets (柔诗 review): overall
      >=0.60, index/middle median >=0.70.
    - phalanx signed distance: approx ellipsoid SDF per sample,
      negative = inside. Reports min / p5 over hold frames.
    """
    head_off = np.array([0, 7.1, 1.1]); head_r = np.array([9.2, 12.6, 10.7])
    hold = {}
    for idx, side, _pad_t, _pad_local in contact_targets:
        if env[idx][1] >= 0.99:
            hold.setdefault(idx, set()).add(side)
    vis = {f: [] for f in FINGER_CHAINS}
    dists = []
    for idx, sides in sorted(hold.items()):
        pos, world_q = fk_positions(root, joints, local_list[idx],
                                    hips_list[idx])
        R_head = q_to_R(world_q['head'])
        for side in sides:
            for fname in FINGER_CHAINS:
                segs = ('Metacarpal', 'Proximal', 'Distal') if fname == 'Thumb' \
                    else ('Proximal', 'Intermediate', 'Distal')
                chain = [pos[f'{side}{fname}{s}'] for s in segs]
                d = chain[-1] - chain[-2]
                chain.append(chain[-1] + d / (np.linalg.norm(d) + 1e-9)
                             * FINGERTIP_EXT_CM[fname])
                seen = total = 0.0
                for a, b in zip(chain[:-1], chain[1:]):
                    seg_len = float(np.linalg.norm(b - a))
                    for t in (0.125, 0.375, 0.625, 0.875):
                        p = R_head.T @ (a + (b - a) * t - pos['head'])
                        rel = p - head_off
                        u = rel / head_r
                        f = float(np.linalg.norm(u))
                        grad = rel / (head_r ** 2) / max(f, 1e-9)
                        dists.append((f - 1.0) / max(np.linalg.norm(grad), 1e-9))
                        rem = 1.0 - u[0] ** 2 - u[1] ** 2
                        front = head_off[2] + head_r[2] * math.sqrt(rem) \
                            if rem > 0 else -1e9
                        total += seg_len / 4
                        if f >= 1.0 or p[2] >= front:
                            seen += seg_len / 4
                if total > 0:
                    vis[fname].append(seen / total)
    if not dists:
        return dict(hold_frames=0)
    per_finger = {f: round(float(np.median(v)), 3) if v else None
                  for f, v in vis.items()}
    all_vis = [x for v in vis.values() for x in v]
    im = vis['Index'] + vis['Middle']
    dists = np.array(dists)
    return dict(
        hold_frames=len(hold),
        finger_visibility_overall=round(float(np.mean(all_vis)), 3),
        finger_visibility_index_middle_median=round(float(np.median(im)), 3),
        finger_visibility_per_finger_median=per_finger,
        visibility_pass=bool(np.mean(all_vis) >= 0.60
                             and np.median(im) >= 0.70),
        phalanx_head_dist_min_cm=round(float(dists.min()), 2),
        phalanx_head_dist_p5_cm=round(float(np.percentile(dists, 5)), 2),
        phalanx_inside_frac=round(float((dists < 0).mean()), 3))

def traj_to_bvh_frames(traj, plan, bpm, root, joints, collision=True, demo_motion=False,
                       ajian_events=True):
    """IK by segment-direction alignment in Ajian coords (+X own right,
    +Y up, +Z forward). Depth is heuristic: hands forward of torso."""
    by_name = {j.name: j for j in joints}
    # rest world positions (identity rotations)
    rest_pos = {}
    def fk_rest(j, parent_pos):
        p = parent_pos + j.offset
        rest_pos[j.name] = p
        for c in j.children:
            fk_rest(c, p)
    fk_rest(root, np.zeros(3))
    rest_dir = {}
    for j in joints:
        if j.children:
            # hand direction = middle-finger metacarpal, not index (index
            # offset carries lateral spread and skews wrist twist)
            child = j.children[0]
            if j.name in ('leftHand', 'rightHand'):
                child = by_name[f'{j.name[:-4]}MiddleProximal']
            d = rest_pos[child.name] - rest_pos[j.name]
            rest_dir[j.name] = d / (np.linalg.norm(d) + 1e-9)
    # leaf joints (finger distals): inherit parent segment direction;
    # a default (0,-1,0) tilts the distal curl axis ~35deg sideways
    for j in joints:
        if j.name not in rest_dir and j.parent is not None \
                and j.parent.name in rest_dir:
            rest_dir[j.name] = rest_dir[j.parent.name]
    # palm normal per side from rest geometry: BVH rest is A-pose, fingers
    # point diagonally down, finger spread runs along Z, palms face the
    # thighs. cross(index-little spread, middle dir) gives the normal;
    # orient it toward the body centre (left +X, right -X). The old
    # cross(dir, +Z) axis lies IN the palm plane (= abduction axis), so
    # "curl" flipped fingertips sideways (57deg lateral at 123deg total,
    # zero palm-ward component) -- the fingertip eversion users see.
    palm_normal = {}
    for side in ('left', 'right'):
        spread = (rest_pos[f'{side}IndexProximal']
                  - rest_pos[f'{side}LittleProximal'])
        n = np.cross(spread, rest_dir[f'{side}MiddleProximal'])
        n = n / (np.linalg.norm(n) + 1e-9)
        if (side == 'left') != (n[0] > 0):
            n = -n
        palm_normal[side] = n

    n = len(traj)
    B = traj[:, :17]
    # torso centre reference per frame (shoulder/hip midpoint ~ origin)
    sway = smooth((B[:, 11] + B[:, 12]) / 2, 7)  # hip centre x/y (shoulder widths)
    env = gesture_envelope(plan, n, bpm)
    if demo_motion:  # validation segment: cheek contact then push-front
        env = list(env)
        for i in range(n):
            if 8 <= i < 55:
                env[i] = ('托腮', float(np.clip((i-8)/14,0,1)) if i<40 else float(np.clip((55-i)/12,0,1)))
            elif 62 <= i < 118:
                u=(i-62)/56
                env[i] = ('推胸', float(mt.push_profile([i],[62,86,92,118])[0]))
    head_quats, head_stats = head_pose_quats(traj)
    # hand identity tracking: lock left/right at segment start, never
    # swap on crossing; reassign only if swapped assignment is clearly
    # better vs previous wrists + body wrists (hysteresis margin)
    traj = traj.copy()
    swaps_prevented = 0
    prev_wrists = None
    for i in range(n):
        lh0, rh0 = traj[i, 17:38].copy(), traj[i, 38:59].copy()
        bw_l, bw_r = traj[i, 9], traj[i, 10]
        if prev_wrists is not None:
            keep = (np.linalg.norm(lh0[0] - prev_wrists[0]) +
                    np.linalg.norm(rh0[0] - prev_wrists[1]) +
                    0.5 * (np.linalg.norm(lh0[0] - bw_l) +
                           np.linalg.norm(rh0[0] - bw_r)))
            swap = (np.linalg.norm(rh0[0] - prev_wrists[0]) +
                    np.linalg.norm(lh0[0] - prev_wrists[1]) +
                    0.5 * (np.linalg.norm(rh0[0] - bw_l) +
                           np.linalg.norm(lh0[0] - bw_r)))
            if swap + 0.08 < keep:
                traj[i, 17:38], traj[i, 38:59] = rh0, lh0
                swaps_prevented += 1
        prev_wrists = (traj[i, 17].copy(), traj[i, 38].copy())
    modulator = FingerModulator()
    finger_stats = dict(conf=[], templates={}, low_hold_frames=0,
                        claw_before=0, claw_after=0, finger_frames=0,
                        swaps_prevented=swaps_prevented, palm_flip_holds=0)
    palm_state = {'left': [0, 0, None], 'right': [0, 0, None]}

    def to3d(p2, z=0.0):
        # image x right = character left; Ajian +X = own right -> negate x
        return np.array([-p2[0] * SHOULDER_CM, -p2[1] * SHOULDER_CM, z])

    # contact side locked per segment (same rule as
    # apply_motion_targets): only that hand takes the contact
    # template -- applying fist to both hands made the free hand a
    # claw with thumb hanging (2026-12-29 fistfix render)
    contact_side = {}
    _seg_label, _seg_side = None, None
    for _i, (_lab, _str) in enumerate(env):
        _md = MOTION_DEFS.get(_lab)
        if _md and _md['kind'] == 'contact' and _str > 0.02 \
                and not _md.get('both'):
            if _lab != _seg_label:
                _nose = traj[_i, 0]
                _seg_side = 'left' if np.linalg.norm(traj[_i, 17] - _nose) \
                    <= np.linalg.norm(traj[_i, 38] - _nose) else 'right'
                _seg_label = _lab
            contact_side[_i] = _seg_side
        else:
            _seg_label, _seg_side = None, None
    raw_local, hips_list = [], []
    limit_stats = {}
    for i in range(n):
        b = B[i]
        lh, rh = traj[i, 17:38], traj[i, 38:59]
        hip_mid = (b[11] + b[12]) / 2
        sh_mid = (b[5] + b[6]) / 2
        # target segment directions (world, Ajian coords)
        def seg(p_from, p_to, z_from=0.0, z_to=0.0):
            v = to3d(p_to, z_to) - to3d(p_from, z_from)
            return v / (np.linalg.norm(v) + 1e-9)
        # hand depth heuristic: closer to face/centre -> more forward
        def hand_z(hand_root):
            d = np.linalg.norm(hand_root - sh_mid)
            return float(np.clip(26 - 18 * d, 4, 26))
        zl, zr = hand_z(lh[0]), hand_z(rh[0])
        dirs = {
            'hips': seg(hip_mid, (hip_mid + sh_mid) / 2),
            'spine': seg((hip_mid + sh_mid) / 2, sh_mid),
            'chest': seg(sh_mid, sh_mid + (b[0] - sh_mid) * 0.4),
            'neck': seg(sh_mid, b[0]),
            'head': seg(b[0], b[0] + np.array([0, -0.35])),
            'leftShoulder': seg(sh_mid, b[5]),
            'rightShoulder': seg(sh_mid, b[6]),
            'leftUpperArm': seg(b[5], b[7], 0, zl * 0.4),
            'leftLowerArm': seg(b[7], lh[0], zl * 0.4, zl),
            'leftHand': seg(lh[0], lh[9], zl, zl + 4),  # refined below
            'rightUpperArm': seg(b[6], b[8], 0, zr * 0.4),
            'rightLowerArm': seg(b[8], rh[0], zr * 0.4, zr),
            'rightHand': seg(rh[0], rh[9], zr, zr + 4),
            # legs: source videos are half-body, knee/ankle landmarks are
            # garbage; keep standing legs, groove comes from hips sway/bounce
        }
        # Wrist auto-solve: full palm frame from landmarks, replacing
        # qfromto direction-only alignment (twist was guessed by the
        # shortest arc -> palm randomly reversed, fingers into face).
        # Middle direction = wrist->middle MCP (9); spread =
        # index MCP (5) -> little MCP (17); palm normal =
        # cross(spread, middle). Edge-on/degenerate frames hold the
        # last good wrist quat; a normal sign flip is only accepted
        # after 4 consecutive consistent frames (real palm turn).
        wrist_q = {}
        for side, hand in (('left', lh), ('right', rh)):
            key = f'{side}Hand'
            z = zl if side == 'left' else zr
            middle = to3d(hand[9], z + 4) - to3d(hand[0], z)
            spread = to3d(hand[5], z) - to3d(hand[17], z)  # index - little, Ajian coords
            res = wrist_frame_quat(rest_dir[key], palm_normal[side],
                                   middle, spread)
            if res is None:
                if palm_state[side][2] is not None:
                    wrist_q[key] = palm_state[side][2]
                    finger_stats['palm_flip_holds'] += 1
                continue
            q_w, n_w, _qual = res
            sign = int(np.sign(n_w[2])) or palm_state[side][0]
            if palm_state[side][0] and sign != palm_state[side][0]:
                palm_state[side][1] += 1
                if palm_state[side][1] < 4 and palm_state[side][2] is not None:
                    wrist_q[key] = palm_state[side][2]
                    finger_stats['palm_flip_holds'] += 1
                    continue
            palm_state[side] = [sign, 0, q_w]
            wrist_q[key] = q_w
        # world quaternions top-down, then local = parent^-1 * world
        world_q, local_q = {}, {}
        head_target = head_quats[i]
        def solve(j):
            if j.name in ('neck','head'):
                chest_w = world_q['chest']
                rel = qmul(qinv(chest_w), head_target)
                if j.name == 'neck':
                    qn = qslerp(np.array([1.,0,0,0]), rel, 0.35)  # neck 35%
                    wq = qmul(chest_w, qn)
                else:
                    wq = head_target  # head carries remaining 65%
                world_q[j.name]=wq
                pq = world_q[j.parent.name]
                local_q[j.name]=qmul(qinv(pq),wq)
                for c in j.children: solve(c)
                return
            if j.name in wrist_q:
                wq = wrist_q[j.name]
            elif j.name in dirs and j.name in rest_dir:
                wq = qfromto(rest_dir[j.name], dirs[j.name])
            elif j.parent is not None and j.parent.name in world_q:
                wq = world_q[j.parent.name]
            else:
                wq = np.array([1.0, 0, 0, 0])
            # damp torso/head so sway reads as groove, not puppet snap
            if j.name in ('hips', 'spine', 'chest'):
                wq = qslerp(np.array([1.0, 0, 0, 0]), wq, 0.55)
            world_q[j.name] = wq
            pq = world_q[j.parent.name] if j.parent is not None else np.array([1.0, 0, 0, 0])
            local_q[j.name] = qmul(qinv(pq), wq)
            for c in j.children:
                solve(c)
        solve(root)
        # fingers: template shape, landmark modulation only
        label, strength = env[i]
        for side, hand in (('left', lh), ('right', rh)):
            bw = b[9] if side == 'left' else b[10]
            side_label, side_strength = label, strength
            if i in contact_side and contact_side[i] != side:
                side_label, side_strength = '未分类', 0.0
            curls, conf, tmpl_name, streak = modulator.update(
                side, hand, bw, side_label, side_strength)
            finger_stats['conf'].append(round(conf, 3))
            finger_stats['templates'][tmpl_name] = \
                finger_stats['templates'].get(tmpl_name, 0) + 1
            if 1 <= streak <= 3:
                finger_stats['low_hold_frames'] += 1
            meas = measured_curl(hand)
            for fname in FINGER_CHAINS:
                finger_stats['finger_frames'] += 1
                if meas[fname][1] > meas[fname][0] + 40:
                    finger_stats['claw_before'] += 1
                curl = curls[fname]
                if curl[1] > curl[0] + 40:
                    finger_stats['claw_after'] += 1
                segs = ('Metacarpal', 'Proximal', 'Distal') if fname == 'Thumb' \
                    else ('Proximal', 'Intermediate', 'Distal')
                for k, segname in enumerate(segs):
                    jname = f'{side}{fname}{segname}'
                    j = by_name.get(jname)
                    if j is None:
                        continue
                    # curl hinge axis = cross(finger dir, palm_normal).
                    # In BVH space cross(palm_normal, dir) curls into the
                    # palm, but the render retarget mirrors (delta y/z
                    # negated), reversing rotation sense; probe renders
                    # out/fingeraxis-candidates.jpg: cross(dir, palm_n)
                    # curls both hands into the palm with zero lateral
                    # deviation, the opposite sign renders fingers
                    # straight (twist), old cross(dir,+Z) flips sideways.
                    # Thumb uses the same palm normal, so its rotated
                    # curl plane follows its diagonal rest direction.
                    # Distal inherits the intermediate direction (leaf
                    # joints), keeping its hinge parallel to PIP hinge.
                    d = rest_dir.get(jname, np.array([0, -1.0, 0]))
                    axis = np.cross(d, palm_normal[side])
                    if np.linalg.norm(axis) < 0.1:
                        axis = np.array([0, 0, 1.0])
                    local_q[jname] = qaxis(axis, math.radians(curl[k]))
                    if fname == 'Thumb' and segname == 'Metacarpal' \
                            and tmpl_name in ('托腮握拳', '握拳'):
                        # thumb opposition: curl alone leaves the thumb
                        # hanging as a long hook beside the fist;
                        # rotate the metacarpal across the palm
                        local_q[jname] = qmul(
                            qaxis(rest_dir[f'{side}Hand'],
                                  math.radians(THUMB_FIST_OPPOSITION_DEG)),
                            local_q[jname])
                    world_q[jname] = qmul(world_q[j.parent.name], local_q[jname])
        # joint-limit clamp, then temporal smoothing (anti-jitter)
        for name in list(local_q):
            q2, hit, excess = clamp_joint(local_q[name], joint_limit(name))
            if hit:
                local_q[name] = q2
                st = limit_stats.setdefault(name, [0, 0.0])
                st[0] += 1; st[1] = max(st[1], excess)
        bounce = -sway[i][1] * SHOULDER_CM * 0.35
        hips_pos = (-sway[i][0] * SHOULDER_CM * 0.6,
                    92.0 + float(np.clip(bounce, -4, 4)), 0.0)
        raw_local.append(local_q)
        hips_list.append(hips_pos)
    # temporal smoothing (anti-jitter), as before
    def smooth_seq(seq, alpha, only=None):
        prev, out = {}, []
        for local_q in seq:
            cur = dict(local_q)
            for name, q in cur.items():
                if name in prev and (only is None or name in only):
                    cur[name] = qslerp(prev[name], q, alpha)
            prev = cur
            out.append(cur)
        return out
    local_list = smooth_seq(raw_local, 0.65)
    # Ajian fusion event layer: look (gaze leads, head lags, tilt
    # follows) / nod / blink / breath-sway idle + free-hand delayed
    # response. Applied BEFORE motion targets so contact solving
    # sees the final head; blink/gaze go to the expr sidecar track.
    ajian_stats, expr_sidecar = None, None
    if ajian_events:
        _side_at = lambda t: contact_side.get(int(t * FPS))
        _ev = af.auto_events(n / FPS, bpm=bpm, contact_side_at=_side_at)
        _ch = af.compile_events(n, FPS, _ev)
        _idle = af.idle_weights_from_wrist_speed(
            root, joints, local_list, hips_list, fps=FPS,
            contact_side=contact_side)
        ajian_stats = af.apply_events(local_list, hips_list, _ch, fps=FPS,
                                      idle_weight=_idle)
        ajian_stats['events'] = len(_ev)
        expr_sidecar = af.expr_track(_ch, fps=FPS)
    motion_stats, contact_skip, contact_targets = apply_motion_targets(
        root, joints, by_name, rest_dir, palm_normal, local_list,
        hips_list, env, traj, bpm)
    motion_stats['head'] = head_stats
    collision_stats = None
    if collision:
        before = penetration_stats(root, joints, local_list, hips_list,
                                   skip_map=contact_skip)
        wrist_before = []
        for local_q, hips_pos in zip(local_list, hips_list):
            pos0, _ = fk_positions(root, joints, local_q, hips_pos)
            wrist_before.append({s: pos0[f'{s}Hand'].copy()
                                 for s in ('left', 'right')})
        arm_joints = {f'{s}{j}' for s in ('left', 'right')
                      for j in ('UpperArm', 'LowerArm', 'Hand')}
        corr = []
        # correct -> light arm smoothing -> correct again: smoothing can
        # lag a pushed-out wrist back into the torso, final pass fixes it
        for rnd in range(5):
            corr = []
            for idx, local_q in enumerate(local_list):
                c = collision_correct_frame(
                    root, joints, by_name, rest_dir, local_q, hips_list[idx],
                    skip_head_sides=contact_skip.get(idx, ()))
                corr.append(c)
            if rnd < 4:
                prev = {}
                for idx, local_q in enumerate(local_list):
                    for name in arm_joints:
                        side = 'left' if name.startswith('left') else 'right'
                        if name in prev and corr[idx][side] > 0.05:
                            local_q[name] = qslerp(prev[name], local_q[name], 0.85)
                    prev = dict(local_q)
        after = penetration_stats(root, joints, local_list, hips_list,
                                  skip_map=contact_skip)
        disp = []
        for idx, (local_q, hips_pos) in enumerate(zip(local_list, hips_list)):
            pos1, _ = fk_positions(root, joints, local_q, hips_pos)
            disp.append({s: float(np.linalg.norm(
                pos1[f'{s}Hand'] - wrist_before[idx][s]))
                for s in ('left', 'right')})
        flat = np.array([c[s] for c in disp for s in ('left', 'right')])
        large = [dict(frame=i, t_s=round(i / FPS, 2), side=s,
                      correction_cm=round(c[s], 1))
                 for i, c in enumerate(disp) for s in ('left', 'right')
                 if c[s] > 8.0]
        # frame-to-frame correction jump (jitter introduced by push-out)
        jumps = [abs(disp[i][s] - disp[i - 1][s])
                 for i in range(1, len(disp)) for s in ('left', 'right')]
        collision_stats = dict(
            before=before, after=after,
            corrected_side_frames=int((flat > 0.05).sum()),
            correction_cm_mean=round(float(flat.mean()), 2),
            correction_cm_p95=round(float(np.percentile(flat, 95)), 2),
            correction_cm_max=round(float(flat.max()), 2),
            correction_jump_cm_max=round(float(max(jumps, default=0.0)), 2),
            large_corrections=large)
    # contact gap AFTER collision correction (pre-collision numbers do
    # not describe the rendered result, Claude review)
    _gaps, _hold = [], []
    for _idx, _side, _pad_t, _pad_local in contact_targets:
        _pos, _wq = fk_positions(root, joints, local_list[_idx],
                                 hips_list[_idx])
        # intended pad point (wrist + hand rotation @ pad_local), not
        # the MiddleProximal joint whose offset differs from pad_len
        _pad_now = _pos[f'{_side}Hand'] + qrot(_wq[f'{_side}Hand'],
                                               _pad_local)
        _g = float(np.linalg.norm(_pad_now - _pad_t))
        _gaps.append(round(_g, 2))
        if env[_idx][1] >= 0.99:
            _hold.append(round(_g, 2))
    motion_stats['contact_gap_cm'] = _gaps
    motion_stats['contact_gap_hold_cm'] = _hold
    if _hold:
        motion_stats['contact_gap_hold_p95_cm'] = round(
            float(np.percentile(_hold, 95)), 2)
        motion_stats['contact_gap_hold_mean_cm'] = round(
            float(np.mean(_hold)), 2)
    motion_stats['contact_acceptance'] = contact_finger_acceptance(
        root, joints, local_list, hips_list, env, contact_targets)
    frames = []
    for local_q, hips_pos in zip(local_list, hips_list):
        frame = {name: q_to_euler_zxy(q) for name, q in local_q.items()}
        frame['hips_pos'] = hips_pos
        frames.append(frame)
    conf_arr = np.array(finger_stats.pop('conf')) if finger_stats['conf'] else np.array([0.0])
    finger_stats['conf_mean'] = round(float(conf_arr.mean()), 3)
    finger_stats['conf_low_frac'] = round(float((conf_arr < 0.35).mean()), 3)
    finger_stats['motion'] = motion_stats
    finger_stats['ajian_events'] = ajian_stats
    finger_stats['expr_track'] = expr_sidecar
    return frames, env, limit_stats, collision_stats, finger_stats

# ---------- CLI ----------
def load_weights(arg):
    if not arg:
        return None
    presets = json.load(open(os.path.join(ATOM_DIR, 'weights-presets.json')))
    if arg in presets:
        return presets[arg]
    if os.path.exists(arg):
        return json.load(open(arg))
    return json.loads(arg)

def render_bvh(bvh_rel, frames_dir, fps=FPS, white=False, cam='full',
               width=720, height=1280, jobs=1, n_frames=None,
               camera='static', bpm=120.0, vrm='Mika.vrm'):
    server = subprocess.Popen([sys.executable, '-m', 'http.server', '8931'],
                              cwd=HERE, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL)
    try:
        time.sleep(1.0)
        if vrm.endswith('.glb'):
            # GLB white models have no VRM humanoid; render via tripo.html
            # (soft-body + exprtrack), not the VRM index.html.
            stem = os.path.splitext(os.path.basename(bvh_rel))[0]
            expr = f'&exprtrack=../out/{stem}-expr.json' if os.path.exists(
                os.path.join(HERE, 'out', f'{stem}-expr.json')) else ''
            url = (f'http://127.0.0.1:8931/render/tripo.html'
                   f'?glb=../{vrm}&bvh={bvh_rel}&bg=8a8f98{expr}'
                   f'&cam={cam}&w={width}&h={height}&cammove={camera}&bpm={bpm:.2f}')
        else:
            url = (f'http://127.0.0.1:8931/render/index.html'
                   f'?vrm=../{vrm}&bvh={bvh_rel}&white={1 if white else 0}'
                   f'&cam={cam}&w={width}&h={height}&cammove={camera}&bpm={bpm:.2f}')
        if jobs > 1 and n_frames:
            per = math.ceil(n_frames / jobs)
            procs = [subprocess.Popen(
                ['node', 'render/shoot.mjs', url, frames_dir, str(fps),
                 str(i * per), str(min(per, n_frames - i * per)),
                 str(width), str(height)],
                cwd=HERE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True) for i in range(jobs) if i * per < n_frames]
            outs = [p.communicate(timeout=1800)[0] for p in procs]
            print('\n'.join(o[-300:] for o in outs))
            if any(p.returncode != 0 for p in procs):
                raise RuntimeError('parallel render failed')
        else:
            r = subprocess.run(['node', 'render/shoot.mjs', url, frames_dir,
                                str(fps), '0', '0', str(width), str(height)],
                               cwd=HERE, capture_output=True, text=True, timeout=1800)
            print(r.stdout[-500:])
            if r.returncode != 0:
                raise RuntimeError(f'render failed: {r.stderr[-800:]}')
    finally:
        server.terminate()

def main():
    ap = argparse.ArgumentParser(description='Music in, 3D model finger-dances out.')
    ap.add_argument('music')
    ap.add_argument('--seed', type=int, default=20261228)
    ap.add_argument('--seconds', type=float, default=None)
    ap.add_argument('--beats', type=float, default=None)
    ap.add_argument('--bpm', type=float, default=None, help='override estimated BPM')
    ap.add_argument('--weights', default=None, help='preset name / JSON file / inline JSON')
    ap.add_argument('--out', default=os.path.join(HERE, 'out', 'dance.mp4'))
    ap.add_argument('--keep-frames', action='store_true')
    ap.add_argument('--white', action='store_true', default=True,
                    help='hairless matte light-grey mannequin (default on)')
    ap.add_argument('--no-white', dest='white', action='store_false')
    ap.add_argument('--cam', choices=('full', 'half'), default='half',
                    help='half = head-to-hips finger-dance framing (default)')
    ap.add_argument('--width', type=int, default=720)
    ap.add_argument('--height', type=int, default=1280)
    ap.add_argument('--jobs', type=int, default=3, help='parallel render workers')
    ap.add_argument('--vrm', default='Mika.vrm', help='character VRM path')
    ap.add_argument('--seeds', default=None, help='comma list: batch over seeds')
    ap.add_argument('--batch', default=None, help='file with one music path per line')
    ap.add_argument('--config', default=os.path.join(HERE, 'dance.config.json'))
    ap.add_argument('--collision', action='store_true', default=True,
                    help='torso collision avoidance for hands (default on)')
    ap.add_argument('--no-collision', dest='collision', action='store_false')
    ap.add_argument('--demo-motion', action='store_true', help='inject cheek-contact + push-front validation segment')
    ap.add_argument('--no-ajian-events', dest='ajian_events', action='store_false',
                    help='disable Ajian look/nod/blink/breath/idle-hand layer')
    ap.add_argument('--camera', choices=('static', 'beat'), default='static',
                    help='beat = light beat-driven dolly/sway/orbit/punch-in')
    args = ap.parse_args()
    # config file defaults (CLI wins where explicitly set is approximated:
    # config only fills values still at argparse defaults)
    if os.path.exists(args.config):
        cfg = json.load(open(args.config))
        for k, v in cfg.items():
            if hasattr(args, k) and getattr(args, k) == ap.get_default(k):
                setattr(args, k, v)
    # batch: multiple musics and/or seeds -> re-invoke self per item
    musics = [args.music]
    if args.batch:
        musics = [ln.strip() for ln in open(args.batch) if ln.strip()]
    seeds = [int(x) for x in args.seeds.split(',')] if args.seeds else [args.seed]
    if len(musics) > 1 or len(seeds) > 1:
        base, ext = os.path.splitext(args.out)
        for m in musics:
            for sd in seeds:
                name = os.path.splitext(os.path.basename(m))[0]
                out = f'{base}-{name}-s{sd}{ext}'
                cmd = [sys.executable, os.path.abspath(__file__), m,
                       '--seed', str(sd), '--out', out,
                       '--cam', args.cam, '--camera', args.camera,
                       '--width', str(args.width), '--height', str(args.height),
                       '--jobs', str(args.jobs), '--vrm', args.vrm]
                if args.beats: cmd += ['--beats', str(args.beats)]
                if args.seconds: cmd += ['--seconds', str(args.seconds)]
                if args.weights: cmd += ['--weights', args.weights]
                if not args.white: cmd += ['--no-white']
                print('batch:', ' '.join(cmd[2:]))
                subprocess.run(cmd, check=True)
        return
    # resolve vrm inside HERE for the http server
    vrm_rel = args.vrm
    if not os.path.exists(os.path.join(HERE, vrm_rel)):
        import shutil
        os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
        dst = os.path.join(HERE, 'out', os.path.basename(args.vrm))
        shutil.copy(args.vrm, dst); vrm_rel = f'out/{os.path.basename(args.vrm)}'

    t_start = time.time()
    bpm, phase, conf = estimate_beat(args.music)
    if args.bpm:
        bpm = args.bpm
    beat_s = 60.0 / bpm
    beats = args.beats or max(4.0, round((args.seconds or 14.0) / beat_s))
    seconds = beats * beat_s
    print(f'music: BPM {bpm:.1f} (conf {conf:.2f}) phase {phase:.2f}s '
          f'-> {beats:.0f} beats = {seconds:.2f}s seed {args.seed}')

    layout = ch.analyze_music(args.music, bpm, beats)
    weights = load_weights(args.weights)
    if weights is None:
        weights = {}
    weights = dict(weights)
    weights.setdefault('music_layout_weight', 1.0)
    traj, plan, memory, gate = ch.choreograph(bpm, beats, args.seed,
                                              weights=weights, music_layout=layout)
    gestures = [p['gesture'] for p in plan]
    print(f'choreo: {len(plan)} atoms, gestures {gestures}, '
          f'jump gate passed={gate["passed"]} retries={gate["retries"]}')

    root, joints = parse_bvh_hierarchy(os.path.join(HERE, 'out', 'hello-21.bvh'))
    frames, env, limit_stats, collision_stats, finger_stats = traj_to_bvh_frames(
        traj, plan, bpm, root, joints, collision=args.collision, demo_motion=args.demo_motion,
        ajian_events=args.ajian_events)
    if collision_stats:
        b, a = collision_stats['before'], collision_stats['after']
        print(f"collision: penetrating frames {b['frames_penetrating']}->{a['frames_penetrating']}"
              f"/{b['frames']} max depth {b['max_depth_cm']}->{a['max_depth_cm']}cm"
              f" corrected side-frames {collision_stats['corrected_side_frames']}"
              f" correction mean {collision_stats['correction_cm_mean']}cm"
              f" p95 {collision_stats['correction_cm_p95']}cm"
              f" max {collision_stats['correction_cm_max']}cm"
              f" large(>8cm) {len(collision_stats['large_corrections'])}")
    print(f"fingers: conf_mean {finger_stats['conf_mean']} "
          f"low_frac {finger_stats['conf_low_frac']} "
          f"claw {finger_stats['claw_before']}->{finger_stats['claw_after']}"
          f"/{finger_stats['finger_frames']} swaps_fixed "
          f"{finger_stats['swaps_prevented']} palm_holds "
          f"{finger_stats['palm_flip_holds']} templates "
          f"{finger_stats['templates']}")
    hits = sum(v[0] for v in limit_stats.values())
    print(f'joint limits: {hits} joint-frame clamps '
          f'({hits / max(len(frames),1):.2f}/frame) '
          + ', '.join(f'{k}x{v[0]}(max+{v[1]:.0f}deg)'
                      for k, v in sorted(limit_stats.items(),
                                         key=lambda kv: -kv[1][0])[:8]))
    os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
    stem = os.path.splitext(os.path.basename(args.out))[0]
    bvh_path = os.path.join(HERE, 'out', f'{stem}.bvh')
    write_bvh(bvh_path, root, joints, frames, 1.0 / FPS)
    if finger_stats.get('expr_track'):
        json.dump(finger_stats['expr_track'],
                  open(os.path.join(HERE, 'out', f'{stem}-expr.json'), 'w'))
    print(f'bvh: {bvh_path} {len(frames)} frames, {len(joints)} joints')

    frames_dir = os.path.join(HERE, 'out', f'frames-{stem}')
    t_render = time.time()
    render_bvh(f'../out/{stem}.bvh', frames_dir, white=args.white,
               cam=args.cam, width=args.width, height=args.height,
               jobs=args.jobs, n_frames=len(frames), camera=args.camera, bpm=bpm, vrm=vrm_rel)
    render_s = time.time() - t_render
    print(f'render: {render_s:.1f}s')

    # mux: frames + music segment starting at beat phase, looped if short
    subprocess.run(['ffmpeg', '-y', '-v', 'error',
                    '-framerate', str(FPS), '-i', os.path.join(frames_dir, 'f%04d.png'),
                    '-stream_loop', '-1', '-ss', f'{phase:.3f}', '-i', args.music,
                    '-t', f'{seconds:.3f}', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
                    '-c:a', 'aac', '-shortest', args.out], check=True)
    seq = dict(music=args.music, bpm=round(bpm, 2), phase_s=round(phase, 3),
               beats=beats, seed=args.seed, fps=FPS,
               atoms=[dict(atom_id=p['atom_id'], gesture=p['gesture'],
                           start_beat=p['start_beat'], beats=p['beats'],
                           start_s=round(p['start_beat'] * beat_s, 3),
                           end_s=round((p['start_beat'] + p['beats']) * beat_s, 3))
                      for p in plan])
    json.dump(seq, open(os.path.join(HERE, 'out', f'{stem}-sequence.json'), 'w'),
              ensure_ascii=False, indent=1)
    qc = qcmod.run_qc(frames_dir, plan, bpm, frames, args.out, stem,
                      os.path.join(HERE, 'out'), root=root, joints=joints,
                      fps=FPS)
    if qc.get('ajian'):
        print(f"ajian qc: pop_max={qc['ajian'].get('pop_max_cm')}cm "
              f"fold_max={qc['ajian'].get('fold_max_deg')}deg "
              f"watch={qc['ajian'].get('watch')}")
    print(f'qc: verdict={qc["verdict"]} diff_median={qc["frame_diff"].get("diff_median")} '
          f'diff_max={qc["frame_diff"].get("diff_max")} '
          f'beat_dev_max={qc["beat"]["landing_dev_ms_max"]}ms')
    if not args.keep_frames:
        subprocess.run(['rm', '-rf', frames_dir])
    meta = dict(music=args.music, bpm=round(bpm, 1), phase=round(phase, 3),
                beat_conf=round(conf, 3), beats=beats, seconds=round(seconds, 2),
                seed=args.seed, effective_seed=gate['effective_seed'],
                atoms=len(plan), gestures=gestures,
                plan=[{k: p[k] for k in ('atom_id', 'gesture', 'beats', 'start_beat')}
                      for p in plan],
                jump_gate_passed=gate['passed'], render_s=round(render_s, 1),
                white=args.white, cam=args.cam, camera=args.camera,
                resolution=[args.width, args.height], jobs=args.jobs,
                limit_clamps={k: [v[0], round(v[1], 1)]
                              for k, v in limit_stats.items()},
                qc_verdict=qc['verdict'], vrm=args.vrm,
                collision=collision_stats,
                fingers={k: v for k, v in finger_stats.items()
                         if k != 'expr_track'},
                total_s=round(time.time() - t_start, 1), out=args.out)
    json.dump(meta, open(os.path.join(HERE, 'out', f'{stem}-meta.json'), 'w'),
              ensure_ascii=False, indent=1)
    print(f'done: {args.out} total {meta["total_s"]}s')

if __name__ == '__main__':
    main()
