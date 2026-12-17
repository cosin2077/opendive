# OpenDive (`@opendive/stream`)

[English](README.md) | **简体中文**

**面向浏览器 Agent 与 Coding Agent 的零依赖混合视觉感知流、0-LLM 瞬时直达与安全编排引擎。**

OpenDive 位于宿主 Agent（浏览器扩展、Playwright/MCP 服务或 Claude Code / Codex / Antigravity 等编程代理）与多模态大模型之间，让 Agent 在真实复杂网页上同时做到 **更准、更快、更省钱**：

- **0-LLM 瞬时快车道（`~1 ms` / `0 Token`）**：中/英/西三语明确单步指令（翻页/格数/重复滚动、浏览器快捷键、AX/DOM 按钮/复选框/链接点击）直接本地执行，不经过大模型。
- **跨模态混合路由器（`decideObservation`）**：普通结构化 DOM 页面保持 **0 截图**（`dom-only`），仅在进入 `<canvas>`、地图、图表、像素静默变化或操作停滞时自动切换 `visual-priority` / `dom+crop` / `dom+full`。
- **`256×144` 三通道 RGB 色度网格差分 + ROI 局部裁剪 + 隐私遮罩**：精准捕获等亮度红/绿变色（传统灰度门控会漏检），零成本过滤闪烁文本光标，编码前物理涂黑敏感区域，并仅裁剪变化区域上传。
- **SafetyGate v2.1 安全门控**：阻断混淆 POSIX/Windows 破坏性命令（NFKC / 隐形字符 / 西里尔-希腊同形字归一化），强制 11 种语言高风险动作确认，并豁免高危弹窗内的安全取消按钮（`Cancel` / `取消`）。
- **零外部依赖、原生支持 Gemini Live 1 / Duplex 1 与 MCP**：支持 **Gemini Vision**、**Gemini Live 1（`gemini-live-1` GA）与 Gemini Live Duplex 1（`gemini-live-duplex-1` WebRTC/WS 全双工音视频屏幕协作）**及 **OpenAI 兼容视觉模型**，内置 **`opendive-mcp`** 服务（`@opendive/stream/mcp`）与 **ROI `0..1000` 坐标标尺 + 局部放大精修定位器**（`createVisualGrounder`），可直接挂载至 Claude Code / Codex / Antigravity / Cursor / Hermes。

---

## 整体架构

```text
用户指令 / 屏幕画面帧
        │
        ├──▶ Lane 0 · 0-LLM 瞬时直达 (@opendive/stream/instant + /safety)
        │      └─ 中/英/西滚动、快捷键、AX/DOM 点击 -> SafetyGate v2.1 -> 秒执行（0 Token）
        │
        ├──▶ Lane 1 · 混合视觉路由 (@opendive/stream/hybrid)
        │      ├─ 高覆盖结构化 DOM 页 ──▶ dom-only（0 截图、0 图像流量）
        │      ├─ 像素变而 DOM 静默   ──▶ dom+crop（仅传 ROI 裁剪图）
        │      ├─ DOM 停滞/异常恢复   ──▶ dom+full（自动 stall-escalation）
        │      └─ 画布 / 地图内部操作 ──▶ visual-priority（色度差分流）
        │
        └──▶ Lane 2 · 有界视觉流引擎 (@opendive/stream + /gemini + /llm)
               ├─ 256×144 三通道 RGB 色度差分（过滤闪烁光标 + 捕获等亮度色变）
               ├─ 像素级隐私遮罩（编码前物理归零）
               ├─ 因果 waitForSettle({ afterCapturedAt }) & 单槽位背压
               └─ Gemini Live (WebSocket) 或 Gemini / OpenAI 兼容多模态 REST
```

完整 7 层无环依赖架构与扩展接口见 [docs/zh-CN/architecture.md](docs/zh-CN/architecture.md)。

---

## 30 秒快速上手

环境要求：**Node.js >= 22**（实测 Node 24）与 **pnpm**。

```sh
pnpm install
pnpm check       # TypeScript 编译检查 + 51 项单元测试 + CLI 示例回归
```

### 1. 启动交互式 Visual Studio 网页工作台（推荐）

在浏览器中直观体验色度网格差分、ROI 裁剪框、闪烁光标过滤、隐私遮罩、中英 0-LLM 快车道、安全门控、真实 Gemini/OpenAI 视觉分析以及 **Gemini Live 1 / Duplex 1 实时屏幕协作**：

```sh
pnpm studio      # 打开 http://127.0.0.1:4173（别名：pnpm dev）
```

- **Tab 1（免 API Key）**：内置可涂鸦仪表盘（也支持共享真实浏览器标签页），实时对比原始画面与 OpenDive 遮罩/绿色 ROI 裁剪帧与省流比例。
- **Tab 2（免 API Key）**：输入中英文指令或调节页面状态滑块，微秒级观察 0-LLM 命中、SafetyGate v2.1 与 Hybrid 路由决策。
- **Tab 3（可选配置 `.env`）**：通过本地 Node 代理把隐私遮罩全帧或 ROI 裁剪图发给真实 **Gemini / OpenAI 兼容模型**（密钥绝不暴露给浏览器）。
- **Tab 4（可选配置 `.env`）**：**Gemini Live 1 / Duplex 1 实时屏幕协作**，支持 **WebRTC**（1 FPS 隐私遮罩画布视频轨 + 麦克风回声消除 + 语音实时播放）与 **WebSocket**（200ms 自动静音保活 + 3 行滚动双工字幕），服务端仅签发单会话临时 `auth_token`。

### 2. 运行 4 个极简 CLI 示例

```sh
pnpm example:diff     # 免 Key：等亮度红绿变色捕获、闪烁光标跳过、隐私涂黑、ROI 省流 96%
pnpm example:hybrid   # 免 Key：4 象限混合路由、中英 0-LLM 瞬时命中、SafetyGate v2.1 拦截
pnpm example:gemini   # 需 .env：自动裁剪变色 ROI 并调用真实 Gemini / OpenAI 视觉识别
pnpm example:duplex   # 需 .env：Live Interactions API 实测 gemini-live-1 GA + gemini-live-duplex-1
```

---

## Gemini 与多模态 LLM 配置

复制 `.env.example` 为 `.env`（已加入 `.gitignore`，不会入库），填入 **Gemini** 或任意 **OpenAI 兼容接口** 的密钥：

```sh
cp .env.example .env
```

```dotenv
# 方案 A：Google Gemini（配置 GEMINI_API_KEY 后默认优先使用）
GEMINI_API_KEY=你的_google_ai_studio_key
GEMINI_MODEL=gemini-2.5-flash

# 方案 B：OpenAI / OpenRouter / Qwen-VL / 本地 Ollama 或 vLLM
# OPENDIVE_PROVIDER=openai-compatible
# OPENAI_API_KEY=你的_key
# OPENAI_MODEL=gpt-4o-mini
# OPENAI_BASE_URL=https://api.openai.com/v1
```

在代码中使用 `@opendive/stream/llm`：

```ts
import { resolveLlmConfig, createVisionClient } from '@opendive/stream/llm'

const config = resolveLlmConfig(process.env)
if (!config) throw new Error('请配置 GEMINI_API_KEY 或 OPENAI_API_KEY')

const client = createVisionClient(config)
const reply = await client.ask({
  prompt: '请描述这张局部裁剪区域中发生了什么变化？',
  imageBase64: jpegBase64,
})
console.log(reply.text, reply.latencyMs, reply.usage)
```

完整配置文档（含 **Gemini Live WebSocket**、自定义代理地址及本地 Ollama/vLLM 接入）见 [docs/zh-CN/llm-configuration.md](docs/zh-CN/llm-configuration.md)。

---

## SDK 模块一览（支持 Tree-shaking）

| 导入子路径 | 架构层 | 核心能力 |
|---|---|---|
| `@opendive/stream` | [src/core/](src/core/) | `createStream`、`cropPixels`、`createFrameDiffer` — RGB 色度差分、ROI、隐私遮罩、因果等待 |
| `@opendive/stream/hybrid` | [src/perception/](src/perception/) | `decideObservation`、`matchElement` — 跨模态视觉路由与中英双语元素定位 |
| `@opendive/stream/safety` | [src/safety/](src/safety/) | `createSafetyGate`、`isRiskyText`、`isSafeBackOut` — 独立安全门控 v2.1 |
| `@opendive/stream/instant` | [src/instant/](src/instant/) | `matchInstantAction` — 独立中/英/西 0-LLM 快车道 |
| `@opendive/stream/orchestrator` | [src/orchestration/](src/orchestration/) | `createOrchestrator`、`parseCommandLine` — 流式动作派发、并发门控与推测式早停 |
| `@opendive/stream/mcp` | [src/mcp/](src/mcp/) + [mcp/](mcp/) | `createOpenDiveMcpHandler`、`opendive-mcp` CLI — 面向 Coding Agent 的零依赖 MCP 服务（[接入指南](docs/zh-CN/mcp-guide.md)） |
| `@opendive/stream/llm` | [src/providers/](src/providers/) | `resolveLlmConfig`、`createVisionClient`、`createVisualGrounder`（AX → 坐标网格 → 放大精修）、可插拔 `VisionDriver` |
| `@opendive/stream/gemini` | [src/providers/gemini-interactions.ts](src/providers/gemini-interactions.ts) | `createLiveInteraction`、`geminiLiveInteractions`、`exchangeWebRtcOffer`、`createRollingCaptions`、`geminiLive` — Gemini Live 1 / Duplex 1 适配器 |
| `@opendive/stream/sidecar` | [src/providers/duplex-sidecar.ts](src/providers/duplex-sidecar.ts) | `createDuplexVisionSidecar`、`validateDuplexVisionConfig`、`DUPLEX_VISION_TOOL_DEFINITIONS` — 独立双工视频流侧车，不侵入宿主主模型（目前仅需独立 Gemini Key） |
| `@opendive/stream/session` | [src/runtime/session.ts](src/runtime/session.ts) | `createDive` — 文字优先实时会话、工具白名单去重、中断与重建 |
| `@opendive/stream/browser` | [src/runtime/browser.ts](src/runtime/browser.ts) | `attachVideo`、`jpeg`、`attachAudioTrack` — 浏览器 `MediaStream` 与 `16 kHz` 音频采集 |
| `@opendive/stream/realtime` | [src/runtime/realtime.ts](src/runtime/realtime.ts) | `observe`、`bindAudio` — 顺序推理循环与显式背压音频绑定 |

---

## 量化评测核心数据

### 1. 真实公开网站四范式对照（12 个公开站点 × 4 范式 = 48 轮）

统一 `gemini-3.8-flash` + 沙箱 Chromium + 每轮 CDP `Storage.clearDataForOrigin` 彻底隔离 + 独立 DOM/Canvas 像素真值校验。简报见 [docs/zh-CN/benchmarks.md](docs/zh-CN/benchmarks.md)。

| 范式 | 全部 12 站点通过率 | 可解 10 站点通过率 | 平均耗时 | LLM 请求 | 总 Token | 视觉图像流量 | 0-LLM 瞬时命中 |
|---|---:|---:|---:|---:|---:|---:|---:|
| **OpenDive v2.1** | **10/12 (83.3%)** | **10/10 (100%)** | **33.82 s**（22.54 s） | **65** | **598.1 K** | **1,436 KB** | **3/3（1.19 s）** |
| **Browser-Use（DOM 优先）** | 10/12 (83.3%) | 10/10 (100%) | 37.61 s（29.54 s） | 87 | 826.9 K | 0 KB（+9 次手动截图） | 0 |
| **Freefall v0.2.0** | 8/12 (66.7%) | 8/10 (80.0%) | 40.59 s（30.68 s） | 73 | 612.8 K | 2,280 KB | 0 |
| **Computer-Use（纯视觉）** | 4/12 (33.3%) | 4/10 (40.0%) | 65.96 s（62.45 s） | 58 | 440.0 K | 5,513 KB | 0 |

### 2. 离线 7 套件对抗基准（OpenDive v2.1 vs Freefall v0.2.0）

离线 7 套件评测中，OpenDive v2.1 在 **Suite A–G 全部 7 个套件达到 100.0%**（色度/光标变化检测 100% vs 57–71%、中英定位 100% vs 60%、安全对抗 31 项 100% vs 93.5%、瞬时智能 40 项 100% vs 65.0%）。

---

## 文档导航

- 架构设计与扩展点：[English](docs/architecture.md) · [简体中文](docs/zh-CN/architecture.md)
- MCP Coding Agent 接入指南：[English](docs/mcp-guide.md) · [简体中文](docs/zh-CN/mcp-guide.md)
- Gemini & LLM 配置指南：[English](docs/llm-configuration.md) · [简体中文](docs/zh-CN/llm-configuration.md)
- 基准评测总结：[English](docs/benchmarks.md) · [简体中文](docs/zh-CN/benchmarks.md)
- 示例代码说明：[examples/README.md](examples/README.md) · 变更日志：[CHANGELOG.md](CHANGELOG.md)

## 许可证

[MIT](LICENSE)
