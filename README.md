# 星际双规 · Interstellar Binary — 程序化视频复刻

用**纯代码**复刻参考短片《星际双规》：一个缓慢旋转的紫蓝色双旋臂粒子星系，配一段很轻的合成音效。画面由 **WebGL2** 实时绘制，声音由 Python 逐采样合成——不使用原片的像素、贴图或音频采样。

![原片 / 代码复刻关键帧对比](docs/comparison.jpg)

> 上排：原片（仅供本地核对，不随仓库分发）。下排：本仓库的代码复刻。成片规格 800×600 · 20 fps · 133 帧 · 6.65 s。

## 成片

**▶ [output/星际双规_代码复刻.mp4](output/星际双规_代码复刻.mp4)**（约 7.2 MB，H.264 High + AAC LC，已包含在仓库）

- 800×600、20 fps、133 帧，画面 6.65 s；两条 44.1 kHz 同相音轨合成 AAC，总时长 6.687 s。
- 想看交互版：在项目目录起本地静态服务器，然后打开 `http://127.0.0.1:8080/`（见[在线观看](#交互网页版)）。
- QA 数据：[docs/qa_report.md](docs/qa_report.md)（机器可读版：[docs/qa_report.json](docs/qa_report.json)）。
- 从 v1 到 v7 的视觉调参历程：[docs/ITERATIONS.md](docs/ITERATIONS.md)。

## 画面里有什么

- **291,400 颗种子星**（`mulberry32(0x51a7c0de)`），按程序化星表分群：60,000 主臂、20,000 蓬松暗紫 fluff、20,000 内臂亮脊、30,000 星团亮结（170 个紧致团块）、18,000 次级臂、26,000 分叉枝臂、36,000 稀疏臂间尘、16,000 外围场星、48,000 核/核球、12,000 中等亮星、**2,000 颗重尾大锐星**、400 颗随机远星。
- **明暗对比**：大锐星采用对数正态亮度长尾（最高 5×）、65% 集中在主臂；普通星尘很小、很暗。片元核为 `exp(-d2·12)`（暗尘）/`exp(-d2·18.5)`（锐星），halo 只占 0.070/0.125。核心由 18,000 颗重尾硬颗粒叠成，而不是平滑光团。
- **旋臂与构图**：`pitch=4.35 rad`，主/次/分叉臂最大半径 410 px，臂宽做 0.34–1.55× 的局部扰动与强断珠，外缘收束淡出；椭圆 `tilt=8.5°`、投影比 0.52。成片 PCA 实测倾角约 10.6°、轴比 **0.553**、主轴 RMS **236×131 px**（原片 244×135）、亮区质心 `(406.4,353.5)`（原片 406.5,348.8）。
- **持续转动**：所有盘星、核球/核心颗粒、尘与 HAZE 光带一起**逆时针**差速旋转：内圈 4.75°/s → 外圈 1.52°/s（HAZE 同梯度）。旋转拟合（1→67/1→133 帧）：`+2.50° / +5.25°`，原片 `+1.50° / +3.50°`；大锐星闪幅约为普通尘的 1/2，作为可追踪的锚点。
- **背景与色彩**：深蓝紫—紫罗兰色板，`saturation=1.30`、高光保护蓝平衡 `colorBalance=[1,1,0.84]`、`displayGamma=1.06`、11% S 曲线；暗雾 `sRGB(8,5,14)`、底色 `(4,3,8)`。成片平均 RGB `[27.63,19.94,43.49]`，四角 sRGB `(2,1,6)~(3,2,9)`。
- **纯合成音效**：0.15–1.12 s 的带通噪声 + 低次谐波 + 指数衰减 glint，之后几枚极轻低频点按；全程无采样，RMS −42.11 dBFS / 峰值 −18.42 dBFS（原片 −42.04 / −17.75）。

### 关键指标（第 1 帧 / 成片解码测量）

| 指标 | 原片 | 复刻 |
|---|---:|---:|
| 平均 RGB | 34.51, 29.41, 46.25 | 27.63, 19.94, 43.49 |
| 平均亮度 / 中位数 | 31.71 / 15.9 | 23.28 / 7.1 |
| 亮度 90 / 99 / 99.9 分位 | 74.4 / 171.8 / 227.1 | 67.2 / 173.7 / 234.8 |
| 亮区主轴 × 短轴 RMS（px；轴比） | 244.4×135.3（0.553） | 236.0×130.6（0.553） |
| 亮区质心 | (406.5, 348.8) | (406.4, 353.5) |
| 第 1 帧亮度 SSIM / 模糊后 SSIM | — | 0.4346 / 0.394 |
| 低通亮度相关（σ=4） | — | 0.9232 |
| 相邻帧 1→2 / 40→41 MAD | 3.42 / 3.19 | 3.88 / 3.84 |
| 第 1→40 / 67 / 133 帧 MAD | 5.33 / 5.71 / 6.76 | 7.44 / 8.42 / 10.69 |
| 旋转拟合（逆时针为正） | 1→67 +1.50°；1→133 +3.50° | 1→67 +2.50°；1→133 +5.25° |
| 音轨 RMS / 峰值 | −42.04 / −17.75 dBFS | −42.11 / −18.42 dBFS |

**取舍说明**：v6 按反馈把背景压近黑、把紫色饱和度显著提高，因此平均/中位亮度低于原片；椭圆、质心、轴比、亮度分位（90/99/99.9）仍接近原片。SSIM 从 v5 的 0.580 降至 0.435，是更暗背景、更高对比与更高饱和度的共同结果；低通结构相关仍有 0.923。按最新“转速太慢了”的要求，v7 在 v6 基础上把整盘与 HAZE 再提速 2.2 倍，旋转拟合已略快于原片。

## 快速开始

### 环境

- Windows 10/11 + PowerShell 7（`build.ps1` 与 Python 脚本都在 Windows 上端到端验证过）
- Python 3.10+（测试环境 CPython 3.14）
- `ffmpeg`、`ffprobe` 在 `PATH` 中
- Google Chrome（自动查找 Windows/macOS/Linux 常见路径；也可用 `CHROME_PATH` 指定）。找不到时回退到 Playwright 自带 Chromium：`python -m playwright install chromium`

```powershell
cd galaxy-code-replica
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r render\requirements.txt
```

`render/requirements.txt` 固定了测试时依赖版本（numpy / scipy / Pillow / playwright / opencv-python）。

### 提供原片（可选，仅用于 QA 对照和对比素材）

仓库**不包含**原片。把它放在 `reference\星际双规.mp4`，或者：

```powershell
.\build.ps1 -Reference 'D:\footage\星际双规.mp4'
# 或者：$env:GALAXY_REFERENCE = 'D:\footage\星际双规.mp4'
```

`reference/` 下只有本说明会被提交，原片被 `.gitignore` 排除。没有原片也能完整渲染出主成片，只是跳过与原片的对照指标和对比图。

### 一键构建

```powershell
.\build.ps1
```

脚本依次：合成音轨 → 无头 Chrome 逐帧截取 133 张 WebGL 画面 → ffmpeg 编码 H.264/AAC → QA → 关键帧对比图/并排视频（有原片时）。生成物：

```text
audio/soundtrack.wav           纯合成音轨
frames/f_0001.png … f_0133.png  133 张 WebGL 抓帧（可重建，已 .gitignore）
output/星际双规_代码复刻.mp4     主成片
docs/qa_report.md / .json       质量对照（有原片时多出 reference* 字段）
docs/comparison.jpg            上下排关键帧对照图（README 首图）
docs/comparison_side_by_side.mp4  1600×600 并排对比片（已 .gitignore）
```

- 默认所有生成物留在项目内；想把成片/对比图/对比片复制到交付目录：`.\build.ps1 -DeliverablesDir 'D:\deliver'`。
- 只想重跑一部分：`-SkipAudio`、`-SkipRender`、`-SkipQA`。
- 只出关键帧预览：`python render\render_frames.py --indices 0,33,66,99,132 --out-dir preview_frames --prefix p_`。
- 测试参数：`render_frames.py` 支持 `--look look.json` 临时覆盖 `GalaxyRenderer.look`；主要视觉参数在 `src/catalogue.js` 与 `src/galaxy.js` 的 `look` 对象里。

### 交互网页版

浏览器不允许从 `file://` 加载 ES Module，因此在项目目录起静态服务器：

```powershell
python -m http.server 8080 --bind 127.0.0.1
# 打开 http://127.0.0.1:8080/
```

底部控制条：播放/暂停、拖动时间轴、循环、声音、全屏。快捷键：`空格` 播放/暂停、`R` 重播、`M` 开关声音、`F` 全屏、`←/→` 微调 0.05 s、`Home/End` 跳到片头/片尾。页面自检与 UI 截图：`python render\test_player.py`（输出到 `docs/player_test.json`、`docs/desktop_ui.png`、`docs/mobile_ui.png`、`docs/desktop_clean.png`）。

## 工作原理

```text
src/catalogue.js  种子星表（291,400 颗 → Float32Array）
        │ WebGL2 点精灵 / 加法混合 / HDR
        ▼
src/galaxy.js    顶点着色：差速旋转 + 微颤 + 哈希晶闪
                片元：收紧的星点核 + 小 halo
                解析 HAZE：暖核/核球/指数盘/臂光带/小 wisp
                两级 bloom → filmic → sRGB → 调色/暗雾 → 800×600 Canvas
        │
render/render_frames.py  Chrome + SwiftShader WebGL2，逐帧 renderFrame(i) → PNG
render/synth_audio.py    numpy 纯合成 WAV
ffmpeg                   133 PNG + WAV → H.264 High + AAC
render/qa.py             规格/亮度/色彩/轴比/边角/SSIM/MAD/音频
render/make_comparison.py  关键帧对照图 + 并排视频（需要原片）
render/test_player.py    交互页自动化与三种 UI 截图
```

**关键文件**

| 文件 | 作用 |
|---|---|
| [src/catalogue.js](src/catalogue.js) | 程序化星表：星数、半径/角度分布、色板、`OMEGA_DEG` 角速度、重尾亮度与锐星分类 |
| [src/galaxy.js](src/galaxy.js) | WebGL2 渲染器、全部 GLSL、HAZE、合成调色、播放器、capture API、默认 `look` 参数 |
| [index.html](index.html), [src/style.css](src/style.css) | 交互网页骨架与 HUD 样式 |
| [render/render_frames.py](render/render_frames.py) | Playwright 驱动 Chrome 逐帧抓图；`CHROME_PATH` 可指定浏览器 |
| [render/synth_audio.py](render/synth_audio.py) | 纯合成音效（无采样） |
| [render/qa.py](render/qa.py) | 从最终 MP4 解码测量的技术/像素/音频 QA（有原片时自动对比） |
| [render/make_comparison.py](render/make_comparison.py) | 对比图与并排视频（`--source` 或 `GALAXY_REFERENCE`） |
| [render/test_player.py](render/test_player.py) | 交互页冒烟测试、UI 截图 |
| [build.ps1](build.ps1) | 一键重建脚本 |
| [docs/ITERATIONS.md](docs/ITERATIONS.md) | v1→v7 迭代史与关键取舍 |
| [docs/qa_report.md](docs/qa_report.md) | 当前成片的完整 QA 数字 |

**可复现性**：固定种子 `0x51a7c0de`；星表由 `mulberry32` 生成；帧时间由 `frameIndex / 20` 决定，不依赖真实时钟；音频由固定事件与包络合成。相同 Python 依赖与 Chrome 环境下，重建得到同一组 133 帧和同一音轨。

## 仓库布局

```text
galaxy-code-replica/
├─ README.md                    本文件（项目主页）
├─ build.ps1                    一键构建（-Reference / -DeliverablesDir / Skip 开关）
├─ index.html                   交互页 + ?capture=1 逐帧模式
├─ .gitignore / .gitattributes / .editorconfig
├─ reference/README.md          原片放置说明（原片不提交）
├─ src/
│  ├─ galaxy.js                 WebGL2 渲染器与全部 GLSL
│  ├─ catalogue.js              种子星表（291,400 颗）
│  └─ style.css
├─ render/
│  ├─ render_frames.py          Chrome/WebGL2 逐帧抓图
│  ├─ synth_audio.py            纯合成音轨
│  ├─ qa.py                     QA 指标
│  ├─ make_comparison.py        对比素材
│  ├─ test_player.py            交互页自测与 UI 截图
│  └─ requirements.txt          固定版本依赖
├─ audio/                       soundtrack.wav + soundtrack_meta.json（已提交）
├─ output/                      星际双规_代码复刻.mp4（已提交）
├─ docs/                        comparison.jpg、QA、UI 截图、ITERATIONS.md
├─ frames/                      133 张 WebGL 帧（重建产物，已忽略）
└─ preview_frames/ , work*/     本地实验目录（已忽略）
```

## 许可与素材

- 原片《星际双规》为用户提供的参考素材，**不包含、也不再分发于本仓库**；`reference/` 只含放置说明。
- 画面与声音生成代码是本任务的原创实现；运行时零外部图片/音频素材、零 CDN、零贴图。
- 对比图标签使用系统 CJK 字体（Windows 自带 Microsoft YaHei；macOS/Linux 会尝试 PingFang/Noto CJK，也可用 `GALAXY_FONT` 指定字体文件）。
- 仓库目前**未附开源许可证**。若计划公开仓库并允许他人复用代码，请明确许可（例如 MIT 或 Apache-2.0）后再添加 `LICENSE`。
