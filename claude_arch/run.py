"""python run.py 输入.bvh 输出.bvh [原子名] [model.npz]"""
import sys, json, time
from body import *; from solve import *; from accept import report, worst, verdict

src, dst = sys.argv[1], sys.argv[2]
name = sys.argv[3] if len(sys.argv) > 3 else 'jaw_fist'
sk = load_bvh(src); T = sk['T']; S = default_surfaces()
if len(sys.argv) > 4:                       # 目标模型的骨长 + 真网格
    from model import use_model_skeleton, MeshSurface
    use_model_skeleton(sk, sys.argv[4])
    S = [MeshSurface(sys.argv[4], b) for b in ('head', 'neck', 'chest', 'spine')]
by_bone = {}
for s in S: by_bone.setdefault(s.bone, s)
spec = json.load(open('atoms.json'))
ATOM = [dict(c, surface=by_bone[c.get('surface', 'head')], w=phase(T, *c['frames'])) for c in spec[name]]
t = time.time()
print('BEFORE', json.dumps(report(sk, S, ATOM)))
print('shape ', apply_shapes(sk, ATOM, spec['_shapes']))
head_expose(sk, ATOM)
for n in ('head', 'neck', 'chest', 'spine'): sk['local'][n] = smooth_rot(sk['local'][n])
for side in ('left', 'right'): solve_side(sk, side, ATOM, S)
for n in list(sk['local']):
    if any(f in n for f in FINGERS): sk['local'][n] = smooth_rot(sk['local'][n])
rep = report(sk, S, ATOM)
print('AFTER ', json.dumps(rep))
save_bvh(dst, sk)
print('回读  ', json.dumps(report(load_bvh(dst), S, [])))
print('门禁  ', verdict(rep), f'{time.time()-t:.0f}s')
