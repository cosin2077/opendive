import type { Rect } from "../core/types.js"

export interface UIElement {
  n: number
  role: string
  x: number
  y: number
  w: number
  h: number
  title?: string
  label?: string
  placeholder?: string
  id?: string
  value?: string
  dialog?: string
  enabled?: boolean
}

export interface ElementMatch {
  element: UIElement
  x: number
  y: number
  score: number
  via: "ax"
}

export type ObservationMode = "dom-only" | "dom+crop" | "dom+full" | "visual-priority"

export interface ObservationInput {
  instruction: string
  domCoverage?: number
  hasCanvas?: boolean
  pixelDiffRatio?: number
  domChanged?: boolean
  changedRect?: Rect
  cropBelowAreaRatio?: number
  /** Set false for hosts whose coordinate tools (e.g., click_at) require full-viewport images (default true). */
  allowCrop?: boolean
  /** True when the previous action or snapshot stalled without expected DOM progress (auto-escalates to vision). */
  stalled?: boolean
}

export interface ObservationDecision {
  mode: ObservationMode
  reason: string
}

export type LiveHandoffTrigger = "none" | "explicit" | "proactive"

export type LiveHandoffMode = "live" | "duplex"

export type LiveHandoffReason =
  | "live-not-configured"
  | "already-live"
  | "explicit-decline"
  | "declined-in-session"
  | "proactive-budget-exhausted"
  | "explicit-user-request"
  | "explicit-duplex-request"
  | "continuous-monitoring-intent"
  | "dom-stall-visual-recovery"
  | "large-canvas-interactive"
  | "standard-agent-sufficient"

export interface LiveHandoffInput {
  /** Latest user message or current task goal. */
  instruction: string
  /** True only when the user has configured and enabled a Live API key/model. */
  liveConfigured: boolean
  /** True when a Live session is already active. */
  alreadyLive?: boolean
  /** True if the user already declined a proactive Live suggestion in this conversation. */
  declinedInSession?: boolean
  /** Number of proactive suggestions already shown in this conversation (default 0). */
  proactiveSuggestionsShown?: number
  /** Maximum proactive suggestions allowed per conversation (default 1). */
  maxProactivePerSession?: number
  /** Number of consecutive DOM-only steps that made no progress (default 0). */
  domStallCount?: number
  /** Minimum consecutive stalls before proactively suggesting Live (default 2). */
  stallThreshold?: number
  /** Estimated fraction of interactive UI covered by DOM/AX (0..1, default 1). */
  domCoverage?: number
  /** True when the active page contains a visible <canvas> or WebGL surface. */
  hasCanvas?: boolean
  /** Fraction of viewport area covered by visible canvas/map/editor surfaces (0..1, default 0). */
  canvasCoverage?: number
  /** Chromatic pixel diff ratio from OpenDive's local differ (0..1, default 0). */
  pixelDiffRatio?: number
  /** False when pixels changed while DOM stayed unchanged. */
  domChanged?: boolean
  /**
   * Host policy: whether an explicit non-microphone user command ("turn on Live")
   * is allowed to hand off directly without an extra confirmation click (default false).
   * Proactive suggestions and microphone/duplex handoffs ALWAYS require confirmation.
   */
  allowAutoStartOnExplicit?: boolean
}

export interface LiveHandoffDecision {
  /** Whether the host/agent should offer or initiate a handoff to Live mode. */
  suggest: boolean
  /** "explicit" = user asked for Live; "proactive" = conservative agent suggestion; "none" = stay in standard mode. */
  trigger: LiveHandoffTrigger
  /** Recommended Live mode ("live" = text+video default; "duplex" = voice+video only when user explicitly asks). */
  recommendedMode: LiveHandoffMode
  /** True when the host must show a user confirmation control before starting capture/streaming. */
  requiresConfirmation: boolean
  /** True only when host policy explicitly permits immediate handoff on an explicit non-mic user command. */
  canAutoStart: boolean
  /** Machine-readable reason code. */
  reason: LiveHandoffReason
  /** Concise user-facing English explanation (empty when suggest === false). */
  reasonTextEn: string
  /** Concise user-facing Chinese explanation (empty when suggest === false). */
  reasonTextZh: string
}
