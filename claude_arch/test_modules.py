import json, struct, numpy as np
from model import *
# 合成一个 UV 球蒙皮到 head，验证 GLB 解析、镜像后法向朝外、SDF 精度
R, c = 0.10, np.array([0, 1.5, 0.])
th, ph = np.meshgrid(np.linspace(0, np.pi, 41), np.linspace(0, 2*np.pi, 81), indexing='ij')
V = (np.stack([np.sin(th)*np.sin(ph), np.cos(th), np.sin(th)*np.cos(ph)], -1).reshape(-1, 3)*R + c).astype('<f4')
F = []
for i in range(40):
    for j in range(80):
        a = i*81+j; F += [[a, a+81, a+82], [a, a+82, a+1]]
F = np.array(F); F = F[np.linalg.norm(np.cross(V[F[:,1]]-V[F[:,0]], V[F[:,2]]-V[F[:,0]]), axis=1) > 1e-9]
assert np.mean(np.sum(np.cross(V[F[:,1]]-V[F[:,0]], V[F[:,2]]-V[F[:,0]])*(V[F].mean(1)-c), 1) > 0) > .99
F = F.astype('<u4').ravel(); n = len(V)
J = np.zeros((n, 4), 'u1'); J[:, 0] = 1; W = np.zeros((n, 4), '<f4'); W[:, 0] = 1
ibm = np.stack([np.eye(4), np.eye(4)]); ibm[0, :3, 3] = -np.array([0, .9, 0]); ibm[1, :3, 3] = -np.array([0, 1.43, 0])
ibm = ibm.transpose(0, 2, 1).astype('<f4')
blob = b''; views = []; accs = []
for arr, ct, ty in [(V,5126,'VEC3'),(J,5121,'VEC4'),(W,5126,'VEC4'),(F,5125,'SCALAR'),(ibm,5126,'MAT4')]:
    raw = arr.tobytes(); views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(raw))); blob += raw
    accs.append(dict(bufferView=len(views)-1, componentType=ct, type=ty, count=len(arr)))
g = dict(asset=dict(version='2.0'), accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(blob))],
         nodes=[dict(name='hips'), dict(name='head'), dict(mesh=0, skin=0)],
         skins=[dict(joints=[0, 1], inverseBindMatrices=4)],
         meshes=[dict(primitives=[dict(attributes=dict(POSITION=0, JOINTS_0=1, WEIGHTS_0=2), indices=3)])])
js = json.dumps(g).encode(); js += b' ' * (-len(js) % 4)
open('/tmp/s.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, 28+len(js)+len(blob)) +
    struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
export('/tmp/s.glb', '/tmp/s.npz')
S = MeshSurface('/tmp/s.npz', 'head'); ctr = np.array([0, 7.0, 0])
rng = np.random.default_rng(1); d = unit(rng.normal(size=(500, 3))); r = rng.uniform(8, 13, (500, 1))
err = np.abs(S.sdf(ctr + d*r) - (r[:, 0]-10))
print('mesh sdf err cm: mean %.3f max %.3f' % (err.mean(), err.max()))
p, nn = S.anchor(-60, -20); print('anchor radius %.2f normal·radial %.3f' % (np.linalg.norm(p-ctr), nn @ unit(p-ctr)))
