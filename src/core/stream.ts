import { createFrameDiffer } from "./diff.js"
import { copyMasked, validateMasks, validatePixels } from "./pixels.js"
import {
  STREAM_DEFAULTS,
  type DiffResult,
  type Frame,
  type Pixels,
  type Rect,
  type SettleOptions,
  type StreamOptions,
} from "./types.js"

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
  const masks = validateMasks(options.masks)
  const differ = createFrameDiffer({ ...(options.diff ? { diff: options.diff } : {}), masks })

  let state: "running" | "paused" | "closed" = "running"
  let epoch = 0
  let controller = new AbortController()
  let pending: (Pixels & { id: number; capturedAt: number; structural?: boolean; diff?: DiffResult }) | undefined
  let waiter: ((item: IteratorResult<Frame>) => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastDeliveredAt = -Infinity
  let activeUntil = -Infinity
  let lastCapture = -Infinity
  let lastDeliveredFrame: Frame | undefined
  const settleWaiters = new Set<SettleWaiter>()
  const stats = { accepted: 0, replaced: 0, unchanged: 0, delivered: 0, discarded: 0, salient: 0 }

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
    const diff = image.diff ?? differ.compute(image)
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
    pending = undefined
    differ.reset()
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
    [Symbol.asyncIterator]() {
      return this
    },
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
    get state() {
      return state
    },
    get epoch() {
      return epoch
    },
    get signal() {
      return controller.signal
    },
    get stats() {
      return { ...stats, pending: Number(!!pending) }
    },
    get lastFrame() {
      return lastDeliveredFrame
    },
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
      if (state === "closed" || state !== "running") return false
      if (pending) stats.discarded++
      pending = undefined
      differ.reset()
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
      if (!meta?.structural && !pending && differ.hasBaseline && differ.usesGrid(input.width, input.height)) {
        const now = performance.now()
        const heartbeatDue = heartbeatMs > 0 && lastDeliveredAt > -Infinity && now - lastDeliveredAt >= heartbeatMs
        precomputedDiff = differ.compute(input)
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
    interrupt() {
      stop("paused")
    },
    resume() {
      if (state !== "paused") return
      epoch++
      controller = new AbortController()
      state = "running"
    },
    close() {
      stop("closed")
    },
  }
}

export type DiveStream = ReturnType<typeof createStream>
