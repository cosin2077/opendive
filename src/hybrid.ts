/**
 * Hybrid perception engine:
 * 1. Unicode/CJK + English element grounding (AX / DOM tables) with ordinal & role disambiguation
 *    and strict negative rejection so visual-only targets escalate cleanly to OpenDive vision.
 * 2. Cross-modal visual-necessity router (DOM-only vs DOM+crop vs DOM+full vs visual-priority)
 *    using task intent, DOM coverage, and pixel-vs-DOM discrepancy signals.
 */
import type { Rect } from "./index.js"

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

const TEXT_ROLES = new Set([
  "AXTextField",
  "AXTextArea",
  "AXSearchField",
  "AXComboBox",
  "input",
  "textarea",
  "searchbox",
  "textbox",
  "field",
  "combobox",
])

const BUTTON_ROLES = new Set([
  "AXButton",
  "AXMenuButton",
  "AXPopUpButton",
  "AXLink",
  "AXCheckBox",
  "AXRadioButton",
  "AXTab",
  "AXMenuItem",
  "button",
  "link",
  "checkbox",
  "radio",
  "tab",
  "menuitem",
])

const ROW_ROLES = new Set(["AXRow", "AXCell", "row", "listitem", "option"])
const TAB_ROLES = new Set(["AXTab", "AXRadioButton", "tab"])
const LINK_ROLES = new Set(["AXLink", "link"])
const CHECKBOX_ROLES = new Set(["AXCheckBox", "checkbox"])
const MENU_ROLES = new Set(["AXMenuItem", "AXMenuButton", "AXPopUpButton", "AXMenuBarItem", "menuitem"])

const INTERACTIVE_ROLES = new Set([
  ...TEXT_ROLES,
  ...BUTTON_ROLES,
  ...ROW_ROLES,
  "AXMenuBarItem",
  "AXDisclosureTriangle",
  "AXImage",
  "AXStaticText",
])

const EN_ROLE_WORDS: Record<string, Set<string>> = {
  field: TEXT_ROLES,
  box: TEXT_ROLES,
  input: TEXT_ROLES,
  textbox: TEXT_ROLES,
  searchbox: TEXT_ROLES,
  bar: TEXT_ROLES,
  button: BUTTON_ROLES,
  btn: BUTTON_ROLES,
  link: LINK_ROLES,
  checkbox: CHECKBOX_ROLES,
  tab: TAB_ROLES,
  menu: MENU_ROLES,
  row: ROW_ROLES,
}

const ZH_ROLE_SUFFIXES: [string, Set<string>][] = [
  ["输入框", TEXT_ROLES],
  ["文本框", TEXT_ROLES],
  ["搜索框", TEXT_ROLES],
  ["框", TEXT_ROLES],
  ["按钮", BUTTON_ROLES],
  ["标签页", TAB_ROLES],
  ["选项卡", TAB_ROLES],
  ["标签", TAB_ROLES],
  ["链接", LINK_ROLES],
  ["菜单", MENU_ROLES],
  ["复选框", CHECKBOX_ROLES],
]

const EN_ORDINALS: Record<string, number> = {
  first: 1,
  "1st": 1,
  second: 2,
  "2nd": 2,
  third: 3,
  "3rd": 3,
  fourth: 4,
  "4th": 4,
  fifth: 5,
  "5th": 5,
  sixth: 6,
  "6th": 6,
  seventh: 7,
  "7th": 7,
  eighth: 8,
  "8th": 8,
  ninth: 9,
  "9th": 9,
  tenth: 10,
  "10th": 10,
  last: -1,
}

const ZH_DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
}

const EN_STOP = new Set([
  "the",
  "a",
  "an",
  "on",
  "in",
  "of",
  "to",
  "at",
  "for",
  "please",
  "that",
  "this",
  "it",
  "one",
  "item",
  "element",
  "named",
  "called",
  "labeled",
  "with",
  "list",
  "page",
  "screen",
  "window",
  "click",
  "open",
  "press",
  "tap",
])

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g
const LATIN_RE = /[a-z0-9]+/g
const ZH_ORDINAL_RE = /(?:最后(?:一个|一条|一项)?|末(?:个|条)|首个|第([一二两三四五六七八九十]|\d{1,2})(?:个|条|项|行)?)/g
const ZH_STOP_RE = /(?:请|点击|选择|打开|按下|切换到|的|里|中|上|下|个|条|项)/g

function stemLatin(w: string): string {
  return w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w
}

function extractLatin(text: string): string[] {
  const matches = text.toLowerCase().match(LATIN_RE)
  return matches ? matches.map(stemLatin) : []
}

function extractCjkRuns(text: string): string[] {
  return text.match(CJK_RE) ?? []
}

function cjkNgrams(runs: string[]): Set<string> {
  const out = new Set<string>()
  for (const run of runs) {
    if (run.length === 1) {
      out.add(run)
      continue
    }
    for (let i = 0; i < run.length; i++) {
      out.add(run[i]!)
      if (i + 1 < run.length) out.add(run.slice(i, i + 2))
    }
  }
  return out
}

function candidateText(c: UIElement): string {
  return `${c.title ?? ""} ${c.label ?? ""} ${c.placeholder ?? ""} ${c.id ?? ""} ${c.value ?? ""}`
}

function primaryText(c: UIElement): string {
  return `${c.title ?? ""} ${c.label ?? ""} ${c.placeholder ?? ""}`.trim()
}

interface ParsedQuery {
  latinContent: string[]
  cjkContent: string[]
  rawCjk: string
  roles: Set<string> | null
  ordinal: number | undefined
}

function parseQuery(query: string): ParsedQuery {
  let remaining = query.trim()
  let ordinal: number | undefined
  let roles: Set<string> | null = null
  const addRoles = (set: Set<string>) => {
    if (!roles) roles = new Set(set)
    else for (const r of set) roles.add(r)
  }

  // 1. Extract Chinese ordinals before CJK stripping
  remaining = remaining.replace(ZH_ORDINAL_RE, (full, num: string | undefined) => {
    if (full.startsWith("最后") || full.startsWith("末")) ordinal = -1
    else if (full.startsWith("首")) ordinal = 1
    else if (num) ordinal = ZH_DIGITS[num] ?? Number.parseInt(num, 10)
    return " "
  })

  // 2. Extract Chinese role suffixes while preserving semantic stem (e.g. "搜索框" -> stem "搜索" + TEXT_ROLES)
  for (const [suffix, roleSet] of ZH_ROLE_SUFFIXES) {
    if (remaining.includes(suffix)) {
      addRoles(roleSet)
      if (suffix === "搜索框") {
        remaining = remaining.replaceAll(suffix, "搜索 ")
      } else {
        remaining = remaining.replaceAll(suffix, " ")
      }
    }
  }

  // 3. Extract Latin words, English ordinals, and English role words
  const latinRaw = extractLatin(remaining)
  const latinContent: string[] = []
  for (const w of latinRaw) {
    if (w in EN_ORDINALS) {
      ordinal = EN_ORDINALS[w]
      continue
    }
    if (w in EN_ROLE_WORDS) {
      addRoles(EN_ROLE_WORDS[w]!)
      continue
    }
    if (!EN_STOP.has(w)) latinContent.push(w)
  }

  // 4. Clean Chinese stop words and extract CJK content runs
  const cjkCleaned = remaining.replace(ZH_STOP_RE, " ")
  const cjkContent = extractCjkRuns(cjkCleaned)
  const rawCjk = cjkContent.join("")

  return { latinContent, cjkContent, rawCjk, roles, ordinal }
}

function scoreCandidate(q: ParsedQuery, c: UIElement): number {
  if (c.w <= 0 || c.h <= 0) return 0
  const fullText = candidateText(c)
  const prim = primaryText(c)
  const hasLatin = q.latinContent.length > 0
  const hasCjk = q.rawCjk.length > 0

  let textScore = 0
  if (!hasLatin && !hasCjk) {
    textScore = q.roles ? 0.65 : 0
  } else {
    let parts = 0
    let acc = 0

    if (hasLatin) {
      const cw = new Set(extractLatin(fullText))
      let hits = 0
      for (const w of q.latinContent) {
        if (cw.has(w)) {
          hits += 1
        } else {
          for (const x of cw) {
            if (x.length > 2 && (x.startsWith(w) || w.startsWith(x))) {
              hits += 0.9
              break
            }
          }
        }
      }
      acc += hits / q.latinContent.length
      parts++
    }

    if (hasCjk) {
      const candRuns = extractCjkRuns(fullText)
      const candJoined = candRuns.join("")
      if (!candJoined) {
        acc += 0
      } else if (prim.includes(q.rawCjk) || candJoined.includes(q.rawCjk)) {
        // Exact contiguous CJK match gets strong score
        acc += prim === q.rawCjk ? 1.0 : 0.95
      } else {
        // Bigram + unigram coverage with strict requirement to avoid accidental 1-char noise matches
        const candGrams = cjkNgrams(candRuns)
        let bigramTotal = 0
        let bigramHits = 0
        let charTotal = 0
        let charHits = 0
        for (const run of q.cjkContent) {
          for (let i = 0; i < run.length; i++) {
            charTotal++
            if (candGrams.has(run[i]!)) charHits++
            if (i + 1 < run.length) {
              bigramTotal++
              if (candGrams.has(run.slice(i, i + 2))) bigramHits++
            }
          }
        }
        const biScore = bigramTotal > 0 ? bigramHits / bigramTotal : 0
        const chScore = charTotal > 0 ? charHits / charTotal : 0
        // If multi-char CJK query has zero bigram matches, penalize heavily to prevent false positives
        acc += bigramTotal > 0 ? biScore * 0.75 + chScore * 0.25 : chScore
      }
      parts++
    }

    textScore = parts > 0 ? acc / parts : 0
    // Strict negative rejection: if the query specified content words and ZERO matched, never match by role alone
    if (textScore < 0.25) return 0
  }

  let s = textScore
  if (q.roles) {
    s = q.roles.has(c.role) ? s + 0.3 : s * 0.55
  }
  if (c.role === "AXStaticText") s *= 0.8
  else if (!INTERACTIVE_ROLES.has(c.role)) s *= 0.6
  if (c.enabled === false) s *= 0.75
  return Math.min(s, 1.0)
}

/**
 * Match a natural-language UI target (English, Chinese/CJK, or mixed) against an AX/DOM element table.
 * Returns undefined when no element clears the confidence threshold so the caller escalates to vision.
 */
export function matchElement(
  query: string,
  elements: readonly UIElement[],
  threshold = 0.5,
): ElementMatch | undefined {
  const q = parseQuery(query)
  const scored: { s: number; el: UIElement }[] = []
  let best = 0
  for (const el of elements) {
    const s = scoreCandidate(q, el)
    if (s > 0) {
      scored.push({ s, el })
      if (s > best) best = s
    }
  }
  if (scored.length === 0 || best < threshold) return undefined

  let chosen: UIElement | undefined
  let chosenScore = best
  if (q.ordinal === undefined) {
    scored.sort((a, b) => (b.s !== a.s ? b.s - a.s : a.el.y - b.el.y))
    chosen = scored[0]!.el
    chosenScore = scored[0]!.s
  } else {
    const group = scored.filter(x => x.s >= best - 0.15)
    const counts = new Map<string, number>()
    for (const { el } of group) counts.set(el.role, (counts.get(el.role) ?? 0) + 1)
    let bestRole = ""
    let bestRoleCount = -1
    let bestRoleInteractive = false
    for (const [role, count] of counts) {
      const interactive = INTERACTIVE_ROLES.has(role) && role !== "AXStaticText"
      if (count > bestRoleCount || (count === bestRoleCount && interactive && !bestRoleInteractive)) {
        bestRole = role
        bestRoleCount = count
        bestRoleInteractive = interactive
      }
    }
    const ordered = group
      .filter(x => x.el.role === bestRole)
      .map(x => x.el)
      .sort((a, b) => {
        const ry = Math.round(a.y / 8) - Math.round(b.y / 8)
        return ry !== 0 ? ry : a.x - b.x
      })
    if (ordered.length === 0) return undefined
    const idx = q.ordinal === -1 ? ordered.length - 1 : q.ordinal - 1
    if (idx < 0 || idx >= ordered.length) return undefined
    chosen = ordered[idx]!
  }

  return {
    element: chosen,
    x: Math.trunc(chosen.x + chosen.w / 2),
    y: Math.trunc(chosen.y + chosen.h / 2),
    score: chosenScore,
    via: "ax",
  }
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

// Explicit canvas/map/chart-interior operations that require pixel vision even when surrounding toolbar DOM is labeled.
const CANVAS_INTERIOR_RE =
  /\b(draw\s+(?:a|an|the)|sketch|paint|drag\s+(?:from|on|across)|pan\s+(?:the\s+)?map|zoom\s+(?:in|out|into|map)|river|bridge|landmark|on\s+the\s+(?:canvas|map)|inside\s+the\s+canvas|center\s+(?:area\s+)?of\s+the\s+canvas|curve|trend|legend|click\s+(?:directly\s+)?on\s+(?:australia|france|brazil|japan|india|china|africa|europe|country\s+on\s+the\s+map))\b|(?:画一个|绘制|拖拽|在画布上|在地图上|点击地图上的|曲线|趋势图)/i

// Explicit chromatic, icon, or spatial-layout visual requirements (excludes hex-coded DOM labels like #e03131).
const VISUAL_INTENT_RE =
  /\b(red|green|blue|yellow|orange|purple|pink|black|white|gray|grey|color|colour|icon|image|photo|picture|graph|plot|ellipse|circle|rectangle|square|triangle|arrow|badge|dot|logo|avatar|left of|right of|above|below|next to|top[- ]?right|top[- ]?left|bottom[- ]?right|bottom[- ]?left|visual|screenshot|highlight|highlighted|look at|looks like)\b|(?:红色?|绿色?|蓝色?|黄色?|橙色?|紫色?|颜色|图标|图片|图表|地图|画布|椭圆|圆形?|矩形|方块|告警|徽章|红点|左边|右边|左侧|右侧|上方|下方|左上|右上|左下|右下|旁边|视觉|截图)/i

const HEX_COLOR_RE = /#[0-9a-f]{3,6}\b/i

/**
 * Decide whether the current agent step needs OpenDive visual input (and full frame vs ROI crop),
 * or whether structured DOM/AX alone is optimal (0 image tokens, lowest latency).
 */
export function decideObservation(input: ObservationInput): ObservationDecision {
  const {
    instruction,
    domCoverage = 1.0,
    hasCanvas = false,
    pixelDiffRatio = 0,
    domChanged = true,
    cropBelowAreaRatio = 0.25,
    allowCrop = true,
    stalled = false,
  } = input

  // 0. Escalation-on-stall: if the previous action/snapshot stalled without expected progress, attach vision to recover
  if (stalled) {
    return { mode: "dom+full", reason: "stall-escalation" }
  }

  // 1. Low DOM coverage always requires visual priority
  if (domCoverage < 0.5) {
    return { mode: "visual-priority", reason: hasCanvas ? "canvas-surface" : "low-dom-coverage" }
  }

  // 2. Canvas surface: escalate to visual-priority when operating INSIDE the canvas/map or when DOM coverage is moderate.
  // When surrounding controls have high ARIA/DOM coverage (>= 0.85) and the task targets labeled UI controls,
  // stay on DOM-only (with stall-escalation as safety net) instead of uploading heavy canvas tiles.
  if (hasCanvas) {
    if (input.domCoverage === undefined || domCoverage < 0.85 || CANVAS_INTERIOR_RE.test(instruction)) {
      return { mode: "visual-priority", reason: "canvas-interior" }
    }
  }

  // 3. Cross-modal discrepancy: pixels changed noticeably while DOM/AX stayed static
  // (e.g., canvas charts, CSS-only state flips, SVG/color badges, unannounced toasts)
  const crossModalDiscrepancy = pixelDiffRatio >= 0.0005 && domChanged === false
  if (crossModalDiscrepancy) {
    if (allowCrop && pixelDiffRatio < cropBelowAreaRatio) {
      return { mode: "dom+crop", reason: "cross-modal-localized-diff" }
    }
    return { mode: "dom+full", reason: "cross-modal-wide-diff" }
  }

  // 4. Explicit chromatic, spatial, graphical, or icon-based user intent.
  // Exception: when DOM coverage is very high (>= 0.92) and colors are given as explicit DOM hex IDs (e.g. #e03131)
  // without canvas-interior drawing, labeled DOM controls suffice without redundant full-frame uploads.
  if (CANVAS_INTERIOR_RE.test(instruction)) {
    return { mode: "visual-priority", reason: "canvas-interior-intent" }
  }
  if (VISUAL_INTENT_RE.test(instruction)) {
    const hexSpecifiedControlsOnly = domCoverage >= 0.92 && HEX_COLOR_RE.test(instruction) && !CANVAS_INTERIOR_RE.test(instruction)
    if (!hexSpecifiedControlsOnly) {
      if (allowCrop && pixelDiffRatio > 0 && pixelDiffRatio < cropBelowAreaRatio && !domChanged) {
        return { mode: "dom+crop", reason: "visual-intent-localized-diff" }
      }
      return { mode: "dom+full", reason: "visual-intent" }
    }
  }

  // 5. High DOM coverage + structured task -> skip visual payload completely
  return { mode: "dom-only", reason: "structured-dom-sufficient" }
}
