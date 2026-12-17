/**
 * Decoupled Duplex Video Stream Sidecar (`createDuplexVisionSidecar`).
 *
 * Lets ANY host Agent (Claude Code, Codex, Hermes, custom orchestrators)
 * keep its preferred primary reasoning model (Claude, GPT, DeepSeek, Qwen, Ollama, etc.)
 * completely untouched while attaching OpenDive's Gemini Live video stream as a
 * pluggable visual perception sidecar.
 *
 * Architecture:
 *   Host Main Model (Any LLM)  <-- lightweight text / coordinate tool calls -->  OpenDive Sidecar
 *   Browser / Screen Frames    -- local RGB diff + physical privacy masks --->   Gemini Live 1
 *
 * Note: Real-time duplex video streaming currently requires a Google Gemini API key
 * (Live Interactions API v1beta). Host UIs can use `validateDuplexVisionConfig()`
 * to give users friendly, clear configuration feedback.
 */
import { mapGridPointToViewport, overlayCoordinateGrid, type ViewportPoint } from "../core/grid-overlay.js"
import { copyMasked, cropPixels, validateMasks } from "../core/pixels.js"
import { createStream, type DiveStream } from "../core/stream.js"
import type { Frame, Pixels, Rect } from "../core/types.js"
import { jpeg } from "../runtime/browser.js"
import type { Connection, ProviderEvent } from "../runtime/session.js"
import { cleanBaseUrl, redactSecret } from "./config.js"
import {
  createLiveInteraction,
  DEFAULT_LIVE_INTERACTIONS_WS_URL,
  GEMINI_LIVE_1_MODEL,
  GEMINI_LIVE_DUPLEX_1_MODEL,
  geminiLiveInteractions,
  type GeminiLiveInteractionsModel,
  type GeminiLiveInteractionsOptions,
  type LiveInteractionEvent,
} from "./gemini-interactions.js"
import { DEFAULT_GEMINI_BASE_URL } from "./types.js"

export type DuplexSidecarStatus = "idle" | "connecting" | "ready" | "closed"

export interface DuplexVisionConfigInput {
  /** Provider kind from host settings (currently only "gemini" / omitted is supported). */
  provider?: string
  /** Independent Gemini API key for the duplex video stream sidecar. */
  apiKey?: string
  /** Target Gemini Live model (default `gemini-live-1`). */
  model?: string
  /** Whether the sidecar will be queried via discrete text prompts (`observe` / `locate`). */
  requiresTextQueries?: boolean
}

export interface DuplexVisionConfigValidation {
  valid: boolean
  code?: "missing_api_key" | "unsupported_provider" | "duplex_text_unsupported"
  messageEn: string
  messageZh: string
}

/**
 * Validate host "Duplex Video Stream Model Config" settings and return user-friendly
 * bilingual guidance. Currently only Google Gemini API keys are supported.
 */
export function validateDuplexVisionConfig(input: DuplexVisionConfigInput): DuplexVisionConfigValidation {
  const provider = input.provider?.trim().toLowerCase()
  if (provider && provider !== "gemini" && provider !== "google" && provider !== "google-gemini") {
    return {
      valid: false,
      code: "unsupported_provider",
      messageEn:
        "Duplex video stream currently supports Google Gemini API keys only. Your main chat model can stay on any provider.",
      messageZh:
        "双工视频流模型配置目前仅支持 Google Gemini API Key（不影响你的主对话模型继续使用 Claude / OpenAI / DeepSeek 等任意厂商）。",
    }
  }

  if (!input.apiKey?.trim()) {
    return {
      valid: false,
      code: "missing_api_key",
      messageEn:
        "Enter a Google Gemini API key to enable the duplex video stream sidecar (your main model stays unchanged).",
      messageZh:
        "填入 Google Gemini API Key 即可独立开启双工视频流感知（无需更改主对话模型）。",
    }
  }

  const normalizedModel = (input.model ?? GEMINI_LIVE_1_MODEL).trim().replace(/^models\//iu, "").toLowerCase()
  if (input.requiresTextQueries !== false && normalizedModel === GEMINI_LIVE_DUPLEX_1_MODEL) {
    return {
      valid: false,
      code: "duplex_text_unsupported",
      messageEn:
        "gemini-live-duplex-1 is voice+video only and rejects discrete text queries. Use gemini-live-1 (GA) for sidecar observe/locate tools.",
      messageZh:
        "gemini-live-duplex-1 为纯语音+视频全双工模型，不支持文字指令查询；作为侧车视觉服务请选用 gemini-live-1（GA）。",
    }
  }

  return {
    valid: true,
    messageEn: "Duplex video stream sidecar configuration is ready (Gemini Live Interactions API).",
    messageZh: "双工视频流模型配置已就绪（Gemini Live Interactions API）。",
  }
}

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

export interface DuplexVisionSidecarOptions {
  /** Independent Google Gemini API key (decoupled from the host agent's main LLM). */
  apiKey: string
  /** Target Gemini Live model (default `gemini-live-1`). */
  model?: GeminiLiveInteractionsModel
  /** Optional custom Gemini API base URL or proxy. */
  baseUrl?: string
  /** Optional explicit Live Interactions WebSocket URL override. */
  wsUrl?: string
  /** Custom system instruction for visual perception responses. */
  systemInstruction?: string
  /** Physical privacy masks applied locally before encoding any frame. */
  masks?: readonly Rect[]
  /** Max background video push FPS (default 1, matching Live Interactions 1 FPS cap). */
  maxFps?: number
  /** Frame-to-JPEG encoder (defaults to browser OffscreenCanvas `jpeg`; injectable in Node/tests). */
  encode?: (frame: Frame) => Promise<Blob>
  /** Custom socket factory (for MV3 service workers, proxies, or unit tests). */
  openSocket?: GeminiLiveInteractionsOptions["openSocket"]
  /** Custom fetch implementation (for unit tests or proxied runtimes). */
  fetch?: typeof fetch
  /** Default per-query timeout in milliseconds (default 15000). */
  turnTimeoutMs?: number
  /** Auto-close idle live socket after this many ms of inactivity (0 = disabled, default 120000). */
  idleCloseMs?: number
  /** Status lifecycle observer. */
  onStatusChange?: (status: DuplexSidecarStatus) => void
}

export interface SidecarObserveOptions {
  /** Optional fresh RGBA viewport frame to mask and pair atomically with the question. */
  pixels?: Pixels
  /** Optional query timeout override in ms. */
  timeoutMs?: number
  signal?: AbortSignal
}

export interface SidecarObserveResult {
  text: string
  latencyMs: number
  frameAttached: boolean
  model: string
  totalTokens?: number
}

export interface SidecarLocateOptions {
  /** Full viewport RGBA pixels to mask, grid-overlay, and ground against. */
  pixels: Pixels
  /** Optional region of interest in viewport pixels (e.g. a `<canvas>` bounding box). */
  region?: Rect
  /** Optional query timeout override in ms. */
  timeoutMs?: number
  signal?: AbortSignal
}

export interface SidecarLocateResult {
  found: boolean
  point?: ViewportPoint
  confidence: number
  reason?: string
  rawText: string
  latencyMs: number
  model: string
}

export interface DuplexSidecarTelemetry {
  status: DuplexSidecarStatus
  model: string
  framesAccepted: number
  framesSkipped: number
  framesSent: number
  queriesCompleted: number
  totalTokens: number
  lastError?: string
}

export interface DuplexVisionSidecar {
  readonly status: DuplexSidecarStatus
  readonly model: string
  connect(signal?: AbortSignal): Promise<void>
  pushFrame(pixels: Pixels, capturedAt?: number): boolean
  setMasks(masks: readonly Rect[]): void
  observe(question: string, options?: SidecarObserveOptions): Promise<SidecarObserveResult>
  locate(target: string, options: SidecarLocateOptions): Promise<SidecarLocateResult>
  getTelemetry(): DuplexSidecarTelemetry
  close(): void
}

/**
 * Provider-agnostic tool schemas that any host Agent (Claude Code, Codex, MCP)
 * can expose to its primary LLM (Claude / GPT / DeepSeek / Qwen) to delegate visual
 * stream perception to OpenDive's Gemini Live sidecar without changing its main model.
 */
export const DUPLEX_VISION_TOOL_DEFINITIONS = [
  {
    name: "opendive_observe_screen",
    description:
      "Ask OpenDive's live video-stream sidecar to inspect the current visual viewport (canvas, charts, animations, visual state changes) without sending raw screenshots into the main model context.",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "Specific visual question about what is currently visible or changed on screen.",
        },
      },
      required: ["question"],
    },
  },
  {
    name: "opendive_locate_visual_target",
    description:
      "Locate the exact viewport (x, y) click coordinates of a visual or DOM-opaque UI target (such as a <canvas> button, chart legend, map marker, or icon) via OpenDive's 0..1000 coordinate ruler.",
    parameters: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Precise visual description of the target element to locate.",
        },
      },
      required: ["target"],
    },
  },
] as const

const DEFAULT_SIDECAR_SYSTEM_INSTRUCTION = [
  "You are OpenDive, a concise real-time visual perception sidecar serving another AI agent.",
  "Observe the masked screen frames streamed to you and answer visual questions accurately, factually, and concisely.",
  "Solid black rectangles are physically redacted privacy masks: never guess or fabricate hidden text inside them.",
  "When asked for JSON coordinates on a 0..1000 ruler grid, output ONLY valid compact JSON with no markdown prose.",
].join(" ")

function parseLocateJson(raw: string): { found: boolean; x?: number; y?: number; confidence?: number; reason?: string } {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start < 0 || end <= start) return { found: false, reason: "non-json sidecar response" }
  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
    const found = obj.found !== false
    const x = typeof obj.x === "number" ? obj.x : Number(obj.x)
    const y = typeof obj.y === "number" ? obj.y : Number(obj.y)
    if (!found || !Number.isFinite(x) || !Number.isFinite(y)) {
      return { found: false, reason: typeof obj.reason === "string" ? obj.reason : "target not found" }
    }
    const gx = x > 0 && x <= 1 && y > 0 && y <= 1 ? x * 1000 : x
    const gy = x > 0 && x <= 1 && y > 0 && y <= 1 ? y * 1000 : y
    const confidence = typeof obj.confidence === "number" ? Math.max(0, Math.min(1, obj.confidence)) : 0.85
    return {
      found: true,
      x: Math.max(0, Math.min(1000, gx)),
      y: Math.max(0, Math.min(1000, gy)),
      confidence,
      ...(typeof obj.reason === "string" ? { reason: obj.reason } : {}),
    }
  } catch {
    return { found: false, reason: "invalid json from sidecar" }
  }
}

interface PendingTurn {
  chunks: string[]
  resolve: (text: string) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * Create a decoupled Gemini Live video-stream sidecar that runs alongside any primary LLM.
 */
export function createDuplexVisionSidecar(options: DuplexVisionSidecarOptions): DuplexVisionSidecar {
  const validation = validateDuplexVisionConfig({
    provider: "gemini",
    apiKey: options.apiKey,
    ...(options.model ? { model: options.model } : {}),
    requiresTextQueries: true,
  })
  if (!validation.valid) {
    throw new Error(validation.messageEn)
  }

  const apiKey = options.apiKey.trim()
  const model = (options.model ?? GEMINI_LIVE_1_MODEL).trim().replace(/^models\//iu, "")
  const endpoints = resolveLiveInteractionsUrls(options.baseUrl)
  const wsUrl = options.wsUrl?.trim() || endpoints.wsUrl
  const encode = options.encode ?? jpeg
  const maxFps = Math.max(0.2, Math.min(2, options.maxFps ?? 1))
  const defaultTimeoutMs = options.turnTimeoutMs ?? 15_000
  const idleCloseMs = options.idleCloseMs ?? 120_000
  const systemInstruction = options.systemInstruction ?? DEFAULT_SIDECAR_SYSTEM_INSTRUCTION

  let masks: readonly Rect[] = validateMasks(options.masks)
  let status: DuplexSidecarStatus = "idle"
  let connection: Connection | undefined
  let connectPromise: Promise<void> | undefined
  let lifetime: AbortController | undefined
  let activeTurn: PendingTurn | undefined
  let queryChain: Promise<unknown> = Promise.resolve()
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let lastMaskedFrame: Frame | undefined
  let stream: DiveStream | undefined
  let syntheticFrameId = 1

  let framesAccepted = 0
  let framesSkipped = 0
  let framesSent = 0
  let queriesCompleted = 0
  let totalTokens = 0
  let lastError: string | undefined

  const setStatus = (next: DuplexSidecarStatus) => {
    if (status === next) return
    status = next
    options.onStatusChange?.(next)
  }

  const clearIdleTimer = () => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer)
      idleTimer = undefined
    }
  }

  const touchIdleTimer = () => {
    clearIdleTimer()
    if (idleCloseMs <= 0 || status !== "ready") return
    idleTimer = setTimeout(() => {
      disconnectSocket("idle")
    }, idleCloseMs)
  }

  const failPendingTurn = (err: Error) => {
    if (!activeTurn) return
    const turn = activeTurn
    activeTurn = undefined
    clearTimeout(turn.timer)
    turn.reject(err)
  }

  const disconnectSocket = (nextStatus: "idle" | "closed") => {
    clearIdleTimer()
    const oldConn = connection
    const oldLifetime = lifetime
    connection = undefined
    connectPromise = undefined
    lifetime = undefined
    oldLifetime?.abort()
    try {
      oldConn?.close()
    } catch {}
    failPendingTurn(new Error(nextStatus === "closed" ? "Duplex vision sidecar closed" : "Duplex vision sidecar reset"))
    setStatus(nextStatus)
  }

  const rebuildStream = () => {
    stream?.close()
    const s = createStream({
      sourceId: "opendive-duplex-sidecar",
      maxFps,
      masks,
    })
    stream = s
    void (async () => {
      for await (const frame of s.frames) {
        lastMaskedFrame = frame
        // Push background video frame ONLY when connected and no paired query is in flight
        if (connection && status === "ready" && !activeTurn && !frame.signal.aborted) {
          try {
            await connection.video(frame)
            framesSent++
            touchIdleTimer()
          } catch (err) {
            if (!frame.signal.aborted) {
              lastError = redactSecret(err instanceof Error ? err.message : String(err), apiKey)
            }
          }
        }
      }
    })()
  }

  rebuildStream()

  const handleProviderEvent = (ev: ProviderEvent) => {
    if (ev.type === "text") {
      if (activeTurn) activeTurn.chunks.push(ev.text)
    } else if (ev.type === "turnComplete") {
      if (activeTurn) {
        const turn = activeTurn
        activeTurn = undefined
        clearTimeout(turn.timer)
        queriesCompleted++
        touchIdleTimer()
        turn.resolve(turn.chunks.join("").trim())
      }
    } else if (ev.type === "interrupted") {
      if (activeTurn) {
        const turn = activeTurn
        activeTurn = undefined
        clearTimeout(turn.timer)
        turn.resolve(turn.chunks.join("").trim())
      }
    } else if (ev.type === "error") {
      const msg = redactSecret(ev.error instanceof Error ? ev.error.message : String(ev.error), apiKey)
      lastError = msg
      disconnectSocket("idle")
    }
  }

  async function connect(signal?: AbortSignal): Promise<void> {
    if (status === "closed") throw new Error("Duplex vision sidecar is closed")
    if (status === "ready" && connection) {
      touchIdleTimer()
      return
    }
    if (connectPromise) return connectPromise

    setStatus("connecting")
    const ctrl = new AbortController()
    lifetime = ctrl
    const onExternalAbort = () => ctrl.abort()
    signal?.addEventListener("abort", onExternalAbort, { once: true })

    connectPromise = (async () => {
      try {
        const created = await createLiveInteraction({
          apiKey,
          model,
          systemInstruction,
          thinkingLevel: "low",
          mintAuthToken: true,
          baseUrl: endpoints.baseUrl,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          signal: ctrl.signal,
        })
        if (ctrl.signal.aborted) throw new Error("Duplex vision sidecar connect aborted")

        const provider = geminiLiveInteractions({
          interactionId: created.interactionId,
          model,
          ...(created.authToken ? { authToken: created.authToken } : { apiKey }),
          wsUrl,
          ...(options.openSocket ? { openSocket: options.openSocket } : {}),
          encode,
          minFrameIntervalMs: Math.round(1000 / maxFps),
          onRawEvent: (raw: LiveInteractionEvent) => {
            const usage = raw.usage as { total_tokens?: number } | undefined
            if (typeof raw.total_tokens === "number") totalTokens = raw.total_tokens
            else if (typeof usage?.total_tokens === "number") totalTokens = usage.total_tokens
          },
        })

        const wire = await provider.connect(handleProviderEvent, ctrl.signal)
        if (ctrl.signal.aborted) {
          wire.close()
          throw new Error("Duplex vision sidecar connect aborted")
        }
        connection = wire
        setStatus("ready")
        touchIdleTimer()
      } catch (err) {
        const msg = redactSecret(err instanceof Error ? err.message : String(err), apiKey)
        lastError = msg
        disconnectSocket("idle")
        throw new Error(msg)
      } finally {
        signal?.removeEventListener("abort", onExternalAbort)
        connectPromise = undefined
      }
    })()

    return connectPromise
  }

  function buildSyntheticFrame(pixels: Pixels, withGrid: boolean, applyPrivacyMasks: boolean): Frame {
    const base =
      applyPrivacyMasks && masks.length > 0
        ? copyMasked(pixels, masks, true)
        : { width: pixels.width, height: pixels.height, rgba: pixels.rgba.slice() }
    const finalPixels = withGrid
      ? overlayCoordinateGrid(base, { cols: 10, rows: 10, lineAlpha: 0.36, labels: true })
      : base
    const ctrl = new AbortController()
    return {
      id: syntheticFrameId++,
      epoch: 1,
      sourceId: "opendive-duplex-sidecar",
      capturedAt: performance.now(),
      width: finalPixels.width,
      height: finalPixels.height,
      rgba: finalPixels.rgba,
      changed: { x: 0, y: 0, width: finalPixels.width, height: finalPixels.height },
      changedAreaRatio: 1,
      salient: true,
      signal: ctrl.signal,
    }
  }

  function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = queryChain.then(fn, fn)
    queryChain = next.catch(() => {})
    return next
  }

  async function executeQuery(
    prompt: string,
    frame: Frame | undefined,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<string> {
    await connect(signal)
    if (!connection || status !== "ready") throw new Error("Duplex vision sidecar is not connected")
    clearIdleTimer()

    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        failPendingTurn(new Error(`Duplex vision sidecar query timed out after ${timeoutMs}ms`))
      }, timeoutMs)

      const onAbort = () => {
        failPendingTurn(new Error("Duplex vision sidecar query aborted"))
      }
      signal?.addEventListener("abort", onAbort, { once: true })

      activeTurn = {
        chunks: [],
        resolve: (text) => {
          signal?.removeEventListener("abort", onAbort)
          resolve(text)
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort)
          reject(err)
        },
        timer,
      }

      if (frame) {
        void connection!
          .video(frame, prompt)
          .then(() => {
            framesSent++
          })
          .catch((err) => {
            failPendingTurn(err instanceof Error ? err : new Error(String(err)))
          })
      } else {
        try {
          connection!.text(prompt)
        } catch (err) {
          failPendingTurn(err instanceof Error ? err : new Error(String(err)))
        }
      }
    })
  }

  return {
    get status() {
      return status
    },
    get model() {
      return model
    },
    connect,
    pushFrame(pixels: Pixels, capturedAt = performance.now()): boolean {
      if (status === "closed" || !stream) return false
      const beforeAccepted = stream.stats.accepted
      const beforeDelivered = stream.stats.delivered
      const ok = stream.push(pixels, capturedAt)
      if (stream.stats.accepted > beforeAccepted) framesAccepted++
      if (stream.stats.delivered === beforeDelivered) framesSkipped++
      return ok
    },
    setMasks(nextMasks: readonly Rect[]) {
      masks = validateMasks(nextMasks)
      if (status !== "closed") rebuildStream()
    },
    observe(question: string, opts: SidecarObserveOptions = {}): Promise<SidecarObserveResult> {
      const trimmed = question.trim()
      if (!trimmed) return Promise.reject(new Error("Question must not be empty"))
      return runSerialized(async () => {
        const startedAt = performance.now()
        const frame = opts.pixels ? buildSyntheticFrame(opts.pixels, false, true) : lastMaskedFrame
        const text = await executeQuery(trimmed, frame, opts.timeoutMs ?? defaultTimeoutMs, opts.signal)
        return {
          text,
          latencyMs: Math.round(performance.now() - startedAt),
          frameAttached: Boolean(frame),
          model,
          ...(totalTokens > 0 ? { totalTokens } : {}),
        }
      })
    },
    locate(target: string, opts: SidecarLocateOptions): Promise<SidecarLocateResult> {
      const trimmed = target.trim()
      if (!trimmed) return Promise.reject(new Error("Target description must not be empty"))
      return runSerialized(async () => {
        const startedAt = performance.now()
        const masked =
          masks.length > 0
            ? copyMasked(opts.pixels, masks, true)
            : { width: opts.pixels.width, height: opts.pixels.height, rgba: opts.pixels.rgba.slice() }
        let targetPixels: Pixels = masked
        let cropRect: Rect | undefined
        if (opts.region && opts.region.width > 16 && opts.region.height > 16) {
          const cropped = cropPixels(masked, opts.region, 12)
          targetPixels = cropped.pixels
          cropRect = cropped.rect
        }
        const frame = buildSyntheticFrame(targetPixels, true, false)
        const prompt = [
          `Locate the EXACT center of this UI target: "${trimmed}".`,
          `The image has a 0..1000 coordinate grid overlaid along the TOP (X: 100..900) and LEFT (Y: 100..900) edges.`,
          `Reply ONLY with compact JSON: {"found": true, "x": <0..1000>, "y": <0..1000>, "confidence": <0..1>, "reason": "<short note>"}`,
          `If not visible, reply {"found": false, "reason": "..."}.`,
        ].join("\n")

        const rawText = await executeQuery(prompt, frame, opts.timeoutMs ?? defaultTimeoutMs, opts.signal)
        const parsed = parseLocateJson(rawText)
        const point =
          parsed.found && parsed.x !== undefined && parsed.y !== undefined
            ? mapGridPointToViewport(parsed.x, parsed.y, opts.pixels.width, opts.pixels.height, cropRect)
            : undefined
        return {
          found: Boolean(point),
          ...(point ? { point } : {}),
          confidence: parsed.confidence ?? 0,
          ...(parsed.reason ? { reason: parsed.reason } : {}),
          rawText,
          latencyMs: Math.round(performance.now() - startedAt),
          model,
        }
      })
    },
    getTelemetry(): DuplexSidecarTelemetry {
      return {
        status,
        model,
        framesAccepted,
        framesSkipped,
        framesSent,
        queriesCompleted,
        totalTokens,
        ...(lastError ? { lastError } : {}),
      }
    },
    close() {
      if (status === "closed") return
      stream?.close()
      stream = undefined
      lastMaskedFrame = undefined
      disconnectSocket("closed")
    },
  }
}
