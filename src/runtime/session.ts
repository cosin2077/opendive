import { createStream } from "../core/stream.js"
import type { Frame, SettleOptions, StreamOptions } from "../core/types.js"
import { bindAudio, type AudioChunk } from "./realtime.js"

export interface Proposal {
  id: string
  name: string
  args: Record<string, unknown>
}

export type ProviderEvent =
  | { type: "toolCall"; call: Proposal }
  | { type: "cancel"; ids: string[] }
  | { type: "text" | "transcript"; text: string }
  | { type: "interrupted" | "turnComplete" }
  | { type: "resumptionUpdate"; handle: string; resumable: boolean }
  | { type: "error"; error: unknown }

export interface Connection {
  text(message: string): void
  /** Check frame.signal after any asynchronous encoding, before sending. */
  video(frame: Frame, instruction?: string): Promise<void>
  pairedInput?: boolean
  respond(call: Proposal, result: Record<string, unknown>): void
  audio?(chunk: AudioChunk): boolean
  endAudio?(): void
  close(): void
}

export interface Provider {
  maxFps?: number
  connect(emit: (event: ProviderEvent) => void, signal: AbortSignal): Promise<Connection>
}

export interface ToolCall extends Proposal {
  /** Latest frame sent locally. Not proof that the model saw this frame. */
  readonly frameId: number | undefined
  readonly signal: AbortSignal
  respond(result: Record<string, unknown>): boolean
}

export type DiveEvent =
  | Exclude<ProviderEvent, { type: "toolCall" }>
  | { type: "toolCall"; call: ToolCall }
  | { type: "frameSent"; id: number; capturedAt: number; changedAreaRatio: number; salient: boolean }
  | { type: "skipped"; id: string; reason: "duplicate" | "unknown" | "limit" | "waiting-for-frame" | "waiting-for-instruction" }

export interface DiveOptions extends StreamOptions {
  provider: Provider
  allowedTools?: readonly string[]
  /** Keep duplicate protection across frames until another user instruction arrives. */
  toolScope?: "frame" | "instruction"
  onEvent: (event: DiveEvent) => void
}

function signature(call: Proposal) {
  return JSON.stringify([call.name, call.args], (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value,
  )
}

function isVoiced(samples: Int16Array, threshold = 0.01): boolean {
  const n = Math.min(samples.length, 1600)
  if (n === 0) return false
  let sumSq = 0
  let count = 0
  for (let i = 0; i < n; i += 4) {
    const v = samples[i]! / 32768
    sumSq += v * v
    count++
  }
  return count > 0 && Math.sqrt(sumSq / count) > threshold
}

type Phase = "idle" | "connecting" | "running" | "paused" | "closed"

async function deliver(wire: Connection, frame: Frame, text?: string) {
  let release!: () => void
  const cancelled = new Promise<void>(resolve => {
    release = resolve
  })
  frame.signal.addEventListener("abort", release, { once: true })
  try {
    await Promise.race([wire.video(frame, text), cancelled])
  } finally {
    frame.signal.removeEventListener("abort", release)
  }
}

export function createDive(options: DiveOptions) {
  const { provider, onEvent } = options
  const allowed = new Set(options.allowedTools)
  const stream = createStream({
    ...options,
    maxFps: Math.min(options.maxFps ?? 5, provider.maxFps ?? 1000),
  })
  stream.interrupt()
  let state: Phase = "idle"
  let connection: Connection | undefined
  let lifetime: AbortController | undefined
  let generation = 0
  let instructed = false
  let frameId: number | undefined
  let paired: { text: string; after: number } | undefined
  let detach: (() => void) | undefined
  const pending = new Map<string, AbortController>()
  const seen = new Set<string>()
  const signatures = new Set<string>()

  function cancel(ids: string[]) {
    for (const id of ids) {
      const current = pending.get(id)
      pending.delete(id)
      current?.abort()
    }
  }

  function stop(next: "paused" | "closed") {
    if (state === "closed" || state === next) return
    const old = connection
    const controller = lifetime
    lifetime = undefined
    state = next
    generation++
    connection = undefined
    detach = undefined
    frameId = undefined
    instructed = false
    paired = undefined
    seen.clear()
    signatures.clear()
    cancel([...pending.keys()])
    if (next === "closed") stream.close()
    else stream.interrupt()
    controller?.abort()
    old?.close()
  }

  function fail(error: unknown) {
    if (state === "closed") return
    stop("closed")
    onEvent({ type: "error", error })
  }

  function accept(event: ProviderEvent) {
    if (event.type === "error") return fail(event.error)
    const wire = connection
    if (!wire || state !== "running") return
    if (event.type === "cancel") cancel(event.ids)
    if (event.type === "interrupted") {
      cancel([...pending.keys()])
      instructed = false
    }
    if (options.toolScope === "instruction" && event.type === "transcript" && detach && event.text.trim()) {
      signatures.clear()
      instructed = true
    }
    if (event.type !== "toolCall") return onEvent(event)

    stream.markActive()
    const request = event.call
    const { id, name } = request
    if (!id || !name) return fail(new Error("Tool call missing id or name"))
    if (seen.has(id)) return
    if (seen.size >= 4096) return fail(new Error("Tool call budget exhausted"))
    seen.add(id)
    const key = signature(request)
    const reason = !allowed.has(name)
      ? "unknown"
      : paired
        ? "waiting-for-frame"
        : options.toolScope === "instruction" && !instructed
          ? "waiting-for-instruction"
          : signatures.has(key)
            ? "duplicate"
            : pending.size >= 16
              ? "limit"
              : undefined
    if (reason) {
      wire.respond(request, { skipped: reason })
      return onEvent({ type: "skipped", id, reason })
    }
    signatures.add(key)
    const controller = new AbortController()
    pending.set(id, controller)
    const call: ToolCall = {
      ...request,
      frameId,
      signal: controller.signal,
      respond(result) {
        if (connection !== wire || pending.get(id) !== controller) return false
        pending.delete(id)
        stream.markActive()
        wire.respond(request, result)
        return true
      },
    }
    onEvent({ type: "toolCall", call })
  }

  async function pump() {
    try {
      for await (const frame of stream.frames) {
        const wire = connection
        if (!wire || frame.signal.aborted) continue
        try {
          const prompt = paired && frame.id > paired.after ? paired : undefined
          await deliver(wire, frame, prompt?.text)
          if (frame.signal.aborted || wire !== connection) continue
          if (prompt) {
            paired = undefined
            instructed = true
          }
          frameId = frame.id
          if (prompt || options.toolScope !== "instruction") signatures.clear()
          onEvent({
            type: "frameSent",
            id: frame.id,
            capturedAt: frame.capturedAt,
            changedAreaRatio: frame.changedAreaRatio,
            salient: frame.salient,
          })
        } catch (error) {
          if (!frame.signal.aborted) fail(error)
        }
      }
    } finally {
      stop("closed")
    }
  }

  const done = pump()
  async function start() {
    if (state !== "idle" && state !== "paused") throw Error("Session cannot start")
    state = "connecting"
    const token = ++generation
    lifetime = new AbortController()
    const signal = lifetime.signal
    try {
      const wire = await provider.connect(event => {
        if (token !== generation || signal.aborted) return
        try {
          accept(event)
        } catch (error) {
          fail(error)
        }
      }, signal)
      if (token !== generation || signal.aborted) {
        wire.close()
        throw Error("Connection superseded")
      }
      connection = wire
      state = "running"
      stream.resume()
      stream.signal.addEventListener(
        "abort",
        () => {
          if (token === generation) stop(stream.state === "closed" ? "closed" : "paused")
        },
        { once: true },
      )
    } catch (error) {
      if (token === generation) stop("paused")
      throw error
    }
  }

  function requireConnection() {
    if (state !== "running" || !connection) throw Error("Session is not running")
    return connection
  }

  function send(text: string, options?: { withNextFrame?: boolean }) {
    const wire = requireConnection()
    if (!text.trim()) throw Error("Empty instruction")
    if (pending.size) throw Error("Respond to pending calls or replace the instruction")
    if (paired) throw Error("An instruction is waiting for its frame")
    stream.markActive()
    if (options?.withNextFrame) {
      if (!wire.pairedInput) throw Error("Provider does not support paired input")
      if (!stream.requestKeyframe()) throw Error("Stream is not running")
      paired = { text, after: stream.stats.accepted }
      return
    }
    wire.text(text)
    signatures.clear()
    instructed = true
  }

  function attachAudio() {
    const wire = requireConnection()
    if (!wire.audio) throw Error("Provider does not accept audio")
    if (detach) throw Error("Audio is already attached")
    const audioLifetime = new AbortController()
    const epoch = stream.signal
    const push = bindAudio(stream, chunk => {
      if (audioLifetime.signal.aborted) return false
      if (isVoiced(chunk.samples)) stream.markActive()
      return wire.audio!(chunk)
    })
    const abort = () => audioLifetime.abort()
    epoch.addEventListener("abort", abort, { once: true })
    function disconnect() {
      if (detach !== disconnect) return
      detach = undefined
      epoch.removeEventListener("abort", abort)
      abort()
      wire.endAudio?.()
    }
    detach = disconnect
    return { push, detach: disconnect, signal: audioLifetime.signal }
  }

  return {
    stream,
    done,
    start,
    send,
    attachAudio,
    get state() {
      return state
    },
    markActive(holdMs?: number) {
      stream.markActive(holdMs)
    },
    waitForSettle(opts: SettleOptions) {
      return stream.waitForSettle(opts)
    },
    detachAudio() {
      detach?.()
    },
    interrupt() {
      stop("paused")
    },
    async replace(text: string, options?: { withNextFrame?: boolean }) {
      if (!text.trim()) throw Error("Empty instruction")
      if (state === "closed") throw Error("Session is closed")
      stop("paused")
      const expected = generation + 1
      await start()
      if (generation !== expected) throw Error("Instruction superseded")
      send(text, options)
    },
    close() {
      stop("closed")
    },
  }
}
