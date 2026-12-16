# OpenDive Architecture (`@opendive/stream`)

**English** | [简体中文](zh-CN/architecture.md)

OpenDive is structured as a **strictly layered, zero-runtime-dependency TypeScript SDK** with an acyclic module dependency graph (DAG), thin subpath entrypoints for tree-shaking, and explicit host extension interfaces.

---

## 1. Layered Dependency DAG

Dependencies flow strictly downward — lower layers never import higher layers, and there are zero circular imports:

```text
Layer 7 · runtime/         Session lifecycle (createDive), realtime loop, browser MediaStream/AudioWorklet
             │
Layer 6 · providers/       Pluggable VisionDriver (Gemini REST, OpenAI-compat) & Gemini Live WebSocket
             │
Layer 5 · orchestration/   Streaming command parser + createOrchestrator (early-done, mid-stream replan)
             │
Layer 4 · instant/         Zero-LLM EN+ZH+ES deterministic action matcher (scroll, shortcuts, AX clicks)
             │
Layer 3 · safety/          Adversarial SafetyGate v2.1 (normalize, POSIX/Windows deny, 11-lang risk floor)
             │
Layer 2 · perception/      Cross-modal visual router (decideObservation) & bilingual grounding (matchElement)
             │
Layer 1 · core/            RGBA pixel primitives (mask/crop), 256×144 RGB FrameDiffer, bounded DiveStream
```

---

## 2. Directory & Responsibility Map

```text
src/
├── core/
│   ├── types.ts           # Pixels, Rect, Frame, DiffOptions, FrameDiffer, StreamOptions
│   ├── pixels.ts          # validatePixels, validateMasks, applyMasks, copyMasked, cropPixels
│   ├── diff.ts            # createFrameDiffer (256×144 RGB chromatic grid + exact scan)
│   └── stream.ts          # createStream (single-slot backpressure, adaptive idleFps, waitForSettle)
├── perception/
│   ├── types.ts           # UIElement, ElementMatch, ObservationMode, ObservationInput/Decision
│   ├── grounding.ts       # matchElement (EN+CJK tokenization, ordinals, role disambiguation)
│   └── router.ts          # decideObservation (dom-only / dom+crop / dom+full / visual-priority)
├── safety/
│   ├── normalize.ts       # Shell unwrapping, NFKC, invisible chars, Cyrillic/Greek homoglyph folding
│   ├── rules.ts           # POSIX/Windows deny regexes, 11-language risky floor, safe dialog back-out
│   └── gate.ts            # createSafetyGate, elementLabel, hitTestElement
├── instant/
│   └── matcher.ts         # matchInstantAction (EN+ZH+ES page/notch/repeat scroll, shortcuts, AX click)
├── orchestration/
│   ├── types.ts           # ActionCommand, SafetyVerdict, DeciderAdapter, ActionExecutor, PlannerAdapter
│   ├── parser.ts          # parseCommandLine (streaming line protocol)
│   └── orchestrator.ts    # createOrchestrator (instant lane + concurrent safety + speculative early-done)
├── providers/
│   ├── types.ts           # LlmConfig, VisionRequest/Response, VisionDriver, VisionClient
│   ├── config.ts          # parseDotEnv, resolveLlmConfig, describeLlmConfig, redactSecret
│   ├── gemini-rest.ts     # geminiRestDriver (x-goog-api-key header, generateContent)
│   ├── openai-compat.ts   # openaiCompatibleDriver (OpenAI, OpenRouter, Qwen-VL, Ollama, vLLM)
│   ├── client.ts          # createVisionClient (driver registry, timeout, secret-redacted errors)
│   └── gemini-live.ts     # geminiLive, buildGeminiLiveConfig, pcm16, videoPacket
├── runtime/
│   ├── realtime.ts        # observe, bindAudio
│   ├── session.ts         # createDive (text-first live session, tool allowlist/dedup, replace)
│   └── browser.ts         # attachVideo, jpeg, attachAudioTrack
├── pcm-worklet.ts         # Standalone AudioWorkletGlobalScope processor (loaded via addModule)
└── *.ts                   # Thin public subpath barrels (index, hybrid, safety, instant, orchestrator, llm, gemini, session, realtime, browser)
```

---

## 3. Core Extension Points (Dependency Inversion)

Hosts never need to fork OpenDive to plug in new models, browsers, or desktop actuators:

| Extension Interface | Module | How to extend |
|---|---|---|
| `VisionDriver` | `@opendive/stream/llm` | Pass `{ driver }` to `createVisionClient(config, { driver })` to support Anthropic, Bedrock, or local MLX without modifying SDK code |
| `Provider` / `Connection` | `@opendive/stream/session` | Implement `connect(emit, signal)` to plug any real-time bidirectional model (Gemini Live, OpenAI Realtime, Qwen Live) into `createDive` |
| `FrameDiffer` | `@opendive/stream` | Use `createFrameDiffer({ diff, masks })` standalone in browser extensions, MCP servers, or custom capture workers |
| `PlannerAdapter` / `DeciderAdapter` / `ActionExecutor` | `@opendive/stream/orchestrator` | Bind any LLM stream, fast verifier, and browser/OS executor (Playwright, Chrome MV3, native desktop) to `createOrchestrator` |

---

## 4. Public Subpath Export Contract

`package.json` declares `"sideEffects": false` and explicit subpath exports so bundlers (esbuild, Vite, Webpack, Chrome MV3) only include what the host imports:

- `@opendive/stream` — Core stream, pixel masking/cropping, and `createFrameDiffer`
- `@opendive/stream/hybrid` — `matchElement` & `decideObservation`
- `@opendive/stream/safety` — Standalone SafetyGate v2.1 (`createSafetyGate`, normalizers, rules)
- `@opendive/stream/instant` — Standalone 0-LLM instant matcher (`matchInstantAction`)
- `@opendive/stream/orchestrator` — Full action orchestrator (re-exports safety + instant + parser)
- `@opendive/stream/llm` — `resolveLlmConfig`, `createVisionClient`, and pluggable `VisionDriver`s
- `@opendive/stream/gemini` — Gemini Live WebSocket adapter
- `@opendive/stream/session` — `createDive` realtime session manager
- `@opendive/stream/realtime` — `observe` & `bindAudio`
- `@opendive/stream/browser` & `@opendive/stream/pcm-worklet.js` — Browser `MediaStream` & `16 kHz` PCM worklet
