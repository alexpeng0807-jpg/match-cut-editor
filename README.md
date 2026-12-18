# 动效库 · Motion Library

[打开在线编辑器](https://alexpeng0807-jpg.github.io/match-cut-editor/)

在首页搜索或按分类筛选，鼠标悬停或点按封面可预览。点击「使用模板」进入编辑器。无需登录，素材只在本机处理。

| 模板 | 适合做什么 |
| --- | --- |
| [人体轮廓跟踪](https://alexpeng0807-jpg.github.io/match-cut-editor/follow.html) | 替换单个视频，让文字贴着人物移动。滚动速度可调为正、负或零。导入时默认取视频前 60 秒以内的内容。 |
| [同构闪切](https://alexpeng0807-jpg.github.io/match-cut-editor/match-cut.html) | 替换三组同构图素材，让两侧大字与镜头同步切换。支持原片闪切、三段等长和双镜交替。 |

## 模板操作

同构闪切默认开启「贴纸描边」。在大字样式区关闭它即可恢复原版纯色字，已自定义的颜色会保留。标题和网页装饰不会进入视频。

## 多人画面中锁定一个人

暂停在目标人物清晰、与其他人分开的画面，点击「点选人物锁定」，再点这个人的胸口。编辑器按姿态、位置和服装颜色向前、向后匹配。等待分析结束再播放。点「重新点选人物」会按新选点重新计算整段，取消分析保留旧结果。

锁定模式优先贴合头肩和躯干，不描摹伸出的手臂。短暂漏检会插值，长时间未匹配会隐藏对应文字。跟踪覆盖率只表示存在路径，不保证每一帧准确。遮挡、同色服装、镜头突变或人物太小时需要回放检查。模型在本机运行，处理多人视频比默认的单人分析耗时更长。

## 让文字跟着人动

1. 先选节奏、设置各段时长，再替换镜头素材。默认在导入图片时识别人体，导入视频时自动跟踪。浏览器本地运行模型，分析时可以取消。
2. 在「轮廓文字」里填写内容，调节边距、字号和间距。播放或拖动时间轴检查效果。同一镜头多次出现时，视频从上次的位置接着播放。
3. 调整素材位置、缩放或延长时长后，若界面提示轮廓失效，请点击「识别并跟踪人体」。点击「编辑轮廓」可将当前轮廓转为手动路径，再点「恢复自动」可重新使用已有跟踪。
4. 保存网页会一并保存素材和跟踪数据。导出的视频包含跟随文字。

建议使用支持 WebGL 2 和 WebAssembly SIMD 的新版 Chrome。适合清晰、单人的半身镜头。每秒约分析 12 帧，中间帧插值。多人、快速运动、遮挡或突然切镜可能导致跟错、滞后或抖动。连续未检测到人时隐藏跟踪文字。若整段识别失败，保留原有手动路径。示例素材为静帧，换成视频才会看到动态效果。

## 离线使用

下载仓库后，用桌面 Chrome 打开 `index.html` 即可离线使用。离线浏览动效库需要保留同目录下的模板、assets 和 previews。也可仅复制 follow.html 或 match-cut.html，两个编辑器均可独立使用。

1. 使用同构闪切时先选 A、B 或 C，再替换图片或视频，填写两侧大字。
2. 需要手动排字时，点击「编辑轮廓」并拖动白点。手动路径固定在画面上。
3. 选节奏或拖动时间轴修改分段时长。空格播放，左右方向键逐帧查看。
4. 「保存网页」会把所选素材和参数嵌入新 HTML。分享前请检查其中的素材。
5. 「导出视频」实时录制 1920 × 1080 无声画面，优先 MP4，浏览器不支持时尝试 WebM。导出期间请保持标签页在前台。

## 新增动效

1. 在本地分析参考视频中的构图、时间点、运动路径、遮罩与图层。实现可调参数的编辑器，保留源代码。请勿把私人参考片、密钥或本地文件路径提交到仓库。
2. 为新模板分配稳定、唯一的英文短名。独立编辑器放在根目录的 `短名.html`，提供返回 `./index.html` 的入口。已有模板的地址保持不变。
3. 在 `previews/` 放置同名的 16:9 JPG 封面和无声 MP4 循环预览。在 `src/catalog.json` 新增 id、name、category、description、keywords，分类与搜索会自动更新。独立模板无需填写 sheet，该字段仅用于现有共享编辑器。
4. 运行构建，验证首页、模板、保存与导出。提交源码、资源与生成文件到 main，待 GitHub Pages 部署后再检查在线版。

## 修改源码

- `src/library.html`、`src/library.css`、`src/library.js` 和 `src/catalog.json` 生成动效库首页。

- `src/template.html` 包含面板与时间轴结构。
- `src/style.css` 控制桌面与窄屏布局。
- `src/lock.js` 负责点选、多人姿态分离和双向匹配。
- `src/tracker.js` 负责本地分割、边界提取、时间平滑和跟踪缓存。
- `src/app.js` 包含镜头配置、Canvas 绘制、轮廓采样、播放与导出。节奏表中的时长按每秒 30 帧计。
- `assets/logo.png` 是原版标题，`assets/library.png` 是动效库标题。
- `assets/scenes.png` 是三张等高竖排的 AI 重建示例帧，`assets/dj.png` 是 AI 生成的单人示例。仓库不含参考视频。

在仓库根目录运行以下命令，使用 Python 3.8 或更高版本重新生成动效库首页和两个独立编辑器，无需安装第三方包。

```sh
python3 build.py
```

请修改源文件后重新构建。直接编辑 `index.html` 的内容会在下次构建时被覆盖。

## 本地模型与运行时

`vendor/` 包含 Google [MediaPipe Tasks Vision 0.10.32](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.32) 的浏览器模块、SIMD 运行时和 [Selfie Segmenter float16 v1](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite) 模型（另存为 `person.tflite`）。点选模式使用 [Pose Landmarker Lite v1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task)（另存为 `pose.task`）。构建时压缩并嵌入网页，无需调用外部识别接口。见 [Apache 2.0 许可](vendor/LICENSE)。
