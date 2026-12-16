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
