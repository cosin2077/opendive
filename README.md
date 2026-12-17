<div align="center">

# OpenDive

**Real-time visual perception, pixel-level privacy masking, and manual Gemini Live 1 tool sessions for AI agents.**

**English** · [简体中文](README.zh-CN.md)

[![npm version](https://img.shields.io/npm/v/%40opendive%2Fstream?color=4f46e5&label=%40opendive%2Fstream)](https://www.npmjs.com/package/@opendive/stream)
[![license](https://img.shields.io/badge/license-MIT-0f766e.svg)](LICENSE)
[![zero runtime deps](https://img.shields.io/badge/dependencies-0%20runtime-16a34a.svg)](package.json)
[![node](https://img.shields.io/badge/node-%3E%3D22-334155.svg)](package.json)
[![Live Studio](https://img.shields.io/badge/Live%20Studio-Try%20Without%20API%20Key-7c3aed.svg)](https://opendive.baserun.link/studio/)

[Try Live Studio (No Key Needed)](https://opendive.baserun.link/studio/) · [Homepage](https://opendive.baserun.link/) · [Quick Start](https://opendive.baserun.link/docs/getting-started/) · [Benchmarks](docs/benchmarks.md) · [MCP Guide](docs/mcp-guide.md) · [llms.txt](llms.txt)

<br />

<a href="https://opendive.baserun.link/studio/">
  <img src="https://github.com/cosin2077/opendive/releases/download/v0.6.0/opendive-demo-en.gif" alt="OpenDive Live Studio — Real-time AI cursor operating Hotel Map and Poster Editor on real interactive DOM" width="880" />
</a>

*Click above to open [Live Studio](https://opendive.baserun.link/studio/) — hit **Demo** to watch 12-step Hotel Map booking and 15-step Poster Editor redesign on real DOM with **zero API key**, or drop in your own Gemini API key (browser-direct to Google) to drive it live by voice or text.*

</div>

---

## Why OpenDive?

Most browser agents rely on DOM trees and stateless per-turn screenshots. On **maps, Canvas charts, dashboards, and design editors**, DOM trees are opaque and a single final screenshot cannot answer *"what just changed?"* — while resending full screenshots every turn causes slow turns and O(N²) token growth.

OpenDive is a **zero-runtime-dependency TypeScript SDK** (Node 22+ & browser) that plugs into your existing agent without replacing your primary LLM:

- **Local-First Chromatic Diff & ROI Crop** — Detects meaningful visual changes locally in milliseconds and crops the changed region. Static frames and blinking carets cost **0 tokens**.
- **Physical Pixel Privacy Masks** — Zeros out sensitive rectangles (API keys, chats, PII) directly in the RGBA buffer *before* JPEG/WebRTC encoding.
- **Manual Gemini Live 1 Tool Sessions (`@opendive/stream/live`)** — Keep your normal DOM agent by default. When a user toggles Live, stream video to Gemini Live 1 and execute host-approved tools serially with `AbortSignal` cancellation and duplicate-call guards.
- **Full-Duplex Voice + Video & Read-Only Demo Learning** — Supports `gemini-live-duplex-1` (low-latency voice + video with barge-in) and `learnFromDemonstration()` (extracts structured workflow drafts from recorded video without executing browser actions).
- **MCP Server Included (`opendive-mcp`)** — 5 visual browser tools ready for Claude Code, Codex, and Cursor.

---

## How It Works

```mermaid
flowchart LR
  subgraph Device["On-Device (Local · 0 Tokens · Zero Relay)"]
    Cap["Video Track / RGBA Frame"] --> Diff["Chromatic Grid Diff<br/>& ROI Crop"]
    Diff --> Mask["Physical Pixel Privacy Mask<br/>(RGBA zeroed pre-encode)"]
    Mask --> Gate["Host Tool Approval<br/>& AbortSignal Guard"]
  end

  subgraph Cloud["Opt-In Direct Connection (BYOK)"]
    Live["Gemini Live 1 / Duplex 1<br/>(or OpenAI-Compatible Vision)"]
  end

  Mask -- "Changed frames only (≤1 FPS)" --> Live
  Live -- "Tool requests / Voice / Text" --> Gate
  Gate -- "Serialized execution" --> Cap
```

---

## Real Benchmarks (No Mocks)

Measured directly against real Gemini APIs (`bench/live/results.json`). Full methodology and charts: **[Benchmarks →](docs/benchmarks.md)**

### 1. Continuous Visual Perception (4-Turn Alert / Mask / Canvas Suite)

| Configuration | Avg Turn Latency | Total Tokens (4 turns) | Per-Turn Token Curve |
| --- | ---: | ---: | --- |
| **OpenDive Persistent Live (`gemini-live-1` · `minimal`)** | **0.95 s** | **5,618 (-56.1%)** | `1,537 → 1,144 → 1,563 → 1,374` (flat) |
| Per-Turn REST (`gemini-2.5-flash` · 0 thinking) | 1.05 s | 11,552 | `1,166 → 2,319 → 3,460 → 4,607` (O(N²)) |
| Per-Turn REST (`gemini-3.8-flash`) | 4.48 s | 12,784 | `1,238 → 2,444 → 3,945 → 5,157` (O(N²)) |

### 2. Real Public Websites & Full-Duplex Highlights

- **Multi-Step Public Web (5-step TodoMVC + 12px Chart.js Canvas Legend)**: Persistent Live completed both with **3,704 cumulative tokens (-84.8% vs REST `24,437`)**; `@opendive/stream/live` ran 5-step TodoMVC in **1.52 s (`49 ms/step`, 10.6× faster than REST 3.8-flash)**.
- **Full-Duplex Voice + Video (`gemini-live-duplex-1`)**: Turn 1 TTFA **242 ms**, Turn 2 TTFA **22 ms**, `2/2` visual change accuracy.
- **Read-Only Demonstration Learning (`learnFromDemonstration`)**: Extracted **4/4 ordered workflow steps** from a real Playwright recording in **5.58 s** with zero browser side effects.
- **Hybrid Web Baseline (12 public tasks, pre-streaming REST baseline)**: OpenDive Hybrid and DOM-first each passed **10/12**, with Hybrid reducing model calls (`65` vs `87`) and total tokens (`-27.7%`).

---

## Quick Start

### 1. Try Instantly in Your Browser (Zero API Key)

- Open **[Live Studio](https://opendive.baserun.link/studio/)** and click **Demo** to watch the Cinema Theater playback run real DOM actions on **Hotel Map** and **Poster Editor** (interrupt and click anything yourself at any time), or preview the embedded theater directly on the **[homepage](https://opendive.baserun.link/)**.
- To test with real Gemini Live 1 / Duplex 1, click the Settings gear in Live Studio and paste your own Gemini API key (connects straight from your browser to Google).

<p align="center">
  <a href="https://opendive.baserun.link/studio/">
    <img src="https://github.com/cosin2077/opendive/releases/download/v0.6.0/demo-en-hotel-action.png" alt="OpenDive Live Studio Cinema Theater Mode" width="49%" />
  </a>
  <a href="https://opendive.baserun.link/">
    <img src="https://github.com/cosin2077/opendive/releases/download/v0.6.0/hero-en.png" alt="OpenDive Landing Page with Embedded Keyless Demo" width="49%" />
  </a>
</p>

### 2. Local Frame Diff (No Key, Node 22+)

```bash
npm install @opendive/stream
```

```js
import { createFrameDiffer } from '@opendive/stream'

const diff = createFrameDiffer()
const frame = { width: 3, height: 1, rgba: new Uint8ClampedArray(12) }
frame.rgba.fill(255)
diff.compute(frame)?.commitBaseline()

frame.rgba.set([255, 0, 0, 255], 4) // flip the middle pixel to red
console.log(diff.compute(frame)?.rect)
// => { x: 1, y: 0, width: 1, height: 1 }
```

### 3. Manual Gemini Live 1 Session with Host Tools

Keep your normal DOM/AX agent by default. When the user opts into Live, attach a masked video track and expose only the tools your host approves:

```js
import { createLiveSession } from '@opendive/stream/live'
import { attachVideo } from '@opendive/stream/browser'

const live = createLiveSession({
  sourceId: String(tabId),
  apiKey,
  masks, // pixel regions physically zeroed before encoding
  tools: [
    {
      name: 'click_at',
      description: 'Click a target viewport coordinate.',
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
live.send('Filter for sea-view hotels rated 4.5+ and open the top result.', {
  withNextFrame: true,
})

// Continue on the same session or close cleanly on stop/navigation:
// live.close()
```

See also: [Start & Stop Example](examples/05-manual-live.mjs) · [Read-Only `learnFromDemonstration()`](src/runtime/demonstration.ts) · [MCP Setup for Coding Agents](docs/mcp-guide.md)

---

## Modular Subpath Exports

Import only the layer you need — zero runtime dependencies across the entire package:

| Export | Purpose |
| --- | --- |
| `@opendive/stream` | Core `createDive()`, chromatic `createFrameDiffer()`, physical RGBA masking, ROI crop |
| `@opendive/stream/live` | High-level manual `createLiveSession()` & read-only `learnFromDemonstration()` |
| `@opendive/stream/browser` | Browser `attachVideo()`, `createMaskedVideoTrack()`, PCM audio helpers |
| `@opendive/stream/sidecar` | Decoupled `createDuplexVisionSidecar()` (`observe` / `locate`) keeping any primary LLM |
| `@opendive/stream/gemini` | Zero-dep Gemini Live Interactions API (`gemini-live-1` & `gemini-live-duplex-1`, WebRTC/WS) |
| `@opendive/stream/llm` | Auto-detected Gemini & OpenAI-compatible single-frame vision client |
| `@opendive/stream/safety` | Adversarial & multilingual `SafetyGate` guardrails |
| `@opendive/stream/instant` | Bilingual zero-LLM instant action matcher |
| `@opendive/stream/mcp` | Pure JSON-RPC 2.0 MCP handler (`opendive-mcp` CLI included) |

---

## Privacy & Practical Boundaries

- **Local by default**: Chromatic diff, ROI cropping, and privacy masking execute entirely on-device with no API key.
- **Direct BYOK to model provider**: Live sessions send selected frames and prompts directly to Google (`store: false` enforced on Interactions API) or your configured OpenAI-compatible endpoint. Never embed developer keys in public client bundles.
- **Honest limits**: Video pacing caps outbound frames (default ≤ 1 FPS), so sub-second visual flashes may be missed; `gemini-live-duplex-1` is voice + video only (use `gemini-live-1` for typed prompts without a microphone); the browser Live Studio Demo replays verified trajectories on real interactive DOM until you supply your own key; OpenDive targets browser/canvas streams rather than OS-level desktop drivers.

---

## Development & References

Requires **Node.js 22+** and **pnpm**.

```bash
pnpm install
pnpm check
```

| Command | Purpose |
| --- | --- |
| `pnpm check` | Typecheck, build, run all 59 unit tests, and run local examples |
| `pnpm studio` | Launch local visual studio at `http://127.0.0.1:4173` |
| `pnpm example:diff` / `pnpm example:hybrid` | Run offline chromatic diff, ROI crop, instant lane, and SafetyGate demos |
| `pnpm example:gemini` / `pnpm example:duplex` | Run live Gemini API examples with your own key |
| `pnpm website:dev` | Run the bilingual docs & Live Studio website locally |

[Architecture](docs/architecture.md) · [Model Configuration](docs/llm-configuration.md) · [MCP Guide](docs/mcp-guide.md) · [Benchmarks](docs/benchmarks.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
