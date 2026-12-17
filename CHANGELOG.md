# Changelog

## 0.6.0 (2026-12-17)

### Manual Gemini Live 1 Sessions & Demonstration Learning (`@opendive/stream/live`)
- Added **`@opendive/stream/live`** (`createLiveSession`) for explicitly started, user-controlled Gemini Live 1 sessions with host-provided tools:
  - Host tools execute serially with cancellation propagation (`AbortSignal`), same-intent deduplication within each typed turn, and clean teardown on `live.close()`.
  - Pairs naturally with `@opendive/stream/browser` (`attachVideo`) and physical pixel `masks`.
- Added read-only **`learnFromDemonstration()`** (`src/runtime/demonstration.ts`) for recorded video or ordered RGBA frame samples — returns a structured skill draft for human review without auto-saving or executing browser actions.
- Added runnable example `examples/05-manual-live.mjs`.

### Interactive Live Studio Upgrades
- Added two realistic interactive web scenes in Live Studio (**Hotel Map** & **Poster Editor**) driven strictly by generic UI tools (`click_at`, `type_text`, `drag`, `scroll`) with animated AI cursor, step timing telemetry, Cinema Theater mode, and **Keyless Demo Mode** playback (no API key required to watch live real-DOM playback).
- Unified Studio header into a clean single-row bar with folded settings/key popover and overlay chat drawer.
- Added `CONTRIBUTING.md`, `SECURITY.md`, and GitHub issue templates.

## 0.5.0 (2026-12-17)

### Decoupled Duplex Video Stream Sidecar (`@opendive/stream/sidecar` & `@opendive/stream/gemini`)
- Added **`createDuplexVisionSidecar()`** (`src/providers/duplex-sidecar.ts`, exported via `@opendive/stream/sidecar` and `@opendive/stream/gemini`) so host Agents (Claude Code, Codex, Hermes, etc.) can keep **any primary LLM** (Claude, GPT, DeepSeek, Qwen, Ollama, etc.) completely untouched while running OpenDive's Gemini Live video stream as an independent visual perception sidecar:
  - Independent Gemini API key & Live Interactions (`gemini-live-1`) lifecycle with `store: false`, ephemeral `auth_token`, lazy connect, serialized FIFO queries, and configurable idle auto-close.
  - Built-in local RGB chromatic diff (`pushFrame()`), dynamic physical privacy masks (`setMasks()`), `observe(question, { pixels })`, and `locate(target, { pixels, region })` with automatic `0..1000` coordinate ruler overlay and exact viewport coordinate mapping.
  - Exported provider-agnostic `DUPLEX_VISION_TOOL_DEFINITIONS` (`opendive_observe_screen`, `opendive_locate_visual_target`), `validateDuplexVisionConfig()` (bilingual EN/ZH friendly validator clarifying Gemini API key requirement), and `resolveLiveInteractionsUrls()`.
- Expanded unit test suite to 54 passing tests (`test/duplex-sidecar.test.mjs`).

## 0.4.0 (2026-12-17)

### Gemini Live 1 (`gemini-live-1` GA) & Gemini Live Duplex 1 (`gemini-live-duplex-1`)
- Added zero-dependency **Live Interactions API (`v1beta`)** adapter in `src/providers/gemini-interactions.ts` (exported from `@opendive/stream/gemini`):
  - `createLiveInteraction()` (`POST /v1beta/interactions` with `store: false` enforced, automatic Duplex `thinking_level: "minimal"` → `"low"` clamp, and ephemeral `auth_token` minting).
  - `mintInteractionAuthToken()` & `exchangeWebRtcOffer()` (`:webrtc?auth_token=...` SDP signaling helper with secret redaction).
  - `geminiLiveInteractions()` OpenDive `Provider` plugging straight into `createDive()`:
    - Built-in **200ms 16 kHz zero-PCM silence keepalive** on `gemini-live-duplex-1` WebSocket sessions (prevents 60s `session_idle_timeout` & inference stall).
    - Atomic paired image+text turns (`content: [{ type: "image" }, { type: "text" }]`) on `gemini-live-1` (eliminating video-ingest/turn race conditions) alongside 1 FPS continuous `input.video.append` streaming, optional ROI cropping, and optional `0..1000` coordinate grid overlay.
    - Full tool call (`function_call` → `function_result`), barge-in (`output.interrupted`), 24 kHz PCM audio callback (`onAudioChunk`), and reconnection (`interaction.requires_reconnection`) bridging.
  - `createRollingCaptions()`: 3-row overlapping full-duplex transcript reducer filtering `interim` deltas per Google's Duplex 1 UX guide.
- Added `createMaskedVideoTrack()` in `@opendive/stream/browser` to bridge a privacy-masked (and optionally grid-annotated) OpenDive `DiveStream` directly into a browser `MediaStreamTrack` for `RTCPeerConnection.addTrack()`.
- Added **Tab 4 · Gemini Live 1 / Duplex 1 Real-Time Screen Co-Working** to OpenDive Visual Studio (`pnpm studio`) with server-side ephemeral `auth_token` & WebRTC signaling proxy (`/api/live/session`, `/api/live/webrtc`), masked canvas track, optional mic with echo cancellation, 3-row Rolling Captions, and WebSocket fallback with 24 kHz audio playback.
- Added runnable CLI example `examples/04-gemini-live-duplex.mjs` (`pnpm example:duplex`), live-verified against both `gemini-live-1` and `gemini-live-duplex-1`.
- Updated default Live model constants (`DEFAULT_GEMINI_LIVE_MODEL = "gemini-live-1"`, `DEFAULT_GEMINI_DUPLEX_MODEL = "gemini-live-duplex-1"`) and expanded unit test suite to 51 passing tests.

## 0.3.0 (2026-12-16)

### MCP Server for Coding Agents (`@opendive/stream/mcp` & `opendive-mcp`)
- Added pure, zero-dependency MCP JSON-RPC 2.0 protocol handler (`src/mcp/handler.ts`, exported as `@opendive/stream/mcp`) with 5 tools: `opendive_navigate`, `opendive_observe`, `opendive_act`, `opendive_wait_visual`, and `opendive_ground`.
- Added executable stdio CLI (`mcp/stdio.mjs`, exposed as `bin.opendive-mcp`) and Playwright/CDP backend (`mcp/playwright-backend.mjs`) preserving `opacity: 0` interactive checkboxes (e.g., React TodoMVC).
- Added bilingual MCP setup guides ([docs/mcp-guide.md](docs/mcp-guide.md) & [docs/zh-CN/mcp-guide.md](docs/zh-CN/mcp-guide.md)) for Claude Code, Codex, Antigravity, Cursor, and Hermes.

### Coordinate-Grid Overlay & Cascade Visual Grounder
- Added `overlayCoordinateGrid` and `mapGridPointToViewport` (`src/core/grid-overlay.ts`) — zero-dependency RGBA `0..1000` labeled ruler overlay working in both Node and Chrome MV3.
- Added `createVisualGrounder` (`src/providers/grounder.ts`) cascading Level-0 AX (0 tokens) → Level-1 Region/Canvas Grid Overlay → Level-2 Zoom-In Refinement.
- **Live Verification Breakthrough**: Solved Chart.js `chart_legend` (12px `<canvas>` legend, previously 0/4 across all paradigms) with **0px error** (`(677, 216)` vs ground truth `(677, 216)`) in `2.63s / 2,799 tokens` (`red: 23,527 -> 0`), and solved Playwright TodoMVC (`opacity: 0` checkbox) at 0 images.

### Bilingual Documentation
- Added [README.zh-CN.md](README.zh-CN.md), [docs/benchmarks.md](docs/benchmarks.md), and `docs/zh-CN/{architecture,llm-configuration,benchmarks,mcp-guide}.md`.

## 0.2.1 (2026-12-16)

### Architecture & Modularization
- Refactored flat `src/` files into a strict 7-layer acyclic architecture (`core/`, `perception/`, `safety/`, `instant/`, `orchestration/`, `providers/`, `runtime/`) with thin tree-shakeable subpath barrels (`"sideEffects": false`).
- Extracted `createFrameDiffer` (`src/core/diff.ts`) and pluggable `VisionDriver` (`src/providers/client.ts`, `gemini-rest.ts`, `openai-compat.ts`).
- Added dedicated `@opendive/stream/safety`, `@opendive/stream/instant`, and `@opendive/stream/llm` exports.
- Added [docs/architecture.md](docs/architecture.md), [docs/llm-configuration.md](docs/llm-configuration.md), `.env.example`, MIT `LICENSE`, `.editorconfig`, and GitHub Actions CI.

### Developer Experience & Demos
- Added interactive **OpenDive Visual Studio** (`pnpm studio` / `pnpm dev`) with 3 tabs: live RGB chromatic diff & ROI cropping, bilingual 0-LLM instant + SafetyGate v2.1 tester, and safe local `.env` Gemini/OpenAI vision proxy.
- Added 3 standalone runnable CLI examples (`pnpm example:diff`, `pnpm example:hybrid`, `pnpm example:gemini`).

### Benchmarks & Engine v2.1
- **12-site × 4-paradigm (48-trial) real public website benchmark**: OpenDive v2.1 achieved **83.3% pass rate (10/10 solvable)**, **33.82 s avg latency**, **-27.7% tokens vs Browser-Use**, **-37.0% image traffic vs Freefall (-95.8% on DOM sites)**, and **3/3 0-LLM instant hits (~1.19 s)**.
- **Offline 7-suite benchmark vs Freefall v0.2.0**: **100.0% across all Suites A–G** (SafetyGate v2.1 + Instant Engine v2.1).
