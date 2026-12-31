# 白模舞蹈程序（音乐驱动手指舞）

一条命令：音乐进，白模 3D 模型跳手指舞的 mp4 出（带音乐），附编排
sequence.json 与 QC 验收报告。全自动，中途不需人工，零视频生成额度。

## 用法
```bash
cd <workspace>/ajian-mazat-demo
# 30 拍整首，白模半身 + 轻运镜
python3 dance.py <音乐.mp3> --beats 30 --camera beat --out out/dance.mp4
# 4 秒小样，换种子
python3 dance.py <音乐.mp3> --seconds 4 --seed 7 --out out/sample.mp4
# 批量：多种子 / 多首
python3 dance.py <音乐.mp3> --beats 30 --seeds 1,2,3 --out out/batch.mp4
python3 dance.py x --batch musics.txt --beats 30 --out out/batch.mp4
# 换角色 / 权重 / 全身景别 / 关白模
python3 dance.py <音乐.mp3> --vrm /path/char.vrm --weights gesture --cam full --no-white
```
默认参数在 `dance.config.json`（白模开、半身、静态镜头、720x1280、
3 并行渲染、种子 20261228），CLI 参数覆盖。

## 产物（out/ 下，同 stem）
- `<stem>.mp4` 成片（带音乐） · `<stem>.bvh` 51 关节动作
- `<stem>-sequence.json` 编排（原子/手势/拍位/秒位）
- `<stem>-qc.json` + `<stem>-qc-contact.jpg` QC（帧差跳帧、落点偏差、
  双手驱动/手指转角、关键帧拼图供目检手数量与指长）
- `<stem>-meta.json` 全参数与限位触发统计

## 管线结构（模块）
1. 音乐分析 `dance.py:estimate_beat` — BPM/拍相位估计（三连音陷阱修正）
2. 编排 原子库 `choreograph.py` — 838 簇原子、防跳帧四层、音乐结构布局、权重
3. 转换+限位+碰撞 `dance.py:traj_to_bvh_frames` — 2D 轨迹 IK、手指预设混合、
   关节限位表钳制（肘<=150°、腕<=80°、手指分节上限等）后时序平滑；
   躯干碰撞避让（anime-body v3 内衣版六椭球 SDF，肘/腕/掌/指尖逐帧推出，
   两骨 IK 重解、手部朝向保留，默认开，`--no-collision` 关）
4. 渲染+运镜 `render/index.html`+`shoot.mjs` — three-vrm 白模（无头发、
   哑光浅灰）、半身/全身相机、`--camera beat` 拍点 punch-in/横移/轻环绕，
   多进程分片并行截图
5. QC `qc.py` — 帧差、落点偏差、双手 sanity、拼图

## 依赖
Python3 + numpy + Pillow、Node + puppeteer/three/@pixiv/three-vrm
（render/node_modules 已装）、ffmpeg。原子库路径写死在 dance.py 的
ATOM_DIR。角色 Mika.vrm 为 Mazat 导出（CC BY 4.0，使用须署名 Mazat）；
Ajian Motion 引擎 MIT。

## 短板
- 渲染软件光栅约 0.45 秒/帧（3 并行后），30 拍一版约 3 分钟；上 GPU 可大幅提速
- 2D 轨迹无深度：手前后伸缩、掌心朝向靠启发式；手进躯干穿模已由
  碰撞避让解决（六椭球重标后 30 拍穿模帧 231/427→0、最大深度
  7.25→0cm，悬停最小间隙椭球面 0.87cm/网格面约 0.3cm），
  手掌与手指自碰撞未处理；手指增益已标定约 1.0（拇指 0.95），
  模型指节比真人长约 1.45 倍，指尖绝对误差有结构下限
- 腿部静态站姿+髋律动（源视频半身）；手指预设无扇形展开
- BPM 估计对变速/弱鼓点未验，`--bpm` 可覆盖；音乐短于舞长时循环截段
- QC 手数量/指长为拼图目检，自动项是帧差/落点/驱动 sanity
