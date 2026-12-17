import type { Pixels } from "../core/types.js"

/** Decode a host-provided recording locally. No microphone, audio upload, or screen capture. */
export async function* sampleRecording(blob: Blob, signal: AbortSignal): AsyncGenerator<Pixels> {
  signal.throwIfAborted()
  const video = document.createElement("video")
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context || !video.requestVideoFrameCallback) throw new Error("Recording decoding unavailable")
  const ctx = context
  const url = URL.createObjectURL(blob)
  video.muted = video.playsInline = true
  let callback = 0
  let wake: (() => void) | undefined
  let sample: Pixels | undefined
  let lastTime = -Infinity
  let ended = false
  let failure: unknown

  function capture() {
    const width = Math.min(1280, video.videoWidth)
    const height = Math.round(video.videoHeight * width / video.videoWidth)
    canvas.width = width
    canvas.height = height
    ctx.drawImage(video, 0, 0, width, height)
    sample = { width, height, rgba: ctx.getImageData(0, 0, width, height).data }
    wake?.()
  }
  function finish() {
    if (ended) return
    ended = true
    if (!signal.aborted && !failure && video.videoWidth && video.currentTime > lastTime) {
      try { capture() } catch (error) { failure = error }
    }
    wake?.()
  }
  function advance(_: number, { mediaTime }: VideoFrameCallbackMetadata) {
    if (ended) return
    try {
      if (mediaTime - lastTime >= 1) {
        capture()
        lastTime = mediaTime
      }
      callback = video.requestVideoFrameCallback(advance)
    } catch (error) {
      failure = error
      finish()
    }
  }
  const abort = () => {
    video.pause()
    finish()
  }
  signal.addEventListener("abort", abort, { once: true })
  try {
    video.onended = finish
    video.onerror = () => {
      failure = new Error("Could not decode recording")
      finish()
    }
    video.src = url
    callback = video.requestVideoFrameCallback(advance)
    await video.play()
    while (!ended || sample) {
      signal.throwIfAborted()
      if (sample) {
        const current = sample
        sample = undefined
        yield current
      } else {
        await new Promise<void>(resolve => { wake = resolve })
      }
    }
    signal.throwIfAborted()
    if (failure) throw failure
  } finally {
    signal.removeEventListener("abort", abort)
    video.cancelVideoFrameCallback(callback)
    video.onended = video.onerror = null
    video.pause()
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(url)
  }
}
