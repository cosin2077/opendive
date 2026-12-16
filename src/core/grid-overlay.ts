/**
 * Zero-dependency RGBA coordinate grid & ruler overlay (`0..1000` normalized grid)
 * plus ROI-to-viewport coordinate mapping.
 *
 * Works identically in Node.js, Chrome MV3 extensions, OffscreenCanvas, and Edge runtimes.
 * Dramatically improves VLM coordinate precision on small DOM-opaque targets
 * (e.g., 12px `<canvas>` chart legends, icons, and map markers).
 */
import type { Pixels, Rect } from "./types.js"

export interface GridOverlayOptions {
  /** Number of vertical grid divisions (default 10 => labels 100..900). */
  cols?: number
  /** Number of horizontal grid divisions (default 10 => labels 100..900). */
  rows?: number
  /** Line opacity 0..1 (default 0.35). */
  lineAlpha?: number
  /** Draw high-contrast `0..1000` numeric labels along top & left edges (default true). */
  labels?: boolean
}

export interface ViewportPoint {
  /** Viewport pixel X (integer). */
  x: number
  /** Viewport pixel Y (integer). */
  y: number
  /** Normalized viewport X in [0, 1]. */
  nx: number
  /** Normalized viewport Y in [0, 1]. */
  ny: number
}

// Compact 3x5 bitmap font for digits 0-9 (each row is 3 bits MSB..LSB)
const DIGITS_3X5: Record<string, readonly number[]> = {
  "0": [0b111, 0b101, 0b101, 0b101, 0b111],
  "1": [0b010, 0b110, 0b010, 0b010, 0b111],
  "2": [0b111, 0b001, 0b111, 0b100, 0b111],
  "3": [0b111, 0b001, 0b111, 0b001, 0b111],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
  "5": [0b111, 0b100, 0b111, 0b001, 0b111],
  "6": [0b111, 0b100, 0b111, 0b101, 0b111],
  "7": [0b111, 0b001, 0b001, 0b010, 0b010],
  "8": [0b111, 0b101, 0b111, 0b101, 0b111],
  "9": [0b111, 0b101, 0b111, 0b001, 0b111],
}

function blendPixel(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return
  const i = (y * width + x) * 4
  const inv = 1 - alpha
  rgba[i] = Math.round(rgba[i]! * inv + r * alpha)
  rgba[i + 1] = Math.round(rgba[i + 1]! * inv + g * alpha)
  rgba[i + 2] = Math.round(rgba[i + 2]! * inv + b * alpha)
  rgba[i + 3] = 255
}

function drawLabelPill(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  text: string,
  scale = 2,
): void {
  const charW = 3 * scale
  const charH = 5 * scale
  const gap = scale
  const padX = 2 * scale
  const padY = scale
  const pillW = text.length * charW + Math.max(0, text.length - 1) * gap + padX * 2
  const pillH = charH + padY * 2
  const px0 = Math.max(0, Math.min(width - pillW, Math.round(x0)))
  const py0 = Math.max(0, Math.min(height - pillH, Math.round(y0)))

  for (let dy = 0; dy < pillH; dy++) {
    for (let dx = 0; dx < pillW; dx++) {
      blendPixel(rgba, width, height, px0 + dx, py0 + dy, 12, 18, 28, 0.82)
    }
  }

  let cx = px0 + padX
  const cy = py0 + padY
  for (const ch of text) {
    const glyph = DIGITS_3X5[ch]
    if (glyph) {
      for (let row = 0; row < 5; row++) {
        const bits = glyph[row]!
        for (let col = 0; col < 3; col++) {
          if ((bits >> (2 - col)) & 1) {
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                blendPixel(rgba, width, height, cx + col * scale + sx, cy + row * scale + sy, 250, 235, 65, 1)
              }
            }
          }
        }
      }
    }
    cx += charW + gap
  }
}

/**
 * Render a subtle, high-contrast `0..1000` coordinate grid and edge tick labels onto
 * a copy of `input` RGBA pixels (never mutates the input buffer).
 */
export function overlayCoordinateGrid(input: Pixels, options: GridOverlayOptions = {}): Pixels {
  const cols = Math.max(2, Math.min(20, Math.round(options.cols ?? 10)))
  const rows = Math.max(2, Math.min(20, Math.round(options.rows ?? 10)))
  const lineAlpha = Math.max(0.05, Math.min(1, options.lineAlpha ?? 0.35))
  const labels = options.labels ?? true

  const { width, height } = input
  const rgba = input.rgba.slice()
  const scale = width >= 500 && height >= 280 ? 2 : 1

  // Vertical grid lines (cyan-blue, readable on both light and dark UIs)
  for (let c = 1; c < cols; c++) {
    const x = Math.round((c * width) / cols)
    const isMajor = c % 2 === 0
    const alpha = isMajor ? Math.min(1, lineAlpha + 0.12) : lineAlpha
    for (let y = 0; y < height; y++) {
      // Alternate dark & bright pixels along dashed minor lines for contrast on any background
      if (!isMajor && (y & 3) >= 2) continue
      blendPixel(rgba, width, height, x, y, 220, 38, 127, alpha)
    }
    if (labels) {
      const val = String(Math.round((c * 1000) / cols))
      drawLabelPill(rgba, width, height, x - 12 * scale, 2, val, scale)
    }
  }

  // Horizontal grid lines
  for (let r = 1; r < rows; r++) {
    const y = Math.round((r * height) / rows)
    const isMajor = r % 2 === 0
    const alpha = isMajor ? Math.min(1, lineAlpha + 0.12) : lineAlpha
    for (let x = 0; x < width; x++) {
      if (!isMajor && (x & 3) >= 2) continue
      blendPixel(rgba, width, height, x, y, 220, 38, 127, alpha)
    }
    if (labels) {
      const val = String(Math.round((r * 1000) / rows))
      drawLabelPill(rgba, width, height, 2, y - 4 * scale, val, scale)
    }
  }

  return { width, height, rgba }
}

/**
 * Map a point in `0..1000` grid coordinates (either full viewport or inside a cropped ROI)
 * back to exact viewport pixel & normalized coordinates.
 */
export function mapGridPointToViewport(
  gx: number,
  gy: number,
  viewportWidth: number,
  viewportHeight: number,
  cropRect?: Rect,
): ViewportPoint {
  const cx = Math.max(0, Math.min(1000, gx)) / 1000
  const cy = Math.max(0, Math.min(1000, gy)) / 1000
  const originX = cropRect ? cropRect.x : 0
  const originY = cropRect ? cropRect.y : 0
  const spanW = cropRect ? cropRect.width : viewportWidth
  const spanH = cropRect ? cropRect.height : viewportHeight
  const x = Math.max(0, Math.min(viewportWidth - 1, Math.round(originX + cx * spanW)))
  const y = Math.max(0, Math.min(viewportHeight - 1, Math.round(originY + cy * spanH)))
  return {
    x,
    y,
    nx: +(x / viewportWidth).toFixed(4),
    ny: +(y / viewportHeight).toFixed(4),
  }
}
