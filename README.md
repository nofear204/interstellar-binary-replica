# 星际双规 · Interstellar Binary

**WebGL2 程序化星系引擎** — 291,400 颗种子星、全屏 HDR 星点渲染、解析式旋臂光照与纯代码合成音效。无外部图片、贴图或音频素材，全部由代码在浏览器中实时生成。

<p align="center">
  <img src="docs/preview.jpg" width="760" alt="实时渲染画面：紫蓝色倾斜双旋臂星系、紧凑亮核与散落的锐星" />
</p>

<p align="center"><sub>800 × 600 · 20 fps · 133 帧 · 291,400 颗粒子 · 实时 WebGL2 渲染</sub></p>

| 星点与旋臂细节 | 交互播放器 |
|:---:|:---:|
| ![星点、旋臂与团块的近距细节](docs/detail.jpg) | ![交互播放器界面](docs/desktop_ui.png) |

<p align="center"><sub>左：硬核星点、重尾锐星、断续旋臂与星团；右：带时间轴、循环、声音与全屏的交互页面。</sub></p>

## 项目概览

星际双规是一套**从数据到像素**的程序化渲染系统：CPU 端按固定种子生成星表，WebGL2 顶点着色器负责差速旋转、闪烁与点精灵尺寸，片元着色器生成硬核星点，另一个全屏 pass 用解析函数叠加核球、星盘、旋臂与光晕，再经过多尺度 bloom、色调映射与合成输出。

- **实时**：浏览器内逐帧渲染，无预制帧。
- **确定性**：固定随机种子、固定时间步长、无真实时钟依赖；同一帧号在任何时候都得到同一画面。
- **轻量**：运行时不请求任何第三方库、字体、图片或 CDN。
- **可编程**：所有分布、色板、角速度与后期参数集中在两个 ES Module 中，可直接调整或作为实验平台。
- **可离线**：同一套渲染器暴露 `?capture=1` 抓帧 API，供 Playwright 无头 Chrome 逐帧截图与自动化回归。

### 技术栈

| 层 | 技术 |
|---|---|
| 图形 | WebGL2 / GLSL ES 3.00 / HDR `RGBA16F` / 加法混合 / 多目标后期 |
| 运行时 | 原生 ES Modules、WebGL2 Canvas、HTML5 `<audio>`、CSS HUD |
| 程序化数据 | `mulberry32` 种子 PRNG、截断指数/正态/幂律采样、对数螺线、解析光照 |
| 音频 | Python + NumPy 波形合成（带通噪声、谐波、多段包络、指数衰减 glint） |
| 离线工具链 | Python 3.14 · Playwright（Headless Chrome / SwiftShader）· Pillow · SciPy · OpenCV · ffmpeg |
| 测试与 QA | 自动交互页冒烟测试、逐帧指标、亮区 PCA 几何、SSIM / 帧差统计 |

## 技术架构

![技术架构图：种子星表 → GPU 星点 → HAZE 光照 → 后期；实时播放器与离线工具链](docs/architecture.png)

*图：四层渲染管线、实时播放器与离线确定性抓帧工具链。矢量版见 [`docs/architecture.svg`](docs/architecture.svg)。*

### 1 · 数据层：确定性星表（`src/catalogue.js`）

启动时 `buildCatalogue(REF)` 用 `mulberry32(0x51a7c0de)` 在 CPU 上生成一个连续的 `Float32Array`，每颗星 **13 个 float** → 上传为单个静态 VBO（291,400 × 13 × 4 B ≈ **15.2 MB**）。

| 顶点属性 | 分量 | 内容 |
|---|---|---|
| `aPos` | `vec2` | 盘面未旋转坐标 `(U, V)` |
| `aColor` | `vec3` | 线性光颜色（一次星表生成即确定） |
| `aParams` | `vec4` | 屏幕尺寸、强度、相位、闪烁幅度 |
| `aExtra` | `vec4` | 漂移角速度、频率、每星种子、种类 |

星表不是均匀撒点，而是 14 个有各自分布的星群，合计 **291,400 颗**：

| 星群 | 数量 | 分布/作用 |
|---|---:|---|
| 主旋臂 | 60,000 | 对数螺线 + 局部宽窄 + 断珠 |
| 蓬松 fluff | 20,000 | 沿臂 1.45–2.50× 宽度的暗紫散尘 |
| 内臂亮脊 | 20,000 | 核心周围较亮、较紧的旋臂“眼” |
| 星团亮结 | 30,000 | 170 个紧致高斯团块，集中在臂上 |
| 次级臂 | 18,000 | 另一组螺距/相位，更短更断续 |
| 分叉枝臂 | 26,000 | 约 15 段从主臂侧向分出的短枝 |
| 臂间尘 | 36,000 | 较低强度，填充臂与臂之间 |
| 外围场星 | 16,000 | 随半径指数衰减，逐渐融入背景 |
| 紧致核 | 18,000 | 小而硬的重尾亮颗粒 |
| 宽核球 | 30,000 | 较老、较暗的核球星群 |
| 核球包层 | 3,000 | 外围低强度核球尘 |
| 中等亮星 | 12,000 | 对数正态亮度的散落星点 |
| 大锐星 | 2,000 | 重尾亮度/尺寸，作为高对比锚点 |
| 随机远星 | 400 | 低密度背景远星 |

**几何**：椭圆投影 `tilt = 8.5°`、轴比 `0.52`，盘心 `(406, 357)`；主臂 `pitch = 4.35 rad`，最大臂半径 410 px。螺旋角 `θ(r) = θ₀ + k·ln(r/r₀) + 多频正弦扰动`。颜色以 sRGB 定义、转为线性光存储；亮星采用对数正态长尾，普通尘保持小尺寸/低亮度，从而得到层次分明的明暗对比。

### 2 · GPU 星点通道（`STAR_VS` / `STAR_FS`）

**顶点着色器**：

- 逐星差速旋转：`θ(t) = θ₀ − ω(r)·t`（屏幕逆时针）。`ω(r)` 从内圈约 **4.75°/s** 平滑降至外圈 **1.52°/s**；内核球/核心颗粒同样随内盘转动，仅少量天球远星固定。这种剪切让旋臂与核球之间产生相对运动。
- 两种闪烁叠加：双频正弦 twinkle（连续、有层次） + `hash11` 逐帧晶闪（离散、颗粒感）；再叠加低幅亚像素微颤，避免整块图案同步跳动。
- 星群分类由 `kind` 编码：盘星 / 核球 / 天球远星 / 三类大锐星；大锐星的低闪烁系数使其成为可追踪的视觉锚点。
- 星等尺寸 `gl_PointSize = size · sizeGain · [抖动因子]`，并映射到 2× 超采样场景缓冲。

**片元着色器**：

```glsl
float core = mix(exp(-d2 * 12.0), exp(-d2 * 18.5), vStyle);  // 普通尘 / 大锐星
float halo = exp(-d2 * 4.2) * mix(0.070, 0.125, vStyle);
float a   = (core + halo) * smoothstep(1.0, 0.78, d2);
```

柔边被刻意限制：能量集中在很小的核，halo 仅保留少量溢出；大锐星（`vStyle=1`）使用更硬的核与略高的 halo。约 29 万颗星用**一次 `gl.drawArrays(gl.POINTS, …)`** 绘制，以 `ONE/ONE` 加法混合累积到 **1600×1200 RGBA16F** 的 HDR 场景缓冲。若浏览器没有 `EXT_color_buffer_float`，目标会自动退回 `RGBA8`。

### 3 · 解析式光照：HAZE（`HAZE_FS`）

全屏三角形一个 pass，在**盘面椭圆坐标**中逐像素解析求值，而不是加载 HDR 贴图：

- 紧致暖核：短高斯 `exp(−(r_b/σ)²)` + 宽核球：随半径缓慢衰减的宽高斯；核为偏暖白，核球偏紫；
- 指数星盘：`exp(−r/d)` 叠 `smoothstep` 遮罩，在盘心与中圈之间形成连续的光底；
- 双主臂：在对数半径 `ln r` 上计算两路相位差，用高斯细带 + 多频 knot 扰动产生柔和的臂光带；带外缘按半径截止；
- 大半径 wisp 光晕：低幅度、宽幂律衰减，与盘光一起负责星系的整体轮廓；
- 所有分量在 HDR 空间相加，与 GPU 星点共用同一场景缓冲。HAZE 同样使用差速旋转相位，与粒子旋臂方向一致。

### 4 · 后期合成（`BLOOM_DOWN_FS` / `BLUR_FS` / `COMPOSITE_FS`）

1. **柔焦层**：对 1600×1200 场景做横向 + 纵向可分离高斯模糊，`softMix` 混合回锐利原场景（少量补足亚像素星尘的体积感）。
2. **两级 bloom**：`bloomThreshold` 提取高光后，200×150 → 400×300 → 200×150 的两组金字塔做多次可分离模糊；400×300 级保留较近的臂光，200×150 级产生宽而淡的外晕。合成时分别以 `bloomAWeight` / `bloomBWeight` 加权。
3. **filmic 合成**：`1 − exp(−exposure · x)` 肩部压高光；线性 sRGB→显示 sRGB；自动高光保护的蓝通道平衡（只压中低亮区）；`displayGamma`、饱和度、S 曲线与轻微抖动。
4. **背景雾**：在最终颜色空间之外叠加程序化暗紫雾（椭圆径向衰减 × 多频角向 wisp × 可调不透明度），为近黑背景提供极轻的空间层次，不使用任何噪点贴图。

所有光学/调色参数集中在 `GalaxyRenderer.look`（`src/galaxy.js`），与 `src/catalogue.js` 中的星表生成参数解耦。

## 运行时架构

### 交互播放器

`index.html` + `src/style.css` + `src/galaxy.js` 的 `initPlayer()`：

- 状态：`playing` / `frameIndex` / `time` / `looping` / `soundOn`；`requestAnimationFrame` 驱动时间，所有画面由当前 `t` 重算，不依赖录制帧。
- 控件：播放/暂停、时间轴拖动、循环、声音、全屏；支持键盘 `Space / R / M / F / ← → / Home / End`、触摸与双击全屏。
- 音频：`<audio>` 元素加载合成的 WAV，与时间轴状态同步；静音时暂停。
- 响应式布局与 HUD 自动隐藏；启动加载环；不支持 WebGL2 时给出降级提示。
- 移动端界面（390×844）与桌面端（1440×900）均通过自动化截图测试。

### 确定性抓帧

`src/galaxy.js` 在 `?capture=1` 模式隐藏 UI，并暴露：

```js
window.__GALAXY__.renderFrame(i)   // 以 t = i / 20 渲染第 i 帧（0 → 132）
window.__GALAXY__.toDataURL()      // 取 800×600 PNG dataURL
window.__GALAXY_INFO__             // { width, height, fps, frames, particles, hdr }
```

`render/render_frames.py` 启动本地静态服务器，用 **Playwright + Headless Chrome（SwiftShader WebGL2）** 逐帧调用并保存 `frames/f_0001.png … f_0133.png`。整个过程不依赖 GPU 加速或真实时钟，可在 CI/无显卡环境复现。

### 合成音效

`render/synth_audio.py` 用 NumPy 直接生成 44.1 kHz、双声道同相的 6.687 s WAV：

- 带通噪声层：1–9 kHz 快速/慢速两层幅度调制，对应短促的“星尘微光”；
- 谐波底床：一组非等距低频正弦，形成柔和的低频共振与空间感；
- 包络与事件：按时间分段的多段 dB 包络 + 若干指数衰减 glint / click，形成主音头与后续极轻的点按；
- 无任何采样或外部音频输入；写出的 `audio/soundtrack.wav` 与元数据均由脚本重建。

### 离线工具链

```text
render/synth_audio.py     NumPy 合成 → audio/soundtrack.wav + soundtrack_meta.json
render/render_frames.py   Playwright + Headless Chrome → frames/f_0001…f_0133.png
render/qa.py              规格、颜色、亮度分布、几何轴比、边角、SSIM、帧差、响度
render/test_player.py     交互页冒烟测试：播放/暂停/拖动/循环/声音/全屏/移动端溢出 + UI 截图
build.ps1                 一条命令串起合成 → 抓帧 → ffmpeg 编码 → QA
```

`ffmpeg` 在构建流水线中把 PNG 序列 + WAV 封装为 H.264 High / AAC LC、`faststart` 的 MP4。也可只运行网页版，不执行任何离线导出。

## 目录结构

```text
galaxy-code-replica/
├─ README.md                      项目主页
├─ LICENSE                        MIT License
├─ index.html                     交互页面 + ?capture=1 抓帧模式
├─ build.ps1                      构建入口（可选参数：-SkipAudio / -SkipRender / -SkipQA 等）
├─ src/
│  ├─ catalogue.js                种子星表：291,400 颗星、14 个星群、色板、角速度
│  ├─ galaxy.js                   WebGL2 渲染器、GLSL、播放器、抓帧 API、look 参数
│  └─ style.css                   页面布局、HUD 与响应式样式
├─ render/
│  ├─ render_frames.py            无头 Chrome 逐帧抓图
│  ├─ synth_audio.py              NumPy 音频合成
│  ├─ test_player.py              交互页自动化测试
│  ├─ qa.py                       指标统计与质量报告
│  └─ requirements.txt            固定版本的 Python 依赖
├─ audio/                         soundtrack.wav + soundtrack_meta.json
├─ output/                        离线导出结果
├─ docs/
│  ├─ architecture.svg / .png     技术架构图
│  ├─ preview.jpg                 渲染画面
│  ├─ detail.jpg                  星点与旋臂细节（3×）
│  ├─ desktop_ui.png / mobile_ui.png / desktop_clean.png
│  ├─ player_test.json            交互页测试记录
│  └─ qa_report.*                 构建产物的质量记录
└─ frames/                        WebGL 抓帧输出（可重新生成，不提交）
```

## 本地运行与开发

**环境**：Windows 10/11 + PowerShell、Python 3.10+（测试环境 CPython 3.14）、Google Chrome；离线构建另需 `ffmpeg` / `ffprobe`。

```powershell
# 1. 交互网页版：零依赖，任意静态服务器即可
python -m http.server 8080 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8080/

# 2. 离线工具链依赖（固定版本，见 render/requirements.txt）
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r render\requirements.txt

# 3. 单独运行工具
python render\synth_audio.py                                  # 重新合成音轨
python render\render_frames.py --out-dir frames --prefix f_   # 逐帧抓图
python render\test_player.py                                  # 播放器冒烟测试 + UI 截图

# 4. 一键流水线（有完整环境时）
.\build.ps1
```

- 浏览器路径：优先 `CHROME_PATH` 环境变量；否则自动搜索系统 Chrome；找不到时回退到 Playwright Chromium（`python -m playwright install chromium`）。
- 抓帧预览：`python render\render_frames.py --indices 0,33,66,99,132 --out-dir preview_frames --prefix p_`。
- 参数实验：`render_frames.py --look look.json` 可在不改源码的情况下覆盖 `GalaxyRenderer.look`。
- 离线导出结果默认位于 `output/`。

## 性能与质量记录

| 项目 | 数值 / 说明 |
|---|---|
| Canvas 输出 | 800 × 600，sRGB 8-bit |
| 时间轴 | 20 fps，133 帧 → 6.65 s 画面；音轨 6.687 s |
| 星点规模 | 291,400 颗，单次 `POINTS` draw call |
| 顶点数据 | 13 float/星，约 15.2 MB 静态 VBO |
| 中间缓冲 | HDR `RGBA16F` 1600×1200（2× SSAA）；400×300 / 200×150 两级 bloom |
| WebGL2 特性 | 浮点颜色缓冲（缺省回退 RGBA8）、线性滤波、可分离 blur、全屏三角形 |
| 离线验证 | 133 帧逐帧抓取；Headless Chrome SwiftShader WebGL2 下通过 |
| 交互测试 | 播放/暂停、拖动、循环、声音、全屏、键盘、移动端无横向溢出（`docs/player_test.json`） |
| 音轨 | 44.1 kHz / 双声道 / 6.687 s；RMS −42.11 dBFS，峰值 −18.42 dBFS |
| 依赖 | 运行时零依赖；离线工具见 `render/requirements.txt` |
| 最近成片规格 | H.264 High + AAC LC，MP4 `faststart`，约 7.2 MB |

**设计取舍**

- 选择 **CPU 生成星表 + GPU 单次绘制**：保留灵活的分群/分布，同时把运行时开销集中在一个 draw call；星表只在启动时生成一次。
- 选择 **2× 超采样 + HDR**：先在高分辨率累积亮星、核光与臂光，再下采样到 800×600；确保接近白色的核心不因 8-bit 加法而过早截断。
- 点精灵使用**紧核 + 小 halo** 而非大眼睛/柔边，让锐星从细星尘中“跳出来”；不同 `kind` 走同一个 shader，仅由 `vStyle` 切换核形。
- HAZE 采用**解析全屏光照**，而非贴图或预渲染：参数可直接在源码调节，光照对任意分辨率和超采样倍率都稳定。
- 后期采用**多尺度 bloom + 轻量柔焦/雾**，把连续辉光控制在较低权重，避免把旋臂糊成一条均匀亮带。
- 运行时与离线抓帧共享同一条着色路径（同一 `renderAt(t, frameIndex)`），因此截图、浏览器实时画面和导出的成片结构一致。

## 浏览器兼容与已知限制

- 需要 **WebGL2**。不支持时页面显示降级提示，不会静默白屏。
- 可选浮点渲染目标：没有 `EXT_color_buffer_float` 时自动退回 `RGBA8`，此时 HDR 累加与 bloom 的动态范围会降低。
- 离线抓帧依赖 Chrome/Chromium；SwiftShader 仅用于无 GPU 环境，速度较慢但结果可复现。
- 极暗背景下细星的色阶有限，已使用抖动降低色带；高 DPI 屏上画布由 CSS 缩放而非重渲染到原生像素。

## 许可

[MIT License](LICENSE) © 2026 nofear204

运行时零第三方依赖、零外部图片或音频素材；星表、着色器、界面与合成音轨均在本仓库中定义。
