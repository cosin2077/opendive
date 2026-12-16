import type { UIElement } from "../perception/types.js"
import type { ActionCommand } from "./types.js"

/** Parse a single line-protocol action emitted by a streaming planner. */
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
