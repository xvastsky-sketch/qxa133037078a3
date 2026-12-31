#!/usr/bin/env python3
"""手语102手形骨架预验: FK指尖/限位/c一致性/d-p正交/重复别名/接触距离。
骨架预验 != 白模网格验收 (pose-finger-dance skill口径), 只作入库前门禁。"""
import json, math, collections, pathlib
SRC = pathlib.Path.home()/'workspace/proactivity/2026-12-30-evening/sign-language/handshapes.json'
OUT = pathlib.Path(__file__).parent
d = json.loads(SRC.read_text()); E = d['entries']; lim = d['limits_deg']
KEYS = ['T','I','M','R','P']
# 指根位置(cm, 掌面坐标: x横向拇指侧为正, y向指尖) 与三节长(cm) 设计值
BASE = {'T':(3.2,-1.5),'I':(2.4,4.2),'M':(0.8,4.6),'R':(-0.8,4.4),'P':(-2.3,3.8)}
SEG  = {'T':(3.2,2.6,2.2),'I':(4.2,2.8,2.0),'M':(4.6,3.2,2.2),'R':(4.2,3.0,2.0),'P':(3.2,2.2,1.7)}
REST_DIR = {'T':55,'I':6,'M':0,'R':-6,'P':-12}  # 静止指向角(deg, 自+y起, 正向拇指侧)

def fk(e):
    """返回每指4个关节点2D坐标(掌面投影; 弯曲朝掌心在投影中缩短, 用cos累计角)。"""
    pts = {}
    for k in KEYS:
        spread, mcp, pip, dip = e['hand']['fingers'][k]
        ang = math.radians(REST_DIR[k] + spread)   # 指向角
        x, y = BASE[k]; joints = [(x, y)]; flex = 0.0
        for seg, f in zip(SEG[k], (mcp, pip, dip)):
            flex += math.radians(f)
            # 投影长度: 弯曲使节段朝掌心转出掌面, 投影缩短 cos(flex); 方向在掌面内随弯曲略收
            L = seg * max(math.cos(flex), 0.05)
            x += L * math.sin(ang); y += L * math.cos(ang)
            joints.append((x, y))
        pts[k] = joints
    return pts

def norm(v):
    n = math.sqrt(sum(x*x for x in v)); return [x/n for x in v], n

results = []
for e in E:
    issues = []
    # 限位
    for i, k in enumerate(KEYS):
        sp, *flex = e['hand']['fingers'][k]; L = lim[str(i+1)]
        if not (L['spread'][0] <= sp <= L['spread'][1]): issues.append(f'{k}spread越界')
        for j, f in enumerate(flex):
            if not (0 <= f <= L['flex_max'][j]): issues.append(f'{k}flex{j}越界')
    # c一致性
    for i, k in enumerate(KEYS):
        f = e['hand']['fingers'][k]; fm = lim[str(i+1)]['flex_max']
        pred = sum(f[j+1]/fm[j] for j in range(3))/3
        if abs(pred - e['hand']['c'][i]) > 0.01: issues.append(f'{k}c不一致')
    # d/p
    dv, nd = norm(e['hand']['d']); pv, np_ = norm(e['hand']['p'])
    dot = sum(a*b for a, b in zip(dv, pv))
    if abs(nd-1) > 0.05: issues.append(f'd非单位({nd:.2f})')
    if abs(np_-1) > 0.05: issues.append(f'p非单位({np_:.2f})')
    if abs(dot) > 0.35: issues.append(f'd/p不垂直(dot={dot:.2f})')
    # FK指尖与接触
    pts = fk(e); tips = {k: pts[k][-1] for k in KEYS}
    tipdist = {}
    for a in range(5):
        for b in range(a+1, 5):
            ka, kb = KEYS[a], KEYS[b]
            tipdist[f'{ka}{kb}'] = round(math.dist(tips[ka], tips[kb]), 2)
    contact = e['morphology'] in ('捏','环','O','OK','聚','兰花指')
    min_tip = min(tipdist.values())
    if contact and min_tip > 3.5: issues.append(f'接触类最小指尖距{min_tip}cm>3.5(投影)')
    # 伸/并/平: 选中指应明显伸于未选中
    if e['morphology'] in ('伸','并','平') and len(e['selected_fingers']) < 5:
        sel = [e['hand']['c'][i-1] for i in e['selected_fingers']]
        uns = [e['hand']['c'][i] for i in range(5) if i+1 not in e['selected_fingers']]
        if sel and uns and max(sel) > min(uns) - 0.15: issues.append('选中/未选中伸屈分离不足')
    results.append({'id': e['id'], 'code': e['code'], 'category': e['category'],
                    'confidence': e['confidence'], 'w': e['w'], 'morphology': e['morphology'],
                    'issues': issues, 'min_tip_cm': min_tip, 'tipdist_cm': tipdist,
                    'verdict': 'REVIEW' if issues else 'SKELETON_OK'})

# 重复/别名: 同参数集, 首个为 canonical, 其余 alias_of; 同类内重合=缺陷标记
sig = lambda e: json.dumps([e['hand']['c'], e['hand']['fingers'], e['hand']['d'], e['hand']['p']], sort_keys=True)
groups = collections.defaultdict(list)
for e in E: groups[sig(e)].append(e)
alias = {}
for g in groups.values():
    if len(g) > 1:
        for e in g[1:]: alias[e['id']] = g[0]['id']
same_cat_dup = [ [e['id']+' '+e['code'] for e in g] for g in groups.values()
                 if len(g) > 1 and len({e['category'] for e in g}) == 1 ]
for r in results: r['alias_of'] = alias.get(r['id'])

summary = {
 'total': len(E), 'unique_param_sets': len(groups),
 'alias_entries': len(alias), 'same_category_dup_groups': same_cat_dup,
 'skeleton_ok': sum(r['verdict']=='SKELETON_OK' for r in results),
 'review': [r['id']+' '+r['code']+': '+';'.join(r['issues']) for r in results if r['issues']],
 'by_confidence': dict(collections.Counter(e['confidence'] for e in E)),
}
(OUT/'validation.json').write_text(json.dumps({'summary': summary, 'results': results}, ensure_ascii=False, indent=1))
print(json.dumps(summary, ensure_ascii=False, indent=1))

# v2: 修 FS-P d/p 正交(投影法, 保留原意), 写 alias_of 与骨架预验结论, 其余参数不动
v2 = json.loads(json.dumps(d))
for e in v2['entries']:
    e['alias_of'] = alias.get(e['id'])
    r = next(x for x in results if x['id'] == e['id'])
    e['skeleton_check'] = r['verdict']
    if e['id'] == 'FS-P':
        dv, _ = norm(e['hand']['d']); pv, _ = norm(e['hand']['p'])
        dot = sum(a*b for a, b in zip(dv, pv))
        pv2, _ = norm([pv[i]-dot*dv[i] for i in range(3)])
        e['hand']['d'] = [round(x, 3) for x in dv]
        e['hand']['p'] = [round(x, 3) for x in pv2]
        e['note'] += '; 2026-12-31骨架预验修正d/p正交(投影法)'
v2['format'] += ' | v2(2026-12-31): alias_of=同参数别名指向canonical, skeleton_check=骨架预验结论(非白模网格验收)'
(OUT/'handshapes-v2.json').write_text(json.dumps(v2, ensure_ascii=False, indent=1))
print('wrote validation.json + handshapes-v2.json')
