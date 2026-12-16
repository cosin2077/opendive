/**
 * Streaming action orchestrator:
 * - Zero-LLM instant lane (shortcuts + verified AX/DOM-grounded single-target actions)
 * - Strict layered safety gate (hard deny -> confirm combos -> multilingual risk floor -> safe AX fast-path -> decider)
 * - Line-by-line streaming command parser + concurrent safety pre-assessment + ordered dispatch
 * - Event-driven mid-stream stale-plan watch (0ms polling via DiveStream salient frames)
 * - Speculative early-done overlap with causal waitForSettle()
 */
import type { DiveStream, Frame } from "./index.js"
import { decideObservation, matchElement, type ObservationDecision, type UIElement } from "./hybrid.js"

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

const DENY_SHELL_RE =
  /(rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r|\bsudo\b|\bmkfs\b|\bdd\s+if=|:\(\)\s*\{|(?:curl|wget)[^\r\n]*\|\s*(?:ba|z|da|k|a)?sh\b|\bdiskutil\s+erase)/i

const RISKY_LABEL_RE =
  /\b(send|delete|remove|trash|erase|pay|buy|purchase|checkout|order|submit|transfer|wire|sign|password|passwd|cvv|card|credit|bank|secret|token)\b|(?:发送|删除|清空|移除|支付|付款|购买|下单|提交订单|转账|密码|银行卡|验证码|签名)/i

const SENSITIVE_FIELD_RE =
  /\b(pass|pwd|login|sign\s*in|account|card|cvv|cvc|iban|bank|secret|token|ssn|email|mail)\b|(?:密码|登录|账号|银行|卡号|安全码|验证码|邮箱)/i

const SAFE_TEXT_ROLES = new Set(["AXTextField", "AXSearchField", "input", "searchbox", "textbox"])
const BROWSER_RE = /^(?:google\s+chrome|chromium|safari|firefox|mozilla\s+firefox|microsoft\s+edge|edge|arc|brave|vivaldi|opera|zen)/i

function normalizeForDeny(text: string): string {
  return text
    .replace(/\$\{IFS\}|\$IFS/g, " ")
    .replace(/\\\r?\n/g, " ")
    .replace(/(['"])([\w./-]*)\1/g, "$2")
    .replace(/\\(?=[A-Za-z0-9])/g, "")
}

export function elementLabel(el: UIElement | undefined): string {
  if (!el) return ""
  return `${el.title ?? ""} ${el.label ?? ""} ${el.placeholder ?? ""} ${el.id ?? ""}`.trim()
}

export function hitTestElement(x: number, y: number, elements: readonly UIElement[]): UIElement | undefined {
  let best: UIElement | undefined
  let bestArea = Infinity
  for (const el of elements) {
    if (x >= el.x && x < el.x + el.w && y >= el.y && y < el.y + el.h) {
      const area = el.w * el.h
      if (area < bestArea) {
        bestArea = area
        best = el
      }
    }
  }
  return best
}

export function createSafetyGate(options: {
  decider?: DeciderAdapter
  confirm?: (cmd: ActionCommand, verdict: SafetyVerdict) => Promise<boolean>
  riskConfirmThreshold?: number
} = {}) {
  const { decider, confirm, riskConfirmThreshold = 0.6 } = options

  async function assess(cmd: ActionCommand, elements: readonly UIElement[]): Promise<SafetyVerdict> {
    if (cmd.kind === "say" || cmd.kind === "done" || cmd.kind === "scroll" || cmd.kind === "el_focus") {
      return { action: "allow", reason: "non-destructive", fast: true }
    }

    // 1. Hard deny obfuscated destructive shell commands
    if (cmd.kind === "type" || cmd.kind === "el_type") {
      if (DENY_SHELL_RE.test(normalizeForDeny(cmd.text))) {
        return { action: "deny", reason: "destructive shell command blocked" }
      }
      if (/[\r\n]/.test(cmd.text)) {
        return { action: "confirm", reason: "multiline text may submit/send" }
      }
    }

    // 2. Always-confirm destructive or send key combos
    if (cmd.kind === "press") {
      const ks = new Set(cmd.keys.map(k => k.toLowerCase()))
      const isDeleteCombo = (ks.has("cmd") && ks.has("delete")) || (ks.has("shift") && ks.has("forwarddelete"))
      const isSendCombo = (ks.has("cmd") && ks.has("return")) || (ks.has("control") && ks.has("return"))
      if (isDeleteCombo || isSendCombo) {
        return { action: "confirm", reason: "destructive or send shortcut" }
      }
      const isSafeNav =
        ks.size === 2 &&
        (ks.has("cmd") || ks.has("control")) &&
        (["f", "l", "t", "r", "c", "a", "z", "=", "-", "[", "]"].some(k => ks.has(k)))
      if (isSafeNav) {
        return { action: "allow", reason: "safe navigation shortcut", fast: true }
      }
    }

    // Resolve target element for floor & fast-path checks
    const target =
      cmd.kind === "el_press" || cmd.kind === "el_type"
        ? cmd.element
        : cmd.kind === "click"
          ? hitTestElement(cmd.x, cmd.y, elements)
          : undefined

    const label = elementLabel(target)

    // 3. Multilingual risk-word floor (never overridden by fast path or low decider score)
    if (target && RISKY_LABEL_RE.test(label)) {
      return { action: "confirm", reason: `risky target label: ${label}` }
    }

    // 4. Safe AX fast-path: plain single-line typing or focusing an ordinary non-sensitive text/search field
    if (
      (cmd.kind === "el_type" || cmd.kind === "el_press") &&
      target &&
      SAFE_TEXT_ROLES.has(target.role) &&
      label.length > 0 &&
      !SENSITIVE_FIELD_RE.test(label)
    ) {
      return { action: "allow", reason: "safe AX text field fast-path", fast: true }
    }

    // 5. Async decider risk score
    if (decider) {
      const risk = await decider.assessRisk(cmd, target)
      if (risk >= riskConfirmThreshold) {
        return { action: "confirm", reason: `decider risk=${risk.toFixed(2)}`, risk }
      }
      return { action: "allow", reason: `decider risk=${risk.toFixed(2)}`, risk }
    }

    return { action: "allow", reason: "no-decider-default" }
  }

  async function finalize(cmd: ActionCommand, verdict: SafetyVerdict): Promise<SafetyVerdict> {
    if (verdict.action !== "confirm") return verdict
    if (!confirm) return { action: "deny", reason: `unconfirmed: ${verdict.reason}` }
    const ok = await confirm(cmd, verdict)
    return ok ? { ...verdict, action: "allow" } : { action: "deny", reason: `declined: ${verdict.reason}` }
  }

  return { assess, finalize }
}

/**
 * Zero-LLM Instant Lane:
 * Matches unambiguous single-step commands (scroll, browser shortcuts, undo) AND
 * verified AX/DOM-grounded single-target clicks/focuses (EN + ZH).
 * Every returned command STILL passes through the full SafetyGate.
 */
export function matchInstantAction(
  text: string,
  elements: readonly UIElement[],
  options: { width: number; height: number; app?: string; platform?: "macos" | "windows" | "linux" },
): ActionCommand[] | undefined {
  const s = text.trim().replace(/[.!?。！？]+$/, "").trim()
  if (!s || s.includes("\n")) return undefined
  const mod = (options.platform ?? "macos") === "macos" ? "cmd" : "control"
  const cx = Math.floor(options.width / 2)
  const cy = Math.floor(options.height / 2)

  // Scroll
  const mScroll = /^(?:please\s+)?scroll\s+(up|down)(?:\s+(\d+))?$/i.exec(s)
  if (mScroll) {
    const sign = mScroll[1]!.toLowerCase() === "down" ? 1 : -1
    const n = mScroll[2] ? Math.min(30, Math.max(1, Number.parseInt(mScroll[2], 10))) : 3
    const dy = sign * n * 120
    return [{ kind: "scroll", x: cx, y: cy, dx: 0, dy, raw: `scroll ${cx} ${cy} 0 ${dy}` }]
  }

  // Undo (global)
  if (/^(?:undo(?:\s+that)?|撤销)$/i.test(s)) {
    return [{ kind: "press", keys: [mod, "z"], raw: `press ${mod}+z` }]
  }

  // Browser-only shortcuts (never misfire in non-browser apps)
  const isBrowser = Boolean(options.app && BROWSER_RE.test(options.app))
  if (isBrowser) {
    if (/^(?:(?:open\s+)?(?:the\s+)?find(?:\s+bar)?|find\s+on\s+page|页内查找)$/i.test(s)) {
      return [{ kind: "press", keys: [mod, "f"], raw: `press ${mod}+f` }]
    }
    if (/^(?:(?:open\s+)?(?:a\s+)?new\s+tab|新建标签页)$/i.test(s)) {
      return [{ kind: "press", keys: [mod, "t"], raw: `press ${mod}+t` }]
    }
    if (/^(?:reload|refresh)(?:\s+(?:the\s+)?page)?$/i.test(s)) {
      return [{ kind: "press", keys: [mod, "r"], raw: `press ${mod}+r` }]
    }
  }

  // AX/DOM-grounded single-target click/press (EN + ZH), rejecting multi-step phrases ("... and ...", "... then ...")
  if (!/\b(and|then|after|before|into)\b|然后|并且|再/.test(s)) {
    const mClick = /^(?:(?:please\s+)?(?:click|press|tap|open)\s+(?:on\s+)?|点击|按下)(.+)$/i.exec(s)
    if (mClick) {
      const targetDesc = mClick[1]!.trim()
      const hit = matchElement(targetDesc, elements, 0.75)
      if (hit) {
        return [
          {
            kind: "el_press",
            n: hit.element.n,
            element: hit.element,
            raw: `press #${hit.element.n}`,
          },
        ]
      }
    }
  }

  return undefined
}

export function parseCommandLine(rawLine: string, elements: readonly UIElement[]): ActionCommand | undefined {
  const line = rawLine.trim()
  if (!line) return undefined
  const byId = new Map(elements.map(e => [e.n, e]))

  let m: RegExpExecArray | null
  if ((m = /^type\s+#(\d+)\s+"((?:[^"\\]|\\.)*)"$/.exec(line))) {
    const n = Number.parseInt(m[1]!, 10)
    const el = byId.get(n)
    if (!el) return undefined
    return { kind: "el_type", n, element: el, text: m[2]!.replace(/\\"/g, '"'), raw: line }
  }
  if ((m = /^press\s+#(\d+)$/.exec(line))) {
    const n = Number.parseInt(m[1]!, 10)
    const el = byId.get(n)
    if (!el) return undefined
    return { kind: "el_press", n, element: el, raw: line }
  }
  if ((m = /^focus\s+#(\d+)$/.exec(line))) {
    const n = Number.parseInt(m[1]!, 10)
    const el = byId.get(n)
    if (!el) return undefined
    return { kind: "el_focus", n, element: el, raw: line }
  }
  if ((m = /^click\s+(\d+)\s+(\d+)$/.exec(line))) {
    return { kind: "click", x: Number.parseInt(m[1]!, 10), y: Number.parseInt(m[2]!, 10), raw: line }
  }
  if ((m = /^press\s+([a-z0-9_+=-]+)$/i.exec(line))) {
    return { kind: "press", keys: m[1]!.toLowerCase().split("+"), raw: line }
  }
  if ((m = /^type\s+"((?:[^"\\]|\\.)*)"$/.exec(line))) {
    return { kind: "type", text: m[1]!.replace(/\\"/g, '"'), raw: line }
  }
  if ((m = /^scroll\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)$/.exec(line))) {
    return {
      kind: "scroll",
      x: Number.parseInt(m[1]!, 10),
      y: Number.parseInt(m[2]!, 10),
      dx: Number.parseInt(m[3]!, 10),
      dy: Number.parseInt(m[4]!, 10),
      raw: line,
    }
  }
  if ((m = /^say\s+"((?:[^"\\]|\\.)*)"$/.exec(line))) {
    return { kind: "say", text: m[1]!.replace(/\\"/g, '"'), raw: line }
  }
  if ((m = /^done(?:\s+"((?:[^"\\]|\\.)*)")?$/.exec(line))) {
    return { kind: "done", summary: (m[1] ?? "done").replace(/\\"/g, '"'), raw: line }
  }
  return undefined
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

export function createOrchestrator(options: OrchestratorOptions) {
  const {
    stream,
    planner,
    executor,
    decider,
    confirm,
    getElements,
    getApp,
    maxTurns = 6,
    earlyDoneThreshold = 0.8,
    settleTimeoutMs = 1500,
  } = options
  const gate = createSafetyGate({
    ...(decider ? { decider } : {}),
    ...(confirm ? { confirm } : {}),
  })

  // Event-driven salient frame subscription (0ms polling delay!)
  const salientListeners = new Set<(frame: Frame) => void>()
  let pumpStarted = false
  function ensureFramePump() {
    if (pumpStarted) return
    pumpStarted = true
    void (async () => {
      for await (const frame of stream.frames) {
        if (frame.salient) {
          for (const cb of salientListeners) cb(frame)
        }
      }
    })()
  }

  async function run(task: string): Promise<OrchestratorRunResult> {
    ensureFramePump()
    stream.markActive()

    const confirmed: string[] = []
    const feedback: string[] = []
    const observationModes: ObservationDecision["mode"][] = []
    let turns = 0
    let plannerCalls = 0
    let commandsExecuted = 0
    let earlyDoneTriggered = false
    let replanTriggered = false
    let replanLatencyMs: number | undefined

    // 1. Instant Lane (zero LLM latency, full safety gate)
    const elements0 = getElements()
    const frame0 = stream.lastFrame
    const instantCmds = matchInstantAction(task, elements0, {
      width: frame0?.width ?? 1280,
      height: frame0?.height ?? 720,
      ...(getApp?.() ? { app: getApp()! } : {}),
    })
    if (instantCmds) {
      executor.onFeedback?.("status", "instant")
      for (const cmd of instantCmds) {
        if (cmd.kind === "el_press") {
          executor.onPointer?.(
            Math.trunc(cmd.element.x + cmd.element.w / 2),
            Math.trunc(cmd.element.y + cmd.element.h / 2),
            elementLabel(cmd.element),
          )
        } else if (cmd.kind === "scroll") {
          executor.onPointer?.(cmd.x, cmd.y, "scroll")
        }
        const assessed = await gate.assess(cmd, elements0)
        const verdict = await gate.finalize(cmd, assessed)
        if (verdict.action === "deny") {
          return {
            status: "interrupted",
            summary: verdict.reason,
            turns: 0,
            plannerCalls: 0,
            commandsExecuted,
            instantMatched: true,
            earlyDoneTriggered: false,
            replanTriggered: false,
            observationModes,
          }
        }
        const ack = await executor.execute(verdict.fast && cmd.kind === "el_press" ? { ...cmd, axOnly: true } : cmd)
        if (!ack.ok) {
          return {
            status: "error",
            summary: ack.error ?? "instant action failed",
            turns: 0,
            plannerCalls: 0,
            commandsExecuted,
            instantMatched: true,
            earlyDoneTriggered: false,
            replanTriggered: false,
            observationModes,
          }
        }
        commandsExecuted++
        confirmed.push(`${cmd.raw} (ok)`)
      }
      return {
        status: "done",
        summary: "instant action completed",
        turns: 0,
        plannerCalls: 0,
        commandsExecuted,
        instantMatched: true,
        earlyDoneTriggered: false,
        replanTriggered: false,
        observationModes,
      }
    }

    executor.onFeedback?.("status", "thinking")

    let lastMutatedAt: number | undefined
    let prevTurnMutated = false

    while (turns < maxTurns) {
      turns++
      const elements = getElements()
      const frame = stream.lastFrame

      // Speculative early-done overlap: launch stepDone verification concurrently with next planner turn,
      // holding next turn's dispatch until verification resolves.
      let earlyDonePromise: Promise<number> | undefined
      let holdGate: Promise<void> | undefined
      let releaseHold: (() => void) | undefined
      if (prevTurnMutated && decider) {
        holdGate = new Promise<void>(resolve => { releaseHold = resolve })
        earlyDonePromise = decider.checkStepDone(task, frame, elements)
      }
      prevTurnMutated = false

      const obs = decideObservation({
        instruction: task,
        domCoverage: elements.length > 0 ? 1.0 : 0.0,
        hasCanvas: false,
        pixelDiffRatio: frame?.changedAreaRatio ?? 0,
        domChanged: true,
        ...(frame ? { changedRect: frame.changed } : {}),
      })
      observationModes.push(obs.mode)

      const turnController = new AbortController()
      const turnStartedAt = performance.now()
      const baseFrameId = frame?.id ?? 0
      let turnReplanTriggered = false
      const onSalient = (salientFrame: Frame) => {
        // Ignore the initial/pre-turn frame or frames captured before this turn began
        if (salientFrame.id <= baseFrameId || salientFrame.capturedAt <= turnStartedAt) return
        // Ignore expected screen reactions within 1000ms of our own mutating action
        if (lastMutatedAt !== undefined && salientFrame.capturedAt - lastMutatedAt < 1000) return
        const detectedAt = performance.now()
        if (decider) {
          void decider.checkNeedsReplan(task, salientFrame).then(p => {
            if (p >= 0.6 && !turnController.signal.aborted) {
              turnReplanTriggered = true
              replanTriggered = true
              replanLatencyMs = +(performance.now() - detectedAt).toFixed(2)
              feedback.push("Screen changed unexpectedly; replanning from new frame.")
              turnController.abort()
            }
          })
        } else {
          turnReplanTriggered = true
          replanTriggered = true
          replanLatencyMs = +(performance.now() - detectedAt).toFixed(2)
          turnController.abort()
        }
      }
      salientListeners.add(onSalient)

      // Streaming command pipeline: parse on each '\n', assess safety immediately in parallel, dispatch in order
      type QueueItem = { cmd: ActionCommand; assessment: Promise<SafetyVerdict> }
      const queue: QueueItem[] = []
      let notifyQueue: (() => void) | undefined
      let streamFinished = false
      let doneSummary: string | undefined

      const enqueue = (item: QueueItem) => {
        queue.push(item)
        notifyQueue?.()
        notifyQueue = undefined
      }

      const dispatcher = (async () => {
        let idx = 0
        while (true) {
          while (idx >= queue.length) {
            if (streamFinished || turnController.signal.aborted) return
            await new Promise<void>(resolve => { notifyQueue = resolve })
          }
          const item = queue[idx++]!
          if (holdGate) await holdGate
          if (turnController.signal.aborted) return

          const { cmd, assessment } = item
          // Show pointer target immediately while safety check decides (zero delay for visual feedback!)
          if (cmd.kind === "click") {
            executor.onPointer?.(cmd.x, cmd.y)
          } else if (cmd.kind === "el_press" || cmd.kind === "el_type") {
            executor.onPointer?.(
              Math.trunc(cmd.element.x + cmd.element.w / 2),
              Math.trunc(cmd.element.y + cmd.element.h / 2),
              elementLabel(cmd.element),
            )
          } else if (cmd.kind === "say") {
            executor.onFeedback?.("say", cmd.text)
          } else if (cmd.kind === "done") {
            doneSummary = cmd.summary
            continue
          }

          const assessed = await assessment
          const verdict = await gate.finalize(cmd, assessed)
          if (turnController.signal.aborted) return
          if (verdict.action === "deny") {
            confirmed.push(`${cmd.raw} (denied: ${verdict.reason})`)
            turnController.abort()
            return
          }
          const toRun =
            verdict.fast && (cmd.kind === "el_press" || cmd.kind === "el_type") ? { ...cmd, axOnly: true } : cmd
          const ack = await executor.execute(toRun)
          if (!ack.ok) {
            feedback.push(`${cmd.raw} failed: ${ack.error ?? "error"}`)
            turnController.abort()
            return
          }
          commandsExecuted++
          confirmed.push(`${cmd.raw} (ok)`)
          if (cmd.kind !== "say") {
            lastMutatedAt = ack.postedAt
            prevTurnMutated = true
          }
        }
      })()

      plannerCalls++
      const streamTask = (async () => {
        let buf = ""
        try {
          for await (const chunk of planner.stream(
            { task, turn: turns, observation: obs, frame, elements, confirmed, feedback },
            turnController.signal,
          )) {
            if (turnController.signal.aborted) break
            buf += chunk
            let nl: number
            while ((nl = buf.indexOf("\n")) >= 0) {
              const rawLine = buf.slice(0, nl)
              buf = buf.slice(nl + 1)
              const cmd = parseCommandLine(rawLine, elements)
              if (cmd) {
                const assessment = gate.assess(cmd, elements)
                enqueue({ cmd, assessment })
              }
            }
          }
          if (!turnController.signal.aborted && buf.trim()) {
            const cmd = parseCommandLine(buf, elements)
            if (cmd) {
              const assessment = gate.assess(cmd, elements)
              enqueue({ cmd, assessment })
            }
          }
        } finally {
          streamFinished = true
          notifyQueue?.()
          notifyQueue = undefined
        }
      })()

      if (earlyDonePromise) {
        const p = await earlyDonePromise
        if (p >= earlyDoneThreshold) {
          turnController.abort()
          streamFinished = true
          notifyQueue?.()
          notifyQueue = undefined
          releaseHold?.()
          salientListeners.delete(onSalient)
          // Wait only for the local dispatcher (exits immediately on abort); never block on slow remote stream teardown
          void streamTask.catch(() => {})
          await dispatcher
          earlyDoneTriggered = true
          return {
            status: "done",
            summary: `verified complete by early step_done (p=${p.toFixed(2)})`,
            turns: turns - 1,
            plannerCalls: plannerCalls - 1,
            commandsExecuted,
            instantMatched: false,
            earlyDoneTriggered,
            replanTriggered,
            ...(replanLatencyMs !== undefined ? { replanLatencyMs } : {}),
            observationModes,
          }
        }
        releaseHold?.()
      }

      await Promise.allSettled([streamTask, dispatcher])
      salientListeners.delete(onSalient)

      if (turnReplanTriggered) {
        continue
      }

      if (doneSummary !== undefined) {
        if (prevTurnMutated && lastMutatedAt !== undefined) {
          await stream.waitForSettle({ afterCapturedAt: lastMutatedAt, timeoutMs: settleTimeoutMs })
        }
        if (decider && prevTurnMutated) {
          const p = await decider.checkStepDone(task, stream.lastFrame, getElements())
          if (p < 0.5 && turns < maxTurns) {
            feedback.push(`Verifier says task not complete (p=${p.toFixed(2)}). Continue.`)
            continue
          }
        }
        return {
          status: "done",
          summary: doneSummary,
          turns,
          plannerCalls,
          commandsExecuted,
          instantMatched: false,
          earlyDoneTriggered,
          replanTriggered,
          ...(replanLatencyMs !== undefined ? { replanLatencyMs } : {}),
          observationModes,
        }
      }

      if (prevTurnMutated && lastMutatedAt !== undefined) {
        await stream.waitForSettle({ afterCapturedAt: lastMutatedAt, timeoutMs: settleTimeoutMs })
      }
    }

    return {
      status: "max_turns",
      summary: "reached max turns",
      turns,
      plannerCalls,
      commandsExecuted,
      instantMatched: false,
      earlyDoneTriggered,
      replanTriggered,
      ...(replanLatencyMs !== undefined ? { replanLatencyMs } : {}),
      observationModes,
    }
  }

  return { run }
}
