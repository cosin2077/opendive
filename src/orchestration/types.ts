import type { DiveStream } from "../core/stream.js"
import type { Frame } from "../core/types.js"
import type { ObservationDecision, UIElement } from "../perception/types.js"

export type ActionCommand =
  | { kind: "el_press"; n: number; element: UIElement; raw: string; axOnly?: boolean }
  | { kind: "el_type"; n: number; element: UIElement; text: string; raw: string; axOnly?: boolean }
  | { kind: "el_focus"; n: number; element: UIElement; raw: string }
  | { kind: "click"; x: number; y: number; button?: "left" | "right" | "middle"; count?: number; raw: string }
  | { kind: "type"; text: string; raw: string }
  | { kind: "press"; keys: string[]; raw: string }
  | { kind: "scroll"; x: number; y: number; dx: number; dy: number; raw: string }
  | { kind: "say"; text: string; raw: string }
  | { kind: "done"; summary: string; raw: string }

export interface SafetyVerdict {
  action: "allow" | "confirm" | "deny"
  reason: string
  fast?: boolean
  risk?: number
}

export interface DeciderAdapter {
  assessRisk(cmd: ActionCommand, target?: UIElement): Promise<number>
  checkStepDone(task: string, frame: Frame | undefined, elements: readonly UIElement[]): Promise<number>
  checkNeedsReplan(task: string, frame: Frame): Promise<number>
}

export interface ExecAck {
  ok: boolean
  postedAt: number
  error?: string
}

export interface ActionExecutor {
  execute(cmd: ActionCommand): Promise<ExecAck>
  onPointer?(x: number, y: number, label?: string): void
  onFeedback?(kind: string, detail?: string): void
}

export interface PlannerInput {
  task: string
  turn: number
  observation: ObservationDecision
  frame: Frame | undefined
  elements: readonly UIElement[]
  confirmed: readonly string[]
  feedback: readonly string[]
}

export interface PlannerAdapter {
  stream(input: PlannerInput, signal: AbortSignal): AsyncIterable<string>
}

export interface OrchestratorRunResult {
  status: "done" | "max_turns" | "interrupted" | "error"
  summary: string
  turns: number
  plannerCalls: number
  commandsExecuted: number
  instantMatched: boolean
  earlyDoneTriggered: boolean
  replanTriggered: boolean
  replanLatencyMs?: number
  observationModes: ObservationDecision["mode"][]
}

export interface OrchestratorOptions {
  stream: DiveStream
  planner: PlannerAdapter
  executor: ActionExecutor
  decider?: DeciderAdapter
  confirm?: (cmd: ActionCommand, verdict: SafetyVerdict) => Promise<boolean>
  getElements: () => readonly UIElement[]
  getApp?: () => string | undefined
  maxTurns?: number
  earlyDoneThreshold?: number
  settleTimeoutMs?: number
}
