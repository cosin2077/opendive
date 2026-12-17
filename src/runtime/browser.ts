import { overlayCoordinateGrid } from "../core/grid-overlay.js"
import type { DiveStream } from "../core/stream.js"
import type { Pixels } from "../core/types.js"
import type { createDive } from "./session.js"

/**
 * Attach one already-authorized video track. The host owns the track and
 * must call stop() on the track itself to release the device or sharing UI.
 */
export async function attachVideo(
  stream: DiveStream,
  track: MediaStreamTrack,
  { maxWidth = 960, sampleFps = 12 }: { maxWidth?: number; sampleFps?: number } = {},
) {
  if (track.kind !== "video" || track.readyState !== "live" || stream.state !== "running") {
    throw new Error("Expected a live video track and running stream")
  }
  if (
    !Number.isSafeInteger(maxWidth) ||
    maxWidth <= 0 ||
    !Number.isFinite(sampleFps) ||
    sampleFps <= 0 ||
    sampleFps > 240
  ) {
    throw new RangeError("Invalid capture settings")
  }
  const video = document.createElement("video")
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context || !video.requestVideoFrameCallback) throw new Error("Video capture unavailable")
  const ctx = context
  video.muted = video.playsInline = true
  video.srcObject = new MediaStream([track])
  let callback = 0
  let lastSample = -Infinity
  let disposed = false
  let resolve!: () => void
  let reject!: (e: unknown) => void
  const done = new Promise<void>((ok, fail) => {
    resolve = ok
    reject = fail
  })

  function stop() {
    if (disposed) return
    disposed = true
    clearInterval(watch)
    video.cancelVideoFrameCallback(callback)
    track.removeEventListener("ended", stop)
    video.removeEventListener("error", failure)
    video.pause()
    video.srcObject = null
    canvas.width = canvas.height = 0
    stream.close()
    resolve()
  }
  function failure() {
    reject(video.error ?? new Error("Video source failed"))
    stop()
  }
  function frame(now: number) {
    if (disposed) return
    if (stream.state === "closed" || track.readyState === "ended") return stop()
    try {
      if (
        stream.state === "running" &&
        track.enabled &&
        !track.muted &&
        video.videoWidth &&
        video.videoHeight &&
        now - lastSample >= 1000 / sampleFps
      ) {
        const w = Math.min(video.videoWidth, maxWidth)
        const h = Math.max(1, Math.round((w * video.videoHeight) / video.videoWidth))
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w
          canvas.height = h
        }
        ctx.drawImage(video, 0, 0, w, h)
        stream.push({ width: w, height: h, rgba: ctx.getImageData(0, 0, w, h).data }, now)
        lastSample = now
      }
      callback = video.requestVideoFrameCallback(frame)
    } catch (error) {
      reject(error)
      stop()
    }
  }
  const watch = setInterval(() => {
    if (track.readyState === "ended" || stream.state === "closed") stop()
  }, 250)
  track.addEventListener("ended", stop)
  try {
    await video.play()
    if (!disposed) {
      video.addEventListener("error", failure)
      callback = video.requestVideoFrameCallback(frame)
    }
  } catch (error) {
    stop()
    await done
    throw error
  }
  return { stop, done }
}

/** Encode only the already masked pixels, for hosts whose model expects JPEG. */
export async function jpeg(frame: Pixels, quality = 0.8): Promise<Blob> {
  const canvas = new OffscreenCanvas(frame.width, frame.height)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D context")
  ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height), 0, 0)
  return canvas.convertToBlob({ type: "image/jpeg", quality })
}

export interface MaskedVideoTrackOptions {
  /** Frame rate passed to `canvas.captureStream(fps)` (default 1 for Live Interactions 1 FPS cap). */
  fps?: number
  /** Overlay a 0..1000 coordinate ruler grid on every masked frame (default false). */
  overlayGrid?: boolean
  /** Initial placeholder canvas width before the first frame arrives (default 640). */
  initialWidth?: number
  /** Initial placeholder canvas height before the first frame arrives (default 360). */
  initialHeight?: number
}

/**
 * Bridge an OpenDive `DiveStream` (privacy-masked, diff-gated) into a live browser
 * `MediaStreamTrack` suitable for `RTCPeerConnection.addTrack()` (e.g. Gemini Live Duplex 1 WebRTC).
 * Secrets inside the stream's `masks` rectangles are physically zeroed before any pixel hits the WebRTC encoder.
 */
export function createMaskedVideoTrack(
  stream: DiveStream,
  options: MaskedVideoTrackOptions = {},
) {
  const { fps = 1, overlayGrid = false, initialWidth = 640, initialHeight = 360 } = options
  if (!Number.isFinite(fps) || fps <= 0 || fps > 60) {
    throw new RangeError("Invalid masked video track fps")
  }
  const canvas = document.createElement("canvas")
  canvas.width = initialWidth
  canvas.height = initialHeight
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D context for masked video track")
  ctx.fillStyle = "#000000"
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const captureStream = canvas.captureStream?.(fps)
  const track = captureStream?.getVideoTracks()[0]
  if (!track) throw new Error("canvas.captureStream is unavailable")

  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    try {
      track.stop()
    } catch {}
    stream.close()
  }

  const done = (async () => {
    try {
      for await (const frame of stream.frames) {
        if (stopped || track.readyState === "ended") break
        const pixels = overlayGrid ? overlayCoordinateGrid(frame) : frame
        if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
          canvas.width = pixels.width
          canvas.height = pixels.height
        }
        ctx.putImageData(
          new ImageData(new Uint8ClampedArray(pixels.rgba), pixels.width, pixels.height),
          0,
          0,
        )
      }
    } finally {
      stop()
    }
  })()

  return { track, canvas, stop, done }
}

/** Call from a user gesture with an authorized audio track and the hosted pcm-worklet.js URL. */
export async function attachAudioTrack(
  dive: ReturnType<typeof createDive>,
  track: MediaStreamTrack,
  workletURL: string | URL,
) {
  if (track.kind !== "audio" || track.readyState !== "live") throw Error("Expected live audio")
  const context = new AudioContext({ sampleRate: 16000 })
  const resume = context.resume()
  let binding: ReturnType<typeof dive.attachAudio> | undefined
  let processor: AudioWorkletNode | undefined
  let watch: ReturnType<typeof setInterval> | undefined
  let stopped = false
  let finish!: (reason: string) => void
  const done = new Promise<string>(resolve => {
    finish = resolve
  })
  function stop(reason = "detached") {
    if (stopped) return
    stopped = true
    clearInterval(watch)
    track.removeEventListener("ended", ended)
    track.removeEventListener("mute", ended)
    processor?.port.close()
    processor?.disconnect()
    void context.close()
    finish(reason)
    binding?.detach()
  }
  function ended() {
    stop("track unavailable")
  }
  try {
    const input = (binding = dive.attachAudio())
    input.signal.addEventListener("abort", () => stop(), { once: true })
    track.addEventListener("ended", ended)
    track.addEventListener("mute", ended)
    watch = setInterval(() => {
      if (track.readyState === "ended" || track.muted || !track.enabled) ended()
    }, 250)
    await Promise.all([resume, context.audioWorklet.addModule(workletURL)])
    input.signal.throwIfAborted()
    const source = context.createMediaStreamSource(new MediaStream([track]))
    const origin = performance.now() - context.currentTime * 1000
    processor = new AudioWorkletNode(context, "opendive-pcm16", {
      channelCount: 1,
      channelCountMode: "explicit",
    })
    processor.onprocessorerror = () => stop("processor error")
    processor.port.onmessage = ({ data }) => {
      if (stopped) return
      if (track.readyState === "ended" || track.muted || !track.enabled) return ended()
      if (data.overrun) return stop("audio overrun")
      try {
        const ok = input.push({
          samples: data.samples,
          sampleRate: context.sampleRate,
          capturedAt: origin + (data.start * 1000) / context.sampleRate,
        })
        if (!ok) return stop("audio rejected")
        processor?.port.postMessage("ack")
      } catch {
        stop("audio send error")
      }
    }
    source.connect(processor).connect(context.destination)
    return { stop: () => stop(), done }
  } catch (error) {
    stop("setup failed")
    await resume.catch(() => {})
    throw error
  }
}
