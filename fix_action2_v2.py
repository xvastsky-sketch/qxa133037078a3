"""white-action2 v2: (1) cheek palm embedded in face -> two-bone IK shift
left wrist outward+forward, hand world orientation preserved, palm rests
on cheek outer surface. (2) half-heart (thumb+index arc) readability:
bigger arc, tips apart, other fingers fully folded, wrist rolled toward
camera. Variants for visual selection."""
import math, sys, numpy as np, dance as D

def e2q(e):
    z, x, y = [math.radians(v) for v in e]
    return D.qmul(D.qaxis([0,0,1],z), D.qmul(D.qaxis([1,0,0],x), D.qaxis([0,1,0],y)))

src = 'out/white-action2-fixed.bvh'
root, joints = D.parse_bvh_hierarchy(src)
by = {j.name: j for j in joints}
rest = {}
def fk(j, p):
    rest[j.name] = p + j.offset
    for c in j.children: fk(c, rest[j.name])
fk(root, np.zeros(3))
rest_dir = {}
for j in joints:
    if j.children:
        child = by[f'{j.name[:-4]}MiddleProximal'] if j.name in ('leftHand','rightHand') else j.children[0]
        d = rest[child.name] - rest[j.name]; rest_dir[j.name] = d/np.linalg.norm(d)
for j in joints:
    if j.name not in rest_dir and j.parent is not None and j.parent.name in rest_dir:
        rest_dir[j.name] = rest_dir[j.parent.name]
palm = {}
for side in ('left','right'):
    spread = rest[f'{side}IndexProximal'] - rest[f'{side}LittleProximal']
    n = np.cross(spread, rest_dir[f'{side}MiddleProximal']); n /= np.linalg.norm(n)
    if (side=='left') != (n[0]>0): n = -n
    palm[side] = n

txt = open(src).read(); lines = txt.split('MOTION')[1].strip().splitlines()
nfr = int(lines[0].split(':')[1]); ft = float(lines[1].split(':')[1])
order = [j.name for j in joints]
frames = []
for ln in lines[2:2+nfr]:
    vals = [float(x) for x in ln.split()]; fr = {'hips_pos': tuple(vals[:3])}; i = 3
    for name in order: fr[name] = tuple(vals[i:i+3]); i += 3
    frames.append(fr)

def ik_shift(fr, side, delta):
    """Move wrist by delta via two-bone IK, preserve hand world orientation."""
    lq = {n: e2q(fr[n]) for n in order}
    pos, wq = D.fk_positions(root, joints, lq, fr['hips_pos'])
    S, E, W = pos[f'{side}UpperArm'], pos[f'{side}LowerArm'], pos[f'{side}Hand']
    L1, L2 = np.linalg.norm(E-S), np.linalg.norm(W-E)
    Wt = W + np.array(delta, float)
    d = np.linalg.norm(Wt-S)
    assert d < L1+L2-0.5, (d, L1+L2)
    a = (L1*L1 - L2*L2 + d*d) / (2*d); h = math.sqrt(max(L1*L1-a*a, 0))
    u = (Wt-S)/d
    pole = (E-S) - u*((E-S)@u); pole /= np.linalg.norm(pole)
    Et = S + a*u + h*pole
    # upper arm world rotation: swing S->E onto S->Et
    qu = D.qmul(D.qfromto(E-S, Et-S), wq[f'{side}UpperArm'])
    parent_wq = wq[by[f'{side}UpperArm'].parent.name]
    lq[f'{side}UpperArm'] = D.qmul(D.qinv(parent_wq), qu)
    # lower arm world rotation: swing E->W onto Et->Wt (approx, lengths same)
    ql = D.qmul(D.qfromto(W-E, Wt-Et), wq[f'{side}LowerArm'])
    lq[f'{side}LowerArm'] = D.qmul(D.qinv(qu), ql)
    # hand: preserve world orientation
    lq[f'{side}Hand'] = D.qmul(D.qinv(ql), wq[f'{side}Hand'])
    for n in (f'{side}UpperArm', f'{side}LowerArm', f'{side}Hand'):
        fr[n] = D.q_to_euler_zxy(lq[n])
    # verify
    pos2, _ = D.fk_positions(root, joints, {n: e2q(fr[n]) for n in order}, fr['hips_pos'])
    return pos2[f'{side}Hand'] - W

HALF_HEART = {'Thumb': (25,30,15), 'Index': (30,55,45),
              'Middle': (95,100,65), 'Ring': (95,100,65), 'Little': (95,100,65)}

def half_heart(fr, roll_deg):
    # roll right wrist around world Z (camera axis) + slight Y toward camera
    lq = {n: e2q(fr[n]) for n in order}
    pos, wq = D.fk_positions(root, joints, lq, fr['hips_pos'])
    qw = D.qmul(D.qaxis([0,0,1], math.radians(roll_deg)),
                D.qmul(D.qaxis([0,1,0], math.radians(-12)), wq['rightHand']))
    lq['rightHand'] = D.qmul(D.qinv(wq['rightLowerArm']), qw)
    fr['rightHand'] = D.q_to_euler_zxy(lq['rightHand'])
    for fname, curl in HALF_HEART.items():
        curl = D.link_curl(curl, fname)
        segs = ('Metacarpal','Proximal','Distal') if fname=='Thumb' else ('Proximal','Intermediate','Distal')
        for k, seg in enumerate(segs):
            jname = f'right{fname}{seg}'
            axis = np.cross(rest_dir[jname], palm['right'])
            if np.linalg.norm(axis) < 0.1: axis = np.array([0,0,1.0])
            fr[jname] = D.q_to_euler_zxy(D.qaxis(axis, math.radians(curl[k])))

# variants: (name, left delta cm, right roll deg)
VARIANTS = [
    ('a', (-2.0,-0.3,2.0), -15),
    ('b', (-3.0,-0.5,2.5), -25),
    ('c', (-4.0,-0.5,3.0), -35),
]
only = sys.argv[1] if len(sys.argv) > 1 else None
for name, delta, roll in VARIANTS:
    if only and name != only: continue
    out = []
    for fr0 in frames:
        fr = dict(fr0)
        moved = ik_shift(fr, 'left', delta)
        half_heart(fr, roll)
        out.append(fr)
    dst = f'out/white-action2-v2{name}.bvh'
    D.write_bvh(dst, root, joints, out, ft)
    print(name, 'delta', delta, 'moved', np.round(moved,2), 'roll', roll, '->', dst)

# ---- v3: proper cheek contact via face_contact, fingers up along cheek ----
import motion_targets as mt
CHEEK_FINGERS = {'Thumb': (20,15,8), 'Index': (15,20,13), 'Middle': (18,22,14),
                 'Ring': (22,26,16), 'Little': (26,30,18)}
def cheek_contact(fr, anchor_x, gap=0.4):
    lq = {n: e2q(fr[n]) for n in order}
    pos, wq = D.fk_positions(root, joints, lq, fr['hips_pos'])
    R_head = D.q_to_R(wq['head'])
    anchor = np.array([anchor_x, -1.0, 3.2])       # left cheek outer, head-local
    normal = np.array([-0.92, -0.05, 0.35])        # outward from cheek
    tangent = np.array([-0.22, 1.0, 0.05])         # fingers up, slight outward
    pad_local = rest_dir['leftHand'] * 6.0
    wrist_t, R_hand, pad_t = mt.face_contact(
        pos['head'], R_head, anchor, normal, pad_local,
        rest_dir['leftHand'], palm['left'], tangent, gap_cm=gap)
    moved = ik_shift(fr, 'left', wrist_t - pos['leftHand'])
    # set hand world orientation to R_hand
    lq = {n: e2q(fr[n]) for n in order}
    pos2, wq2 = D.fk_positions(root, joints, lq, fr['hips_pos'])
    lq['leftHand'] = D.qmul(D.qinv(wq2['leftLowerArm']), D.R_to_q(R_hand))
    fr['leftHand'] = D.q_to_euler_zxy(lq['leftHand'])
    for fname, curl in CHEEK_FINGERS.items():
        curl = D.link_curl(curl, fname)
        segs = ('Metacarpal','Proximal','Distal') if fname=='Thumb' else ('Proximal','Intermediate','Distal')
        for k, seg in enumerate(segs):
            jname = f'left{fname}{seg}'
            axis = np.cross(rest_dir[jname], palm['left'])
            if np.linalg.norm(axis) < 0.1: axis = np.array([0,0,1.0])
            fr[jname] = D.q_to_euler_zxy(D.qaxis(axis, math.radians(curl[k])))
    return moved, pad_t - pos['head']

if only == 'v3':
    for name, ax_ in [('d', -7.8), ('e', -8.4), ('f', -9.0)]:
        out = []
        for fr0 in frames:
            fr = dict(fr0)
            moved, pad_rel = cheek_contact(fr, ax_)
            half_heart(fr, -10)
            out.append(fr)
        dst = f'out/white-action2-v2{name}.bvh'
        D.write_bvh(dst, root, joints, out, ft)
        print(name, 'anchor_x', ax_, 'wrist moved', np.round(moved,2), 'pad rel head', np.round(pad_rel,2), '->', dst)

# ---- v4: keep original arm, shift outward only (no forward), roll hand
# around camera axis so fingers swing up/outward off the cheek surface ----
def cheek_v4(fr, delta, rotz_deg):
    ik_shift(fr, 'left', delta)
    lq = {n: e2q(fr[n]) for n in order}
    pos, wq = D.fk_positions(root, joints, lq, fr['hips_pos'])
    qw = D.qmul(D.qaxis([0,0,1], math.radians(rotz_deg)), wq['leftHand'])
    lq['leftHand'] = D.qmul(D.qinv(wq['leftLowerArm']), qw)
    fr['leftHand'] = D.q_to_euler_zxy(lq['leftHand'])
    for fname, curl in CHEEK_FINGERS.items():
        curl = D.link_curl(curl, fname)
        segs = ('Metacarpal','Proximal','Distal') if fname=='Thumb' else ('Proximal','Intermediate','Distal')
        for k, seg in enumerate(segs):
            jname = f'left{fname}{seg}'
            axis = np.cross(rest_dir[jname], palm['left'])
            if np.linalg.norm(axis) < 0.1: axis = np.array([0,0,1.0])
            fr[jname] = D.q_to_euler_zxy(D.qaxis(axis, math.radians(curl[k])))

if only == 'v4':
    for name, delta, rz in [('g', (-2.0,-0.3,0.0), 25),
                            ('h', (-3.0,-0.5,0.0), 35),
                            ('i', (-3.0,-0.5,0.8), 35)]:
        out = []
        for fr0 in frames:
            fr = dict(fr0); cheek_v4(fr, delta, rz); half_heart(fr, -10); out.append(fr)
        dst = f'out/white-action2-v2{name}.bvh'
        D.write_bvh(dst, root, joints, out, ft)
        print(name, delta, rz, '->', dst)

if only == 'final':
    out = []
    for fr0 in frames:
        fr = dict(fr0); cheek_v4(fr, (-2.5,-0.4,0.2), 30); half_heart(fr, -10); out.append(fr)
    D.write_bvh('out/white-action2-fixed2.bvh', root, joints, out, ft)
    print('final -> out/white-action2-fixed2.bvh')

if only == 'roll':
    for name, roll in [('j', 15), ('k', 30)]:
        out = []
        for fr0 in frames:
            fr = dict(fr0); cheek_v4(fr, (-2.5,-0.4,0.2), 30); half_heart(fr, roll); out.append(fr)
        D.write_bvh(f'out/white-action2-v2{name}.bvh', root, joints, out, ft)
        print(name, roll)
