"""拇指对掌：CMC 3DoF + 两节屈曲，直接解“指腹碰哪里”，替代只给三个弯曲角。"""
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Rot
from body import *

def solve_thumb(sk, side, frame, finger='Index', k=1, clear=1.7):
    """finger/k: 目标指与关节(0根,1中,2远,3尖)。返回三节局部旋转与残差距离。"""
    pts, _, ix = hand_points(sk, side); mid, n = palm_frame(sk, side)
    o = [sk['off'][f'{side}Thumb{s}'] for s in segs('Thumb')]
    tgt = pts[frame, ix[finger, k]] + n * clear
    tipv = unit(o[2]) * TIP['Thumb']
    hinge = [unit(np.cross(unit(v), n)) for v in o[1:]]
    def chain(x):
        R = Rot.from_rotvec(x[:3]); p = o[0] + R.apply(o[1]); q = [o[0], p]
        r1 = R * Rot.from_rotvec(hinge[0] * x[3]); p = p + r1.apply(o[2]); q.append(p)
        r2 = r1 * Rot.from_rotvec(hinge[1] * x[4]); q.append(p + r2.apply(tipv))
        return q
    def res(x):
        q = chain(x)
        palm = [max(0, .6 - (p - q[0]) @ n) * .3 for p in q[1:]]      # 拇指留在掌心侧
        return np.r_[q[-1] - tgt, x[:3] * 1.2, (x[4] - .66 * x[3]) * 2, palm]
    lo = [-1.0]*3 + [0, 0]; hi = [1.0]*3 + [1.22, 1.05]
    z = least_squares(res, [0, 0, 0, .3, .2], bounds=(lo, hi))
    loc = (Rot.from_rotvec(z.x[:3]), Rot.from_rotvec(hinge[0]*z.x[3]), Rot.from_rotvec(hinge[1]*z.x[4]))
    return loc, float(np.linalg.norm(chain(z.x)[-1] - tgt))
