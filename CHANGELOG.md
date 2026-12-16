# Changelog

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
