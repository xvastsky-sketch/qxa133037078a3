# 2027-01-02 07:05 轮报告：全矩阵 1/64 密帧普查 + fist>bloom_spin 漏检边复刻

## 选板
上轮队列建议：全矩阵 1/64 密帧普查（1/32 漏检已证真实存在）。本轮跑普查，
漏检边逐一复刻。手语专名 9 条（w=0 来源=脑补）与 x_heart 定格语义仍待用户目检，未动。

## 普查（数值）
- 口径：auditTransition stepBeats=1/64，812 边全量，83,708 帧，4 分片并行约 4.5 分钟。
- 首跑 811/812 PASS，唯一 REVIEW：fist>bloom_spin pen0/tri1.28mm。
  其余边 max pen 0.07mm、次高 tri 0.47mm（均 heartR>x_reach），腕/IK 超限 0 边。
- 静态 auditAll 1/64：29/29 PASS，maxPen 0、maxTri 0.41mm。
- 定位：fist>bloom_spin b=1.659（t=0.536、v=0.948）右手拇指段 x 食指远节
  （finger2-3.R）同侧三角相交 tri1.28；步长 1/256 下 tri1.65，窄窗漏检。
  证据 matrix64-*.jsonl、localize-fist-bloomspin-64.log。

## 修复（1 项通用机制，端点/定格/门禁阈值未动）
- 「握拳进开花拇指晚入」扩到交叠开花并收窄触发：k2 为 bloom/bloom_spin、
  srcFist 且拇指方位>=35（横压环抱，fist/chin 拇指方位 41）时拇指后半程再走，
  四指先展开让出拇指横扫路径。
- 拇指方位为负的交叉握拳源不触发：x_cross 拇指方位 -26.9 已有解交叉绕行，
  无条件晚入实测破 x_cross>bloom_spin pen6.94/tri9.86（副本否决）。
- 副本验证：fist>bloom_spin 1/128、1/256 pen/tri 归零；bloom/bloom_spin
  入边 1/64 共 56/56 PASS。落地经 artifact.edit，徽标与门禁注释更新为
  1/64 口径，GATE_PASS_MASK 不变。

## 独立复跑验收（落地文件，派单方实跑）
- 全矩阵 1/64 复跑 812/812 PASS，83,708 帧；相对首跑仅 fist>bloom_spin
  一边变化（REVIEW tri1.28 -> PASS tri0），回退 0 边。
- max pen 0.07mm、max tri 0.47mm（heartR>x_reach），腕/IK 超限 0。
- 1/128 定向抽查最高风险边：heartR>x_reach pen0.12/tri0.51 REVIEW
  （1/256 pen0.15/tri0.53）、fist>x_cross tri0.78 REVIEW（1/256 同值）；
  chin>x_cross、x_cross>heart 1/128 PASS。两条临界边入下一轮队列。
  注：1/64 全矩阵 tri>0 仅此两边（0.47/0.24），其余 810 边 tri=0。

## 四角度自查（截图 audits/manual-2027-01-02-dense64/，数值与语义分开）
- sheet-fist-bloomspin-b1659-close.jpg：原坏拍正/45/侧/背。正面双手胸前
  半展开、拇指内收、四指半卷，指序可辨，无黑块、无互穿观感、无偏移；
  过渡中段双腕尚未叠触属预期。45/侧双手分离，背面干净。
- sheet-bloomspin-halfcurl-b5.jpg：bloom_spin 半卷定格。正面双腕贴触交叠、
  双掌对前方、手指半卷；侧面双腕前后分层可见；背面无黑块。
  手部偏小逐指指序未能逐指目辨，靠 tri=0 数值兜底，如实记。

## 队列剩余 / 下一轮方向
1. 1/128 两条临界边逐一复刻：heartR>x_reach（指尖接触落点分离弧相关）、
   fist>x_cross（解交叉分离弧/拇指绕行相关）；修后 1/128 复核 + 相关边集回归。
2. x_heart 定格语义目检；手语专名 9 条语义目检（w=0 来源=脑补）。
3. 生视频须用户点头，未派单。
