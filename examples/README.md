# OpenDive Examples

All examples can be run directly after `pnpm install`:

| Example | Command | Needs API Key? | What it demonstrates |
|---|---|---|---|
| **Visual Studio (Interactive Web App)** | `pnpm studio` (or `pnpm dev`) | Optional (Tabs 1–2 work offline; Tab 3 connects to `.env`) | Live visual dashboard: RGB chromatic diff, ROI crop box, blinking caret filtering, privacy masking, bilingual 0-LLM instant lane, SafetyGate v2.1, and real Gemini/OpenAI vision calls |
| [01-stream-diff-and-roi.mjs](01-stream-diff-and-roi.mjs) | `pnpm example:diff` | No | Isoluminant red→green detection, caret filtering, privacy mask pixel zeroing, and ROI cropping |
| [02-hybrid-instant-safety.mjs](02-hybrid-instant-safety.mjs) | `pnpm example:hybrid` | No | `decideObservation` cross-modal routing, EN+CJK 0-LLM `matchInstantAction`, and `createSafetyGate` v2.1 |
| [03-gemini-vision.mjs](03-gemini-vision.mjs) | `pnpm example:gemini` | Yes (`.env`) | Sending an OpenDive privacy-masked ROI frame to real Gemini or OpenAI-compatible multimodal LLMs via `@opendive/stream/llm` |
| [host.mjs](host.mjs) | `node examples/host.mjs` | No | Minimal 14-line bounded backpressure loop |
| [gemini-input.mjs](gemini-input.mjs) | Library snippet | — | Reference wiring for Gemini Live WebSocket sessions |
