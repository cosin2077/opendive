/**
 * Google Gemini Live Interactions API adapter (`v1beta`):
 * Supports BOTH `gemini-live-1` (GA, turn-based, 70+ languages, text+audio+video)
 * and `gemini-live-duplex-1` (full-duplex audio-visual peer, 1 FPS continuous screen co-working).
 *
 * Zero external dependencies — works over standard `fetch`, `WebSocket`, and browser WebRTC.
 */
import { overlayCoordinateGrid } from "../core/grid-overlay.js"
import { cropPixels } from "../core/pixels.js"
import type { Frame } from "../core/types.js"
import { jpeg } from "../runtime/browser.js"
import type { AudioChunk } from "../runtime/realtime.js"
import type { Provider, ProviderEvent } from "../runtime/session.js"
import { cleanBaseUrl, redactSecret } from "./config.js"
import { pcm16, videoPacket } from "./gemini-live.js"
import { DEFAULT_GEMINI_BASE_URL } from "./types.js"

export const GEMINI_LIVE_1_MODEL = "gemini-live-1"
export const GEMINI_LIVE_DUPLEX_1_MODEL = "gemini-live-duplex-1"
export const DEFAULT_LIVE_INTERACTIONS_WS_URL = "wss://generativelanguage.googleapis.com/v1beta/interactions/live"

/**
 * Resolve HTTP REST and WebSocket endpoints for Google's Live Interactions API
 * from an optional custom base URL (handles `https://`, `http://`, `wss://`, and `/v1beta` suffixes).
 */
export function resolveLiveInteractionsUrls(baseUrl?: string): { baseUrl: string; wsUrl: string } {
  const raw = baseUrl?.trim()
  if (!raw) {
    return { baseUrl: DEFAULT_GEMINI_BASE_URL, wsUrl: DEFAULT_LIVE_INTERACTIONS_WS_URL }
  }
  if (raw.startsWith("wss://") || raw.startsWith("ws://")) {
    return { baseUrl: DEFAULT_GEMINI_BASE_URL, wsUrl: raw }
  }
  try {
    const parsed = new URL(cleanBaseUrl(raw))
    const trimmedPath = parsed.pathname.replace(/\/+$/u, "")
    const versionedPath = /\/v1(?:beta|alpha)?$/iu.test(trimmedPath) ? trimmedPath : `${trimmedPath}/v1beta`
    const httpBase = `${parsed.origin}${versionedPath}`
    const wsScheme = parsed.protocol === "http:" ? "ws:" : "wss:"
    return {
      baseUrl: httpBase,
      wsUrl: `${wsScheme}//${parsed.host}${versionedPath}/interactions/live`,
    }
  } catch {
    return { baseUrl: DEFAULT_GEMINI_BASE_URL, wsUrl: DEFAULT_LIVE_INTERACTIONS_WS_URL }
  }
}

export type GeminiLiveInteractionsModel =
  | typeof GEMINI_LIVE_1_MODEL
  | typeof GEMINI_LIVE_DUPLEX_1_MODEL
  | (string & {})

export type ThinkingLevel = "minimal" | "low" | "medium" | "high"

export interface LiveInteractionSpeechConfig {
  voice?: string
  language?: string
}

export interface LiveInteractionAudioConfig {
  input_stream?: string
  vad_mode?: "auto" | "manual"
  start_of_speech_sensitivity?: "low" | "high"
  end_of_speech_sensitivity?: "low" | "high"
  prefix_padding_ms?: number
  silence_duration_ms?: number
  activity_handling?: "start_of_activity_interrupts" | "no_interruption"
}

export interface LiveInteractionTool {
  type: "function" | "google_search"
  name?: string
  description?: string
  parameters?: Record<string, unknown>
}

export interface CreateLiveInteractionOptions {
  apiKey: string
  model?: GeminiLiveInteractionsModel
  systemInstruction?: string
  tools?: readonly LiveInteractionTool[]
  thinkingLevel?: ThinkingLevel
  speechConfig?: readonly LiveInteractionSpeechConfig[]
  audioConfig?: LiveInteractionAudioConfig
  /** Optional silent context history seeded at session creation time. */
  seedInput?: unknown
  /** Mint an interaction-scoped ephemeral auth_token for browser/client connections (default true). */
  mintAuthToken?: boolean
  baseUrl?: string
  fetch?: typeof fetch
  signal?: AbortSignal
}

export interface CreatedLiveInteraction {
  interactionId: string
  model: string
  status: string
  authToken?: string
}

export interface WebRtcOfferExchangeOptions {
  interactionId: string
  authToken: string
  offerSdp: string
  baseUrl?: string
  fetch?: typeof fetch
  signal?: AbortSignal
}

export interface LiveInteractionEvent {
  event_type: string
  interaction_id?: string
  status?: string
  transcript_id?: string
  stream_id?: string
  source?: "user" | "model" | string
  transcription_type?: "interim" | "final" | string
  text?: string
  data?: string
  mime_type?: string
  call_id?: string
  name?: string
  arguments?: Record<string, unknown>
  usage?: Record<string, unknown>
  error?: { code?: string; message?: string }
  [key: string]: unknown
}

/** Structural subset of a WebSocket or WebRTC DataChannel transport. */
export interface LiveInteractionSocket {
  send(data: string): void
  close(code?: number, reason?: string): void
  addEventListener(type: "open" | "message" | "error" | "close", listener: (ev: unknown) => void): void
  readyState?: number
}

export interface GeminiLiveInteractionsOptions {
  /** Pre-created interaction ID from `createLiveInteraction()`. */
  interactionId: string
  /** Target model (used to enable Duplex 1 silence keepalive & text-turn guard). */
  model?: GeminiLiveInteractionsModel
  /** Ephemeral `auth_tokens/...` minted by your backend (preferred for browsers). */
  authToken?: string
  /** Direct API key for server-to-server WebSocket sessions (never use in browsers). */
  apiKey?: string
  /** WebSocket endpoint (default `wss://generativelanguage.googleapis.com/v1beta/interactions/live`). */
  wsUrl?: string
  /** Optional custom socket factory (useful for WebRTC DataChannel wrappers or unit tests). */
  openSocket?: (url: string, signal: AbortSignal) => Promise<LiveInteractionSocket> | LiveInteractionSocket
  /** Frame-to-JPEG encoder (default browser OffscreenCanvas `jpeg`). */
  encode?: (frame: Frame) => Promise<Blob>
  /** Crop changed ROI when `changedAreaRatio < cropBelowAreaRatio` (0 = disabled, default 0). */
  cropBelowAreaRatio?: number
  /** Padding around ROI crop in pixels (default 24). */
  cropPadding?: number
  /** Rebase to full frame after this many consecutive crops (default 3). */
  maxCropsBeforeFull?: number
  /** Overlay a 0..1000 coordinate ruler grid onto video frames before encoding (default false). */
  overlayGrid?: boolean
  /** Minimum interval between video frames in ms (default 1000 for 1 FPS Live Interactions cap). */
  minFrameIntervalMs?: number
  /**
   * Automatic zero-PCM 16 kHz silence keepalive interval over WebSocket (ms).
   * Defaults to `200` on `gemini-live-duplex-1` (required to prevent 60s `session_idle_timeout` and inference stall),
   * and `0` (disabled) on `gemini-live-1` or WebRTC transports.
   */
  silenceKeepaliveMs?: number
  /** Receive raw 24 kHz base64 PCM output audio chunks emitted over WebSocket. */
  onAudioChunk?: (base64Pcm24k: string, streamId?: string) => void
  /** Receive raw Live Interactions wire events (e.g., for Rolling Captions or usage tracking). */
  onRawEvent?: (event: LiveInteractionEvent) => void
}

/**
 * Create a Live Interaction session (`store: false` enforced) and optionally mint
 * an interaction-scoped ephemeral `auth_token` so long-lived API keys stay on your server.
 */
export async function createLiveInteraction(
  options: CreateLiveInteractionOptions,
): Promise<CreatedLiveInteraction> {
  const {
    apiKey,
    model = GEMINI_LIVE_DUPLEX_1_MODEL,
    systemInstruction,
    tools,
    thinkingLevel,
    speechConfig,
    audioConfig,
    seedInput,
    mintAuthToken = true,
    baseUrl = DEFAULT_GEMINI_BASE_URL,
    fetch: fetchImpl = fetch,
    signal,
  } = options

  if (!apiKey.trim()) throw new Error("apiKey is required to create a Live Interaction")
  const isDuplex = model === GEMINI_LIVE_DUPLEX_1_MODEL
  const resolvedThinking: ThinkingLevel | undefined =
    isDuplex && thinkingLevel === "minimal" ? "low" : thinkingLevel

  const generationConfig: Record<string, unknown> = {}
  if (resolvedThinking) generationConfig.thinking_level = resolvedThinking
  if (speechConfig?.length) generationConfig.speech_config = speechConfig
  if (audioConfig) generationConfig.audio_config = audioConfig

  const body: Record<string, unknown> = {
    model,
    store: false,
    ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(Object.keys(generationConfig).length > 0 ? { generation_config: generationConfig } : {}),
    ...(seedInput !== undefined ? { input: seedInput, input_mode: "silent" } : {}),
  }

  const root = cleanBaseUrl(baseUrl)
  const res = await fetchImpl(`${root}/interactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new Error(`Live Interactions create failed (${res.status}): ${redactSecret(errText.slice(0, 260), apiKey)}`)
  }
  const created = (await res.json()) as { id?: string; model?: string; status?: string }
  if (!created.id) throw new Error("Live Interactions create response missing id")

  let authToken: string | undefined
  if (mintAuthToken) {
    authToken = await mintInteractionAuthToken(created.id, apiKey, root, fetchImpl, signal)
  }

  return {
    interactionId: created.id,
    model: created.model ?? model,
    status: created.status ?? "idle",
    ...(authToken ? { authToken } : {}),
  }
}

/** Mint an ephemeral interaction-scoped `auth_token` for browser WebRTC/WebSocket clients. */
export async function mintInteractionAuthToken(
  interactionId: string,
  apiKey: string,
  baseUrl = DEFAULT_GEMINI_BASE_URL,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string> {
  const root = cleanBaseUrl(baseUrl)
  const res = await fetchImpl(`${root}/interactions/${encodeURIComponent(interactionId)}/auth_tokens`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: "{}",
    ...(signal ? { signal } : {}),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new Error(`Live Interactions auth_tokens failed (${res.status}): ${redactSecret(errText.slice(0, 240), apiKey)}`)
  }
  const json = (await res.json()) as { auth_token?: string }
  if (!json.auth_token) throw new Error("Live Interactions auth_tokens response missing auth_token")
  return json.auth_token
}

/** Exchange a browser RTCPeerConnection SDP offer for a Gemini Live Interactions SDP answer. */
export async function exchangeWebRtcOffer(options: WebRtcOfferExchangeOptions): Promise<{ answerSdp: string }> {
  const {
    interactionId,
    authToken,
    offerSdp,
    baseUrl = DEFAULT_GEMINI_BASE_URL,
    fetch: fetchImpl = fetch,
    signal,
  } = options
  const root = cleanBaseUrl(baseUrl)
  const url = `${root}/interactions/${encodeURIComponent(interactionId)}:webrtc?auth_token=${encodeURIComponent(authToken)}`
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offer_sdp: offerSdp }),
    ...(signal ? { signal } : {}),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new Error(`Live Interactions WebRTC exchange failed (${res.status}): ${redactSecret(errText.slice(0, 240), authToken)}`)
  }
  const json = (await res.json()) as { answer_sdp?: string }
  if (!json.answer_sdp) throw new Error("Live Interactions WebRTC response missing answer_sdp")
  return { answerSdp: json.answer_sdp }
}

function base64Zeros(byteCount: number): string {
  const buf = new Uint8Array(byteCount)
  let s = ""
  for (let i = 0; i < buf.length; i += 8192) {
    s += String.fromCharCode(...buf.subarray(i, i + 8192))
  }
  return btoa(s)
}

async function decodeWireMessage(raw: unknown): Promise<LiveInteractionEvent | undefined> {
  let text: string
  if (typeof raw === "string") {
    text = raw
  } else if (raw instanceof ArrayBuffer) {
    text = new TextDecoder().decode(raw)
  } else if (ArrayBuffer.isView(raw)) {
    text = new TextDecoder().decode(raw)
  } else if (raw && typeof (raw as Blob).text === "function") {
    text = await (raw as Blob).text()
  } else {
    return undefined
  }
  if (!text.trim()) return undefined
  return JSON.parse(text) as LiveInteractionEvent
}

/**
 * OpenDive `Provider` adapter for Google's Live Interactions API
 * (`gemini-live-1` and `gemini-live-duplex-1`).
 *
 * Plugs directly into `createDive({ provider: geminiLiveInteractions(...), ... })`.
 */
export function geminiLiveInteractions(options: GeminiLiveInteractionsOptions): Provider {
  const {
    interactionId,
    model = GEMINI_LIVE_DUPLEX_1_MODEL,
    authToken,
    apiKey,
    wsUrl = DEFAULT_LIVE_INTERACTIONS_WS_URL,
    openSocket,
    encode = jpeg,
    cropBelowAreaRatio = 0,
    cropPadding = 24,
    maxCropsBeforeFull = 3,
    overlayGrid = false,
    minFrameIntervalMs = 1000,
    onAudioChunk,
    onRawEvent,
  } = options

  const isDuplex = model === GEMINI_LIVE_DUPLEX_1_MODEL
  const silenceKeepaliveMs = options.silenceKeepaliveMs ?? (isDuplex ? 200 : 0)

  if (!openSocket && !authToken && !apiKey) {
    throw new Error("Provide authToken, apiKey, or custom openSocket for geminiLiveInteractions")
  }

  return {
    maxFps: 1000 / Math.max(1, minFrameIntervalMs),
    async connect(emit: (event: ProviderEvent) => void, signal: AbortSignal) {
      signal.throwIfAborted()
      const secret = authToken || apiKey || ""
      const url = authToken
        ? `${wsUrl}?auth_token=${encodeURIComponent(authToken)}`
        : apiKey
          ? `${wsUrl}?key=${encodeURIComponent(apiKey)}`
          : wsUrl

      const maybeSocket = openSocket
        ? openSocket(url, signal)
        : (new WebSocket(url) as unknown as LiveInteractionSocket)
      const socket: LiveInteractionSocket =
        maybeSocket instanceof Promise ? await maybeSocket : maybeSocket

      if (signal.aborted) {
        socket.close(1000, "aborted")
        signal.throwIfAborted()
      }

      const transcripts = new Map<string, "user" | "model">()
      let closed = false
      let keepaliveTimer: ReturnType<typeof setInterval> | undefined
      let lastAudioSentAt = 0
      let lastVideoSentAt = -Infinity
      let hasFullFrame = false
      let cropsSinceFull = 0

      // Precompute 200ms (or configured ms) of 16 kHz 16-bit mono silence once
      const silenceB64 =
        silenceKeepaliveMs > 0
          ? base64Zeros(Math.max(320, Math.round((16000 * 2 * silenceKeepaliveMs) / 1000)))
          : ""

      const sendJson = (payload: Record<string, unknown>) => {
        if (closed || signal.aborted) return
        socket.send(JSON.stringify(payload))
      }

      const stopKeepalive = () => {
        if (keepaliveTimer !== undefined) {
          clearInterval(keepaliveTimer)
          keepaliveTimer = undefined
        }
      }

      const startKeepalive = () => {
        if (silenceKeepaliveMs <= 0 || keepaliveTimer !== undefined) return
        keepaliveTimer = setInterval(() => {
          if (closed || signal.aborted) return stopKeepalive()
          if (Date.now() - lastAudioSentAt >= silenceKeepaliveMs * 0.8) {
            sendJson({ event_type: "input.audio.append", data: silenceB64 })
            lastAudioSentAt = Date.now()
          }
        }, silenceKeepaliveMs)
      }

      let resolveConnected!: () => void
      let rejectConnected!: (err: Error) => void
      let isConnected = false
      const connectedPromise = new Promise<void>((res, rej) => {
        resolveConnected = res
        rejectConnected = rej
      })

      const onAbort = () => {
        closed = true
        stopKeepalive()
        try {
          socket.close(1000, "aborted")
        } catch {}
        if (!isConnected) rejectConnected(new Error("Live Interactions connect aborted"))
      }
      signal.addEventListener("abort", onAbort, { once: true })

      socket.addEventListener("open", () => {
        if (closed || signal.aborted) return
        sendJson({ event_type: "interaction.connect", id: interactionId })
      })

      socket.addEventListener("message", async (ev: unknown) => {
        if (closed || signal.aborted) return
        const rawData = (ev as { data?: unknown })?.data ?? ev
        let msg: LiveInteractionEvent | undefined
        try {
          msg = await decodeWireMessage(rawData)
        } catch {
          return
        }
        if (closed || signal.aborted || !msg || typeof msg.event_type !== "string") return
        onRawEvent?.(msg)

        switch (msg.event_type) {
          case "interaction.connected":
          case "interaction.created":
            if (!isConnected) {
              isConnected = true
              startKeepalive()
              resolveConnected()
            }
            break
          case "output.transcript.start":
            if (msg.transcript_id) {
              transcripts.set(msg.transcript_id, msg.source === "user" ? "user" : "model")
            }
            break
          case "output.transcript.delta":
            if (msg.transcription_type !== "interim" && msg.text) {
              const src = (msg.transcript_id ? transcripts.get(msg.transcript_id) : undefined) ?? msg.source
              emit({ type: src === "user" ? "transcript" : "text", text: msg.text })
            }
            break
          case "output.transcript.stop":
            if (msg.transcript_id) transcripts.delete(msg.transcript_id)
            break
          case "output.audio.append":
            if (msg.data) onAudioChunk?.(msg.data, msg.stream_id)
            break
          case "output.interrupted":
            emit({ type: "interrupted" })
            break
          case "function_call":
            emit({
              type: "toolCall",
              call: {
                id: msg.call_id ?? "",
                name: msg.name ?? "",
                args: msg.arguments ?? {},
              },
            })
            break
          case "interaction.status_update":
            if (msg.status === "idle") emit({ type: "turnComplete" })
            break
          case "interaction.requires_reconnection":
            emit({ type: "resumptionUpdate", handle: interactionId, resumable: true })
            break
          case "interaction.completed":
          case "interaction.cancelled": {
            stopKeepalive()
            const error = new Error("Live Interaction ended by server")
            if (!isConnected) rejectConnected(error)
            else emit({ type: "error", error })
            break
          }
          case "error": {
            const detail = redactSecret(msg.error?.message ?? "Live Interactions server error", secret)
            const err = new Error(detail)
            if (!isConnected) rejectConnected(err)
            else emit({ type: "error", error: err })
            break
          }
          default:
            // Safely ignore informational step.* events & unrecognized wire frames per Duplex 1 spec
            break
        }
      })

      socket.addEventListener("error", () => {
        const err = new Error("Live Interactions socket error")
        stopKeepalive()
        if (!isConnected) rejectConnected(err)
        else if (!closed) emit({ type: "error", error: err })
      })

      socket.addEventListener("close", () => {
        stopKeepalive()
        if (!isConnected) {
          rejectConnected(new Error("Live Interactions closed before connected"))
        } else if (!closed) {
          closed = true
          emit({ type: "error", error: new Error("Live Interactions disconnected") })
        }
      })

      // If a pre-opened custom socket was injected (readyState === 1), send connect immediately
      if (socket.readyState === 1) {
        sendJson({ event_type: "interaction.connect", id: interactionId })
      }

      try {
        await connectedPromise
      } catch (error) {
        signal.removeEventListener("abort", onAbort)
        onAbort()
        throw error
      }

      return {
        pairedInput: !isDuplex,
        text(message: string) {
          if (isDuplex) {
            throw new Error(
              "gemini-live-duplex-1 does not support mid-session discrete text turns; stream audio or use gemini-live-1.",
            )
          }
          sendJson({ event_type: "input", content: [{ type: "text", text: message }] })
        },
        async video(frame: Frame, instruction?: string) {
          const shouldCrop =
            !instruction &&
            cropBelowAreaRatio > 0 &&
            hasFullFrame &&
            cropsSinceFull < maxCropsBeforeFull &&
            frame.changedAreaRatio > 0 &&
            frame.changedAreaRatio < cropBelowAreaRatio &&
            !frame.salient

          let payloadPixels: Frame = frame
          if (shouldCrop) {
            const cropped = cropPixels(frame, frame.changed, cropPadding)
            payloadPixels = { ...frame, ...cropped.pixels }
          }
          if (overlayGrid) {
            const gridded = overlayCoordinateGrid(payloadPixels)
            payloadPixels = { ...payloadPixels, ...gridded }
          }

          const media = await videoPacket(payloadPixels, f => encode(f as Frame))
          const delay = minFrameIntervalMs - (performance.now() - lastVideoSentAt)
          if (delay > 0) await new Promise(resolve => setTimeout(resolve, Math.ceil(delay)))
          if (closed || signal.aborted || frame.signal.aborted) return

          if (instruction && !isDuplex) {
            // Atomic paired frame + instruction turn (avoids video-ingest/turn race on gemini-live-1)
            sendJson({
              event_type: "input",
              content: [
                { type: "image", mime_type: media.mimeType, data: media.data },
                { type: "text", text: instruction },
              ],
            })
          } else {
            sendJson({
              event_type: "input.video.append",
              mime_type: media.mimeType,
              data: media.data,
            })
          }
          if (shouldCrop) {
            cropsSinceFull++
          } else {
            hasFullFrame = true
            cropsSinceFull = 0
          }
          lastVideoSentAt = performance.now()
        },
        audio(chunk: AudioChunk) {
          if (closed || signal.aborted) return false
          const media = pcm16(chunk)
          sendJson({ event_type: "input.audio.append", data: media.data })
          lastAudioSentAt = Date.now()
          return true
        },
        endAudio() {
          // Only send input.audio.stop on gemini-live-1; Duplex 1 keeps silence keepalive running
          if (!isDuplex) sendJson({ event_type: "input.audio.stop" })
        },
        respond(call, response) {
          sendJson({
            event_type: "function_result",
            call_id: call.id,
            name: call.name,
            is_error: Boolean((response as Record<string, unknown>)?.error),
            result: response,
          })
        },
        close() {
          if (closed) return
          closed = true
          stopKeepalive()
          signal.removeEventListener("abort", onAbort)
          try {
            socket.send(JSON.stringify({ event_type: "interaction.complete" }))
          } catch {}
          try {
            socket.close(1000, "complete")
          } catch {}
        },
      }
    },
  }
}

export interface RollingCaptionRow {
  id: number
  source: "user" | "model"
  text: string
}

/**
 * 3-row Rolling Captions reducer for full-duplex overlapping speech UIs
 * (recommended by the Gemini Live Duplex 1 guide).
 */
export function createRollingCaptions(options: {
  maxRows?: number
  silenceSplitMs?: number
  maxWordsPerRow?: number
} = {}) {
  const maxRows = options.maxRows ?? 3
  const silenceSplitMs = options.silenceSplitMs ?? 900
  const maxWordsPerRow = options.maxWordsPerRow ?? 13

  const openStreams = new Map<string, "user" | "model">()
  const lastBySpeaker = new Map<"user" | "model", { rowId: number; at: number }>()
  const rows: RollingCaptionRow[] = []
  let nextId = 1

  function append(source: "user" | "model", text: string, now = Date.now()) {
    const prev = lastBySpeaker.get(source)
    const existing = prev ? rows.find(r => r.id === prev.rowId) : undefined
    const words = existing ? existing.text.trim().split(/\s+/).filter(Boolean).length : 0
    if (existing && now - prev!.at <= silenceSplitMs && words < maxWordsPerRow) {
      existing.text += text
      lastBySpeaker.set(source, { rowId: existing.id, at: now })
      return
    }
    const row: RollingCaptionRow = { id: nextId++, source, text: text.trimStart() }
    rows.push(row)
    while (rows.length > maxRows) rows.shift()
    lastBySpeaker.set(source, { rowId: row.id, at: now })
  }

  return {
    handleEvent(event: LiveInteractionEvent, now = Date.now()): RollingCaptionRow[] {
      if (event.event_type === "output.transcript.start" && event.transcript_id) {
        openStreams.set(event.transcript_id, event.source === "user" ? "user" : "model")
      } else if (
        event.event_type === "output.transcript.delta" &&
        event.transcription_type !== "interim" &&
        event.text
      ) {
        const src = (event.transcript_id ? openStreams.get(event.transcript_id) : undefined) ?? (event.source === "user" ? "user" : "model")
        append(src, event.text, now)
      } else if (event.event_type === "output.transcript.stop" && event.transcript_id) {
        openStreams.delete(event.transcript_id)
      }
      return rows.map(r => ({ ...r }))
    },
    get rows(): RollingCaptionRow[] {
      return rows.map(r => ({ ...r }))
    },
    clear() {
      openStreams.clear()
      lastBySpeaker.clear()
      rows.length = 0
    },
  }
}
