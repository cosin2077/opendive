# LLM & Gemini Configuration Guide

**English** | [简体中文](zh-CN/llm-configuration.md)

`@opendive/stream` itself is a **zero-runtime-dependency SDK** that never hardcodes credentials or phones home. When you connect OpenDive to a multimodal LLM (in `pnpm studio`, `examples/03-gemini-vision.mjs`, or your own host agent), you have two clean integration paths:

---

## 1. Quick Local Setup (`.env`)

```sh
cp .env.example .env
```

Edit `.env` and fill in **either** Google Gemini or any OpenAI-compatible multimodal endpoint:

| Variable | Required | Default | Description |
|---|---|---|---|
| `OPENDIVE_PROVIDER` | No | auto (`gemini` → `openai-compatible`) | Force a specific provider when both keys are set |
| `GEMINI_API_KEY` | For Gemini | — | API key from Google AI Studio (sent via `x-goog-api-key` header, never in URLs) |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Multimodal model for Vision REST calls |
| `GEMINI_BASE_URL` | No | `https://generativelanguage.googleapis.com/v1beta` | Custom Gemini endpoint / reverse proxy |
| `OPENAI_API_KEY` | For OpenAI-compat | — | Key for OpenAI, OpenRouter, Qwen, local vLLM/Ollama |
| `OPENAI_MODEL` | No | `gpt-4o-mini` | Any vision-capable chat model |
| `OPENAI_BASE_URL` | No | `https://api.openai.com/v1` | e.g. `https://openrouter.ai/api/v1` or `http://127.0.0.1:11434/v1` |

> **Security rule**: In `pnpm studio`, `.env` is read **only on the local Node server** (`127.0.0.1`). Browser pages call `/api/vision` and never receive your API key.

---

## 2. Mode A — Hybrid Vision REST (`@opendive/stream/llm`)

Best for **Browser Agents, Coding Agents (MCP/CLI), and Hybrid DOM+Vision loops**: OpenDive only calls the VLM when `decideObservation` escalates (`visual-priority` / `dom+crop` / `dom+full`), keeping ordinary DOM steps at **0 images**.

```ts
import { resolveLlmConfig, createVisionClient } from '@opendive/stream/llm'

const config = resolveLlmConfig(process.env)
if (!config) throw new Error('Set GEMINI_API_KEY or OPENAI_API_KEY in .env')

const client = createVisionClient(config)
const reply = await client.ask({
  systemPrompt: 'You are a concise UI observer.',
  prompt: 'What changed in this cropped region?',
  imageBase64: jpegBuffer.toString('base64'),
  mimeType: 'image/jpeg',
})
console.log(reply.text, reply.latencyMs, reply.usage)
```

---

## 3. Mode B — Gemini Live 1 & Gemini Live Duplex 1 (Live Interactions API · Recommended)

`@opendive/stream/gemini` ships a **zero-dependency** Live Interactions API (`v1beta`) adapter supporting both:
- **`gemini-live-1` (GA)**: 70+ languages (including Chinese), turn-based text + audio + 1 FPS video, `128K` context, per-token billing.
- **`gemini-live-duplex-1`**: Full-duplex audio-visual co-working peer, continuous 1 FPS vision, `1M` context, natural interruptions, billed per minute + thinking tokens (Live Interactions API only).

### Server side (mint ephemeral `auth_token`, `store: false`)

```ts
import { createLiveInteraction, GEMINI_LIVE_DUPLEX_1_MODEL } from '@opendive/stream/gemini'

const session = await createLiveInteraction({
  apiKey: process.env.GEMINI_API_KEY!,
  model: GEMINI_LIVE_DUPLEX_1_MODEL, // or 'gemini-live-1'
  systemInstruction: 'You are a concise real-time screen co-working assistant.',
  thinkingLevel: 'low',
  speechConfig: [{ voice: 'Puck', language: 'en-US' }],
  mintAuthToken: true,
})
// Send ONLY { interactionId, authToken } to the browser — never GEMINI_API_KEY.
```

### Browser WebRTC (Privacy-masked screen track + Duplex 1)

```ts
import { createStream } from '@opendive/stream'
import { attachVideo, createMaskedVideoTrack } from '@opendive/stream/browser'
import { exchangeWebRtcOffer } from '@opendive/stream/gemini'

const stream = createStream({
  sourceId: 'screen-cowork',
  maxFps: 1,
  masks: [{ x: 0.67, y: 0.04, width: 0.30, height: 0.16 }],
})
await attachVideo(stream, displayTrack, { sampleFps: 4 })
const { track: maskedTrack } = createMaskedVideoTrack(stream, { fps: 1, overlayGrid: true })
pc.addTrack(maskedTrack) // Secrets are physically zeroed before WebRTC encoding
```

### WebSocket (`createDive` + automatic 200ms silence keepalive on Duplex 1)

```ts
import { createDive } from '@opendive/stream/session'
import { geminiLiveInteractions, GEMINI_LIVE_1_MODEL } from '@opendive/stream/gemini'

const dive = createDive({
  sourceId: 'live-screen',
  maxFps: 1,
  provider: geminiLiveInteractions({
    interactionId: session.interactionId,
    authToken: session.authToken,
    model: GEMINI_LIVE_1_MODEL, // Duplex 1 auto-enables 200ms zero-PCM silence keepalive
    overlayGrid: true,
    onAudioChunk: b64 => play24kPcm(b64),
  }),
  onEvent: ev => console.log(ev),
})
await dive.start()
```

---

## 4. Legacy Mode C — `BidiGenerateContent` WebSocket (`geminiLive`)

If you already use `@google/genai`'s legacy `ai.live.connect()` WebSocket (note: `gemini-live-duplex-1` requires Live Interactions above):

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

## 5. Using Local Models (Ollama / vLLM / LM Studio)

Point the OpenAI-compatible variables at your local server:

```dotenv
OPENDIVE_PROVIDER=openai-compatible
OPENAI_API_KEY=local-dev
OPENAI_BASE_URL=http://127.0.0.1:11434/v1
OPENAI_MODEL=qwen2.5vl:7b
```
