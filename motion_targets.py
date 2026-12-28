"""白模手指舞的几何参考实现。只依赖 NumPy，不读写仓库。

坐标为 Ajian BVH，长度 cm。矩阵 R 主动旋转列向量，局部向量转世界向量用 R @ v。
四元数仅用于对接 dance.py，顺序 wxyz。所有世界目标都必须属于同一套标定骨架。
这里只构建目标、给出两骨候选，不负责选原子、检测事件、碰撞全局优化或写 VRM。
"""
import math
import numpy as np


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    if n < 1e-8 or not np.isfinite(n):
        raise ValueError("退化向量，调用者需维持上一帧或使用备用切向")
    return v / n


def proper_rotation(M):
    """从含有尺度的 3×3 变换提取旋转。先在调用端完成左右手坐标变换。"""
    U, s, Vt = np.linalg.svd(np.asarray(M, float))
    if s[-1] < 1e-8 or np.linalg.det(U @ Vt) < 0:
        raise ValueError("退化或镜像变换，请先统一坐标基")
    return U @ Vt


def qwxyz(R):
    """把 3×3 旋转矩阵转为 dance.py 的 wxyz。"""
    (a,b,c),(d,e,f),(g,h,i) = np.asarray(R, float)
    K = np.array([[a+e+i, h-f, c-g, d-b],
                  [h-f, a-e-i, b+d, c+g],
                  [c-g, b+d, e-a-i, f+h],
                  [d-b, c+g, f+h, i-a-e]])
    q = np.linalg.eigh(K)[1][:,-1]
    return q if q[0] >= 0 else -q


def face5_weak(face_xy, neutral_xyz, scores=None, min_score=0.5):
    """无源视频时的弱透视初值。顺序为鼻、左眼、右眼、左耳、右耳。
    neutral_xyz 是校过姿态和镜像的 3D 中性头部五点，不能直接拿平面五点补零。
    face_xy 为当前原子图像坐标（右、下），两轴同尺度。
    返回 (R, 相对重投影残差, 条件数) 或 None。真实数据需再作可靠性判断。
    """
    x, y = np.asarray(neutral_xyz, float), -np.asarray(face_xy, float)
    w = np.ones(5) if scores is None else np.asarray(scores, float)
    ok = (np.isfinite(x).all(1) & np.isfinite(y).all(1) &
          np.isfinite(w) & (w >= min_score) & (w > 0))
    if ok.sum() < 4:
        return None
    x, y, w = x[ok], y[ok], w[ok]
    x, y = x - np.average(x,0,weights=w), y - np.average(y,0,weights=w)
    x, y = x*np.sqrt(w[:,None]), y*np.sqrt(w[:,None])
    M, _, rank, s = np.linalg.lstsq(x,y,rcond=None)
    if rank < 3 or np.linalg.norm(y) < 1e-7:
        return None
    U,S,Vt = np.linalg.svd(M.T,full_matrices=False)
    if S[1] < 1e-7:
        return None
    rows = U @ Vt
    R = np.vstack([rows,np.cross(*rows)])
    z = x @ rows.T
    scale = (z*y).sum() / np.sum(z*z)
    if scale <= 0:
        return None
    return R, float(np.linalg.norm(scale*z-y)/np.linalg.norm(y)), float(s[0]/s[-1])


def neck_head_local(dance, q_parent_world, q_head_target_world, neck_share=0.35):
    """BVH 局部静止旋转为单位，neck → head 直接相连。先完成躯干 FK。
    q_head_target_world 已完成中立姿态标定和置信度融合。"""
    if not 0 <= neck_share <= 1:
        raise ValueError("neck_share 应在 [0, 1]")
    rel = dance.qmul(dance.qinv(q_parent_world),q_head_target_world)
    qn = dance.qslerp(np.array([1.,0.,0.,0.]),unit(rel),neck_share)
    qh = dance.qmul(dance.qinv(qn),unit(rel))
    return qn,qh


def oriented_push(dance, p, center, R, radii, margin, forward=False):
    """封装 dance.ellipsoid_push。R 是椭球局部到世界旋转，center 已含骨骼偏置。
    头部禁用 forward。此函数只提供排斥向量，不负责维持接触。"""
    local = R.T @ (np.asarray(p)-center)
    correction = dance.ellipsoid_push(local,np.zeros(3),np.asarray(radii,float),
                                      margin,prefer_forward=forward)
    return None if correction is None else R @ correction


def palm_frame(direction, normal):
    """构造正交基。direction 指向中指，normal 指向掌心皮肤外侧。"""
    n = unit(normal)
    t = unit(np.asarray(direction)-n*np.dot(n,direction))
    return np.column_stack((t,np.cross(n,t),n))


def palm_rotation(rest_direction, rest_normal, desired_direction, desired_normal):
    return palm_frame(desired_direction,desired_normal) @ palm_frame(rest_direction,rest_normal).T


def face_contact(head_origin, R_head, anchor_local, normal_local, pad_local,
                 rest_direction, rest_normal, tangent_local, gap_cm=0.2):
    """手掌贴脸 / 掌根托腮锁定帧。输入锚点相对头骨原点，掌垫相对腕骨原点。
    头部局部切向 tangent_local 表示手指朝向。输出腕目标、手世界旋转和掌垫目标。
    若用指节托腮，pad_local 需由当前手指 FK 转回手坐标，法向也需匹配该接触面。"""
    if gap_cm < 0:
        raise ValueError("接触间隙不可为负")
    n = R_head @ unit(normal_local)
    target = head_origin + R_head @ np.asarray(anchor_local) + gap_cm*n
    R = palm_rotation(rest_direction,rest_normal,R_head@np.asarray(tangent_local),-n)
    return target - R @ np.asarray(pad_local), R, target


def push_profile(frames, keys):
    """keys 为起推、到峰、结束停顿、回位四个帧号。首尾外为 0，峰值为 1。"""
    start, peak, hold, end = map(float,keys)
    if not start < peak <= hold < end:
        raise ValueError("需要 start < peak <= hold < end")
    def smooth(u):
        u = np.clip(u,0.,1.)
        return u**3*(10.-15.*u+6.*u*u)
    t = np.asarray(frames,float)
    return smooth((t-start)/(peak-start)) - smooth((t-hold)/(end-hold))


def push_targets(shoulders, palm_base, R_hand, pads, arm_lengths, envelope,
                 desired_cm, axis=(0,0,1), reach_fraction=0.98, max_bend_deg=150.):
    """双掌朝固定镜头轴同步推。所有长度 cm，时间轴为同一事件窗口。
    shoulders、palm_base 为 [帧,左右,3]。肩为 UpperArm 的 FK 位置。
    palm_base 是胸前准备姿势在各帧的参考位置，保留横向和竖向分量。
    R_hand 为 [帧,左右,3,3]，pads 为 [左右,3] 的腕到掌垫局部向量。
    arm_lengths 为 [左右,2]。desired_cm 为相对于起始掌垫的总行程，已含胸廓。
    前提为起始与回位深度相同、手在肩前方。特殊起止姿势请额外做进出过渡。
    只解轴向及臂长约束。关节限位、躯干和手间碰撞须用候选姿态复核。
    """
    S, B, R, pads, L, f = map(lambda v: np.asarray(v,float),
                              (shoulders,palm_base,R_hand,pads,arm_lengths,envelope))
    if (f.ndim != 1 or not f.size or S.shape != (len(f),2,3) or B.shape != S.shape
            or R.shape != (len(f),2,3,3) or pads.shape != (2,3) or L.shape != (2,2)):
        raise ValueError("检查帧数、双手及旋转矩阵形状")
    if not all(np.isfinite(x).all() for x in (S,B,R,pads,L,f)):
        raise ValueError("先处理轨迹缺失值")
    if (not 0 < reach_fraction < 1 or not 0 < max_bend_deg < 180 or (L <= 0).any()
            or not np.isfinite(desired_cm) or desired_cm < 0):
        raise ValueError("臂长、角度、行程或可达比例不合规")
    if (abs(f[0])>1e-8 or abs(f[-1])>1e-8 or abs(f.max()-1.)>1e-8 or f.min() < -1e-8):
        raise ValueError("包络首尾应为 0，最高为 1，且非负")
    a = unit(axis)
    B0 = B-((B-B[:1])@a)[...,None]*a
    w0 = B0-np.einsum('tfij,fj->tfi',R,pads)
    r = w0-S
    along = r@a
    perp2 = np.maximum(0.,np.sum(r*r,axis=-1)-along**2)
    far = reach_fraction*L.sum(1)
    near2 = np.sum(L*L,axis=1)+2*L[:,0]*L[:,1]*math.cos(math.radians(max_bend_deg))
    if np.any(perp2 > far**2) or np.any(near2 >= far**2):
        raise ValueError("横向距离或臂长限制无解，先调整肩或掌的横向位置")
    # 在肩前支上求 s(t) D 的上下限。D 同时满足所有帧和两只手。
    upper = np.sqrt(np.maximum(0.,far**2-perp2))-along
    lower = np.sqrt(np.maximum(0.,near2-perp2))-along
    active = f > 1e-8
    if (upper[~active]<-1e-7).any() or (lower[~active]>1e-7).any():
        raise ValueError("准备或收回时已不可达，先调整胸前姿势")
    hi = float((upper[active]/f[active,None]).min())
    lo = max(0.,float((lower[active]/f[active,None]).max()))
    D = min(hi,float(desired_cm))
    if D < lo-1e-8 or D < 0:
        raise ValueError("所需行程与可达区间冲突，重设基线、肩位或事件时序")
    delta = D*f[:,None,None]*a
    return {'palm':B0+delta,'wrist':w0+delta,'travel_cm':D,'interval_cm':(lo,hi)}


def elbow_candidates(shoulder, wrist, lengths, pole_point, count=24):
    """生成两骨 IK 的肘圆候选。调用者需按碰撞、上一帧肘、原片投影及限位择优。"""
    S,W = np.asarray(shoulder,float),np.asarray(wrist,float)
    l1,l2 = map(float,lengths)
    d = np.linalg.norm(W-S)
    if not (abs(l1-l2)+1e-9 < d < l1+l2) or min(l1,l2)<=0 or count < 1:
        raise ValueError("目标不可达或臂长参数无效")
    a = unit(W-S)
    x = (l1*l1-l2*l2+d*d)/(2*d)
    h = math.sqrt(max(0.,l1*l1-x*x))
    u = np.asarray(pole_point)-S
    u = u-a*(a@u)
    if np.linalg.norm(u)<1e-7:
        u = np.cross(a,np.eye(3)[np.argmin(np.abs(a))])
    u = unit(u)
    v = np.cross(a,u)
    ang = np.arange(count)[:,None]*(2*np.pi/count)
    return S+x*a+h*(np.cos(ang)*u+np.sin(ang)*v)


def solve_arm(dance, side, rest_dir, q_shoulder_world, shoulder, wrist, R_hand,
              lengths, pole_point, previous=None, twist_deg=75., extra_cost=None):
    """肘圆 + 前臂轴向旋转，返回 dict 或无可行解时返回 None。
    仅对本仓库的局部四元数总角限位作筛选。twist_deg 是搜索范围，不是生理限位。
    previous 是上一帧同侧返回值。extra_cost(elbow,wrist,R_hand) 可用于胶囊/身体碰撞，
    硬冲突返回 np.inf。它不感知前臂网格扭转，选中后仍需验完整 FK、皮肤和指尖。
    """
    up,lo,hand = [side+s for s in ('UpperArm','LowerArm','Hand')]
    S,W = np.asarray(shoulder,float),np.asarray(wrist,float)
    qup0 = unit(q_shoulder_world)
    qh = qwxyz(R_hand)
    if not abs(lengths[0]-lengths[1])+1e-9 < np.linalg.norm(W-S) < sum(lengths):
        return None
    elbows = elbow_candidates(S,W,lengths,pole_point)
    if not 0 <= twist_deg <= 180:
        raise ValueError("前臂轴向搜索半幅不合规")
    k = math.ceil(twist_deg/5)
    angles = np.linspace(-twist_deg,twist_deg,2*k+1)
    h = np.deg2rad(angles/2)[:,None]
    c,sn = np.cos(h),np.sin(h)
    limits = [dance.joint_limit(n) for n in (up,lo,hand)]
    def angle(dot):
        return np.degrees(2*np.arccos(np.clip(np.abs(dot),0.,1.)))
    best = None
    for index,E in enumerate(elbows):
        qu = unit(dance.qfromto(rest_dir[up],unit(E-S)))
        a = angle(qu@qup0)
        if a > limits[0]+1e-7:
            continue
        axis = unit(W-E)
        ql0 = unit(dance.qfromto(rest_dir[lo],axis))
        # ql = Rot(axis, theta) * ql0。改变前臂轴向转角，不移动腕。
        qls = c*ql0 + sn*dance.qmul(np.r_[0.,axis],ql0)
        b,w = angle(qls@qu),angle(qls@qh)
        feasible = (b <= limits[1]+1e-7) & (w <= limits[2]+1e-7)
        if not feasible.any():
            continue
        # 几何误差为硬筛选。软代价的系数仅用于示范，可按片段调节。
        cost = (angles/65.)**2 + (w/65.)**2 + .15*(b/120.)**2
        cost += np.maximum(0.,(w-(limits[2]-8.))/3.)**2  # 尽量留出腕角余量
        cost += .4*(np.linalg.norm(E-elbows[0])/10.)**2
        if previous is not None:
            cost += .75*(np.linalg.norm(previous['elbow']-E)/6.)**2
            cost += .35*(angle(qls@previous['lower_world'])/25.)**2
        if extra_cost is not None:
            cost += float(extra_cost(E,W,R_hand))
        cost = np.where(feasible & np.isfinite(cost),cost,np.inf)
        j = int(np.argmin(cost))
        if not np.isfinite(cost[j]) or (best is not None and cost[j] >= best['cost']):
            continue
        ql = qls[j]
        local = {up:dance.qmul(dance.qinv(qup0),qu),
                 lo:dance.qmul(dance.qinv(qu),ql),
                 hand:dance.qmul(dance.qinv(ql),qh)}
        best = dict(local=local,elbow=E,lower_world=ql,twist_deg=float(angles[j]),
                    cost=float(cost[j]),pole_index=index,hand_angle_deg=float(w[j]))
    return best


def arm_guard(shoulder, oriented, margins):
    """返回可用作 solve_arm(extra_cost=...) 的上臂、前臂、腕检查。
    oriented 元素为 (name, world_center, world_R, radii)。对每条线段连续检测，
    半轴加 margin 沿用原仓库近似。这里只验臂和腕，掌面、指节和双手需另验。
    """
    S = np.asarray(shoulder,float)
    C = np.array([c for name,c,R,r in oriented],float)
    Rs = np.array([R for name,c,R,r in oriented],float)
    rad = np.array([r for name,c,R,r in oriented],float)
    if not len(C):
        raise ValueError("未提供碰撞体")
    def local(p):
        return np.einsum('bij,bi->bj',Rs,p-C)
    def segment_hit(a,b,padding):
        p,v = a/(rad+padding),(b-a)/(rad+padding)
        t = np.clip(-np.sum(p*v,axis=1)/np.maximum(1e-12,np.sum(v*v,axis=1)),0.,1.)
        return np.any(np.sum((p+t[:,None]*v)**2,axis=1)<1.-1e-8)
    s = local(S)
    def penalty(E,W,_R):
        e,w = local(E),local(W)
        if np.any(np.sum((w/(rad+margins['wrist']))**2,axis=1)<1.-1e-8):
            return np.inf
        if np.any(np.sum((e/(rad+margins['elbow']))**2,axis=1)<1.-1e-8):
            return np.inf
        if segment_hit(s,e,margins['upperarm']) or segment_hit(e,w,margins['forearm']):
            return np.inf
        return 0.
    return penalty
