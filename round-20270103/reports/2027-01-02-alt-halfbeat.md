# 2027-01-02 19:05 轮报告：x_cross>bloom_spin 复刻修复 + 左右错半拍审计

被测/编辑文件 `~/workspace/ts-spaces/shou-zhi-wu-dong-zuo-ku/assets/whitemodel.js`
基线 sha a53e166b79dc7a4b（动手前复核一致，无并发改动）→ 新 sha
**00049affc7bf416c**。用户 2027-01-02 纠正（x_sky 重定、bloom_spin 双掌心相对）
未回退。本地零额度，未生视频、未派单。

## 任务1 复刻修复（数值）

- 坏边定位：x_cross>bloom_spin 落点前最后约 0.03 拍，左拇指掌骨
  finger1-1.L 横穿右腕 wrist.R（1/64 pen0.26/tri3.15/cross8 @1.988；
  1/256 pen2.54/tri4.59 @1.98）。端点本身干净，是接近路径拓扑问题。
- 通用机制（无逐边硬编码、未放宽门禁/掩码、未改端点语义）：
  **叠腕落点分层弧**——进交叠开花时双腕按落点层序预分层（左前层 +z /
  右后层 −z，与 spinWrist 左前右后同序）12mm，包络
  sin(π·clamp((tS−.45)/.55)) 随手指进度后半程展开再收回贴触；
  拇指掌骨从前层绕过对侧腕落位。8mm 起 1/256 清零，取 12mm 留余量；
  包络尾部延迟（sin π·tS^1.5）试过反恶化（tri4.89）否决。
- 验收（新代码实跑）：
  - 目标边 1/256：PASS，pen/tri/cross 全 0。
  - bloom_spin 全部 28 条入边 1/64：全 PASS、pen/tri 全 0。
  - focus 边（x_sky+bloom_spin 进出 110 边）1/64：**110/110 PASS，
    pen/tri/cross/IK/腕超限全 0**；与基线 focus 对照仅目标边
    REVIEW→PASS，其余 109 边数值不变。
  - 全矩阵 1/64（812 边，4 分片）：**812/812 PASS，max pen/tri/cross/
    IK/腕超限全 0，采样 83,708 帧**；相对基线 gate 811/812 回退 0 边。
  - 静态 auditAll：**29/29 PASS**（x_reach tri0.41 为既有值，未变）。
- gate 同步：GATE_PASS_EDGES 811→812，掩码 x_cross 位恢复
  （402653182→402653183），回读 out/in 计数和均为 812；
  index.html 三处徽标更新为 812/812（1/64 密帧）+ 错半拍口径。

## 任务2 左右错半拍审计（数值）

- 新增 `__audit.altTransition(k1,k2,{stepBeats,lagBeats=0.5})`：
  左手按正常节拍 k1→k2 落点保持（呼吸微摆包络随延迟窗展开），
  右手整体延迟 lagBeats（延迟期内保持 k1 姿势，进入保持段后带现成
  呼吸微摆/蠕变），采样窗 [span−travel, span+lagBeats]。
  实现：sample() 加 opts.altLagBeats（每手局部拍 bS，弧线包络/
  chin/wave/press/肘混合/中面分离/heartLoad 均随本手混合量；
  非错拍路径逐值不变，focus 对照已证），测量与 transition 共用
  同一循环（auditTransitionLag），返回结构一致并加 lagBeats 字段。
- 编排播放未接入：draw()/compose 仍走镜像+2 帧小滞后路径。接入点
  已就绪——播放循环给 sample 传 altLagBeats，并给编排加左右错拍
  双手关系模式 + 对应门禁矩阵；本轮只落审计层，避免未审编排上线。
- 抽查 1/64、lagBeats=0.5（work/alt-check.jsonl）：
  - 非接触对 28 边（victory/sky/push/wave/open/rock/fist/chin/catpaw/
    x_raise 互转，含 fist 全部 9 条出边）：**28/28 PASS，
    max pen/tri/cross/IK/腕超限全 0**，不崩、数值可信。
  - 接触对 12 边单列：10 PASS 全零；2 REVIEW 均为进 bloom_spin——
    victory>bloom_spin pen4.35@2.316/tri6.67@2.456/cross59、
    x_cross>bloom_spin pen2.69@2.456/tri4.91@2.456/cross14，
    骨骼对同为 finger1-1.L × wrist.R：左手先叠腕落位后，晚到右腕
    穿过已就位的左拇指掌骨。错半拍先破接触属预期，接触联动模式
    不走错半拍（Claude 方案双手关系分工），本轮不修、如实记。

## 四角度核对（语义，与数值分开）

截图 audits/（clay 渲染，正/45/侧/背各一）：
- x_cross-bloom_spin-beat1.988-{front,45,side,back}.png（原坏拍）与
  beat1.999 同组（落点）：正面双腕中线叠触、双掌心相对（掌面侧向
  相对、指扇交叠半卷）、拇指分居两侧，无可见互穿；侧面双手前后
  分层可读。背面双手被躯干遮挡、仅见双肘，**背面手指不可观测**，
  如实记，不以数值冒充。
- fist-victory-alt-beat2-{front,45,side,back}.png（错半拍样本）：
  正面角色左手已落点比耶（掌朝镜头、V 形清晰），右手仍在握拳
  打开途中，错半拍语义可读；背面同理手指不可观测。
- 语义待用户目检项不变：x_heart 定格掌向、手语专名 9 条（w=0 脑补）、
  猫爪/握拳拇指观感。本轮未新增脑补姿势。

## 改动清单

- whitemodel.js：叠腕落点分层弧；sample() altLagBeats 错半拍采样；
  auditTransition 重构共用测量 + auditAltTransition 导出；
  gate 812/812 + 掩码恢复 + 轮次注释。diff 约 127 行增删。
- index.html：三处徽标口径更新（812/812 1/64 + 错半拍非接触 28/28）。
- 证据：work/focus64-new.jsonl、work/matrix64-{0..3}.jsonl、
  work/auditall-new.log、work/alt-check.jsonl、audits/ 12 张截图。

## 下一轮建议

1. 错半拍编排接入：compose 双手关系加「交替错半拍」模式（非接触段
   启用、接触段自动切接触联动），播放传 altLagBeats，UI 开关；
   接入后跑错半拍全矩阵非接触子集 1/64 建门禁掩码。
2. 进 bloom_spin 错半拍 2 条 REVIEW 若要支持：左手落点保持期给
   拇指掌骨让位弧（右腕到达前左腕微抬/前送），或右腕分层弧加大；
   仅当编排要在接触落点用错半拍时才做。
3. 运镜裁切边距核验（队列既有项）与手语 9 条/x_heart 语义目检
   仍等用户。
