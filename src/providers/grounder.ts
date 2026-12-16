/**
 * Cascade Visual Grounder (AX -> Region/ROI Grid Overlay -> Fine Zoom Refinement).
 *
 * Solves DOM-opaque tiny visual targets (e.g., 12px `<canvas>` chart legends, icons,
 * map markers) by combining zero-LLM AX lookup, high-contrast `0..1000` ruler overlays,
 * and an automatic 2nd-pass zoom crop around the coarse estimate.
 */
import { mapGridPointToViewport, overlayCoordinateGrid, type ViewportPoint } from "../core/grid-overlay.js"
import { cropPixels } from "../core/pixels.js"
import type { Pixels, Rect } from "../core/types.js"
import { matchElement } from "../perception/grounding.js"
import type { UIElement } from "../perception/types.js"
import type { VisionClient } from "./types.js"

export interface GroundRequest {
  /** Natural-language target description, e.g. 'the red "Dataset 1" legend item at the top of the bar chart'. */
  target: string
  /** Full viewport RGBA pixels. */
  pixels: Pixels
  /** Optional AX/DOM element list for Level-0 zero-LLM grounding. */
  elements?: readonly UIElement[]
  /** Optional region of interest in viewport pixels (e.g., a `<canvas>` bounding box or changed ROI). */
  region?: Rect
  /** Caller-provided RGBA -> base64 image encoder (works in Node via PNG/JPEG or Browser via OffscreenCanvas). */
  encodeImage: (pixels: Pixels) => Promise<{ base64: string; mimeType: string }>
  /** Enable Level-2 zoom-in refinement around the Level-1 estimate (default true). */
  refine?: boolean
  /** Width of the Level-2 zoom window in viewport pixels (default 340). */
  zoomWidth?: number
  /** Height of the Level-2 zoom window in viewport pixels (default 180). */
  zoomHeight?: number
  /** Skip Level-0 AX matching (useful when targeting canvas-painted elements explicitly). */
  forceVision?: boolean
  signal?: AbortSignal
}

export interface GroundResult {
  found: boolean
  point?: ViewportPoint
  via: "ax" | "vision-grid" | "vision-zoom"
  confidence: number
  reason?: string
  latencyMs: number
  tokens: number
  passes: number
  /** Coarse pass point (for diagnostics when Level-2 refinement ran). */
  coarsePoint?: ViewportPoint
}

function parseGridJson(raw: string): { found: boolean; x?: number; y?: number; confidence?: number; reason?: string } {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start < 0 || end <= start) return { found: false, reason: "non-json response" }
  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
    const found = obj.found !== false
    const x = typeof obj.x === "number" ? obj.x : Number(obj.x)
    const y = typeof obj.y === "number" ? obj.y : Number(obj.y)
    if (!found || !Number.isFinite(x) || !Number.isFinite(y)) {
      return { found: false, reason: typeof obj.reason === "string" ? obj.reason : "target not found" }
    }
    // Auto-handle accidental 0..1 normalized output from models
    const gx = x > 0 && x <= 1 && y > 0 && y <= 1 ? x * 1000 : x
    const gy = x > 0 && x <= 1 && y > 0 && y <= 1 ? y * 1000 : y
    const confidence = typeof obj.confidence === "number" ? Math.max(0, Math.min(1, obj.confidence)) : 0.85
    return {
      found: true,
      x: Math.max(0, Math.min(1000, gx)),
      y: Math.max(0, Math.min(1000, gy)),
      confidence,
      ...(typeof obj.reason === "string" ? { reason: obj.reason } : {}),
    }
  } catch {
    return { found: false, reason: "invalid json" }
  }
}

export function createVisualGrounder(client: VisionClient | undefined) {
  async function askGridPass(
    target: string,
    pixels: Pixels,
    cropRect: Rect | undefined,
    viewportW: number,
    viewportH: number,
    encodeImage: GroundRequest["encodeImage"],
    isZoomPass: boolean,
    signal?: AbortSignal,
  ): Promise<{ parsed: ReturnType<typeof parseGridJson>; point?: ViewportPoint; tokens: number }> {
    if (!client) throw new Error("VisionClient is required for visual grounding")
    const gridded = overlayCoordinateGrid(pixels, { cols: 10, rows: 10, lineAlpha: 0.36, labels: true })
    const encoded = await encodeImage(gridded)
    const prompt = [
      `Locate the EXACT center of this UI target: "${target}".`,
      `The image has a magenta coordinate grid overlaid from 0 to 1000 on BOTH axes:`,
      `- X runs left (0) to right (1000), labeled along the TOP edge (100, 200, ..., 900).`,
      `- Y runs top (0) to bottom (1000), labeled along the LEFT edge (100, 200, ..., 900).`,
      isZoomPass
        ? `This is a ZOOMED-IN close-up around the target. Read the yellow ruler labels carefully to pinpoint the exact center.`
        : `Read the yellow ruler labels carefully before choosing x and y.`,
      `Reply ONLY with compact JSON: {"found": true, "x": <0..1000 integer>, "y": <0..1000 integer>, "confidence": <0..1>, "reason": "<short note>"}`,
      `If the target is not visible, reply {"found": false, "reason": "..."}.`,
    ].join("\n")

    const res = await client.ask({
      systemPrompt: "You are a high-precision UI coordinate grounder. Output ONLY valid JSON with exact 0..1000 grid coordinates.",
      prompt,
      imageBase64: encoded.base64,
      mimeType: encoded.mimeType,
      temperature: 0,
      maxOutputTokens: 160,
      ...(signal ? { signal } : {}),
    })
    const parsed = parseGridJson(res.text)
    const tokens = res.usage?.totalTokens ?? 0
    if (!parsed.found || parsed.x === undefined || parsed.y === undefined) {
      return { parsed, tokens }
    }
    const point = mapGridPointToViewport(parsed.x, parsed.y, viewportW, viewportH, cropRect)
    return { parsed, point, tokens }
  }

  async function ground(req: GroundRequest): Promise<GroundResult> {
    const startedAt = performance.now()
    const { target, pixels, elements, region, encodeImage, refine = true, forceVision = false, signal } = req

    // Level 0: Zero-LLM AX/DOM element grounding
    if (!forceVision && elements && elements.length > 0) {
      const hit = matchElement(target, elements, 0.72)
      if (hit) {
        return {
          found: true,
          point: {
            x: hit.x,
            y: hit.y,
            nx: +(hit.x / pixels.width).toFixed(4),
            ny: +(hit.y / pixels.height).toFixed(4),
          },
          via: "ax",
          confidence: hit.score,
          reason: `matched AX #${hit.element.n} (${hit.element.title || hit.element.id || hit.element.role})`,
          latencyMs: Math.round(performance.now() - startedAt),
          tokens: 0,
          passes: 0,
        }
      }
    }

    if (!client) {
      return {
        found: false,
        via: "vision-grid",
        confidence: 0,
        reason: "no vision LLM configured",
        latencyMs: Math.round(performance.now() - startedAt),
        tokens: 0,
        passes: 0,
      }
    }

    // Level 1: Full-frame or region crop with 0..1000 coordinate grid overlay
    let pass1Pixels = pixels
    let pass1Rect: Rect | undefined
    if (region && region.width > 16 && region.height > 16) {
      const cropped = cropPixels(pixels, region, 12)
      pass1Pixels = cropped.pixels
      pass1Rect = cropped.rect
    }

    const p1 = await askGridPass(target, pass1Pixels, pass1Rect, pixels.width, pixels.height, encodeImage, false, signal)
    let totalTokens = p1.tokens
    if (!p1.point) {
      return {
        found: false,
        via: "vision-grid",
        confidence: 0,
        ...(p1.parsed.reason ? { reason: p1.parsed.reason } : {}),
        latencyMs: Math.round(performance.now() - startedAt),
        tokens: totalTokens,
        passes: 1,
      }
    }

    // Level 2: Tight zoom-in refinement around Level-1 point for sub-10px accuracy on tiny targets
    const shouldZoom = refine && pass1Pixels.width > (req.zoomWidth ?? 340) * 1.15
    if (!shouldZoom) {
      return {
        found: true,
        point: p1.point,
        via: "vision-grid",
        confidence: p1.parsed.confidence ?? 0.85,
        ...(p1.parsed.reason ? { reason: p1.parsed.reason } : {}),
        latencyMs: Math.round(performance.now() - startedAt),
        tokens: totalTokens,
        passes: 1,
      }
    }

    const zw = Math.min(pixels.width, Math.max(120, req.zoomWidth ?? 340))
    const zh = Math.min(pixels.height, Math.max(90, req.zoomHeight ?? 180))
    const zx = Math.max(0, Math.min(pixels.width - zw, Math.round(p1.point.x - zw / 2)))
    const zy = Math.max(0, Math.min(pixels.height - zh, Math.round(p1.point.y - zh / 2)))
    const zoomCrop = cropPixels(pixels, { x: zx, y: zy, width: zw, height: zh }, 0)

    const p2 = await askGridPass(
      target,
      zoomCrop.pixels,
      zoomCrop.rect,
      pixels.width,
      pixels.height,
      encodeImage,
      true,
      signal,
    )
    totalTokens += p2.tokens
    if (p2.point) {
      return {
        found: true,
        point: p2.point,
        coarsePoint: p1.point,
        via: "vision-zoom",
        confidence: p2.parsed.confidence ?? 0.92,
        ...(p2.parsed.reason ? { reason: p2.parsed.reason } : {}),
        latencyMs: Math.round(performance.now() - startedAt),
        tokens: totalTokens,
        passes: 2,
      }
    }

    return {
      found: true,
      point: p1.point,
      via: "vision-grid",
      confidence: p1.parsed.confidence ?? 0.8,
      reason: "zoom pass fell back to coarse grid point",
      latencyMs: Math.round(performance.now() - startedAt),
      tokens: totalTokens,
      passes: 2,
    }
  }

  return { ground }
}
