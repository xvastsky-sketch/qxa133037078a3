"""Fix white-action2 splice: right arm came from pre-fingeraxis template BVH
(curl axis flipped -> fingers evert backward). Rewrite right fingers with
current axis cross(dir,palm_normal) + 比心 template. Base b38 (cheek hand
already clear of face vs b30 thumb-in-cheek)."""
import math, numpy as np, dance as D
src='out/white-action2-b38.bvh'; dst='out/white-action2-fixed.bvh'
root,joints=D.parse_bvh_hierarchy(src)
by={j.name:j for j in joints}
rest={}
def fk(j,p):
    rest[j.name]=p+j.offset
    for c in j.children: fk(c,rest[j.name])
fk(root,np.zeros(3))
rest_dir={}
for j in joints:
    if j.children:
        child=by[f'{j.name[:-4]}MiddleProximal'] if j.name in ('leftHand','rightHand') else j.children[0]
        d=rest[child.name]-rest[j.name]; rest_dir[j.name]=d/np.linalg.norm(d)
for j in joints:
    if j.name not in rest_dir and j.parent is not None and j.parent.name in rest_dir:
        rest_dir[j.name]=rest_dir[j.parent.name]
palm={}
for side in ('left','right'):
    spread=rest[f'{side}IndexProximal']-rest[f'{side}LittleProximal']
    n=np.cross(spread,rest_dir[f'{side}MiddleProximal']); n/=np.linalg.norm(n)
    if (side=='left')!=(n[0]>0): n=-n
    palm[side]=n
print('palm',palm)
# read motion
txt=open(src).read(); hier,motion=txt.split('MOTION')
lines=motion.strip().splitlines(); nfr=int(lines[0].split(':')[1]); ft=float(lines[1].split(':')[1])
order=[j.name for j in joints]
frames=[]
for ln in lines[2:2+nfr]:
    vals=[float(x) for x in ln.split()]; fr={'hips_pos':tuple(vals[:3])}; i=3
    for name in order:
        fr[name]=tuple(vals[i:i+3]); i+=3
    frames.append(fr)
# rewrite right fingers: 比心 template, current curl axis
for fr in frames:
    for fname in D.FINGER_CHAINS:
        curl=D.link_curl(D.GESTURE_PRESETS['比心'][fname],fname)
        segs=('Metacarpal','Proximal','Distal') if fname=='Thumb' else ('Proximal','Intermediate','Distal')
        for k,seg in enumerate(segs):
            jname=f'right{fname}{seg}'
            d=rest_dir[jname]; axis=np.cross(d,palm['right'])
            if np.linalg.norm(axis)<0.1: axis=np.array([0,0,1.0])
            fr[jname]=D.q_to_euler_zxy(D.qaxis(axis,math.radians(curl[k])))
D.write_bvh(dst,root,joints,frames,ft)
print('wrote',dst,len(frames),'frames')
