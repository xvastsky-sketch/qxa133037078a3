"""整段轨迹优化：约束是数据，没有任何按动作名分支的代码。"""
import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
from scipy.spatial.transform import Rotation as Rot
from scipy.ndimage import median_filter, gaussian_filter1d
from body import *
from thumb import solve_thumb

NV = 9  # 上臂 rotvec3 + 肘屈伸1 + 前臂扭转1 + 腕 rotvec3 + 备用0 -> 实际 8
NV = 8

def frame_of(d, n):
    d = np.atleast_2d(d); n = np.atleast_2d(n)
    n = unit(n - d * np.sum(n * d, -1, keepdims=True))
    m = np.stack([d, np.cross(n, d), n], -1)
    return m[0] if len(m) == 1 else m

def apply_shapes(sk, contacts, shapes):
    """手型是原子数据的一部分，按接触权重混合；拇指用目标解而非弯曲角。"""
    info = {}
    for c in contacts:
        if 'shape' not in c: continue
        side, sp, w = c['side'], shapes[c['shape']], c['w']
        mid, pn = palm_frame(sk, side)
        def blend(name, goal):
            r = sk['local'][name]
            sk['local'][name] = r * Rot.from_rotvec((r.inv() * goal).as_rotvec() * w[:, None])
        for f, curl in sp['curl'].items():
            for seg, deg in zip(segs(f), curl):
                n = f'{side}{f}{seg}'
                axis = unit(np.cross(unit(sk['off'][n]), pn))
                blend(n, Rot.from_rotvec(np.tile(axis * np.radians(deg), (sk['T'], 1))))
        if 'thumb_to' in sp:
            hold = int(np.argmax(w))
            loc, err = solve_thumb(sk, side, hold, *sp['thumb_to'])
            for seg, r in zip(segs('Thumb'), loc):
                blend(f'{side}Thumb{seg}', Rot.from_rotvec(np.tile(r.as_rotvec(), (sk['T'], 1))))
            info[side] = dict(thumb_residual_cm=round(err, 2))
    return info

def phase(T, t0, t1, t2, t3):
    """接近/保持/释放权重，C2 连续。帧号。"""
    f = np.arange(T, dtype=float)
    s = lambda u: (lambda v: v*v*v*(10 - 15*v + 6*v*v))(np.clip(u, 0, 1))
    return s((f - t0) / max(t1 - t0, 1)) * (1 - s((f - t2) / max(t3 - t2, 1)))

class Arm:
    def __init__(s, sk, side, P, R):
        s.side = side; o = sk['off']
        s.clav = R[f'{side}Shoulder']; s.S = P[f'{side}UpperArm']
        s.a = o[f'{side}LowerArm']; s.b = o[f'{side}Hand']
        s.hinge = unit(np.cross(unit(s.b), [0, 0, 1.]))       # 正向屈肘=前臂向前
        s.fore = unit(s.b)
        s.mid, s.pn = palm_frame(sk, side)
    def fk(s, x, i):
        up = s.clav[i] * Rot.from_rotvec(x[:, :3])
        lo = up * Rot.from_rotvec(x[:, 3:4] * s.hinge) * Rot.from_rotvec(x[:, 4:5] * s.fore)
        hand = lo * Rot.from_rotvec(x[:, 5:8])
        E = s.S[i] + up.apply(s.a); W = E + lo.apply(s.b)
        return up, lo, hand, E, W

def solve_side(sk, side, contacts, surfaces, prior_sigma=2.0, verbose=False):
    P, R = fk(sk); A = Arm(sk, side, P, R); T = sk['T']
    # 先验：只取原动作的腕/肘位置与掌向，先中值+高斯去尖刺（旋转本身不沿用）
    clean = lambda v: gaussian_filter1d(median_filter(v, (7, 1), mode='nearest'), prior_sigma, axis=0, mode='nearest')
    W0 = clean(P[f'{side}Hand']); E0 = clean(P[f'{side}LowerArm'])
    D0 = unit(clean(R[f'{side}Hand'].apply(A.mid))); N0 = unit(clean(R[f'{side}Hand'].apply(A.pn)))
    hp, hr, _ = hand_points(sk, side); PT = patches(sk, side)
    surf = [(s, P[s.bone], R[s.bone]) for s in surfaces]
    cs = [c for c in contacts if c['side'] == side]
    lo = np.array([-3.1]*3 + [0.0, -1.5, -1.2, -1.2, -1.2]); hi = np.array([3.1]*3 + [2.6, 1.5, 1.2, 1.2, 1.2])

    def frame_res(x, i):
        up, low, hand, E, W = A.fk(x, i)
        wc = sum((c['w'][i] for c in cs), np.zeros(len(i)))
        free = 1 - np.clip(wc, 0, .9)
        # 无接触侧强先验：整臂贴原动作，不被 IK 分支拉成伸展
        pw, pe = (2.0, 5.0) if not cs else (5.0, 15.0)
        r = [(W - W0[i]) / pw * free[:, None], (E - E0[i]) / pe,
             (hand.apply(A.mid) - D0[i]) * free[:, None], (hand.apply(A.pn) - N0[i]) * free[:, None]]
        for c in cs:
            w = c['w'][i][:, None]; lp, ln, rad = PT[c['patch']]
            cp = W + hand.apply(lp[i]); cn = hand.apply(ln[i])
            srf, c0, rq = next(z for z in surf if z[0] is c['surface'])
            q, n = srf.anchor(c['azim'], c['elev'])
            tgt = c0[i] + rq[i].apply(np.tile(q + n * (rad + c.get('gap', 0)), (len(i), 1)))
            nw = rq[i].apply(np.tile(n, (len(i), 1)))
            # 在任务空间插值目标，而不是只给残差乘权重(后者会把过渡压进几帧)
            h0 = Rot.from_matrix(frame_of(D0[i], N0[i]) @ frame_of(A.mid, A.pn).T)
            p0 = W0[i] + h0.apply(lp[i]); n0 = h0.apply(ln[i])
            on = np.clip(w * 8, 0, 1)
            # 接近/释放前向弧：过渡中段沿表面法线外拱，避免直线插值切进脸
            arc = np.sin(np.pi * np.clip(w, 0, 1)) * c.get('arc', 2.5)
            r += [(cp - (p0 + w * (tgt - p0) + arc * nw)) / .35 * on,
                  (cn - unit(n0 * (1 - w) - nw * w + 1e-6)) / .35 * on]
            if 'finger_dir' in c:
                fd = rq[i].apply(np.tile(unit(np.array(c['finger_dir'], float)), (len(i), 1)))
                r.append((hand.apply(A.mid) - unit(D0[i] * (1 - w) + fd * w + 1e-6)) / .5 * on)
        # 碰撞：永远开启，接触目标本身就在面外 rad 处，所以不需要豁免开关
        pts = [W + hand.apply(hp[i, k]) for k in range(hp.shape[1])] + [W, (E + W) / 2, E]
        rads = list(hr) + [2.2, 2.8, 2.8]
        pts = np.stack(pts, 1); rads = np.array(rads)
        # 接近段碰撞权重翻倍：过渡期最容易切入
        cw = 1.0 + 2.0 * np.sin(np.pi * np.clip(wc, 0, 1))
        for srf, c0, rq in surf:
            local = np.einsum('tij,tpi->tpj', rq[i].as_matrix(), pts - c0[i][:, None])
            r.append(np.maximum(0, rads + .15 - srf.sdf(local)) / .3 * cw[:, None])
        r.append(x[:, 5:8] * .25); r.append(x[:, 4:5] * .15)
        return np.concatenate([v.reshape(len(i), -1) for v in r], 1)

    # 先验初值：原动作局部旋转映射到求解参数，避免零初值=T-pose伸展分支
    px = np.zeros((T, NV))
    px[:, :3] = sk['local'][f'{side}UpperArm'].as_rotvec()
    lv = sk['local'][f'{side}LowerArm'].as_rotvec()
    px[:, 3] = lv @ A.hinge; px[:, 4] = lv @ A.fore
    px[:, 5:8] = sk['local'][f'{side}Hand'].as_rotvec()
    px = np.clip(px, lo, hi)
    # 逐帧热启动
    x = px.copy(); g = np.array([0, 0, 0, 1.2, 0, 0, 0, 0.])
    seeds = [g]
    for k in Rot.random(10, random_state=1).as_rotvec():
        seeds.append(np.r_[k, 1.4, 0, 0, 0, 0])
    # 从接触保持段的关键帧起解，再向两侧传播：过渡段自然落在同一 IK 分支
    total = sum((c['w'] for c in cs), np.zeros(T))
    k0 = int(np.argmax(total))
    def one(t, starts, nfev):
        i = np.array([t]); f = lambda v: frame_res(v[None], i)[0]
        return min((least_squares(f, np.clip(q, lo, hi), bounds=(lo, hi), max_nfev=nfev)
                    for q in starts), key=lambda z: z.cost).x
    x[k0] = one(k0, seeds + [px[k0]], 80)
    for t in range(k0 + 1, T): x[t] = one(t, [x[t-1], px[t]], 25)
    for t in range(k0 - 1, -1, -1): x[t] = one(t, [x[t+1], px[t]], 25)
    # 全局联合：加速度 + 速度项
    idx = np.arange(T); M = frame_res(x, idx).shape[1]
    wv = np.array([4, 4, 4, 4, 4, 9, 9, 9.]); wa = wv * 3.5
    def res(v):
        X = v.reshape(T, NV)
        return np.r_[frame_res(X, idx).ravel(), (np.diff(X, axis=0) * wv).ravel(),
                     (np.diff(X, 2, axis=0) * wa).ravel()]
    J = lil_matrix((T*M + (T-1)*NV + (T-2)*NV, T*NV), dtype=np.int8)
    for t in range(T): J[t*M:(t+1)*M, t*NV:(t+1)*NV] = 1
    o = T*M
    for t in range(T-1):
        for k in range(NV): J[o+t*NV+k, [t*NV+k, (t+1)*NV+k]] = 1
    o += (T-1)*NV
    for t in range(T-2):
        for k in range(NV): J[o+t*NV+k, [t*NV+k, (t+1)*NV+k, (t+2)*NV+k]] = 1
    z = least_squares(res, x.ravel(), jac_sparsity=J, bounds=(np.tile(lo, T), np.tile(hi, T)),
                      max_nfev=100, verbose=2 if verbose else 0, ftol=1e-5)
    X = z.x.reshape(T, NV)
    up, low, hand, E, W = A.fk(X, idx)
    sk['local'][f'{side}UpperArm'] = A.clav.inv() * up
    sk['local'][f'{side}LowerArm'] = up.inv() * low
    sk['local'][f'{side}Hand'] = low.inv() * hand

def head_expose(sk, contacts, deg=7.0):
    """任何头部接触都自动露出接触侧：头向该手轻歪、脸略转开。按权重连续混合。
    yaw 只给一半，避免 yaw+roll 叠加成明显歪头。"""
    for c in contacts:
        if c['surface'].bone != 'head': continue
        sgn = 1 if c['side'] == 'left' else -1
        th = np.radians(deg) * sgn * c['w']
        z = np.zeros_like(th)
        sk['local']['head'] = sk['local']['head'] * Rot.from_rotvec(np.c_[z, th * 0.5, z]) * Rot.from_rotvec(np.c_[z, z, th])

def smooth_rot(r, sigma=1.2):
    q = r.as_quat()
    for t in range(1, len(q)):
        if q[t] @ q[t-1] < 0: q[t] = -q[t]
    return Rot.from_quat(unit(gaussian_filter1d(q, sigma, axis=0, mode='nearest')))
