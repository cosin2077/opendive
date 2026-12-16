# OpenDive Stream (`@opendive/stream`)

给已有 Agent（浏览器扩展、桌面 Agent、多模态宿主）提供**低延迟、有界背压、可中断的混合视觉与动作调度 SDK**，语音可选。

SDK **零运行时依赖**，宿主负责授权、目标绑定、模型连接与外部副作用执行；SDK 不会自行打开麦克风、请求屏幕共享或注入键鼠。

当前版本：`0.1.0-alpha.1`（本地开发预览，尚未发布或选定分发许可证）。

---

## 核心能力与模块

| 导出入口 | 模块 | 核心能力 |
|---|---|---|
| `@opendive/stream` | [src/index.ts](src/index.ts) | `createStream` / `cropPixels`：单遍零分配 `256×144` **三通道色度+亮度差分**（可检等亮度色变、抑制噪声与闪烁光标）、活动感知动态帧率（`idleFps` + `markActive()` 0ms 唤醒）、密度+外接框双重显著性穿透、因果稳定等待 `waitForSettle({ afterCapturedAt })`、区域遮罩、单待发帧有界背压 |
| `@opendive/stream/session` | [src/session.ts](src/session.ts) | `createDive`：文字优先实时会话、`send(text, { withNextFrame: true })` 成对帧+指令、`replace()` 断连重建、工具白名单/幂等去重/撤销、可选语音挂载与自动活动唤醒 |
| `@opendive/stream/gemini` | [src/gemini.ts](src/gemini.ts) | `geminiLive` / `buildGeminiLiveConfig`：Gemini Live 适配器（1 FPS 节流、JPEG/PCM16LE、非阻塞工具回执、`contextWindowCompression` + `sessionResumption` 长会话配置、支持小变化自动 ROI 裁剪与全帧 rebase） |
| `@opendive/stream/hybrid` | [src/hybrid.ts](src/hybrid.ts) | `matchElement` / `decideObservation`：**EN+CJK 双语元素定位**（支持中英文序数、角色消歧与严格负样本拒绝）+ **跨模态视觉必要性路由**（结合 DOM 覆盖度、任务视觉意图、像素-DOM 分歧信号在 `dom-only` / `dom+crop` / `dom+full` / `visual-priority` 间动态决策） |
| `@opendive/stream/orchestrator` | [src/orchestrator.ts](src/orchestrator.ts) | `createOrchestrator` / `createSafetyGate` / `matchInstantAction`：AX/DOM 锚定零模型快车道、分层安全门控（反混淆 Shell 硬拒绝 + 多语言风险词地板 + 安全文本域快路径 + Decider 评分）、逐行流式并发门控派发、事件驱动流中异变重规划、非阻塞投机早停（`earlyDone`） |
| `@opendive/stream/browser` | [src/browser.ts](src/browser.ts) | `attachVideo` / `jpeg` / `attachAudioTrack`：浏览器已授权 `MediaStreamTrack` 接入与 `16 kHz` AudioWorklet 采集 |
| `@opendive/stream/realtime` | [src/realtime.ts](src/realtime.ts) | `observe` / `bindAudio`：单消费者顺序推理循环与显式背压 PCM 绑定 |

---

## 快速开始

环境要求：Node.js 24、pnpm 12。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
```

常用命令：

- `pnpm test`：编译 TypeScript 并运行全部单元测试（含核心流、会话、Gemini Live、Hybrid 路由与定位、Orchestrator 与安全门控，共 35 项）。
- `pnpm demo`：构建单文件本地 Playground（[playground/index.html](playground/index.html)）。
- `pnpm example`：运行最小 Node 宿主示例（[examples/host.mjs](examples/host.mjs)）。
- `CHROMIUM=/usr/bin/chromium pnpm test:browser`：使用本机沙箱 Chromium 执行浏览器 UI 与音频工作线程回归。

---

## 最小接入示例

### 1. 混合感知流 + 自适应节流 + 因果等待

```ts
import { createStream, cropPixels } from '@opendive/stream'
import { decideObservation, matchElement } from '@opendive/stream/hybrid'

const stream = createStream({
  sourceId: 'tab-1',
  maxFps: 5,
  idleFps: 0.5,
  activeHoldMs: 2000,
  salienceAreaRatio: 0.05,
  masks: [{ x: 0.75, y: 0, width: 0.25, height: 0.1 }],
})

// 推入原始 RGBA8 帧（支持等亮度色变检测、闪烁光标/噪声过滤、静态帧零分配跳过）
stream.push(pixels, performance.now())

// 用户交互或动作前立即唤醒至高频
stream.markActive()

// 结合像素变化与 DOM/AX 状态决定本步是否需要视觉输入
const obs = decideObservation({
  instruction: '点击右上角红色告警图标',
  domCoverage: 0.9,
  pixelDiffRatio: stream.lastFrame?.changedAreaRatio ?? 0,
  domChanged: false,
})
// obs.mode => 'dom+crop' | 'dom+full' | 'dom-only' | 'visual-priority'

// 动作后按同一时钟因果等待真正的新画面
const settled = await stream.waitForSettle({ afterCapturedAt: actionPostedAt, timeoutMs: 1500 })
```

### 2. 文字优先的实时会话（可选语音与长连接保活）

```ts
import { GoogleGenAI, Modality, Type, Behavior } from '@google/genai'
import { createDive, type ToolCall } from '@opendive/stream/session'
import { geminiLive, buildGeminiLiveConfig } from '@opendive/stream/gemini'
import type { Frame, Pixels } from '@opendive/stream'

export async function begin(
  ai: GoogleGenAI,
  first: Pixels,
  encode: (frame: Frame) => Promise<Blob>,
  propose: (call: ToolCall) => void,
) {
  const provider = geminiLive(
    callbacks =>
      ai.live.connect({
        model: 'gemini-4-live',
        callbacks,
        config: {
          ...buildGeminiLiveConfig({ mediaResolution: 'MEDIA_RESOLUTION_LOW' }),
          responseModalities: [Modality.AUDIO],
          outputAudioTranscription: {},
          tools: [{
            functionDeclarations: [{
              name: 'choose',
              description: 'Select a visible card by its three-digit number',
              behavior: Behavior.NON_BLOCKING,
              parameters: {
                type: Type.OBJECT,
                properties: { code: { type: Type.STRING } },
                required: ['code'],
              },
            }],
          }],
        },
      }),
    encode,
    { cropBelowAreaRatio: 0.25 },
  )

  const dive = createDive({
    provider,
    sourceId: 'approved-board',
    allowedTools: ['choose'],
    idleFps: 0.5,
    onEvent(event) {
      if (event.type === 'toolCall') propose(event.call)
      if (event.type === 'error') console.error('会话失败')
    },
  })
  await dive.start()
  dive.send('选择绿色按钮并调用 choose', { withNextFrame: true })
  dive.stream.push(first)
  return dive
}
```

### 会话原语一览

| 接口 | 语义 |
|---|---|
| `send(text)` | 在原连接内追加文字回合，同时自动唤醒至活跃帧率。需先回执待决工具调用 |
| `send(text, { withNextFrame: true })` | 丢弃旧缓存，等待下一次新采集并连同文字成对发送 |
| `stream.push(pixels, capturedAt?, signal?, meta?)` | 送入左上原点 RGBA8 原始帧；静态/噪声/闪烁光标帧在网格模式下零拷贝快速跳过 |
| `stream.markActive(holdMs?)` | 0ms 轮询延迟立即切回 `maxFps` |
| `waitForSettle({ afterCapturedAt, timeoutMs? })` | 因果等待严格晚于动作时间戳的已变化帧，拒绝动作前旧帧 |
| `interrupt()` / `await replace(text, opts?)` | 立即撤销未回执调用并关闭旧连接；`replace` 以完整新目标重建连接 |
| `attachAudio()` / `detachAudio()` | 随时挂载/卸载 `16 kHz` 单声道 PCM16LE 语音流，有声帧自动唤醒活跃帧率 |

---

## 基准与实验结果

1. **OpenDive v2 vs Freefall v0.2.0（离线 5 套件对照）**：
   - **1280×720 变化检测（7 项用例含等亮度色变与闪烁光标）**：OpenDive **100%**（静态拒绝 `0.25ms` / 零拷贝变化 `0.27ms` / 安全拷贝 `0.72ms`），对比 Freefall `ChangeGate` 57.1%、`diff_box` 57.1%、Swift `FrameGate` 算法 71.4%。
   - **自适应节流与告警穿透**：空闲光标废帧 `0`（vs `3`）；语音唤醒 `0.12ms`（vs `91.8ms`）；白底弹窗告警 `0.80ms`（vs `780.5ms`）。
   - **双语元素定位（EN+CJK+负样本 20 条）**：OpenDive **100%**（`35.8μs`）vs Freefall `match_ax` 60%（CJK 0%，`135.4μs`）。
   - **混合视觉路由（12 类任务）**：100% 路由准确，图像 Token 较全量附图降 **60.4%**，视觉额外开销降 **58.7%**。
   - **端到端流式管线（同 Freefall `bench_speed.py` 时延参数）**：25/25 全部通过；`click` `-1765ms`、`find` `-1358ms`、`answer` `-469ms`、`search` `-115ms`；流中弹窗重规划检测 `13ms`（vs 100ms 轮询）。

---

## 安全与边界

- 工具默认全拒绝，仅允许 `allowedTools` 白名单并按连接内 ID 与规范化参数签名去重；单连接上限 4096 个 ID、16 个待决请求。
- `createSafetyGate` 内置反混淆 Shell 注入硬拒绝、删除/发送快捷键必确认、多语言危险标签地板（发送/删除/支付/提交订单/密码等）与普通文本域 `axOnly` 快路径。
- 长期密钥须留在宿主/服务端，切勿写入前端页面或测试仓库。
