import type { CropResult, Pixels, Rect } from "./types.js"

/** Validate positive dimensions and exact RGBA8 buffer length. */
export function validatePixels(input: Pixels): void {
  const { width, height, rgba } = input
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !(rgba instanceof Uint8ClampedArray) ||
    rgba.length !== width * height * 4
  ) {
    throw new RangeError("Expected positive dimensions and exactly four RGBA bytes per pixel")
  }
}

/** Validate normalized privacy masks (all coordinates in [0, 1]). */
export function validateMasks(masks: readonly Rect[] | undefined): Rect[] {
  return (masks ?? []).map(({ x, y, width, height }) => {
    if (
      ![x, y, width, height].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      width <= 0 ||
      height <= 0 ||
      x + width > 1 ||
      y + height > 1
    ) {
      throw new RangeError("Mask must fit within normalized image bounds")
    }
    return { x, y, width, height }
  })
}

/** Physically black out normalized privacy rectangles (rounded conservatively outward). */
export function applyMasks(bytes: Uint8ClampedArray, width: number, height: number, masks: readonly Rect[]): void {
  for (const mask of masks) {
    const right = Math.ceil((mask.x + mask.width) * width)
    const bottom = Math.ceil((mask.y + mask.height) * height)
    const left = Math.floor(mask.x * width)
    for (let y = Math.floor(mask.y * height); y < bottom; y++) {
      let pos = (y * width + left) * 4
      for (let x = left; x < right; x++) {
        bytes[pos] = 0
        bytes[pos + 1] = 0
        bytes[pos + 2] = 0
        bytes[pos + 3] = 255
        pos += 4
      }
    }
  }
}

/** Validate, optionally copy, and apply privacy masks to RGBA pixels. */
export function copyMasked(input: Pixels, masks: readonly Rect[], copyOnPush: boolean): Pixels {
  validatePixels(input)
  const { width, height, rgba } = input
  const bytes = copyOnPush || masks.length > 0 ? rgba.slice() : rgba
  if (masks.length > 0) applyMasks(bytes, width, height, masks)
  return { width, height, rgba: bytes }
}

/** Extract a padded ROI crop from RGBA pixels without external dependencies. */
export function cropPixels(input: Pixels, rect: Rect, padding = 24): CropResult {
  const x0 = Math.max(0, Math.floor(rect.x - padding))
  const y0 = Math.max(0, Math.floor(rect.y - padding))
  const x1 = Math.min(input.width, Math.ceil(rect.x + rect.width + padding))
  const y1 = Math.min(input.height, Math.ceil(rect.y + rect.height + padding))
  const w = Math.max(1, x1 - x0)
  const h = Math.max(1, y1 - y0)
  const out = new Uint8ClampedArray(w * h * 4)
  const srcStride = input.width * 4
  const dstStride = w * 4
  for (let row = 0; row < h; row++) {
    const srcOff = (y0 + row) * srcStride + x0 * 4
    out.set(input.rgba.subarray(srcOff, srcOff + dstStride), row * dstStride)
  }
  return {
    pixels: { width: w, height: h, rgba: out },
    rect: { x: x0, y: y0, width: w, height: h },
    sourceWidth: input.width,
    sourceHeight: input.height,
  }
}
