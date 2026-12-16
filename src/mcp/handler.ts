/**
 * Pure, runtime-agnostic MCP (Model Context Protocol) JSON-RPC 2.0 handler for OpenDive.
 *
 * Exposes 5 hybrid perception & safe action tools for Coding Agents
 * (Claude Code, Codex, Antigravity, Cursor, Hermes):
 * - opendive_navigate
 * - opendive_observe     (DOM-only 0-image on structured pages; ROI/grid vision on canvas/stall)
 * - opendive_act         (EN+ZH+ES 0-LLM instant lane + SafetyGate v2.1 + execution)
 * - opendive_wait_visual (256x144 RGB chromatic diff wait — catches isoluminant flips, skips carets)
 * - opendive_ground      (Cascade: AX 0-LLM -> Canvas/ROI Grid Overlay -> Fine Zoom Refinement)
 */
import { createFrameDiffer } from "../core/diff.js"
import { overlayCoordinateGrid } from "../core/grid-overlay.js"
import { copyMasked, cropPixels, validateMasks } from "../core/pixels.js"
import type { Rect } from "../core/types.js"
import { matchInstantAction } from "../instant/matcher.js"
import type { ActionCommand } from "../orchestration/types.js"
import { matchElement } from "../perception/grounding.js"
import { decideObservation } from "../perception/router.js"
import { createSafetyGate } from "../safety/gate.js"
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  McpContentBlock,
  McpToolDefinition,
  McpToolResult,
  OpenDiveMcpOptions,
} from "./types.js"

const PROTOCOL_VERSION = "2024-11-05"

export const OPENDIVE_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "opendive_navigate",
    description:
      "Navigate the browser to a URL and reset OpenDive's visual diff baseline. Use before observing or acting on a new page.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target HTTP(S) URL to open." },
      },
      required: ["url"],
    },
  },
  {
    name: "opendive_observe",
    description:
      "Hybrid page observation powered by OpenDive. Returns compact interactive DOM/AX elements with ZERO images on ordinary structured pages, and automatically attaches a privacy-masked viewport frame or cropped ROI + 0..1000 coordinate grid only when canvas/map/chart intent, silent pixel changes, or DOM stall require vision.",
    inputSchema: {
      type: "object",
      properties: {
        instruction: { type: "string", description: "Current task or sub-goal (used by hybrid router)." },
        stalled: { type: "boolean", description: "Set true if the previous step made no DOM progress." },
        forceVision: { type: "boolean", description: "Force attaching a visual frame even on DOM-rich pages." },
        withGrid: { type: "boolean", description: "Overlay a 0..1000 coordinate ruler grid onto any attached image." },
      },
    },
  },
  {
    name: "opendive_act",
    description:
      "Execute a browser action through OpenDive's 0-LLM bilingual instant lane (EN/ZH/ES) and SafetyGate v2.1. Supports natural-language single-step instructions (e.g. '点击教程', '向下滚动一页', 'Click 24-Hour checkbox'), element ID clicks, coordinate clicks, typing, key presses, and scrolling. Blocks destructive commands and requires confirmed=true for risky actions (Delete/Pay/Send).",
    inputSchema: {
      type: "object",
      properties: {
        instruction: { type: "string", description: "Optional natural-language single-step instruction for 0-LLM instant execution." },
        elementId: { type: "integer", description: "Element `n` from opendive_observe to click (or focus before typing)." },
        x: { type: "number", description: "Viewport pixel X (or 0..1 normalized if normalized=true)." },
        y: { type: "number", description: "Viewport pixel Y (or 0..1 normalized if normalized=true)." },
        normalized: { type: "boolean", description: "Interpret x/y as 0..1 normalized viewport ratios." },
        text: { type: "string", description: "Text to type." },
        keys: { type: "array", items: { type: "string" }, description: "Keys to press, e.g. ['Enter'] or ['control','f']." },
        scrollDx: { type: "number", description: "Horizontal scroll delta in pixels." },
        scrollDy: { type: "number", description: "Vertical scroll delta in pixels (positive = down)." },
        confirmed: { type: "boolean", description: "Set true only after user explicitly approved a risky action." },
      },
    },
  },
  {
    name: "opendive_wait_visual",
    description:
      "Wait for a genuine visual change using OpenDive's 256x144 RGB chromatic grid differ (catches isoluminant red->green status flips while ignoring blinking text carets). Far faster and more reliable than blind sleep.",
    inputSchema: {
      type: "object",
      properties: {
        timeoutMs: { type: "number", description: "Maximum wait time in ms (default 3000)." },
        pollMs: { type: "number", description: "Capture polling interval in ms (default 150)." },
        returnCrop: { type: "boolean", description: "Attach the cropped ROI image of the changed region (default true)." },
      },
    },
  },
  {
    name: "opendive_ground",
    description:
      "Locate a UI element using OpenDive's 3-level cascade: Level 0 zero-LLM AX/DOM match -> Level 1 canvas/ROI crop with 0..1000 coordinate grid overlay -> Level 2 zoomed-in refinement for tiny DOM-opaque targets (e.g. 12px chart legends). Optionally clicks the located target.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Target description, e.g. 'Dataset 1 red legend item'." },
        click: { type: "boolean", description: "Immediately click the located coordinates (after SafetyGate check)." },
        forceVision: { type: "boolean", description: "Skip AX lookup and go directly to grid-overlay visual grounding." },
        useCanvasRegion: { type: "boolean", description: "Focus Level 1 search on the largest visible <canvas> rect if present (default true)." },
        refine: { type: "boolean", description: "Run Level-2 tight zoom refinement for sub-10px accuracy (default true)." },
        confirmed: { type: "boolean", description: "Approve risky click if SafetyGate flags confirmation." },
      },
      required: ["target"],
    },
  },
]

function textBlock(data: unknown): McpContentBlock {
  return { type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }
}

export function createOpenDiveMcpHandler(options: OpenDiveMcpOptions) {
  const {
    backend,
    grounder,
    platform = "linux",
    serverName = "opendive-mcp",
    serverVersion = "0.3.0",
  } = options
  const masks = validateMasks(options.masks)
  const differ = createFrameDiffer({ diff: { mode: "grid" }, masks })
  const gate = createSafetyGate({ platform })

  let lastDomSignature: string | undefined
  let lastScroll: { timeSec: number; dx: number; dy: number } | undefined

  async function runTool(name: string, args: Record<string, unknown> = {}): Promise<McpToolResult> {
    if (name === "opendive_navigate") {
      const url = String(args.url ?? "").trim()
      if (!/^https?:\/\//i.test(url)) {
        return { isError: true, content: [textBlock({ error: "url must start with http:// or https://" })] }
      }
      const res = await backend.navigate(url)
      differ.reset()
      lastDomSignature = undefined
      return { content: [textBlock({ ok: true, ...res })] }
    }

    if (name === "opendive_observe") {
      const instruction = String(args.instruction ?? "")
      const stalled = Boolean(args.stalled)
      const forceVision = Boolean(args.forceVision)
      const withGrid = Boolean(args.withGrid)

      const surface = await backend.surface()
      const domChanged = lastDomSignature === undefined ? true : surface.domSignature !== lastDomSignature
      lastDomSignature = surface.domSignature

      const preDecision = forceVision
        ? { mode: "visual-priority" as const, reason: "forced-by-caller" }
        : decideObservation({
            instruction,
            domCoverage: surface.domCoverage,
            hasCanvas: surface.hasCanvas,
            pixelDiffRatio: 0,
            domChanged,
            stalled,
            allowCrop: true,
          })

      let decision = preDecision
      let pixelDiffRatio = 0
      let attachedRect: Rect | undefined
      const content: McpContentBlock[] = []

      if (preDecision.mode !== "dom-only" || !domChanged) {
        const raw = await backend.captureRgba()
        const masked = copyMasked(raw, masks, true)
        const diff = differ.compute(masked)
        if (diff) {
          pixelDiffRatio = diff.areaRatio
          diff.commitBaseline()
        }
        if (!forceVision) {
          decision = decideObservation({
            instruction,
            domCoverage: surface.domCoverage,
            hasCanvas: surface.hasCanvas,
            pixelDiffRatio,
            domChanged,
            stalled,
            ...(diff ? { changedRect: diff.rect } : {}),
            allowCrop: true,
          })
        }
        if (decision.mode !== "dom-only") {
          let toSend = masked
          if (decision.mode === "dom+crop" && diff && !diff.structural) {
            const cropped = cropPixels(masked, diff.rect, 20)
            toSend = cropped.pixels
            attachedRect = cropped.rect
          }
          if (withGrid) toSend = overlayCoordinateGrid(toSend)
          const enc = await backend.encodeImage(toSend)
          content.push({ type: "image", data: enc.base64, mimeType: enc.mimeType })
        }
      }

      const compactElements = surface.elements.slice(0, 80).map(e => ({
        n: e.n,
        role: e.role,
        ...(e.title ? { title: e.title } : {}),
        ...(e.placeholder ? { placeholder: e.placeholder } : {}),
        ...(e.id ? { id: e.id } : {}),
        x: Math.round(e.x + e.w / 2),
        y: Math.round(e.y + e.h / 2),
      }))

      content.unshift(
        textBlock({
          url: surface.url,
          title: surface.title,
          viewport: { width: surface.width, height: surface.height },
          observation: {
            mode: decision.mode,
            reason: decision.reason,
            imageAttached: content.length > 0,
            ...(attachedRect ? { cropRect: attachedRect } : {}),
            domCoverage: surface.domCoverage,
            hasCanvas: surface.hasCanvas,
            ...(surface.canvasRects?.length ? { canvasRects: surface.canvasRects } : {}),
            pixelDiffRatio: +pixelDiffRatio.toFixed(4),
          },
          elements: compactElements,
        }),
      )
      return { content }
    }

    if (name === "opendive_act") {
      const surface = await backend.surface()
      const confirmed = Boolean(args.confirmed)
      let cmd: ActionCommand | undefined
      let instantMatched = false

      if (typeof args.instruction === "string" && args.instruction.trim()) {
        const inst = matchInstantAction(args.instruction, surface.elements, {
          width: surface.width,
          height: surface.height,
          app: "Chromium",
          platform,
          ...(lastScroll ? { lastScroll } : {}),
        })
        if (inst?.length) {
          cmd = inst[0]
          instantMatched = true
        } else {
          const hit = matchElement(args.instruction, surface.elements, 0.72)
          if (hit) {
            cmd = { kind: "el_press", n: hit.element.n, element: hit.element, raw: `press #${hit.element.n}` }
            instantMatched = true
          } else {
            return {
              isError: true,
              content: [
                textBlock({
                  ok: false,
                  instantMatched: false,
                  error:
                    "Instruction did not match a deterministic 0-LLM action or AX element. Use opendive_observe or opendive_ground.",
                }),
              ],
            }
          }
        }
      } else if (typeof args.elementId === "number") {
        const el = surface.elements.find(e => e.n === args.elementId)
        if (!el) return { isError: true, content: [textBlock({ error: `Element #${args.elementId} not found` })] }
        cmd =
          typeof args.text === "string"
            ? { kind: "el_type", n: el.n, element: el, text: args.text, raw: `type #${el.n} "${args.text}"` }
            : { kind: "el_press", n: el.n, element: el, raw: `press #${el.n}` }
      } else if (typeof args.x === "number" && typeof args.y === "number") {
        const px = args.normalized ? Math.round(args.x * surface.width) : Math.round(args.x)
        const py = args.normalized ? Math.round(args.y * surface.height) : Math.round(args.y)
        cmd = { kind: "click", x: px, y: py, raw: `click ${px} ${py}` }
      } else if (typeof args.text === "string") {
        cmd = { kind: "type", text: args.text, raw: `type "${args.text}"` }
      } else if (Array.isArray(args.keys) && args.keys.length > 0) {
        const keys = args.keys.map(k => String(k))
        cmd = { kind: "press", keys, raw: `press ${keys.join("+")}` }
      } else if (typeof args.scrollDx === "number" || typeof args.scrollDy === "number") {
        const dx = Math.round(Number(args.scrollDx ?? 0))
        const dy = Math.round(Number(args.scrollDy ?? 0))
        cmd = { kind: "scroll", x: Math.round(surface.width / 2), y: Math.round(surface.height / 2), dx, dy, raw: `scroll ${dx} ${dy}` }
      }

      if (!cmd) {
        return { isError: true, content: [textBlock({ error: "Provide instruction, elementId, x/y, text, keys, or scrollDy" })] }
      }

      const verdict = await gate.assess(cmd, surface.elements)
      if (verdict.action === "deny") {
        return {
          isError: true,
          content: [textBlock({ ok: false, blocked: true, safety: verdict, command: cmd.raw })],
        }
      }
      if (verdict.action === "confirm" && !confirmed) {
        return {
          isError: true,
          content: [
            textBlock({
              ok: false,
              needsConfirmation: true,
              safety: verdict,
              command: cmd.raw,
              hint: "Ask the user for explicit approval, then re-call opendive_act with confirmed=true.",
            }),
          ],
        }
      }

      if (cmd.kind === "el_press") {
        await backend.click(Math.round(cmd.element.x + cmd.element.w / 2), Math.round(cmd.element.y + cmd.element.h / 2))
      } else if (cmd.kind === "el_type") {
        await backend.click(Math.round(cmd.element.x + cmd.element.w / 2), Math.round(cmd.element.y + cmd.element.h / 2))
        await backend.type(cmd.text)
      } else if (cmd.kind === "click") {
        await backend.click(cmd.x, cmd.y)
      } else if (cmd.kind === "type") {
        await backend.type(cmd.text)
      } else if (cmd.kind === "press") {
        await backend.press(cmd.keys)
      } else if (cmd.kind === "scroll") {
        await backend.scroll(cmd.dx, cmd.dy)
        lastScroll = { timeSec: Date.now() / 1000, dx: cmd.dx, dy: cmd.dy }
      }

      return {
        content: [
          textBlock({
            ok: true,
            instantMatched,
            command: cmd.raw,
            safety: verdict,
          }),
        ],
      }
    }

    if (name === "opendive_wait_visual") {
      const timeoutMs = Math.max(200, Math.min(30_000, Number(args.timeoutMs ?? 3000)))
      const pollMs = Math.max(50, Math.min(1000, Number(args.pollMs ?? 150)))
      const returnCrop = args.returnCrop !== false

      // Establish baseline if needed
      const baseRaw = await backend.captureRgba()
      const baseMasked = copyMasked(baseRaw, masks, true)
      if (!differ.hasBaseline) {
        const init = differ.compute(baseMasked)
        init?.commitBaseline()
      }

      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, pollMs))
        const raw = await backend.captureRgba()
        const masked = copyMasked(raw, masks, true)
        const diff = differ.compute(masked)
        if (diff && !diff.structural) {
          diff.commitBaseline()
          const content: McpContentBlock[] = [
            textBlock({
              changed: true,
              changedAreaRatio: +diff.areaRatio.toFixed(4),
              changedRect: diff.rect,
            }),
          ]
          if (returnCrop) {
            const cropped = cropPixels(masked, diff.rect, 16)
            const enc = await backend.encodeImage(cropped.pixels)
            content.push({ type: "image", data: enc.base64, mimeType: enc.mimeType })
          }
          return { content }
        }
      }
      return { content: [textBlock({ changed: false, timeoutMs })] }
    }

    if (name === "opendive_ground") {
      const target = String(args.target ?? "").trim()
      if (!target) return { isError: true, content: [textBlock({ error: "target is required" })] }
      const shouldClick = Boolean(args.click)
      const forceVision = Boolean(args.forceVision)
      const useCanvasRegion = args.useCanvasRegion !== false
      const refine = args.refine !== false
      const confirmed = Boolean(args.confirmed)

      const surface = await backend.surface()
      const raw = await backend.captureRgba()
      const masked = copyMasked(raw, masks, true)

      let region: Rect | undefined
      if (useCanvasRegion && surface.canvasRects && surface.canvasRects.length > 0) {
        // Pick the largest visible canvas rect as the focused Level-1 grounding region
        region = [...surface.canvasRects].sort((a, b) => b.width * b.height - a.width * a.height)[0]
      }

      if (!grounder) {
        // Zero-LLM fallback when no vision API key is configured
        const hit = !forceVision ? matchElement(target, surface.elements, 0.72) : undefined
        if (!hit) {
          return {
            isError: true,
            content: [
              textBlock({
                found: false,
                error: "No GEMINI_API_KEY / OPENAI_API_KEY configured for visual grounding, and target was not found in AX tree.",
              }),
            ],
          }
        }
        const point = {
          x: hit.x,
          y: hit.y,
          nx: +(hit.x / masked.width).toFixed(4),
          ny: +(hit.y / masked.height).toFixed(4),
        }
        if (shouldClick) await backend.click(point.x, point.y)
        return { content: [textBlock({ found: true, via: "ax", point, clicked: shouldClick })] }
      }

      const result = await grounder.ground({
        target,
        pixels: masked,
        elements: surface.elements,
        ...(region ? { region } : {}),
        encodeImage: p => backend.encodeImage(p),
        refine,
        forceVision,
      })

      let clicked = false
      let safety
      if (result.found && result.point && shouldClick) {
        const clickCmd: ActionCommand = {
          kind: "click",
          x: result.point.x,
          y: result.point.y,
          raw: `click ${result.point.x} ${result.point.y}`,
        }
        safety = await gate.assess(clickCmd, surface.elements)
        if (safety.action === "deny") {
          return { isError: true, content: [textBlock({ ...result, clicked: false, blocked: true, safety })] }
        }
        if (safety.action === "confirm" && !confirmed) {
          return { isError: true, content: [textBlock({ ...result, clicked: false, needsConfirmation: true, safety })] }
        }
        await backend.click(result.point.x, result.point.y)
        clicked = true
      }

      return {
        content: [textBlock({ ...result, clicked, ...(region ? { region } : {}), ...(safety ? { safety } : {}) })],
      }
    }

    return { isError: true, content: [textBlock({ error: `Unknown tool: ${name}` })] }
  }

  async function handleMessage(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = req.id ?? null

    // Notifications (no id) require no response per JSON-RPC 2.0
    if (req.method === "notifications/initialized" || req.method === "notifications/cancelled") {
      return null
    }

    if (req.method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: serverName, version: serverVersion },
        },
      }
    }

    if (req.method === "ping") {
      return { jsonrpc: "2.0", id, result: {} }
    }

    if (req.method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: OPENDIVE_MCP_TOOLS },
      }
    }

    if (req.method === "tools/call") {
      const params = req.params ?? {}
      const toolName = String(params.name ?? "")
      const toolArgs = (params.arguments && typeof params.arguments === "object"
        ? params.arguments
        : {}) as Record<string, unknown>
      try {
        const result = await runTool(toolName, toolArgs)
        return { jsonrpc: "2.0", id, result }
      } catch (err) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [textBlock({ error: err instanceof Error ? err.message : String(err) })],
          },
        }
      }
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    }
  }

  return { handleMessage, runTool, tools: OPENDIVE_MCP_TOOLS }
}
