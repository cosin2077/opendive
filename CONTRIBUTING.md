# Contributing to OpenDive

Thank you for your interest in contributing to OpenDive (`@opendive/stream`)!

## What we especially welcome

- **Reproducible visual edge cases**: web pages, charts, maps, or canvas apps where the pixels change while the DOM or accessibility tree stays unchanged (please use public or synthetic mock data).
- **Bug fixes & regression tests**: improvements to frame differencing, ROI cropping, physical pixel masking, Gemini Live session lifecycle, or MCP tool adapters.
- **Documentation & examples**: clearer guides, bilingual (`en` / `zh-CN`) improvements, and host integration recipes.

## Local development

Requirements: **Node.js 22+** and **pnpm** (matching `packageManager` in `package.json`).

```sh
pnpm install --frozen-lockfile
pnpm check
```

Useful commands:

| Command | Purpose |
| --- | --- |
| `pnpm test` | Build TypeScript and run all unit tests |
| `pnpm check` | Build, run unit tests, playground build, and offline local examples |
| `pnpm studio` | Start the local visual studio (`http://127.0.0.1:4173`) |
| `pnpm website:dev` | Run the Astro website and Live Studio locally |
| `pnpm website:build` | Build the static website into `website/dist/` |

## Pull request guidelines

1. Keep changes focused and minimal; avoid adding runtime dependencies to the core `@opendive/stream` package (it is intentionally zero-dependency).
2. When modifying frame capture, privacy masks, diffing, or tool execution, include a deterministic unit test that fails before your fix and passes after.
3. **Never put paid external model calls or real API keys into default tests.** If you verify against a real model (such as `gemini-live-1`), document the exact command, inputs, and observed result in your PR description.
4. Use synthetic screenshots, mock listings, or properly licensed public assets only.

## Reporting issues

When opening an issue, please include:

- OS, browser (if applicable), Node.js version, and `@opendive/stream` version
- Minimal reproduction steps (and whether an external vision model was called)
- Expected behavior vs. actual behavior
