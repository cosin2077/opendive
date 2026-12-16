import { cropPixels } from "../core/pixels.js"
import type { Frame, Pixels } from "../core/types.js"
import { jpeg } from "../runtime/browser.js"
import type { AudioChunk } from "../runtime/realtime.js"
import type { Provider, ProviderEvent } from "../runtime/session.js"

type Media = { data: string; mimeType: string }
type Input = { video: Media } | { audio: Media } | { audioStreamEnd: true }

/** Structural subset of a connected Google GenAI Live session. */
export interface GeminiWire {
  sendRealtimeInput(input: Input): void
  sendClientContent(input: {
    turns: { role: string; parts: ({ text: string } | { inlineData: Media })[] }[]
    turnComplete: boolean
  }): void
  sendToolResponse(input: {
    functionResponses: { id: string; name: string; response: Record<string, unknown> }[]
  }): void
  close(): void
}

export interface GeminiMessage {
  serverContent?: {
    interrupted?: boolean
    turnComplete?: boolean
    outputTranscription?: { text?: string }
    inputTranscription?: { text?: string }
    modelTurn?: { parts?: { text?: string; thought?: boolean }[] }
  }
  toolCall?: { functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[] }
  toolCallCancellation?: { ids?: string[] }
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean }
}

export interface GeminiCallbacks {
  onmessage(message: GeminiMessage): void
  onerror(error: unknown): void
  onclose(): void
}

export interface GeminiLiveOptions {
  /** Crop changed region when changedAreaRatio is below this threshold (0 = disabled, e.g. 0.3). */
  cropBelowAreaRatio?: number
  /** Padding around changed ROI in pixels when cropping (default 24). */
  cropPadding?: number
  /** Rebase to a full frame after this many consecutive crops (default 3). */
  maxCropsBeforeFull?: number
  /** Minimum interval between video frames in ms (default 1000 for Gemini Live 1 FPS cap). */
  minFrameIntervalMs?: number
}

export interface GeminiSetupOptions {
  mediaResolution?: "MEDIA_RESOLUTION_LOW" | "MEDIA_RESOLUTION_MEDIUM" | "MEDIA_RESOLUTION_HIGH"
  contextCompression?: boolean
  compressionTriggerTokens?: number
  compressionTargetTokens?: number
  sessionResumption?: boolean
  resumptionHandle?: string
}

/**
 * Helper producing long-session stability fields for Google GenAI Live `config`
 * (contextWindowCompression past 2 min + sessionResumption past 10 min socket rotations).
 */
export function buildGeminiLiveConfig(opts: GeminiSetupOptions = {}) {
  const {
    mediaResolution = "MEDIA_RESOLUTION_LOW",
    contextCompression = true,
    compressionTriggerTokens,
    compressionTargetTokens,
    sessionResumption = true,
    resumptionHandle,
  } = opts
  const config: Record<string, unknown> = { mediaResolution }
  if (contextCompression) {
    const slidingWindow: Record<string, unknown> = {}
    if (compressionTargetTokens !== undefined) slidingWindow.targetTokens = String(compressionTargetTokens)
    config.contextWindowCompression = {
      slidingWindow,
      ...(compressionTriggerTokens !== undefined ? { triggerTokens: String(compressionTriggerTokens) } : {}),
    }
  }
  if (sessionResumption) {
    config.sessionResumption = resumptionHandle ? { handle: resumptionHandle } : {}
  }
  return config
}

function base64(bytes: Uint8Array) {
  let text = ""
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(text)
}

export function pcm16(chunk: AudioChunk): Media {
  if (chunk.sampleRate !== 16000) throw Error("Expected 16 kHz PCM")
  const data = new DataView(new ArrayBuffer(chunk.samples.length * 2))
  chunk.samples.forEach((v, i) => data.setInt16(i * 2, v, true))
  return { data: base64(new Uint8Array(data.buffer)), mimeType: "audio/pcm;rate=16000" }
}

export async function videoPacket(frame: Pixels, encode: (frame: Pixels) => Promise<Blob>): Promise<Media> {
  const blob = await encode(frame)
  if (blob.type !== "image/jpeg" || !blob.size) throw Error("Expected JPEG")
  return { data: base64(new Uint8Array(await blob.arrayBuffer())), mimeType: "image/jpeg" }
}

function receive(message: GeminiMessage, emit: (event: ProviderEvent) => void) {
  if (message.sessionResumptionUpdate?.newHandle) {
    emit({
      type: "resumptionUpdate",
      handle: message.sessionResumptionUpdate.newHandle,
      resumable: Boolean(message.sessionResumptionUpdate.resumable),
    })
  }
  const content = message.serverContent
  if (content?.interrupted) emit({ type: "interrupted" })
  const ids = message.toolCallCancellation?.ids
  if (ids?.length) emit({ type: "cancel", ids })
  if (content?.inputTranscription?.text) emit({ type: "transcript", text: content.inputTranscription.text })
  if (content?.outputTranscription?.text) emit({ type: "text", text: content.outputTranscription.text })
  for (const part of content?.modelTurn?.parts ?? []) {
    if (part.text && !part.thought) emit({ type: "text", text: part.text })
  }
  for (const fc of message.toolCall?.functionCalls ?? []) {
    emit({ type: "toolCall", call: { id: fc.id ?? "", name: fc.name ?? "", args: fc.args ?? {} } })
  }
  if (content?.turnComplete) emit({ type: "turnComplete" })
}

/**
 * Open must create a fresh session per invocation. Credentials and model/tool
 * configuration are supplied by the host. Output audio is not played.
 */
export function geminiLive(
  open: (callbacks: GeminiCallbacks, signal: AbortSignal) => Promise<GeminiWire>,
  encode: (frame: Frame) => Promise<Blob> = jpeg,
  options: GeminiLiveOptions = {},
): Provider {
  const cropBelow = options.cropBelowAreaRatio ?? 0
  const cropPadding = options.cropPadding ?? 24
  const maxCrops = options.maxCropsBeforeFull ?? 3
  const minInterval = options.minFrameIntervalMs ?? 1000
  return {
    maxFps: 1000 / Math.max(1, minInterval),
    async connect(emit, signal) {
      const session = await open(
        {
          onmessage: message => receive(message, emit),
          onerror: () => emit({ type: "error", error: Error("Gemini Live connection error") }),
          onclose: () => emit({ type: "error", error: Error("Gemini Live disconnected") }),
        },
        signal,
      )
      let lastSent = -Infinity
      let hasFullFrame = false
      let cropsSinceFull = 0
      return {
        text(text) {
          session.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true })
        },
        pairedInput: true,
        async video(frame, instruction) {
          const shouldCrop =
            !instruction &&
            cropBelow > 0 &&
            hasFullFrame &&
            cropsSinceFull < maxCrops &&
            frame.changedAreaRatio > 0 &&
            frame.changedAreaRatio < cropBelow &&
            !frame.salient

          let payloadPixels: Frame = frame
          let cropNote: string | undefined
          if (shouldCrop) {
            const cropped = cropPixels(frame, frame.changed, cropPadding)
            payloadPixels = { ...frame, ...cropped.pixels }
            cropNote = `Screen update: region x=${cropped.rect.x} y=${cropped.rect.y} w=${cropped.rect.width} h=${cropped.rect.height} of ${frame.width}x${frame.height}`
          }

          const video = await videoPacket(payloadPixels, f => encode(f as Frame))
          const delay = minInterval - (performance.now() - lastSent)
          if (delay > 0) await new Promise(resolve => setTimeout(resolve, Math.ceil(delay)))
          if (signal.aborted || frame.signal.aborted) return
          if (instruction) {
            session.sendClientContent({
              turns: [{ role: "user", parts: [{ inlineData: video }, { text: instruction }] }],
              turnComplete: true,
            })
            hasFullFrame = true
            cropsSinceFull = 0
          } else if (cropNote) {
            session.sendClientContent({
              turns: [{ role: "user", parts: [{ text: cropNote }, { inlineData: video }] }],
              turnComplete: false,
            })
            cropsSinceFull++
          } else {
            session.sendRealtimeInput({ video })
            hasFullFrame = true
            cropsSinceFull = 0
          }
          lastSent = performance.now()
        },
        audio(chunk) {
          session.sendRealtimeInput({ audio: pcm16(chunk) })
          return true
        },
        endAudio() {
          session.sendRealtimeInput({ audioStreamEnd: true })
        },
        respond(call, response) {
          const result = { id: call.id, name: call.name, response, scheduling: "SILENT" }
          session.sendToolResponse({ functionResponses: [result] })
        },
        close() {
          session.close()
        },
      }
    },
  }
}
