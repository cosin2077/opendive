/** Frames use top-left origin, row-major RGBA8 and the host's monotonic clock. */
export interface Pixels {
  width: number
  height: number
  rgba: Uint8ClampedArray
}
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface DiffOptions {
  /** 'auto' uses strided chromatic grid for >= 4096 px frames and exact scan for tiny frames. */
  mode?: "auto" | "grid" | "exact"
  /** Sample grid columns for grid mode (default 256). */
  gridCols?: number
  /** Sample grid rows for grid mode (default 144). */
  gridRows?: number
  /** Per-channel max(|dR|,|dG|,|dB|) threshold to ignore subpixel/compression jitter (default 12). */
  channelThreshold?: number
  /** Minimum changed grid cells required to emit a frame (default 6). */
  minChangedCells?: number
  /** Reject thin blinking-caret spikes (1 cell wide, <= 6 cells tall) (default true). */
  rejectCaret?: boolean
}
export interface Frame extends Pixels {
  readonly id: number
  readonly sourceId: string
  readonly capturedAt: number
  readonly epoch: number
  readonly signal: AbortSignal
  /** Bounding box of all changed pixels since the last delivery. */
  readonly changed: Rect
  /** Fraction of the frame area that changed (0..1). */
  readonly changedAreaRatio: number
  /** Whether the frame had a structural/salient change (e.g., keyframe, resize, or large area). */
  readonly salient: boolean
}
export interface StreamOptions {
  sourceId: string
  /** Hard output cap while active. The latest pending image is delivered on the trailing edge. */
  maxFps?: number
  /** Optional reduced cadence while idle; wakes immediately on markActive() or salient changes. */
  idleFps?: number
  /** How long markActive() keeps active cadence before relaxing to idleFps (ms, default 2000). */
  activeHoldMs?: number
  /** Changed-area ratio that bypasses idle throttling immediately (default 0.05). */
  salienceAreaRatio?: number
  /** Optional heartbeat interval while running to keep remote sessions alive (ms, default 0 = off). */
  heartbeatMs?: number
  /** Rectangles in normalized coordinates, conservatively rounded outwards. */
  masks?: readonly Rect[]
  /** Change-detection tuning. */
  diff?: DiffOptions
  /** Copy RGBA buffer on push (default true for mutation safety). Set false for zero-copy transfer when caller hands over a fresh buffer. */
  copyOnPush?: boolean
}

export const STREAM_DEFAULTS = {
  maxFps: 5,
  activeHoldMs: 2000,
  salienceAreaRatio: 0.05,
  gridCols: 256,
  gridRows: 144,
  channelThreshold: 12,
  minChangedCells: 6,
} as const

export interface CropResult {
  pixels: Pixels
  rect: Rect
  sourceWidth: number
  sourceHeight: number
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

function validatePixels(input: Pixels): void {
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

function applyMasks(bytes: Uint8ClampedArray, width: number, height: number, masks: readonly Rect[]): void {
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

function copyMasked(input: Pixels, masks: readonly Rect[], copyOnPush: boolean): Pixels {
  validatePixels(input)
  const { width, height, rgba } = input
  const bytes = copyOnPush || masks.length > 0 ? rgba.slice() : rgba
  if (masks.length > 0) applyMasks(bytes, width, height, masks)
  return { width, height, rgba: bytes }
}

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

interface DiffResult {
  rect: Rect
  areaRatio: number
  structural: boolean
  commitBaseline: () => void
}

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
            rgb[k] = 0; rgb[k + 1] = 0; rgb[k + 2] = 0
          } else {
            const o = rowOff + xs[c]!
            rgb[k] = rgba[o]!; rgb[k + 1] = rgba[o + 1]!; rgb[k + 2] = rgba[o + 2]!
          }
          k += 3
        }
      }
    } else {
      for (let r = 0; r < rows; r++) {
        const rowOff = ys[r]!
        for (let c = 0; c < cols; c++) {
          const o = rowOff + xs[c]!
          rgb[k] = rgba[o]!; rgb[k + 1] = rgba[o + 1]!; rgb[k + 2] = rgba[o + 2]!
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
  let minC = cols, minR = rows, maxC = -1, maxR = -1
  let changedCells = 0
  let k = 0
  if (masked) {
    let cell = 0
    for (let r = 0; r < rows; r++) {
      const rowOff = ys[r]!
      for (let c = 0; c < cols; c++, cell++) {
        let cr = 0, cg = 0, cb = 0
        if (!masked[cell]) {
          const o = rowOff + xs[c]!
          cr = rgba[o]!; cg = rgba[o + 1]!; cb = rgba[o + 2]!
        }
        scratch[k] = cr; scratch[k + 1] = cg; scratch[k + 2] = cb
        let dr = cr - p[k]!; if (dr < 0) dr = -dr
        let dg = cg - p[k + 1]!; if (dg < 0) dg = -dg
        let db = cb - p[k + 2]!; if (db < 0) db = -db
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
        const cr = rgba[o]!, cg = rgba[o + 1]!, cb = rgba[o + 2]!
        scratch[k] = cr; scratch[k + 1] = cg; scratch[k + 2] = cb
        let dr = cr - p[k]!; if (dr < 0) dr = -dr
        let dg = cg - p[k + 1]!; if (dg < 0) dg = -dg
        let db = cb - p[k + 2]!; if (db < 0) db = -db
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
  let left = width, top = height, right = -1, bottom = -1
  let changedPx = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue
    changedPx++
    const x = i % width, y = (i / width) | 0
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

export interface SettleOptions {
  /** Only accept a changed frame captured strictly after this timestamp (same clock as push). */
  afterCapturedAt: number
  /** Maximum time to wait before returning undefined (ms, default 1500). */
  timeoutMs?: number
}

interface SettleWaiter {
  afterCapturedAt: number
  resolve: (frame: Frame | undefined) => void
  timer: ReturnType<typeof setTimeout>
}

export function createStream(options: StreamOptions) {
  const {
    sourceId,
    maxFps = STREAM_DEFAULTS.maxFps,
    idleFps,
    activeHoldMs = STREAM_DEFAULTS.activeHoldMs,
    salienceAreaRatio = STREAM_DEFAULTS.salienceAreaRatio,
    heartbeatMs = 0,
    copyOnPush = true,
  } = options
  if (!sourceId.trim()) throw new TypeError("sourceId is required")
  if (!Number.isFinite(maxFps) || maxFps < 0.01 || maxFps > 1000) {
    throw new RangeError("maxFps must be between 0.01 and 1000")
  }
  if (idleFps !== undefined && (!Number.isFinite(idleFps) || idleFps < 0.01 || idleFps > maxFps)) {
    throw new RangeError("idleFps must be between 0.01 and maxFps")
  }
  const masks = (options.masks ?? []).map(({ x, y, width, height }) => {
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

  const diffMode = options.diff?.mode ?? "auto"
  const gridCols = options.diff?.gridCols ?? STREAM_DEFAULTS.gridCols
  const gridRows = options.diff?.gridRows ?? STREAM_DEFAULTS.gridRows
  const channelThreshold = options.diff?.channelThreshold ?? STREAM_DEFAULTS.channelThreshold
  const minChangedCells = options.diff?.minChangedCells ?? STREAM_DEFAULTS.minChangedCells
  const rejectCaret = options.diff?.rejectCaret ?? true

  let state: "running" | "paused" | "closed" = "running"
  let epoch = 0
  let controller = new AbortController()
  let previous: Baseline | undefined
  let gridCache: GridCache | undefined
  let pending: (Pixels & { id: number; capturedAt: number; structural?: boolean; diff?: DiffResult }) | undefined
  let waiter: ((item: IteratorResult<Frame>) => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastDeliveredAt = -Infinity
  let activeUntil = -Infinity
  let lastCapture = -Infinity
  let lastDeliveredFrame: Frame | undefined
  const settleWaiters = new Set<SettleWaiter>()
  const stats = { accepted: 0, replaced: 0, unchanged: 0, delivered: 0, discarded: 0, salient: 0 }

  const setPrev = (b: Baseline) => { previous = b }

  function shouldUseGrid(width: number, height: number): boolean {
    return diffMode === "grid" || (diffMode === "auto" && width * height >= 4096)
  }

  function computeDiff(image: Pixels): DiffResult | undefined {
    if (!shouldUseGrid(image.width, image.height)) return diffExact(previous, image, setPrev)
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
  }

  function currentIntervalMs(now: number, salient: boolean): number {
    if (salient) return 1000 / maxFps
    if (idleFps === undefined || now <= activeUntil) return 1000 / maxFps
    return 1000 / idleFps
  }

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  function notifySettleWaiters(frame: Frame) {
    for (const w of settleWaiters) {
      if (frame.capturedAt > w.afterCapturedAt) {
        clearTimeout(w.timer)
        settleWaiters.delete(w)
        w.resolve(frame)
      }
    }
  }

  function cancelSettleWaiters() {
    for (const w of settleWaiters) {
      clearTimeout(w.timer)
      w.resolve(undefined)
    }
    settleWaiters.clear()
  }

  function pump() {
    if (!waiter || !pending || state !== "running") return
    const now = performance.now()
    const image = pending
    const diff = image.diff ?? computeDiff(image)
    const heartbeatDue = heartbeatMs > 0 && lastDeliveredAt > -Infinity && now - lastDeliveredAt >= heartbeatMs

    if (!diff && !heartbeatDue) {
      pending = undefined
      stats.unchanged++
      clearTimer()
      return
    }

    const areaRatio = diff ? diff.areaRatio : 0
    const boxRatio = diff ? (diff.rect.width * diff.rect.height) / (image.width * image.height) : 0
    // Salient if dense pixel change >= salienceAreaRatio OR a large UI surface (e.g., white-on-white modal)
    // spans >= 8% of the screen with at least 1.5% changed cells.
    const salient = Boolean(
      image.structural ||
        (diff &&
          (diff.structural ||
            areaRatio >= salienceAreaRatio ||
            (boxRatio >= Math.max(0.08, salienceAreaRatio) && areaRatio >= Math.min(0.015, salienceAreaRatio)))),
    )
    const interval = currentIntervalMs(now, salient)
    const delayMs = lastDeliveredAt > -Infinity ? lastDeliveredAt + interval - now : 0

    if (delayMs > 0) {
      if (diff) image.diff = diff
      clearTimer()
      timer = setTimeout(() => {
        timer = undefined
        pump()
      }, Math.ceil(delayMs))
      return
    }

    clearTimer()
    pending = undefined
    if (diff) diff.commitBaseline()
    lastDeliveredAt = now
    const send = waiter
    waiter = undefined
    stats.delivered++
    if (salient) stats.salient++
    const rect: Rect = diff ? diff.rect : { x: 0, y: 0, width: image.width, height: image.height }
    const frame: Frame = {
      width: image.width,
      height: image.height,
      rgba: image.rgba,
      id: image.id,
      capturedAt: image.capturedAt,
      sourceId,
      epoch,
      signal: controller.signal,
      changed: rect,
      changedAreaRatio: areaRatio,
      salient,
    }
    lastDeliveredFrame = frame
    if (diff) notifySettleWaiters(frame)
    send({ done: false, value: frame })
  }

  function stop(next: "paused" | "closed") {
    if (state === "closed" || state === next) return
    state = next
    clearTimer()
    if (pending) stats.discarded++
    pending = previous = undefined
    lastDeliveredAt = -Infinity
    if (next === "closed") {
      cancelSettleWaiters()
      waiter?.({ done: true, value: undefined })
      waiter = undefined
    }
    controller.abort()
  }

  // A single consumer keeps backpressure explicit. Breaking the loop closes the stream.
  const frames: AsyncIterableIterator<Frame> = {
    [Symbol.asyncIterator]() { return this },
    next() {
      if (state === "closed") return Promise.resolve({ done: true, value: undefined })
      if (waiter) return Promise.reject(new Error("Only one outstanding read is allowed"))
      return new Promise<IteratorResult<Frame>>(resolve => {
        waiter = resolve
        pump()
      })
    },
    async return() {
      stop("closed")
      return { done: true, value: undefined }
    },
  }

  return {
    sourceId,
    frames,
    get state() { return state },
    get epoch() { return epoch },
    get signal() { return controller.signal },
    get stats() { return { ...stats, pending: Number(!!pending) } },
    get lastFrame() { return lastDeliveredFrame },
    /** Wake immediately into active cadence (0ms polling delay). */
    markActive(holdMs = activeHoldMs) {
      activeUntil = Math.max(activeUntil, performance.now() + holdMs)
      if (state === "running" && pending) {
        clearTimer()
        pump()
      }
    },
    /** Wait causally for a changed frame captured strictly after an action's client timestamp. */
    waitForSettle(opts: SettleOptions): Promise<Frame | undefined> {
      const { afterCapturedAt, timeoutMs = 1500 } = opts
      if (state === "closed") return Promise.resolve(undefined)
      if (lastDeliveredFrame && lastDeliveredFrame.capturedAt > afterCapturedAt) {
        return Promise.resolve(lastDeliveredFrame)
      }
      return new Promise<Frame | undefined>(resolve => {
        const entry: SettleWaiter = {
          afterCapturedAt,
          resolve,
          timer: setTimeout(() => {
            settleWaiters.delete(entry)
            resolve(undefined)
          }, timeoutMs),
        }
        settleWaiters.add(entry)
      })
    },
    /** Drop a buffered observation and deliver the next capture even if unchanged. */
    requestKeyframe() {
      if (state === "closed") return false
      if (state !== "running") return false
      if (pending) stats.discarded++
      previous = pending = undefined
      clearTimer()
      return true
    },
    /** Pass the signal captured before any asynchronous conversion. */
    push(input: Pixels, capturedAt = performance.now(), signal = controller.signal, meta?: { structural?: boolean }) {
      if (state !== "running" || signal !== controller.signal || signal.aborted) return false
      if (!Number.isFinite(capturedAt)) throw new RangeError("Invalid timestamp")
      if (capturedAt < lastCapture) return false
      validatePixels(input)

      // Zero-allocation fast reject for unchanged large frames when no pending frame is queued
      let precomputedDiff: DiffResult | undefined
      if (!meta?.structural && !pending && previous && shouldUseGrid(input.width, input.height)) {
        const now = performance.now()
        const heartbeatDue = heartbeatMs > 0 && lastDeliveredAt > -Infinity && now - lastDeliveredAt >= heartbeatMs
        gridCache = getGridCache(gridCache, input.width, input.height, gridCols, gridRows, masks)
        precomputedDiff = diffGridSinglePass(
          previous,
          input.rgba,
          input.width,
          input.height,
          gridCache,
          channelThreshold,
          minChangedCells,
          rejectCaret,
          setPrev,
        )
        if (!precomputedDiff && !heartbeatDue) {
          lastCapture = capturedAt
          stats.accepted++
          stats.unchanged++
          return true
        }
      }

      const pixels = copyMasked(input, masks, copyOnPush)
      lastCapture = capturedAt
      if (pending) stats.replaced++
      pending = {
        ...pixels,
        id: ++stats.accepted,
        capturedAt,
        ...(meta?.structural ? { structural: true } : {}),
        ...(precomputedDiff ? { diff: precomputedDiff } : {}),
      }
      pump()
      return true
    },
    interrupt() { stop("paused") },
    resume() {
      if (state !== "paused") return
      epoch++
      controller = new AbortController()
      state = "running"
    },
    close() { stop("closed") },
  }
}

export type DiveStream = ReturnType<typeof createStream>
