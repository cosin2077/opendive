import {
  STREAM_DEFAULTS,
  type DiffOptions,
  type DiffResult,
  type FrameDiffer,
  type Pixels,
  type Rect,
} from "./types.js"

interface GridCache {
  width: number
  height: number
  cols: number
  rows: number
  xs: Int32Array
  ys: Int32Array
  masked: Uint8Array | null
  scratch: Uint8Array
}

interface GridBaseline {
  kind: "grid"
  width: number
  height: number
  cols: number
  rows: number
  rgb: Uint8Array
}

interface ExactBaseline {
  kind: "exact"
  width: number
  height: number
  rgba: Uint8ClampedArray
}

type Baseline = GridBaseline | ExactBaseline

function getGridCache(
  cache: GridCache | undefined,
  width: number,
  height: number,
  cols: number,
  rows: number,
  masks: readonly Rect[],
): GridCache {
  const c = Math.min(cols, width)
  const r = Math.min(rows, height)
  if (cache && cache.width === width && cache.height === height && cache.cols === c && cache.rows === r) {
    return cache
  }
  const xs = new Int32Array(c)
  const ys = new Int32Array(r)
  const xPx = new Int32Array(c)
  const yPx = new Int32Array(r)
  for (let i = 0; i < c; i++) {
    const px = Math.min(width - 1, Math.floor((i * width + Math.floor(width / 2)) / c))
    xPx[i] = px
    xs[i] = px * 4
  }
  for (let j = 0; j < r; j++) {
    const py = Math.min(height - 1, Math.floor((j * height + Math.floor(height / 2)) / r))
    yPx[j] = py
    ys[j] = py * width * 4
  }
  let masked: Uint8Array | null = null
  if (masks.length > 0) {
    masked = new Uint8Array(c * r)
    for (const m of masks) {
      const x0 = Math.floor(m.x * width)
      const x1 = Math.ceil((m.x + m.width) * width)
      const y0 = Math.floor(m.y * height)
      const y1 = Math.ceil((m.y + m.height) * height)
      for (let j = 0; j < r; j++) {
        const py = yPx[j]!
        if (py < y0 || py >= y1) continue
        const rowBase = j * c
        for (let i = 0; i < c; i++) {
          const px = xPx[i]!
          if (px >= x0 && px < x1) masked[rowBase + i] = 1
        }
      }
    }
  }
  return { width, height, cols: c, rows: r, xs, ys, masked, scratch: new Uint8Array(c * r * 3) }
}

/** Single-pass zero-allocation strided chromatic grid sampler & differ. */
function diffGridSinglePass(
  prev: Baseline | undefined,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  grid: GridCache,
  channelThreshold: number,
  minChangedCells: number,
  rejectCaret: boolean,
  setPrev: (b: Baseline) => void,
): DiffResult | undefined {
  const { cols, rows, xs, ys, masked, scratch } = grid
  const total = cols * rows
  const sameShape =
    prev !== undefined &&
    prev.kind === "grid" &&
    prev.width === width &&
    prev.height === height &&
    prev.cols === cols &&
    prev.rows === rows

  if (!sameShape) {
    const rgb = new Uint8Array(total * 3)
    let k = 0
    if (masked) {
      let cell = 0
      for (let r = 0; r < rows; r++) {
        const rowOff = ys[r]!
        for (let c = 0; c < cols; c++, cell++) {
          if (masked[cell]) {
            rgb[k] = 0
            rgb[k + 1] = 0
            rgb[k + 2] = 0
          } else {
            const o = rowOff + xs[c]!
            rgb[k] = rgba[o]!
            rgb[k + 1] = rgba[o + 1]!
            rgb[k + 2] = rgba[o + 2]!
          }
          k += 3
        }
      }
    } else {
      for (let r = 0; r < rows; r++) {
        const rowOff = ys[r]!
        for (let c = 0; c < cols; c++) {
          const o = rowOff + xs[c]!
          rgb[k] = rgba[o]!
          rgb[k + 1] = rgba[o + 1]!
          rgb[k + 2] = rgba[o + 2]!
          k += 3
        }
      }
    }
    return {
      rect: { x: 0, y: 0, width, height },
      areaRatio: 1,
      structural: true,
      commitBaseline: () => setPrev({ kind: "grid", width, height, cols, rows, rgb }),
    }
  }

  const p = prev.rgb
  let minC = cols
  let minR = rows
  let maxC = -1
  let maxR = -1
  let changedCells = 0
  let k = 0
  if (masked) {
    let cell = 0
    for (let r = 0; r < rows; r++) {
      const rowOff = ys[r]!
      for (let c = 0; c < cols; c++, cell++) {
        let cr = 0
        let cg = 0
        let cb = 0
        if (!masked[cell]) {
          const o = rowOff + xs[c]!
          cr = rgba[o]!
          cg = rgba[o + 1]!
          cb = rgba[o + 2]!
        }
        scratch[k] = cr
        scratch[k + 1] = cg
        scratch[k + 2] = cb
        let dr = cr - p[k]!
        if (dr < 0) dr = -dr
        let dg = cg - p[k + 1]!
        if (dg < 0) dg = -dg
        let db = cb - p[k + 2]!
        if (db < 0) db = -db
        if (dr > channelThreshold || dg > channelThreshold || db > channelThreshold) {
          changedCells++
          if (c < minC) minC = c
          if (c > maxC) maxC = c
          if (r < minR) minR = r
          if (r > maxR) maxR = r
        }
        k += 3
      }
    }
  } else {
    for (let r = 0; r < rows; r++) {
      const rowOff = ys[r]!
      for (let c = 0; c < cols; c++) {
        const o = rowOff + xs[c]!
        const cr = rgba[o]!
        const cg = rgba[o + 1]!
        const cb = rgba[o + 2]!
        scratch[k] = cr
        scratch[k + 1] = cg
        scratch[k + 2] = cb
        let dr = cr - p[k]!
        if (dr < 0) dr = -dr
        let dg = cg - p[k + 1]!
        if (dg < 0) dg = -dg
        let db = cb - p[k + 2]!
        if (db < 0) db = -db
        if (dr > channelThreshold || dg > channelThreshold || db > channelThreshold) {
          changedCells++
          if (c < minC) minC = c
          if (c > maxC) maxC = c
          if (r < minR) minR = r
          if (r > maxR) maxR = r
        }
        k += 3
      }
    }
  }

  if (changedCells < minChangedCells) return undefined
  const spanC = maxC - minC + 1
  const spanR = maxR - minR + 1
  if (rejectCaret && spanC <= 1 && spanR <= 6) return undefined

  const cw = width / cols
  const rh = height / rows
  const x = Math.floor(minC * cw)
  const y = Math.floor(minR * rh)
  const w = Math.min(width - x, Math.max(1, Math.ceil((maxC + 1) * cw) - x))
  const h = Math.min(height - y, Math.max(1, Math.ceil((maxR + 1) * rh) - y))
  return {
    rect: { x, y, width: w, height: h },
    areaRatio: changedCells / total,
    structural: false,
    commitBaseline: () => {
      // Zero-allocation double-buffer swap between prev.rgb and grid.scratch
      const nextRgb = grid.scratch
      grid.scratch = prev.rgb
      prev.rgb = nextRgb
    },
  }
}

function diffExact(prev: Baseline | undefined, current: Pixels, setPrev: (b: Baseline) => void): DiffResult | undefined {
  const { width, height } = current
  if (!prev || prev.kind !== "exact" || prev.width !== width || prev.height !== height) {
    return {
      rect: { x: 0, y: 0, width, height },
      areaRatio: 1,
      structural: true,
      commitBaseline: () => setPrev({ kind: "exact", width, height, rgba: current.rgba.slice() }),
    }
  }
  const a = new Uint32Array(prev.rgba.buffer, prev.rgba.byteOffset, width * height)
  const b = new Uint32Array(current.rgba.buffer, current.rgba.byteOffset, width * height)
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  let changedPx = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue
    changedPx++
    const x = i % width
    const y = (i / width) | 0
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    bottom = y
  }
  if (right < 0) return undefined
  return {
    rect: { x: left, y: top, width: right - left + 1, height: bottom - top + 1 },
    areaRatio: changedPx / (width * height),
    structural: false,
    commitBaseline: () => setPrev({ kind: "exact", width, height, rgba: current.rgba.slice() }),
  }
}

/**
 * Create a stateful frame differ supporting both 256×144 3-channel RGB chromatic
 * grid diffing (with blinking-caret rejection & privacy-mask awareness) and exact pixel diffing.
 */
export function createFrameDiffer(options: { diff?: DiffOptions; masks?: readonly Rect[] } = {}): FrameDiffer {
  const diffMode = options.diff?.mode ?? "auto"
  const gridCols = options.diff?.gridCols ?? STREAM_DEFAULTS.gridCols
  const gridRows = options.diff?.gridRows ?? STREAM_DEFAULTS.gridRows
  const channelThreshold = options.diff?.channelThreshold ?? STREAM_DEFAULTS.channelThreshold
  const minChangedCells = options.diff?.minChangedCells ?? STREAM_DEFAULTS.minChangedCells
  const rejectCaret = options.diff?.rejectCaret ?? true
  const masks = options.masks ?? []

  let previous: Baseline | undefined
  let gridCache: GridCache | undefined
  const setPrev = (b: Baseline) => {
    previous = b
  }

  function usesGrid(width: number, height: number): boolean {
    return diffMode === "grid" || (diffMode === "auto" && width * height >= 4096)
  }

  return {
    get hasBaseline() {
      return previous !== undefined
    },
    usesGrid,
    compute(image: Pixels): DiffResult | undefined {
      if (!usesGrid(image.width, image.height)) return diffExact(previous, image, setPrev)
      gridCache = getGridCache(gridCache, image.width, image.height, gridCols, gridRows, masks)
      return diffGridSinglePass(
        previous,
        image.rgba,
        image.width,
        image.height,
        gridCache,
        channelThreshold,
        minChangedCells,
        rejectCaret,
        setPrev,
      )
    },
    reset() {
      previous = undefined
    },
  }
}
