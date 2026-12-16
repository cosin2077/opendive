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

## 3. 模式 B：实时双向视频/语音流（`@opendive/stream/gemini` + `/session`）

适合接入 **Gemini Live WebSocket**，内置 1 FPS 节流、小变化自动 ROI 裁剪、`contextWindowCompression`（突破 2 分钟上下文限制）与 `sessionResumption`（突破 10 分钟连接轮换）：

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

## 4. 接入本地视觉模型（Ollama / vLLM / LM Studio）

```dotenv
OPENDIVE_PROVIDER=openai-compatible
OPENAI_API_KEY=local-dev
OPENAI_BASE_URL=http://127.0.0.1:11434/v1
OPENAI_MODEL=qwen2.5vl:7b
```
