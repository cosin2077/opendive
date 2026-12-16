# Changelog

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
