# Gemini 与多模态 LLM 配置指南

[English](../llm-configuration.md) | **简体中文**

`@opendive/stream` 本身是**零运行时依赖的纯 TypeScript SDK**，不会硬编码密钥或主动发起网络请求。在 `pnpm studio`、`examples/03-gemini-vision.mjs` 或你自己的宿主 Agent 中接入多模态大模型时，只需按以下步骤配置：

---

## 1. 本地快速配置（`.env`）

```sh
cp .env.example .env
```

在 `.env` 中配置 **Google Gemini** 或任意 **OpenAI 兼容接口**：

| 环境变量 | 是否必填 | 默认值 | 说明 |
|---|---|---|---|
| `OPENDIVE_PROVIDER` | 否 | 自动探测（优先 `gemini`，其次 `openai-compatible`） | 当两个 Key 同时存在时强制指定驱动 |
| `GEMINI_API_KEY` | Gemini 必填 | — | Google AI Studio 密钥（走 `x-goog-api-key` 请求头，绝不拼在 URL 中） |
| `GEMINI_MODEL` | 否 | `gemini-2.5-flash` | 视觉 REST 调用默认模型 |
| `GEMINI_BASE_URL` | 否 | `https://generativelanguage.googleapis.com/v1beta` | 自定义代理或网关地址 |
| `OPENAI_API_KEY` | OpenAI 兼容必填 | — | OpenAI / OpenRouter / Qwen / DeepSeek / 本地服务密钥 |
| `OPENAI_MODEL` | 否 | `gpt-4o-mini` | 任意支持视觉输入的聊天模型 |
| `OPENAI_BASE_URL` | 否 | `https://api.openai.com/v1` | 如 `https://openrouter.ai/api/v1` 或 `http://127.0.0.1:11434/v1` |

> **安全边界**：运行 `pnpm studio` 时，`.env` 仅在本地 `127.0.0.1` Node 服务端读取，浏览器前端仅请求 `/api/vision`，永远拿不到 API Key；所有异常信息均经过 `redactSecret` 脱敏。

---

## 2. 模式 A：混合视觉 REST（`@opendive/stream/llm`）

适合 **浏览器 Agent、Coding Agent（MCP/CLI）及混合 DOM+视觉循环**：普通 DOM 步骤保持 0 张截图，仅在 `decideObservation` 触发视觉升级时调用模型。

```ts
import { resolveLlmConfig, createVisionClient } from '@opendive/stream/llm'

const config = resolveLlmConfig(process.env)
if (!config) throw new Error('请在 .env 中配置 GEMINI_API_KEY 或 OPENAI_API_KEY')

const client = createVisionClient(config)
const reply = await client.ask({
  systemPrompt: '你是精准简洁的 UI 视觉观察员。',
  prompt: '请说明这张裁剪图里哪个状态灯变绿了？',
  imageBase64: jpegBuffer.toString('base64'),
  mimeType: 'image/jpeg',
})
console.log(reply.text, reply.latencyMs, reply.usage)
```

---

## 3. 模式 B：Gemini Live 1 与 Gemini Live Duplex 1（Live Interactions API · 推荐）

`@opendive/stream/gemini` 内置**零外部依赖**的 Live Interactions API（`v1beta`）适配层，原生同时支持：
- **`gemini-live-1`（GA 正式版）**：支持 70+ 语种（含中文）、回合制文本/语音/1 FPS 视频、`128K` 上下文、按 Token 计费。
- **`gemini-live-duplex-1`**：全双工音视频屏幕协作同伴、持续 1 FPS 视觉流、`1M` 上下文、自然随时打断、按分钟 + 思考 Token 计费（仅支持 Live Interactions API）。

### 服务端签发单会话临时 `auth_token`（强制 `store: false`）

```ts
import { createLiveInteraction, GEMINI_LIVE_DUPLEX_1_MODEL } from '@opendive/stream/gemini'

const session = await createLiveInteraction({
  apiKey: process.env.GEMINI_API_KEY!,
  model: GEMINI_LIVE_DUPLEX_1_MODEL, // 或 'gemini-live-1'
  systemInstruction: '你是 OpenDive 实时屏幕协作助手，请简洁、自然地交流。',
  thinkingLevel: 'low',
  speechConfig: [{ voice: 'Puck', language: 'en-US' }],
  mintAuthToken: true,
})
// 仅把 { interactionId, authToken } 下发给浏览器，长效 GEMINI_API_KEY 永不离开服务端
```

### 浏览器 WebRTC（隐私遮罩画布视频轨直连 Duplex 1）

```ts
import { createStream } from '@opendive/stream'
import { attachVideo, createMaskedVideoTrack } from '@opendive/stream/browser'

const stream = createStream({
  sourceId: 'screen-cowork',
  maxFps: 1,
  masks: [{ x: 0.67, y: 0.04, width: 0.30, height: 0.16 }],
})
await attachVideo(stream, displayTrack, { sampleFps: 4 })
const { track: maskedTrack } = createMaskedVideoTrack(stream, { fps: 1, overlayGrid: true })
pc.addTrack(maskedTrack) // 敏感区域在进入 WebRTC 编码器前已物理归零
```

### WebSocket（直插 `createDive`，Duplex 1 自动开启 200ms 静音保活）

```ts
import { createDive } from '@opendive/stream/session'
import { geminiLiveInteractions, GEMINI_LIVE_1_MODEL } from '@opendive/stream/gemini'

const dive = createDive({
  sourceId: 'live-screen',
  maxFps: 1,
  provider: geminiLiveInteractions({
    interactionId: session.interactionId,
    authToken: session.authToken,
    model: GEMINI_LIVE_1_MODEL, // 使用 Duplex 1 时自动开启 200ms 零 PCM 静音保活
    overlayGrid: true,
    onAudioChunk: b64 => play24kPcm(b64),
  }),
  onEvent: ev => console.log(ev),
})
await dive.start()
```

---

## 4. 旧版模式 C：`BidiGenerateContent` WebSocket（`geminiLive`）

如果宿主仍在使用 `@google/genai` 旧版 `ai.live.connect()` 接口（注意：`gemini-live-duplex-1` 必须使用上方的 Live Interactions API）：

```ts
import { GoogleGenAI, Modality } from '@google/genai'
import { createDive } from '@opendive/stream/session'
import { geminiLive, buildGeminiLiveConfig } from '@opendive/stream/gemini'

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })

const provider = geminiLive(
  callbacks =>
    ai.live.connect({
      model: process.env.GEMINI_LIVE_MODEL || 'gemini-2.5-flash-native-audio-preview',
      callbacks,
      config: {
        ...buildGeminiLiveConfig({
          mediaResolution: 'MEDIA_RESOLUTION_LOW',
          contextCompression: true,
          sessionResumption: true,
        }),
        responseModalities: [Modality.AUDIO],
        outputAudioTranscription: {},
      },
    }),
  encodeFrameToJpegBlob,
  { cropBelowAreaRatio: 0.25, maxCropsBeforeFull: 3 },
)

const dive = createDive({
  provider,
  sourceId: 'live-tab',
  allowedTools: ['click_element'],
  idleFps: 0.5,
  onEvent: e => console.log(e),
})
await dive.start()
```

---

## 5. 接入本地视觉模型（Ollama / vLLM / LM Studio）

```dotenv
OPENDIVE_PROVIDER=openai-compatible
OPENAI_API_KEY=local-dev
OPENAI_BASE_URL=http://127.0.0.1:11434/v1
OPENAI_MODEL=qwen2.5vl:7b
```
