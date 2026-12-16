/**
 * Streaming action orchestrator:
 * - Zero-LLM instant lane + full SafetyGate v2.1
 * - Concurrent safety pre-assessment & ordered line-by-line streaming dispatch
 * - Event-driven mid-stream stale-plan watch via salient DiveStream frames
 * - Speculative early-done overlap with causal waitForSettle()
 */
import type { Frame } from "../core/types.js"
import { matchInstantAction } from "../instant/matcher.js"
import { decideObservation } from "../perception/router.js"
import type { ObservationDecision } from "../perception/types.js"
import { createSafetyGate, elementLabel } from "../safety/gate.js"
import { parseCommandLine } from "./parser.js"
import type { ActionCommand, OrchestratorOptions, OrchestratorRunResult, SafetyVerdict } from "./types.js"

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

      let earlyDonePromise: Promise<number> | undefined
      let holdGate: Promise<void> | undefined
      let releaseHold: (() => void) | undefined
      if (prevTurnMutated && decider) {
        holdGate = new Promise<void>(resolve => {
          releaseHold = resolve
        })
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
        if (salientFrame.id <= baseFrameId || salientFrame.capturedAt <= turnStartedAt) return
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
            await new Promise<void>(resolve => {
              notifyQueue = resolve
            })
          }
          const item = queue[idx++]!
          if (holdGate) await holdGate
          if (turnController.signal.aborted) return

          const { cmd, assessment } = item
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
                enqueue({ cmd, assessment: gate.assess(cmd, elements) })
              }
            }
          }
          if (!turnController.signal.aborted && buf.trim()) {
            const cmd = parseCommandLine(buf, elements)
            if (cmd) {
              enqueue({ cmd, assessment: gate.assess(cmd, elements) })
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
