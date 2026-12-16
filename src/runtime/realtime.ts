import type { DiveStream } from "../core/stream.js"
import type { Frame } from "../core/types.js"

/**
 * Host owns the model. At most one request is running, even if a provider
 * ignores cancellation. A rejection outside cancellation terminates the loop.
 */
export async function observe<T>(
  stream: DiveStream,
  infer: (frame: Frame) => Promise<T>,
  publish: (result: T, frame: Frame) => void | Promise<void>,
): Promise<void> {
  for await (const frame of stream.frames) {
    if (frame.signal.aborted) continue
    let result: T
    try {
      result = await infer(frame)
    } catch (error) {
      if (frame.signal.aborted) continue
      throw error
    }
    if (!frame.signal.aborted) await publish(result, frame)
  }
}

export interface AudioChunk {
  /** Mono PCM16. Time of the first sample, in the same clock as video. */
  samples: Int16Array
  sampleRate: number
  capturedAt: number
}

/**
 * Bind once per epoch. Audio is ordered, never conflated like video.
 * The synchronous sink must accept immediately or return false (backpressure).
 * No implicit microphone access, buffering or resampling.
 */
export function bindAudio(
  stream: DiveStream,
  send: (chunk: AudioChunk, signal: AbortSignal) => boolean,
): (chunk: AudioChunk) => boolean {
  const signal = stream.signal
  let last = -Infinity
  return chunk => {
    if (signal.aborted) return false
    const { samples, sampleRate, capturedAt } = chunk
    if (
      !(samples instanceof Int16Array) ||
      samples.length === 0 ||
      !Number.isSafeInteger(sampleRate) ||
      sampleRate < 1 ||
      !Number.isFinite(capturedAt)
    ) {
      throw new RangeError("Invalid PCM chunk")
    }
    if (capturedAt <= last) return false
    if (!send({ samples: samples.slice(), sampleRate, capturedAt }, signal)) return false
    last = capturedAt
    return true
  }
}
