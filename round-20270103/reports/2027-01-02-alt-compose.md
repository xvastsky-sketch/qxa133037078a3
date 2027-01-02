# 2027-01-02 21:05 轮报告：错半拍编排接入 + 非接触子集门禁掩码

编辑文件 `~/workspace/ts-spaces/shou-zhi-wu-dong-zuo-ku/assets/whitemodel.js`
基线 sha **00049affc7bf416c**（动手前复核一致，无并发改动）→ 新 sha
**0de15f95b0274841**；`index.html` fdf9a50d71747d70 → **75c3027f9dbf4450**。
本地零额度，未生视频、未派单；未改动作端点语义，未放宽任何门禁/掩码
（同步 GATE 掩码 812/812 不动）。

## 240 边数值（接入前实测，alt240.jsonl）

altTransition(stepBeats=1/64, lagBeats=0.5) 非接触子集 16×15=240 条
有向边全量（4 分片，采样 32,072 帧）：**PASS 239/240**，max tri/IK/
腕超限全 0；pen>0 仅 1 边。唯一 REVIEW：**chin>sky pen14.87
@b=0.722**（右中指远节对头，窄窗尖峰：1/256 探针窗宽约 0.017 拍、
姿势连续、最近头顶点距 minMM≈4.5mm，疑颊部凹面顶点法向有向距离
高估，但按门禁如实排除）。REVIEW 1 条远低于 24 条停手线，继续接入：
该边排除出 ALT_GATE_PASS_MASK，关系回退联动；ALT_PASS_EDGES=239/
ALT_TOTAL_EDGES=240，掩码沿用 GATE_KEYS 下标位、仅非接触源有条目。

## 改动清单

- whitemodel.js（diff 约 100 行增删）：
  - ALT_CONTACT_KEYS（13）/ ALT_NONCONTACT_KEYS（16）/
    ALT_GATE_PASS_MASK / altRelation(k1,k2)：掩码 PASS 返回 'alt'，
    接触源/目标、自边、REVIEW 边一律 'linked'（预设变体按 gateBase）。
  - sample() 新增 opts.altMode：左手走 g、右手走 g−lag(g)；lag 目标
    按当前格出边关系（alt=0.5 / linked=0），每格开头
    min(1,span−travel) 拍内 cubic smoothstep 过渡、窗外恒定，进入
    过渡段时 lag 已恒定、接触段 lag=0 联动。每手按本手局部时间解析
    自己的格（sideCtx 影子变量 i/k1/k2/span/b/A/D/vc/arc/press/
    chinW/waveW/hold/travel/linkedPair/moving/out），其余公式不变；
    body/phase/anchorX/rootOff/pushBase 全局左手口径；endpoint 肘
    混合用本手 k1/k2/vc；heartLoad 取两手 phaseMix 之 min（随较晚
    一手）；frame 仅在开启时多 altMode/lag/relation 字段。
  - 两处实测修正（见下「偏离与决策」）：右手 2 帧微滞后包络按
    (1−2·lag) 缩放；中面分离 sepW 取两手 npw 之 min。
  - compose() info 增加 relations 数组（相邻边含闭环边），不改选序。
  - draw() 开启时传 altMode:true；状态行后缀「左右错半拍」/
    「接触联动」（净身立姿状态优先不覆盖）；播放栏切换按钮
    id=wmAltMode（文案「双手关系：同步」/「双手关系：错半拍」，
    默认同步，元素缺失时不报错）。
  - __audit 导出 altRelation 与 altGate{date,passEdges,totalEdges,
    contactKeys,nonContactKeys,mask}。
- index.html：wm-tools 内 wmPlay 旁加 wmAltMode 按钮；顶部徽标与
  审计注释更新为错半拍非接触 239/240 已接入播放口径。

## 数值验收（全部实跑）

- altMode 关逐值一致：基线 vs 新版 674 行 sample 数值（6 条序列
  同步采样 + 4 边 altLagBeats 采样，含腕/四元数/五指/chinW/vc/
  heartLoad/IK/扭转）**0 diff**；compose 种子 0–23 同种子同序列
  （仅多 relations）；上轮 alt-check 40 边（非接触 28 + 接触 12）
  altTransition 结果与上轮 jsonl **逐行一致**，审计路径行为不变。
- altMode 开示例 seq [fist,victory,heart,sky] 全圈 1/64（512 帧）：
  **pen/tri 全 0**；lag∈[0,0.5]，关系 fist 格 alt / victory、heart
  格 linked / sky 格 alt；lag=0 的 237 帧与同步模式**逐值差 0**
  （含 heart 接触段 236 帧）；右腕最大步进 5.22mm/(1/64 拍)
  @g=2.172（ramp-down 追赶窗），左腕最大 3.76mm，位置连续无跳变。
- altMode 播放全圈穿透（额外覆盖 ramp 与微滞后）：
  - 非接触两格循环 240 条 1/64（72,960 帧）：PASS 238/240。
    REVIEW 2 条均为既有同步上下文尖峰、非 altMode 引入：
    [victory,chin] pen13.77@g=2.797（右中指近节对头，minMM 6.16；
    同步 [chin,victory] 循环同族 pen14.62@0.203）、[chin,bloom]
    tri1.05@g=7.594（左腕×左食指远节，同步同 seq 同值同拍）。
  - 接触进出三元组 224 条 1/32（47,744 帧，ramp-down
    [A,X,C] 208 + ramp-up [heart,X,Y] 16）：PASS 219/224。
    REVIEW 5 条数值与同步模式同 seq 扫描**逐值相同**
    （fist>catpaw>x_triangle tri1.18、fist>catpaw>x_heart
    pen0.87/tri2.24、fist>bloom>x_triangle tri1.19、
    fist>victory>heartR pen2.52/tri3.87、fist>bloom>x_heart
    pen0.95/tri2.18），均为 lag=0 同步等价帧上的既有 seq 上下文
    （槽位指序/身体相位）尖峰。
  - 默认 starter 序列 altMode 全圈 1/64（24 拍）：pen/tri 全 0。
- 静态 auditAll **29/29 PASS**（x_reach tri0.41 为既有值）；
  bloom_spin 进出 56 边 1/64 同步过渡 **56/56 PASS、pen/tri/IK/
  腕超限全 0**，未回退。全矩阵未重跑（轨迹未改）。
- UI harness 实测：wmAltMode 可点切换，状态行同步「双手同步」→
  错半拍「双手同步 · 左右错半拍」→ 切回恢复；真实页面渲染待用户
  客户端目检（本轮无活浏览器验证）。
- node --check：whitemodel.js、index.html 内嵌脚本（1 块）、
  page.js 均通过。

## 偏离与决策（如实记）

1. **dgR 界未达规格括号值**：按规格公式窗长 min(1,span−travel)，
   静态格 hold=0.3 拍，cubic smoothstep 下 dgR/dg 实测
   **[−1.497, 3.497]**（示例 seq），不在 [0.25,1.75] 内；该界仅在
   窗长=1 的格（bloom/catpaw）成立。后果：linked→alt 边界右手在
   0.3 拍窗内短暂反向回退约 0.23 拍轨迹、alt→linked 边界右手
   3.5 倍速追赶。保留字面公式的理由：lag 在进入过渡段前恒定、
   过渡姿势与 altTransition 审计同族；改窗长=1 可满足 dgR 界但
   lag 在过渡段前 0.7 拍仍在变、接触落点前才归零。两者不可兼得
   （Δlag=0.5、可用窗 0.3 拍平均斜率 1.67 > 界 0.75），请用户
   目检播放观感后定下一轮取舍。
2. **微滞后缩放**：右手 2 帧微滞后包络不缩放时 [chin,victory]
   循环右拳贴颊触发对头 pen14.71（审计路径同拍 pen0）；按
   (1−2·lag) 缩放后 lag=0.5 段与审计姿势一致、lag=0 段与同步
   逐值一致、ramp 段连续。
3. **sepW 取 min 不取积**：积在 npw∈(0,1) 时小于同步 npw，破坏
   lag=0 同步等价（实测腕差 2.8mm、fist>victory>heartR pen
   2.52→4.04）；min 为模糊 AND、同格等于同步 npw。审计
   altLagBeats 路径保持原积公式不变。

## 四角度核对（语义，与数值分开）

截图 audits/fist-victory-heart-sky-altmode-beat2-{front,45,side,back}.png
（clay 720×900，seq [fist,victory,heart,sky] g=2.0，lag=0.5，
左手 victory 格、右手 fist→victory 途中）：
- 正面：角色左手已落点比耶（掌朝镜头、V 形清晰、拇指压环/小指），
  右手仍在握拳打开途中（五指半卷爪形），错半拍语义可读，无可见
  互穿、无黑块、双腕分居肩侧无偏移。
- 45°：同上，左 V 靠脸侧、右半卷手在外侧，掌向可读。
- 侧面：双手剖面重叠，V 指向上可读，右手被左手部分遮挡、指序
  不完全可观测，如实记。
- 背面：双手抬至肩上可见（左 V、右半卷拳），手指轮廓可观测，
  但掌向不可观测，不以背面判掌向。
语义待用户目检项不变：x_heart 定格掌向、手语专名 9 条（w=0 脑补）、
猫爪/握拳拇指观感；新增：altMode ramp 窗右手回退/追赶观感。

## 证据文件

本目录 alt240.jsonl（240 边）、work/（alt240-shard.js 分片、
dump-baseline.js 逐值对照、altmode-seq.js 示例、altmode-loops.js
循环/三元组、focus-bloom.js、shots-altmode.js、apply-edit.py、
baseline-whitemodel.js / baseline-index.html 基线副本、各 jsonl/log）、
audits/ 4 张截图。

## 下一轮建议

1. 用户目检 altMode 播放（默认 starter 序列开「双手关系：错半拍」）：
   ramp 窗右手回退/追赶是否可接受；不可接受则改窗长=1 并补
   ramp 段中间 lag 的 240 边抽查（lag=0.25 审计）再定。
2. chin 下颌锚点对头有向距离尖峰专项：同步上下文亦触发
   （chin>victory 循环 pen14.62 在保持段，现有过渡审计窗
   [span−travel, span] 不覆盖保持段）；先截图裁切判真嵌入还是
   颊部凹面误报，再决定修姿势还是修审计口径，不默认放宽门禁。
3. seq 上下文尖峰覆盖：过渡矩阵只审槽位 0，triples 5 条同步
   等价 REVIEW 说明槽位指序/身体相位可致尖峰；可抽 compose
   常用序列做全圈 1/64 普查建上下文清单。
4. 运镜裁切边距核验、手语 9 条与 x_heart 语义目检仍等用户。
