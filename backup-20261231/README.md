# 手指舞白模项目备份 2026-12-31

版本日期：2026-12-31（覆盖更新授权，备份一版整个项目）。

## 结构
- `ajian-mazat-demo/` 本地白模舞蹈程序代码与数据（dance.py 原子编排卡拍、手指模板/碰撞/头部三轴、render/ 渲染、ajian-motion/ 动作引擎、anime-body*/ 素体生成代码、mesh2motion/）。
- `skills/whitemodel-fingerdance/` 白模手指舞代码控制 skill 全文。
- `skills/pose-finger-dance/` GPT pose-finger-dance skill 全文（含 heart-to-v.json）。
- `sign-language/` 中国手语 102 手形参数库（含 handshapes-v4.json 接触 minimax+方位序版）。
- `goal-9-rounds/` 持续优化三轮报告与参数（手语验收/接触求参/聚拢 minimax）。

## 空间
Muse 空间「手指舞动作库」slug `shou-zhi-wu-dong-zuo-ku`，源码在空间内未随仓导出。界面现状：七个测试台分台切换（拍摄台/全身控制/比心校准/手语102/自查循环/提取验证/库与说明），拍摄台画面下常显女性化轮廓滑杆 0-150%（胸型加强版默认100%峰前移52mm），腿部双脚钉地膝弯摇晃+独立腿节奏轨道，手部接触锚点锁定不受身体预设影响。

## 验收数值（2026-12-31）
- 手背比心接触距：食指 0mm、中指 0.041mm，全身体预设恒定，IK 误差 0。
- 脚掌漂移 0mm、旋转 0°；顶胯膝弯 10.8°/26.3°、骨盆横移 5.5cm。
- 手语 102：84 PASS / 9 REVIEW / 9 待校准，限位 0 越界；五指聚拢三组最大指尖距 22.8/22.0/24.1mm 维持 REVIEW，下一轮加掌弓 cupping 重拟合。

## 排除清单（不入仓）
- 模型二进制（.glb/.vrm/.npz/.fbx/.obj/.wasm/.bin 等）：体积大；anime-body 模型不可单独分发（代码 Apache、发布须署名）；SMPL/SMPL-X/MANO 许可限制不进公开仓。模型在本地 workspace 的 ajian-mazat-demo/ 下（anime-body-v4 真人化白内衣为默认白模）。
- 视频/图片/音频与渲染输出 out/、sand3d-test/ 第三方 venv 环境、__pycache__、>2MB 文件。
- 无 key/token/密码/cookie；本地绝对路径已改相对说明。

## 恢复方法
克隆本仓取 backup-20261231/，代码放回 workspace/ajian-mazat-demo/，skills 放回 workspace/custom-skills/，模型二进制从本地备份补回（anime-body 按其参数重生成亦可）；空间在 Muse 内按 slug 打开。本地零额度渲染，生视频烧额度须用户点头。
