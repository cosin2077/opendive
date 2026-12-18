<div align="center">

# OpenDive

**给 AI Agent 加上实时视觉感知、像素级物理隐私遮罩与手动接管的 Gemini Live 1 网页操控能力。**

[English](README.md) · **简体中文**

[![npm version](https://img.shields.io/npm/v/%40opendive%2Fstream?color=4f46e5&label=%40opendive%2Fstream)](https://www.npmjs.com/package/@opendive/stream)
[![license](https://img.shields.io/badge/license-MIT-0f766e.svg)](LICENSE)
[![zero runtime deps](https://img.shields.io/badge/%E8%BF%90%E8%A1%8C%E6%97%B6%E4%BE%9D%E8%B5%96-0-16a34a.svg)](package.json)
[![node](https://img.shields.io/badge/node-%3E%3D22-334155.svg)](package.json)
[![Live Studio](https://img.shields.io/badge/Live%20Studio-%E5%85%8D%20Key%20%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-7c3aed.svg)](https://opendive.baserun.link/zh/studio/)

[免 Key 在线体验 Live Studio](https://opendive.baserun.link/zh/studio/) · [中文官网](https://opendive.baserun.link/zh/) · [快速接入](https://opendive.baserun.link/zh/docs/getting-started/) · [实测基准](docs/zh-CN/benchmarks.md) · [MCP 接入](docs/zh-CN/mcp-guide.md) · [llms.txt](llms.txt)

<br />

<a href="https://opendive.baserun.link/zh/studio/">
  <img src="https://github.com/cosin2077/opendive/releases/download/v0.6.0/opendive-demo-zh.gif" alt="OpenDive Live Studio — AI 光标在真实可交互的酒店地图与海报编辑器上连续操作" width="880" />
</a>

*点击上方进入 [Live Studio](https://opendive.baserun.link/zh/studio/) — 点右上 **「▶ Demo 演示」** 即可**免 API Key** 观看 AI 光标在真实 DOM 网页中完成 12 步酒店地图找房与 15 步海报编辑器重排；填入自己的 Gemini Key（纯浏览器直连 Google）即可语音或文字自由指挥。*

</div>

---

## 为什么做 OpenDive？

传统 Browser Agent 依赖 DOM 树和「逐轮整屏截图」。遇到**在线地图、Canvas 图表看板、设计编辑器**时，DOM 里往往只剩空白 `<canvas>`，单张静态截图看不出「画面刚刚发生了什么变化」；每轮重发整屏截图还会带来高延迟和 O(N²) 的 Token 膨胀。

OpenDive 是一个**零运行时依赖的开源 TypeScript SDK**（Node 22+ 与浏览器双端可用），直接插到你现有的 Agent 上，**无需替换原来的主模型**：

- **本地优先的 RGB 色度差分 + ROI 裁剪** — 本地毫秒级检测画面变化并裁剪变化区域，静止页面与闪烁光标 **0 Token 消耗**。
- **编码前物理隐私遮罩** — 在 JPEG / WebRTC 编码前，直接将 RGBA 像素缓冲中的敏感区域（API Key、聊天框、个人信息）物理清零。
- **手动接管的 Gemini Live 1 工具会话（`@opendive/stream/live`）** — 平时保持你原有的 DOM Agent；用户主动开启 Live 后，再由持续视频流直接调用宿主授权工具，内置串行执行、`AbortSignal` 实时打断与重复调用防抖。
- **全双工语音视频 & 只读演示学习** — 支持 `gemini-live-duplex-1`（亚秒级全双工抢话）与 `learnFromDemonstration()`（从录制视频提取结构化技能草稿供人工审核，零浏览器副作用）。
- **内置 MCP 服务（`opendive-mcp`）** — 5 个视觉/浏览器工具开箱接入 Claude Code、Codex 与 Cursor。

---

## 工作原理与边界

```mermaid
flowchart LR
  subgraph Device["本地设备（零中转 · 0 Token 预处理）"]
    Cap["视频轨 / RGBA 画面"] --> Diff["色度网格差分<br/>& ROI 局部裁剪"]
    Diff --> Mask["物理像素隐私遮罩<br/>（编码前清零 RGBA）"]
    Mask --> Gate["宿主工具权限审批<br/>& AbortSignal 打断"]
  end

  subgraph Cloud["按需直连模型（BYOK）"]
    Live["Gemini Live 1 / Duplex 1<br/>（或 OpenAI 兼容视觉模型）"]
  end

  Mask -- "仅发送有变化帧（≤1 FPS）" --> Live
  Live -- "工具调用 / 语音 / 文字" --> Gate
  Gate -- "串行执行并反馈画面" --> Cap
```

---

## 真实 Gemini API 实测基准（零 Mock）

所有 Live 数据均来自真实 Gemini API 实测（`bench/live/results.json`），完整评测方法与可视化图表见 **[实测基准 →](docs/zh-CN/benchmarks.md)**

### 1. 持续视觉感知（4 轮告警 / 隐私遮罩 / Canvas 图表套件）

| 方案 | 单轮平均耗时 | 4 轮总 Token | 每轮 Token 变化曲线 |
| --- | ---: | ---: | --- |
| **OpenDive 持久 Live（`gemini-live-1` · `minimal`）** | **0.95 s** | **5,618（省 56.1%）** | `1,537 → 1,144 → 1,563 → 1,374`（平稳） |
| 逐轮 REST 截图（`gemini-2.5-flash` · 0 thinking） | 1.05 s | 11,552 | `1,166 → 2,319 → 3,460 → 4,607`（O(N²) 增长） |
| 逐轮 REST 截图（`gemini-3.8-flash`） | 4.48 s | 12,784 | `1,238 → 2,444 → 3,945 → 5,157`（O(N²) 增长） |

### 2. 真实公开网页 & 全双工实测亮点

- **公开网页多步执行（TodoMVC 5 步 + Chart.js 12px Canvas 图例）**：持久 Live 累计仅用 **3,704 tokens（比 REST `24,437` 省 84.8%）**；使用 SDK `@opendive/stream/live` 完成 5 步 TodoMVC 仅 **1.52 s（49 ms/步，比 REST 3.8-flash 快 10.6×）**。
- **全双工语音+视频（`gemini-live-duplex-1`）**：首轮首音延迟 **242 ms**、次轮 **22 ms**，连续画面变化识别 `2/2` 全中。
- **只读演示学习（`learnFromDemonstration`）**：从真实 Playwright 录屏中 **5.58 s** 准确还原 **4/4 有序操作步骤**，全程只读无任何页面副作用。
- **公开网页混合路由基线（12 项任务，早于持久流版本）**：OpenDive 混合模式与 DOM 优先均通过 **10/12**，前者模型调用次数减少（`65` vs `87`）、总 Token 降 **27.7%**。

---

## 快速开始

### 1. 浏览器零门槛体验（无需 API Key）

- 打开 **[Live Studio](https://opendive.baserun.link/zh/studio/)** 点击 **「▶ Demo 演示」**，无需注册和密钥，立即在影院大屏观看真实 DOM 场景的 **酒店地图** 与 **海报编辑器** 连续操作（随时可点击界面手动接管），也可在 **[中文官网首页](https://opendive.baserun.link/zh/)** 直接预览首屏影院舞台。
- 想用真实 Gemini Live 1 / Duplex 1 自由指挥，点右上设置齿轮填入自己的 Gemini API Key 即可（纯浏览器直连 Google，零中转）。

<p align="center">
  <a href="https://opendive.baserun.link/zh/studio/">
    <img src="https://github.com/cosin2077/opendive/releases/download/v0.6.0/demo-zh-hotel-action.png" alt="OpenDive Live Studio 影院大屏酒店地图演示" width="49%" />
  </a>
  <a href="https://opendive.baserun.link/zh/">
    <img src="https://github.com/cosin2077/opendive/releases/download/v0.6.0/hero-zh.png" alt="OpenDive 中文官网首屏免 Key 演示舞台" width="49%" />
  </a>
</p>

### 2. 本地画面变化检测（无需 Key，Node 22+）

```bash
npm install @opendive/stream
```

```js
import { createFrameDiffer } from '@opendive/stream'

const diff = createFrameDiffer()
const frame = { width: 3, height: 1, rgba: new Uint8ClampedArray(12) }
frame.rgba.fill(255)
diff.compute(frame)?.commitBaseline()

frame.rgba.set([255, 0, 0, 255], 4) // 将中间像素改为红色
console.log(diff.compute(frame)?.rect)
// => { x: 1, y: 0, width: 1, height: 1 }
```

### 3. 手动开启 Gemini Live 1 会话并接入宿主工具

普通浏览时继续使用原有 DOM / 无障碍树 Agent；用户主动开启 Live 后，挂载带隐私遮罩的视频流并只暴露经宿主审批的工具：

```js
import { createLiveSession } from '@opendive/stream/live'
import { attachVideo } from '@opendive/stream/browser'

const live = createLiveSession({
  sourceId: String(tabId),
  apiKey,
  masks, // 发送编码前物理清零的隐私遮罩区域
  tools: [
    {
      name: 'click_at',
      description: '点击页面视口坐标',
      parameters: {
        type: 'object',
        properties: { x: { type: 'number' }, y: { type: 'number' } },
        required: ['x', 'y'],
      },
      execute: (args, { sourceId, signal }) =>
        host.approveAndClick(sourceId, args, signal),
    },
  ],
  onEvent: (event) => host.render(event),
})

await live.start()
await attachVideo(live.stream, videoTrack)
live.send('筛选海景房且评分 4.5 以上，打开评分最高的第一家酒店。', {
  withNextFrame: true,
})

// 可在同一会话继续发指令；用户停止、切换页面或出错时调用 live.close() 释放资源
```

延伸示例：[完整启停示例](examples/05-manual-live.mjs) · [只读演示学习 `learnFromDemonstration()`](src/runtime/demonstration.ts) · [编程 Agent MCP 接入指南](docs/zh-CN/mcp-guide.md)

---

## 模块化子路径导出

全包零运行时依赖，可按需只引入你需要的层级：

| 导出路径 | 用途 |
| --- | --- |
| `@opendive/stream` | 核心 `createDive()`、色度差分 `createFrameDiffer()`、物理 RGBA 隐私遮罩与 ROI 裁剪 |
| `@opendive/stream/live` | 高层手动会话 `createLiveSession()` 与只读演示学习 `learnFromDemonstration()` |
| `@opendive/stream/browser` | 浏览器端 `attachVideo()`、`createMaskedVideoTrack()` 与 PCM 音频工具 |
| `@opendive/stream/sidecar` | 独立视觉旁路 `createDuplexVisionSidecar()`（`observe` / `locate`），保留任意主 LLM |
| `@opendive/stream/gemini` | 零依赖 Gemini Live Interactions API 适配（`gemini-live-1` & `gemini-live-duplex-1`，WebRTC/WS） |
| `@opendive/stream/llm` | 自动探测 Gemini 与 OpenAI 兼容接口的单帧视觉客户端 |
| `@opendive/stream/safety` | 抗对抗与多语种安全护栏 `SafetyGate` |
| `@opendive/stream/instant` | 中英文零 LLM 瞬时动作匹配器 |
| `@opendive/stream/mcp` | 纯 JSON-RPC 2.0 MCP 处理器（附带 `opendive-mcp` 可执行命令） |

---

## 隐私与使用边界

- **默认本地处理**：画面色度差分、ROI 裁剪和隐私遮罩均在本地完成，无需 API Key 也不联网。
- **按需直连模型服务商**：开启 Live 后，提问与选定画面会直接发给 Google（Interactions API 强制 `store: false`）或你配置的 OpenAI 兼容端点，可能产生官方调用费用。请勿在公开前端打包硬编码开发者密钥。
- **坦诚的边界说明**：持续视频默认限速采样（≤ 1 FPS），极短瞬时闪现可能漏帧；`gemini-live-duplex-1` 仅支持语音+视频（纯文字提问请用 `gemini-live-1`）；官网免 Key Demo 按实测轨迹驱动真实 DOM，填入个人 Key 才会实时调用 Gemini API；当前版本专注浏览器/画布视频流，不含 OS 桌面级键鼠驱动。

---

## 本地开发与文档索引

需要 **Node.js 22+** 与 **pnpm**。

```bash
pnpm install
pnpm check
```

| 命令 | 用途 |
| --- | --- |
| `pnpm check` | 类型检查、构建、运行全部 59 项单元测试及本地示例 |
| `pnpm studio` | 启动本地工作台（默认 `http://127.0.0.1:4173`） |
| `pnpm example:diff` / `pnpm example:hybrid` | 运行离线色度差分、ROI 裁剪、瞬时动作与安全护栏示例 |
| `pnpm example:gemini` / `pnpm example:duplex` | 使用自有 Key 运行真实 Gemini API 示例 |
| `pnpm website:dev` | 本地预览双语官网与 Live Studio |

[架构与模块](docs/zh-CN/architecture.md) · [模型配置](docs/zh-CN/llm-configuration.md) · [MCP 指南](docs/zh-CN/mcp-guide.md) · [实测基准](docs/zh-CN/benchmarks.md) · [参与贡献](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [版本记录](CHANGELOG.md) · [MIT 许可](LICENSE)

---

## 致谢

本项目的开发与推广思路受到了 [LINUX DO](https://linux.do/) 社区的启发，感谢佬友们的支持与反馈。
