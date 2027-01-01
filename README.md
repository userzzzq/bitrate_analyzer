# 码率分析器 Bitrate Analyzer

<img width="1122" height="793" alt="PixPin_2027-01-01_11-20-17" src="https://github.com/user-attachments/assets/044ceddf-b755-4dae-86e2-9705368aba88" />

<img width="1257" height="1065" alt="PixPin_2027-01-01_11-20-57" src="https://github.com/user-attachments/assets/14d30015-3d14-405d-86c7-d7717d1e8e9a" />

用 `ffprobe` 逐包读取时间戳与包大小，分析视频/音频的**码率波动**，并在输入文件同级目录生成一份可离线打开、可缩放的交互式 HTML 报告。所有码率数值统一以 **Kbps** 显示（1 Kbps = 1000 bit/s）。

- 输入：任意 ffprobe 能解析的视频或音频（mp4 / mkv / mov / webm / mp3 / flac / wav / aac / ogg ...）
- 输出：`<原文件名>.bitrate-report.html`（单文件、内嵌数据、无外部依赖，可直接双击打开或发给别人）
- 视频文件会分别分析**视频流**和**音频流**（报告内可切换）；音频文件只分析音频流

## 界面预览

| 首页 | 分析结果 |
| --- | --- |
| 拖入文件即可开始；标题栏干净，无原生菜单 | 成功/失败卡片，展示文件大小、时长、最高/最低/平均码率等，一键打开报告 |

报告页面为浅灰底（`#dddddd`，图表区 `#d6d6d2`，全程不使用纯白背景），深色文字与折线，平均码率以横向虚线 + 胶囊标签标出，折线宽度 1px。

## 快速开始

### 方式一：从源码运行（推荐）

需要 Node.js 18+，并确保 `ffprobe` 位于 PATH（命令行执行 `ffprobe -version` 有输出即可）。

```bash
git clone https://github.com/userzzzq/bitrate_analyzer.git
cd bitrate_analyzer
npm install
npm start
```

> 国内网络下载 Electron 较慢时，可先设置镜像再 `npm install`：<br>
> cmd：`set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`　PowerShell：`$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`

`npm start` 内部走 `scripts/run-electron.js`，会自动清掉可能污染 Electron 的 `ELECTRON_RUN_AS_NODE` 环境变量。

### 方式二：打包为便携版 exe（可选，无需 Node.js 即可运行）

```bash
npm run package
```

产物位于 `dist/BitrateAnalyzer-win32-x64/BitrateAnalyzer.exe`，整个目录可拷贝到任意机器使用（首次运行需要几秒钟解压）。仓库不包含 `dist/`，需要本地自行打包；双击根目录的 `Start-BitrateAnalyzer.bat` 会优先启动打包版，不存在时回退到开发模式。

### 方式三：命令行批量分析

```bash
node scripts/analyze-cli.js samples/demo_video.mp4 samples/demo_audio.mp3
# 或
npm run analyze -- samples/demo_video.mp4
```

报告同样写在每个输入文件旁边。

## 使用说明

1. 把视频/音频文件**拖进窗口**（支持一次拖多个），或点击「选择文件」/ 按 `Ctrl+O`。
2. 首页可勾选「分析完成后自动打开报告」（会记住上次选择）。
3. 分析过程会显示实时步骤：`读取媒体信息` → `分析视频流` → `分析音频流` → `生成 HTML 报告`，带进度条与当前步骤详情。
4. 完成后在结果卡片上：
   - **打开报告**：用默认浏览器打开生成的 HTML；
   - **打开所在文件夹**：在资源管理器中定位到报告；
   - **再分析一个文件**：回到首页继续拖放。
5. 也可以把文件直接拖到 `BitrateAnalyzer.exe`（或 `Start-BitrateAnalyzer.bat`）图标上（或将文件路径作为启动参数）；应用已在运行时，再次用文件启动会把该文件接力给已打开的窗口分析。

## 报告页面

- **顶部**：文件名、所在路径、文件大小、时长、容器格式、流数量。
- **流切换**（视频文件）：`视频流` / `音频流` 两个标签，可用左右方向键切换；主题色随当前流变化（视频深绿 `#0b5d55`，音频赭橙 `#b5502a`）。
- **指标卡（5 张）**：文件大小、时长、最高码率、最低码率、平均码率；切换流时最高/最低/平均及副标题（出现时间、峰均比、波动幅度）会随当前流刷新，恒定码率（如 PCM WAV）会提示「全程保持稳定，几乎无波动」。
- **图表**：
  - X 轴为时间（`时:分:秒`），Y 轴为码率（Kbps），折线 1px；
  - 横向虚线为当前流的平均码率，右侧带数值标签；
  - **滚轮缩放**（以鼠标位置为锚点）、**拖动平移**、**双击重置**，右下角随时显示当前视野范围与缩放倍数；
  - 底部导航条（navigator）：显示全片缩略曲线与当前视野窗口，可拖动两侧手柄刷选、拖动窗口平移、点击空白处跳转；
  - 鼠标悬停显示十字准线与提示框（时间、码率、该窗口包数/平均包大小等）。
- **统计口径**卡片：说明采样窗口、平均/峰值/谷值的计算方式与尾部余量处理规则。
- 报告为**纯静态离线文件**：全部数据以 JSON 内嵌在 HTML 中，不依赖网络、不依赖 ffprobe、可单独拷走。

## 统计口径

- **包级采样**：`ffprobe -show_packets` 读取每个包的时间戳与字节数，不重新编码、不依赖关键帧，速度很快（几十秒的视频通常在 1 秒内完成）。
- **自适应窗口**：目标约 **720** 个采样点，窗口宽度从 `0.05s ~ 600s` 中挑选「整齐」的值（如 0.5s、1s、2s、5s、10s、15s、20s、30s、60s...），因此短视频的波动也能被看清，长片也不会卡顿。
- **跨窗口分摊**：一个包若跨越多个窗口，其字节数按时间重叠比例分摊到各窗口（解决 PCM 等大包/时间戳不对齐造成的伪锯齿，固定码率 WAV 因此呈一条直线）。尾部不足半个窗口的余量并入前一个窗口。
- **单位**：所有码率统一以 **Kbps** 计（1 Kbps = 1000 bit/s），窗口码率 = 窗口内字节数 × 8 ÷ 窗口秒数 ÷ 1000，保留两位小数参与计算。
- **平均码率** = 总字节 × 8 ÷ 流时长（整段），而不是采样均值的平均。
- **最高/最低码率**只统计有效窗口（无数据的空窗口不参与），并给出对应的出现时间。
- **文件总码率** = 文件总大小 × 8 ÷ 容器时长（视频 + 音频 + 封装开销）。

## 目录结构

```
码率分析器 Bitrate Analyzer/
├─ src/
│  ├─ main.js                  Electron 主进程：窗口、单实例锁、二次启动文件接力
│  ├─ preload.js               contextBridge API + 拖放取真实路径（webUtils.getPathForFile）
│  ├─ ipc.js                   IPC：环境检查、文件选择、逐个分析、进度事件
│  ├─ analyzer.js              核心：ffprobe 探测 / 逐包读取 / 窗口分摊 / 指标计算 / 写报告
│  ├─ report.js                将数据注入报告模板（转义 < > & U+2028/2029）
│  ├─ report-template.html     离线 HTML 报告模板（SVG 手写图表，无第三方库）
│  └─ renderer/                首页 / 分析中 / 结果三视图（index.html、styles.css、app.js）
├─ assets/                     icon.png / icon.ico
├─ scripts/
│  ├─ run-electron.js          启动器（剥离 ELECTRON_RUN_AS_NODE）
│  ├─ analyze-cli.js           命令行批量分析
│  ├─ package.js               @electron/packager 打包便携版
│  ├─ verify-report.js         报告回归（Electron 运行时内合成事件：缩放/平移/导航/切流/配色）
│  ├─ e2e-app.js               应用 UI 端到端（多窗口尺寸）
│  └─ e2e-drop.js              CDP 真实文件拖放测试
├─ samples/                    示例素材与已生成的示例报告
├─ dist/BitrateAnalyzer-win32-x64/ 本地打包产物（不随仓库提交，npm run package 生成）
├─ Start-BitrateAnalyzer.bat   一键启动脚本
├─ .gitignore
├─ LICENSE
└─ README.md
```

## 打包

```bash
npm run package
# 等价于：ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node scripts/package.js
```

产物位于 `dist/BitrateAnalyzer-win32-x64/`（可执行文件 `BitrateAnalyzer.exe`，产品名为「码率分析器 Bitrate Analyzer」），整个目录可拷贝分发。打包已排除 `dist`、`.preview`、`samples`、`scripts`、`.workbuddy` 等目录；仓库的 `.gitignore` 也忽略 `dist/` 与 `node_modules/`，因此打包产物不随源码提交。

## 测试与回归

```bash
npm run verify:report   # 报告交互回归（对 samples/ 的若干报告逐一验证）
npm run test:ui         # 应用首页 → 拖放覆盖层 → 结果 → 失败卡片 端到端
npm run test:drop       # 真实文件拖放（CDP Input.dispatchDragEvent）
```

测试基于 Electron 自带运行时（`webContents.executeJavaScript` + 合成事件），不需要额外浏览器驱动。

## 常见问题

- **提示找不到 ffprobe**：确认 `ffprobe -version` 在终端可用；若刚安装 ffmpeg，需要重开终端/重启应用让 PATH 生效。
- **报告在哪里？** 永远在**输入文件同级目录**，文件名为 `<去掉扩展名的文件名>.bitrate-report.html`。
- **提示目录不可写**：源文件在工作盘或只读盘时，把文件复制到本地目录再分析即可。
- **能分析哪些格式？** 取决于本机 ffprobe 支持的格式；MKV/MP4/MOV/WEBM/MP3/FLAC/WAV/AAC/OGG 均已验证，纯视频（无音频）或纯音频文件都会正常生成报告。
- **没生成报告/页面空白**：`.bitrate-report.html` 是自包含文件，可直接用浏览器打开；数据内嵌，断网也能用。

## 环境要求

- Windows 10/11 x64（当前打包平台）
- `ffprobe` 位于 PATH（随 ffmpeg 一同安装即可；分析过程使用 ffprobe，ffmpeg 本体不参与）
- 开发/命令行模式额外需要 Node.js 18+
