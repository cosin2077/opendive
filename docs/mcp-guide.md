# OpenDive MCP Guide (Claude Code · Codex · Antigravity · Cursor · Hermes)

**English** | [简体中文](zh-CN/mcp-guide.md)

`opendive-mcp` exposes OpenDive's hybrid perception engine as a standard **MCP (Model Context Protocol)** stdio server so Coding Agents can browse, debug UI, interact with `<canvas>` / charts / maps, and visually verify changes **without flooding their coding context with full-screen screenshots**.

---

## Exposed MCP Tools

| Tool | What it does | Why it beats naive Playwright/CUA MCP |
|---|---|---|
| `opendive_navigate` | Open a URL and reset the visual diff baseline | Clean per-page visual state |
| `opendive_observe` | Returns compact DOM/AX elements + optional visual frame | **0 images** on normal DOM pages (`dom-only`); auto-attaches privacy-masked ROI or `0..1000` grid vision on `<canvas>` / stall / silent pixel flips |
| `opendive_act` | Executes EN/ZH/ES instant instructions, element clicks, typing, keys, scrolling | **0-LLM fast lane** (`点击教程`, `向下滚动一页`, `Click 24-Hour`) + **SafetyGate v2.1** (blocks destructive commands & requires confirmation for Pay/Delete/Send) |
| `opendive_wait_visual` | Waits via `256×144` RGB chromatic diff for a real visual change | Catches isoluminant red→green flips, ignores blinking carets — replaces blind `sleep` |
| `opendive_ground` | 3-level cascade (`AX 0-LLM` → `Canvas/ROI 0..1000 Grid` → `Zoom Refinement`) | Pinpoints 12px DOM-opaque targets (like Chart.js `<canvas>` legends) that fail single-pass VLM guessing |

---

## Quick Setup

### 1. Build once locally (or install `@opendive/stream`)

```sh
pnpm install && pnpm run build
```

### 2. Add to Claude Code

```sh
claude mcp add opendive -- node /path/to/opendive/mcp/stdio.mjs
```

### 3. Add to Codex / Cursor / Antigravity / Hermes (`mcp.json`)

```json
{
  "mcpServers": {
    "opendive": {
      "command": "node",
      "args": ["/path/to/opendive/mcp/stdio.mjs"],
      "env": {
        "GEMINI_API_KEY": "your_key_for_canvas_visual_grounding",
        "GEMINI_MODEL": "gemini-2.5-flash"
      }
    }
  }
}
```

> **Note**: `GEMINI_API_KEY` (or `OPENAI_API_KEY`) is **optional**. Without it, `opendive_navigate`, `opendive_observe`, `opendive_act`, `opendive_wait_visual`, and Level-0 AX `opendive_ground` all work 100% locally. Adding a key unlocks Level-1/2 visual grid+zoom grounding on `<canvas>` targets.

---

## Programmatic Embedding (`@opendive/stream/mcp`)

The MCP protocol core in `@opendive/stream/mcp` has **zero Node.js dependencies** and accepts any `BrowserBackend` (Playwright, Chrome MV3 Native Messaging, or OS desktop automation):

```ts
import { createOpenDiveMcpHandler } from '@opendive/stream/mcp'

const handler = createOpenDiveMcpHandler({
  backend: myBrowserOrDesktopBackend,
  grounder: myVisualGrounder,
  masks: [{ x: 0.7, y: 0, width: 0.3, height: 0.1 }],
})

const response = await handler.handleMessage(jsonRpcRequest)
```
