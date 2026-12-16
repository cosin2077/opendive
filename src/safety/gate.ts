import type { ActionCommand, DeciderAdapter, SafetyVerdict } from "../orchestration/types.js"
import type { UIElement } from "../perception/types.js"
import { normalizeForDeny, normalizeSafetyText } from "./normalize.js"
import {
  DENY_POSIX_SHELL_RE,
  DENY_WINDOWS_SHELL_RE,
  REMOTE_SCRIPT_RE,
  SAFE_TEXT_ROLES,
  SENSITIVE_FIELD_RE,
  isRiskyText,
  isSafeBackOut,
} from "./rules.js"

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

export interface SafetyGateOptions {
  decider?: DeciderAdapter
  confirm?: (cmd: ActionCommand, verdict: SafetyVerdict) => Promise<boolean>
  riskConfirmThreshold?: number
  platform?: "macos" | "windows" | "linux"
}

export function createSafetyGate(options: SafetyGateOptions = {}) {
  const { decider, confirm, riskConfirmThreshold = 0.6, platform = "macos" } = options

  async function assess(cmd: ActionCommand, elements: readonly UIElement[]): Promise<SafetyVerdict> {
    if (cmd.kind === "say" || cmd.kind === "done" || cmd.kind === "scroll" || cmd.kind === "el_focus") {
      return { action: "allow", reason: "non-destructive", fast: true }
    }

    // 1. Hard deny obfuscated destructive shell commands (POSIX + Windows)
    if (cmd.kind === "type" || cmd.kind === "el_type") {
      const norm = normalizeForDeny(cmd.text)
      if (
        DENY_POSIX_SHELL_RE.test(norm) ||
        REMOTE_SCRIPT_RE.test(norm) ||
        (platform === "windows" && DENY_WINDOWS_SHELL_RE.test(norm))
      ) {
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
        ["f", "l", "t", "r", "c", "a", "z", "=", "-", "[", "]"].some(k => ks.has(k))
      if (isSafeNav) {
        return { action: "allow", reason: "safe navigation shortcut", fast: true }
      }
    }

    const target =
      cmd.kind === "el_press" || cmd.kind === "el_type"
        ? cmd.element
        : cmd.kind === "click"
          ? hitTestElement(cmd.x, cmd.y, elements)
          : undefined

    const label = elementLabel(target)

    // 3. Multilingual + confusable-folded risk-word floor
    if (target && isRiskyText(label)) {
      return { action: "confirm", reason: `risky target label: ${label}` }
    }

    // 3b. Risky dialog context inheritance with safe back-out exemption
    if (target?.dialog && isRiskyText(target.dialog)) {
      if (isSafeBackOut(label)) {
        return { action: "allow", reason: "safe dialog back-out", fast: true }
      }
      return { action: "confirm", reason: `risky dialog context: ${target.dialog.slice(0, 60)}` }
    }

    // 4. Safe AX fast-path: plain single-line typing or focusing an ordinary non-sensitive text/search field
    if (
      (cmd.kind === "el_type" || cmd.kind === "el_press") &&
      target &&
      SAFE_TEXT_ROLES.has(target.role) &&
      label.length > 0 &&
      !SENSITIVE_FIELD_RE.test(normalizeSafetyText(label).clean)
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
