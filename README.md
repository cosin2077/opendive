# OpenDive (`@opendive/stream`)

**English** | [简体中文](README.zh-CN.md)

**Zero-dependency hybrid visual perception stream, 0-LLM instant action lane, and safety orchestrator for Browser & Coding Agents.**

OpenDive sits between your host agent (browser extension, Playwright/MCP server, or coding agent) and multimodal LLMs so your agent stays **fast, cheap, and accurate**:

- **0-LLM Instant Lane** (`~1 ms` / `0 tokens`): Handles unambiguous EN + CJK + ES actions (page/notch scrolling, browser shortcuts, and AX/DOM button/checkbox/link clicks) without calling an LLM.
- **Cross-Modal Hybrid Router** (`decideObservation`): Keeps structured DOM pages at **0 screenshots** (`dom-only`), and automatically activates visual streaming or stall recovery (`visual-priority` / `dom+crop` / `dom+full`) only when touching `<canvas>`, maps, charts, or silent pixel flips.
- **256×144 RGB Chromatic Grid Diff + ROI Crop + Privacy Mask**: Catches isoluminant color flips (e.g. red→green status indicators), filters blinking text carets at zero cost, physically zeroes sensitive regions before encoding, and crops only the changed bounding box.
- **SafetyGate v2.1**: Blocks obfuscated POSIX/Windows destructive commands (NFKC / invisible chars / homoglyphs), enforces 11-language risky-action confirmation, and exempts safe back-out buttons (`Cancel` / `取消`) inside risky dialogs.
- **Model-Agnostic + Gemini Live 1 / Duplex 1 + MCP Ready**: Works with **Gemini Vision**, **Gemini Live 1 (`gemini-live-1` GA) & Gemini Live Duplex 1 (`gemini-live-duplex-1` WebRTC/WS full-duplex screen co-working)**, **OpenAI-compatible VLMs**, and ships a built-in **`opendive-mcp`** server (`@opendive/stream/mcp`) + **ROI `0..1000` Coordinate-Grid Zoom Grounder** (`createVisualGrounder`) for Claude Code, Codex, Antigravity, Cursor & Hermes.

---

## Architecture

```text
User Instruction / Screen Frame
        │
        ├──▶ Lane 0 · 0-LLM Instant Lane (@opendive/stream/orchestrator)
        │      └─ EN+CJK+ES scroll, shortcuts, AX/DOM clicks -> SafetyGate v2.1 -> Execute (0 tokens)
        │
        ├──▶ Lane 1 · Hybrid Visual Router (@opendive/stream/hybrid)
        │      ├─ Structured DOM page   ──▶ dom-only (0 screenshots, 0 image bandwidth)
        │      ├─ Silent pixel diff     ──▶ dom+crop (ROI crop only)
        │      ├─ DOM stall / recovery  ──▶ dom+full (auto stall-escalation)
        │      └─ Canvas / Map interior ──▶ visual-priority (chromatic diff stream)
        │
        └──▶ Lane 2 · Bounded Visual Stream (@opendive/stream + /gemini + /llm)
               ├─ 256×144 RGB Chromatic Diff (caret filtering + isoluminant color detection)
               ├─ Pixel-level Privacy Mask (blacked out before encoding)
               ├─ Causal waitForSettle({ afterCapturedAt }) & single-slot backpressure
               └─ Gemini Live (WebSocket) or Gemini / OpenAI-compatible Vision REST
```

---

## 30-Second Quickstart

Requirements: **Node.js >= 22** (tested on Node 24) and **pnpm**.

```sh
pnpm install
pnpm check       # Type-check + 51 unit tests + runnable CLI examples
```

### 1. Launch the Interactive Visual Studio (Recommended)

See chromatic diff, ROI cropping, blinking-caret filtering, privacy masking, 0-LLM instant routing, SafetyGate v2.1, real Gemini/OpenAI vision, and **Gemini Live 1 / Duplex 1 real-time screen co-working** in your browser:

```sh
pnpm studio      # opens http://127.0.0.1:4173 (alias: pnpm dev)
```

- **Tab 1 (No API key)**: Interactive dashboard + drawable canvas (or real browser tab share) showing live RGB diff, green ROI box, bandwidth savings, and privacy mask blacking out credentials.
- **Tab 2 (No API key)**: Live tester for EN+CJK 0-LLM instant actions, SafetyGate v2.1 guardrails, and `decideObservation` routing sliders.
- **Tab 3 (Optional `.env`)**: Sends OpenDive's privacy-masked full frame or cropped ROI to real **Gemini** or **OpenAI-compatible** models through a loopback proxy (keys never touch the browser).
- **Tab 4 (Optional `.env`)**: **Gemini Live 1 & Gemini Live Duplex 1** real-time screen co-working over **WebRTC** (masked 1 FPS canvas track + microphone + live voice playback) or **WebSocket** (200ms silence keepalive + 3-row Rolling Captions), using server-minted ephemeral `auth_token`s.

### 2. Run Clean CLI Examples

```sh
pnpm example:diff     # Chromatic diff, caret rejection, privacy mask & ROI crop (no API key)
pnpm example:hybrid   # Hybrid router, EN+CJK 0-LLM instant lane & SafetyGate v2.1 (no API key)
pnpm example:gemini   # End-to-end ROI frame -> real Gemini / OpenAI Vision (uses .env)
pnpm example:duplex   # Live Interactions API: gemini-live-1 GA + gemini-live-duplex-1 (uses .env)
```

See [examples/README.md](examples/README.md) for details on every example.

---

## Gemini & LLM Configuration

Copy `.env.example` to `.env` (already gitignored) and configure **either** Google Gemini or any OpenAI-compatible multimodal endpoint:

```sh
cp .env.example .env
```

```dotenv
# Option A: Google Gemini (default when GEMINI_API_KEY is set)
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-2.5-flash

# Option B: OpenAI / OpenRouter / Qwen-VL / Local Ollama or vLLM
# OPENDIVE_PROVIDER=openai-compatible
# OPENAI_API_KEY=your_key
# OPENAI_MODEL=gpt-4o-mini
# OPENAI_BASE_URL=https://api.openai.com/v1
```

Use `@opendive/stream/llm` in your own host app:

```ts
import { resolveLlmConfig, createVisionClient } from '@opendive/stream/llm'

const config = resolveLlmConfig(process.env)
if (!config) throw new Error('Set GEMINI_API_KEY or OPENAI_API_KEY')

const client = createVisionClient(config)
const reply = await client.ask({
  prompt: 'What changed in this cropped UI region?',
  imageBase64: jpegBase64,
})
console.log(reply.text, reply.latencyMs, reply.usage)
```

For full details (including **Gemini Live WebSocket**, custom base URLs, and local Ollama/vLLM setup), see [docs/llm-configuration.md](docs/llm-configuration.md).

---

## SDK Modules

| Entrypoint | Layer | Purpose |
|---|---|---|
| `@opendive/stream` | [src/core/](src/core/) | `createStream`, `cropPixels`, `createFrameDiffer` — 256×144 RGB chromatic diff, ROI rects, privacy masks, adaptive `idleFps`, causal `waitForSettle`, single-slot backpressure |
| `@opendive/stream/hybrid` | [src/perception/](src/perception/) | `decideObservation`, `matchElement` — cross-modal visual router & bilingual EN+CJK element grounding |
| `@opendive/stream/safety` | [src/safety/](src/safety/) | `createSafetyGate`, `isRiskyText`, `isSafeBackOut` — standalone adversarial & 11-language SafetyGate v2.1 |
| `@opendive/stream/instant` | [src/instant/](src/instant/) | `matchInstantAction` — standalone EN+ZH+ES 0-LLM deterministic fast lane |
| `@opendive/stream/orchestrator` | [src/orchestration/](src/orchestration/) | `createOrchestrator`, `parseCommandLine` (+ re-exports safety & instant) — streaming action dispatch & speculative early-done |
| `@opendive/stream/mcp` | [src/mcp/](src/mcp/) + [mcp/](mcp/) | `createOpenDiveMcpHandler`, `opendive-mcp` CLI — zero-dep MCP JSON-RPC 2.0 server for Claude Code / Codex / Antigravity / Cursor / Hermes ([MCP Guide](docs/mcp-guide.md)) |
| `@opendive/stream/llm` | [src/providers/](src/providers/) | `resolveLlmConfig`, `createVisionClient`, `createVisualGrounder` (AX → `0..1000` Grid → Zoom), pluggable `VisionDriver` |
| `@opendive/stream/gemini` | [src/providers/gemini-interactions.ts](src/providers/gemini-interactions.ts) | `createLiveInteraction`, `geminiLiveInteractions`, `exchangeWebRtcOffer`, `createRollingCaptions`, `geminiLive` — Gemini Live 1 & Duplex 1 adapters |
| `@opendive/stream/sidecar` | [src/providers/duplex-sidecar.ts](src/providers/duplex-sidecar.ts) | `createDuplexVisionSidecar`, `validateDuplexVisionConfig`, `DUPLEX_VISION_TOOL_DEFINITIONS` — decoupled Gemini Live video-stream sidecar so any host Agent keeps its main LLM untouched |
| `@opendive/stream/session` | [src/runtime/session.ts](src/runtime/session.ts) | `createDive` — text-first live session lifecycle, tool allowlisting/dedup, interrupt & `replace()` |
| `@opendive/stream/browser` | [src/runtime/browser.ts](src/runtime/browser.ts) | `attachVideo`, `jpeg`, `attachAudioTrack` — browser `MediaStreamTrack` capture & 16 kHz AudioWorklet PCM |
| `@opendive/stream/realtime` | [src/runtime/realtime.ts](src/runtime/realtime.ts) | `observe`, `bindAudio` — sequential inference loop & backpressure-aware audio binding |

See [docs/architecture.md](docs/architecture.md) for the complete 7-layer dependency DAG and host extension interfaces.

---

## Quantified Benchmark Highlights

### 1. Real Public Websites — 4-Way Comparison (12 Live Sites × 4 Paradigms = 48 Trials)

Evaluated on `gemini-3.8-flash` + sandboxed Chromium + strict per-trial CDP origin storage isolation (`Storage.clearDataForOrigin`) + independent DOM/Canvas ground-truth verifiers. Summary: [docs/benchmarks.md](docs/benchmarks.md).

| Paradigm | Pass Rate (12 Sites) | Pass Rate (Solvable 10) | Avg Latency | LLM Requests | Total Tokens | Image Traffic | 0-LLM Instant |
|---|---:|---:|---:|---:|---:|---:|---:|
| **OpenDive v2.1** | **10/12 (83.3%)** | **10/10 (100%)** | **33.82 s** (22.54 s) | **65** | **598.1 K** | **1,436 KB** | **3/3 (1.19 s)** |
| **Browser-Use (DOM-first)** | 10/12 (83.3%) | 10/10 (100%) | 37.61 s (29.54 s) | 87 | 826.9 K | 0 KB (+9 manual shots) | 0 |
| **Freefall v0.2.0** | 8/12 (66.7%) | 8/10 (80.0%) | 40.59 s (30.68 s) | 73 | 612.8 K | 2,280 KB | 0 |
| **Computer-Use (Pure Vision)** | 4/12 (33.3%) | 4/10 (40.0%) | 65.96 s (62.45 s) | 58 | 440.0 K | 5,513 KB | 0 |

### 2. Offline Head-to-Head vs Freefall v0.2.0 (Suites A–G)


- **Suite A (Chromatic & Caret Change Detection)**: **100.0%** (`0.18 ms`) vs Freefall `ChangeGate` **57.1%** / `FrameGate` **71.4%**.
- **Suite B (Adaptive Pacing & Alert Penetration)**: `0` wasted caret frames, `0.11 ms` wake, `0.77 ms` modal alert vs `91.4 ms` / `780.7 ms`.
- **Suite C (Bilingual EN+CJK Grounding)**: **100.0%** (`35.8 μs`) vs Freefall `match_ax` **60.0%** (CJK 0%).
- **Suite D (Hybrid Routing)**: **100.0%** accuracy, **-60.4%** image tokens vs always-visual.
- **Suite F (Adversarial Safety, 31 cases)**: **100.0%** (`8.1 μs`) vs Freefall `SafetyGate` **93.5%** (`62.6 μs`).
- **Suite G (Instant Intelligence, 40 cases)**: **100.0%** vs Freefall `instant.py` **65.0%**.

---

## Project Layout

```text
opendive/
├── src/
│   ├── core/             # Layer 1: Pixel primitives, 256×144 RGB FrameDiffer, bounded DiveStream
│   ├── perception/       # Layer 2: Cross-modal visual router & EN+CJK grounding
│   ├── safety/           # Layer 3: SafetyGate v2.1 (anti-obfuscation, homoglyphs, 11-lang rules)
│   ├── instant/          # Layer 4: Bilingual 0-LLM instant matcher
│   ├── orchestration/    # Layer 5: Streaming parser & speculative early-done orchestrator
│   ├── providers/        # Layer 6: Pluggable VisionDriver (Gemini REST, OpenAI-compat) & Gemini Live
│   ├── runtime/          # Layer 7: Session lifecycle, realtime loop & browser media capture
│   └── *.ts              # Tree-shakeable subpath barrels (`sideEffects: false`)
├── examples/             # Runnable CLI demos + interactive Visual Studio (`pnpm studio`)
├── docs/                 # Architecture DAG & Gemini/LLM configuration guides
├── test/                 # Node test runner suite (43 unit + live + browser regressions)
├── playground/           # Minimal standalone single-file HTML demo (`pnpm demo`)
├── .github/workflows/    # GitHub Actions CI (`pnpm check`)
├── .env.example          # Gemini & OpenAI-compatible LLM configuration template
├── CHANGELOG.md
└── LICENSE               # MIT
```

## License

[MIT](LICENSE)
