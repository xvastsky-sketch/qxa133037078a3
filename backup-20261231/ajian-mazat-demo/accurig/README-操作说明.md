# AccuRIG 白模绑骨操作说明

## 包内文件
- `white-model-165cm.obj` + `white-model-165cm.mtl`：**首选导入这个**。48,550 顶点 / 91,456 三角面，身高 165（单位 cm），Y 轴向上，正面朝 +Z，脚底 y=0，A-pose，无骨骼，哑光浅灰材质。
- `white-model-165cm.fbx`：ASCII FBX 7.4 备用版（本地无 Blender/Assimp 工具链，手写生成未经 AccuRIG 实测；OBJ 能导入就不用它，OBJ 导入失败再试它）。

## 1. 下载安装（只走官网）
- 官网页：https://www.reallusion.com/auto-rig/accurig/ 或 https://actorcore.reallusion.com/accurig
- 官方定性：免费下载的独立绑骨程序（Free download / free software），5 步引导绑骨，可直接导出 FBX、USD 到 Blender、Unity、Unreal、Maya 等。免费版支持单网格 A/T-pose、人体、自动关节、手部绑骨与手指数量、保存骨骼定义、遮罩不用骨骼、姿势偏移；不能编辑蒙皮权重、不能减面、不能面部绑骨（那些是付费 Character Creator 的高级版）。
- 系统要求（官方手册）：Windows 11/10/8 64 位，DirectX 11；最低双核 CPU、4GB 内存、5GB 硬盘、GTX 400 / HD 5000 级显卡 1GB 显存；推荐 i5 双核以上、8GB 内存、10GB 硬盘、1920×1080、GTX 600 / HD 7000 以上。
- 首次启动需要登录免费 Reallusion/ActorCore 账号（官方更新日志：1.3.6 起启动即要求登录）。注册免费，不用绑卡；ActorCore 动作库里付费动作不要买，我们只要绑骨导出。
- 不要从第三方站下安装包，只下官网的。

## 2. 导入
1. 打开 AccuRIG，登录账号。
2. 第 1 步 Load Character：把 `white-model-165cm.obj` 拖进红框，或点 Choose File 选它（.mtl 和 .obj 保持同目录）。
3. 第 2 步 Check Model：确认模型正面朝向你、站直、身高约 165cm（不是 1.65 或 16500）。若背对你，用朝向校正转 180°；中心线对准骨盆中线。

## 3. 身体关节检查（第 3 步 Rig Body）
- 程序自动布关节后逐个核对，拖动修正偏位点：头/颈、双肩、双肘、双腕、骨盆、双髋、双膝、双踝。
- 重点看肩关节是否落在肩头内侧、肘腕是否在手臂中轴、髋关节是否在胯部两侧、膝踝是否在腿中轴。侧面视图再核一遍前后位置。

## 4. 手部（第 4 步 Rig Hand）
- 手指数量选 **5**（五指）。
- 逐指核对指根与指节关节是否落在每根手指上，拇指方向是否正确；左右手各查一遍。

## 5. 校准测试（第 5 步 Calibrate）
- 套用校准姿势/预览动作，重点看：抬臂时腋下有没有蹼膜拉伸、握拳时手指是否爪形粘连、肘膝弯曲是否塌陷、转头是否拉扯脖子。
- 有明显问题就退回第 3/4 步挪关节再校准；关节位置对了权重才对。

## 6. 导出
1. 进最后一步 Add Motions，点右下角 Export。
2. 格式选 FBX，Target Application（目标应用）选 **Blender**。
3. Include 选只导出角色（Character only，不要带动作）。
4. Embed Texture（内嵌贴图）可勾可不勾，白模无贴图不影响。
5. 点 Export，存成 `white-model-accurig.fbx`。

## 7. 发回小珊
- 把导出的 `white-model-accurig.fbx` 发回聊天（或放共享位置告诉小珊路径）。
- 小珊接手：转带骨骼 GLB、套舞蹈 BVH 渲染验证、与本地绑骨版同动作对照腋下和手指，好的设默认白模。

## 官方链接
- 产品页：https://www.reallusion.com/auto-rig/accurig/
- ActorCore 页：https://actorcore.reallusion.com/accurig
- 官方手册快速指南：https://manual.reallusion.com/AccuRig-2/2.0/03-introducing-the-user-interface/quick-guide.htm
- 系统要求：https://manual.reallusion.com/AccuRig-2/1.0/03-introducing-the-user-interface/system_requirements.htm
- 导出说明：https://manual.reallusion.com/AccuRig-2/2.0/09-add-motions/export.htm
