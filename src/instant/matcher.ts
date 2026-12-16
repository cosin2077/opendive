/**
 * Zero-LLM Instant Lane (EN + ZH + ES):
 * Matches unambiguous single-step commands (notch/page/repeat scroll, zoom, tab nav,
 * browser-guarded shortcuts, undo) AND verified AX/DOM-grounded single-target clicks.
 * Every returned command STILL passes through SafetyGate.
 */
import type { ActionCommand } from "../orchestration/types.js"
import { matchElement } from "../perception/grounding.js"
import type { UIElement } from "../perception/types.js"
import { BROWSER_RE } from "../safety/rules.js"

const WORD_NUM: Record<string, number> = {
  a: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
  一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5,
}
const INSTANT_POLITE_PREFIX_RE = /^(?:(?:please|can you|could you)\s+|请|帮我)/i
const INSTANT_POLITE_SUFFIX_RE = /\s+please$/i
const INSTANT_TRAIL_PUNCT_RE = /[.!?。！？]+$/
const PAGE_EN_RE =
  /^(?:scroll|go|move)\s+(up|down)\s+(?:by\s+)?(?:(half)\s+(?:a\s+|of\s+a\s+)?|(a|one|two|three|four|five|\d{1,2})\s+(?:full\s+|whole\s+|entire\s+)?)(?:page|screen)s?$/i
const PAGE_KEY_RE = /^page\s+(up|down)$/i
const PAGE_ZH_RE = /^向(上|下)(?:滚|翻)动?(半|一|两|二|三|四|五|\d{1,2})?(?:个)?(?:整)?(?:页|屏)$/u
const SCROLL_EN_RE =
  /^scroll\s+(up|down)(?:\s+(?:by\s+)?(\d{1,2})(?:\s+(?:times|notches|steps|lines))?|\s+(a\s+(?:little\s+)?bit|a\s+little|a\s+lot|more))?$/i
const SCROLL_ZH_RE = /^向(上|下)滚(?:动)?(?:\s*(\d{1,2})\s*(?:次|格|行)?)?$/u
const ANOTHER_PAGE_EN_RE = /^(?:another|one\s+more|next)\s+(?:full\s+)?(?:page|screen)$/i
const REPEAT_SAME_EN_RE = /^(?:again|once\s+more|one\s+more\s+time|keep\s+going|keep\s+scrolling|scroll\s+more|more)$/i
const REPEAT_HALF_EN_RE = /^(?:a\s+)?(?:little|tiny|bit|wee)(?:\s+bit)?\s+more$/i
const UNDO_RE = /^(?:undo(?:\s+(?:that|it|this))?|deshac(?:er|e)(?:\s+eso)?)$/i
const ZOOM_EN_RE = /^zoom\s+(in|out)$/i
const NEXT_TAB_EN_RE = /^(?:(?:go|switch)\s+to\s+)?(?:the\s+)?next\s+tab$/i
const PREV_TAB_EN_RE = /^(?:(?:go|switch)\s+to\s+)?(?:the\s+)?(?:previous|prev)\s+tab$/i
const FIND_EN_RE =
  /^(?:find|find\s+(?:on|in)\s+(?:this\s+|the\s+)?page|(?:open|show)\s+(?:the\s+)?find(?:\s+bar)?|search\s+(?:on\s+)?(?:this|the)\s+page|buscar\s+en\s+(?:la|esta)\s+p[aá]gina)$/i
const NEW_TAB_EN_RE = /^(?:(?:open\s+)?(?:a\s+)?new\s+tab|(?:abr[ea]\s+)?(?:una\s+)?nueva\s+pesta[nñ]a)$/i
const RELOAD_EN_RE =
  /^(?:(?:reload|refresh)(?:\s+(?:the|this)\s+page)?|(?:recarga|recargar|actualiza|actualizar)(?:\s+(?:la|esta)\s+p[aá]gina)?)$/i
const BACK_EN_RE = /^(?:(?:go\s+)?back|go\s+back\s+a\s+page|(?:ir\s+)?atr[aá]s|volver(?:\s+atr[aá]s)?)$/i
const FWD_EN_RE = /^(?:go\s+forward|(?:ir\s+)?adelante|avanzar)$/i
const MULTI_STEP_EN_RE = /\b(?:and|then|after|before|into|until|while)\b/i
const MULTI_STEP_ZH_RE = /然后|并且|接着|再|并/
const CLICK_EN_RE = /^(?:click|press|tap|toggle|check|uncheck|open|switch\s+to)\s+(?:on\s+)?(.+)$/i
const CLICK_ZH_RE = /^(?:点击|按下|勾选|打开|切换到)(.+)$/
const REPEAT_WINDOW_SEC = 15

export interface InstantMatchOptions {
  width: number
  height: number
  app?: string
  platform?: "macos" | "windows" | "linux"
  lastScroll?: { timeSec: number; dx: number; dy: number }
  nowSec?: number
}

export function matchInstantAction(
  text: string,
  elements: readonly UIElement[],
  options: InstantMatchOptions,
): ActionCommand[] | undefined {
  if (typeof text !== "string" || text.includes("\n")) return undefined
  let s = text.trim()
  if (!s) return undefined
  if (INSTANT_TRAIL_PUNCT_RE.test(s)) s = s.replace(INSTANT_TRAIL_PUNCT_RE, "").trim()
  if (INSTANT_POLITE_PREFIX_RE.test(s)) s = s.replace(INSTANT_POLITE_PREFIX_RE, "").trim()
  if (INSTANT_POLITE_SUFFIX_RE.test(s)) s = s.replace(INSTANT_POLITE_SUFFIX_RE, "").trim()
  if (!s) return undefined

  const isMac = (options.platform ?? "macos") === "macos"
  const mod = isMac ? "cmd" : "control"
  const cx = Math.floor(options.width / 2)
  const cy = Math.floor(options.height / 2)
  const pagePx = Math.max(120, Math.round(options.height * 0.85))
  const makeScroll = (dx: number, dy: number): ActionCommand[] => [
    { kind: "scroll", x: cx, y: cy, dx, dy, raw: `scroll ${cx} ${cy} ${dx} ${dy}` },
  ]
  const isBrowser = Boolean(options.app && BROWSER_RE.test(options.app))
  const ls = options.lastScroll
  const freshRepeat = Boolean(
    ls &&
      (() => {
        const dt = (options.nowSec ?? Date.now() / 1000) - ls.timeSec
        return dt >= 0 && dt <= REPEAT_WINDOW_SEC
      })(),
  )

  // Fast script dispatch: CJK vs Latin/ASCII avoids testing irrelevant regex banks
  if (s.charCodeAt(0) >= 0x2e80) {
    if (s === "撤销") return [{ kind: "press", keys: [mod, "z"], raw: `press ${mod}+z` }]
    if (s === "放大") return [{ kind: "press", keys: [mod, "="], raw: `press ${mod}+=` }]
    if (s === "缩小") return [{ kind: "press", keys: [mod, "-"], raw: `press ${mod}+-` }]
    if (s === "再来一页" || s === "再翻一页") {
      return makeScroll(0, freshRepeat && ls && ls.dy !== 0 ? Math.sign(ls.dy) * pagePx : pagePx)
    }
    if (freshRepeat && ls) {
      if (s === "再来一次" || s === "继续滚动" || s === "再滚一下") return makeScroll(ls.dx, ls.dy)
      if (s === "再滚一点" || s === "多滚一点") {
        const half = (v: number) => (v === 0 ? 0 : Math.sign(v) * Math.max(60, Math.round(Math.abs(v) / 2)))
        return makeScroll(half(ls.dx), half(ls.dy))
      }
    }
    if (isBrowser) {
      if (s === "下一个标签页" || s === "切换下一个标签页" || s === "切换到下一个标签页") {
        return [{ kind: "press", keys: ["control", "tab"], raw: "press control+tab" }]
      }
      if (s === "上一个标签页" || s === "切换上一个标签页" || s === "切换到上一个标签页") {
        return [{ kind: "press", keys: ["control", "shift", "tab"], raw: "press control+shift+tab" }]
      }
      if (s === "页内查找" || s === "页面查找") return [{ kind: "press", keys: [mod, "f"], raw: `press ${mod}+f` }]
      if (s === "新建标签页") return [{ kind: "press", keys: [mod, "t"], raw: `press ${mod}+t` }]
      if (s === "刷新" || s === "刷新页面" || s === "刷新当前页面") {
        return [{ kind: "press", keys: [mod, "r"], raw: `press ${mod}+r` }]
      }
      if (s === "返回" || s === "返回上一页" || s === "后退") {
        const keys = isMac ? ["cmd", "["] : ["alt", "left"]
        return [{ kind: "press", keys, raw: `press ${keys.join("+")}` }]
      }
      if (s === "前进") {
        const keys = isMac ? ["cmd", "]"] : ["alt", "right"]
        return [{ kind: "press", keys, raw: `press ${keys.join("+")}` }]
      }
    }
    if (s.charCodeAt(0) === 0x5411 /* 向 */) {
      const mPageZh = PAGE_ZH_RE.exec(s)
      if (mPageZh) {
        const sign = mPageZh[1] === "下" ? 1 : -1
        const amt = mPageZh[2]
        const pages = amt === "半" ? 0.5 : amt ? Math.min(10, Math.max(1, WORD_NUM[amt] ?? Number.parseInt(amt, 10))) : 1
        return makeScroll(0, Math.round(sign * pages * pagePx))
      }
      const mScrollZh = SCROLL_ZH_RE.exec(s)
      if (mScrollZh) {
        const sign = mScrollZh[1] === "下" ? 1 : -1
        const n = mScrollZh[2] ? Math.min(30, Math.max(1, Number.parseInt(mScrollZh[2], 10))) : 3
        return makeScroll(0, sign * n * 120)
      }
    }
    if (!MULTI_STEP_ZH_RE.test(s)) {
      const mClickZh = CLICK_ZH_RE.exec(s)
      if (mClickZh) {
        const hit = matchElement(mClickZh[1]!.trim(), elements, 0.75)
        if (hit) {
          return [{ kind: "el_press", n: hit.element.n, element: hit.element, raw: `press #${hit.element.n}` }]
        }
      }
    }
    return undefined
  }

  const sp = s.indexOf(" ")
  const w0 = (sp === -1 ? s : s.slice(0, sp)).toLowerCase()

  if (w0 === "scroll" || w0 === "page" || w0 === "go" || w0 === "move") {
    const mPageEn = PAGE_EN_RE.exec(s)
    if (mPageEn) {
      const sign = mPageEn[1]!.toLowerCase() === "down" ? 1 : -1
      const pages = mPageEn[2]
        ? 0.5
        : Math.min(10, Math.max(1, WORD_NUM[mPageEn[3]!.toLowerCase()] ?? Number.parseInt(mPageEn[3]!, 10)))
      return makeScroll(0, Math.round(sign * pages * pagePx))
    }
    if (w0 === "page") {
      const mPageKey = PAGE_KEY_RE.exec(s)
      if (mPageKey) return makeScroll(0, (mPageKey[1]!.toLowerCase() === "down" ? 1 : -1) * pagePx)
    }
    if (w0 === "scroll") {
      const mScrollEn = SCROLL_EN_RE.exec(s)
      if (mScrollEn) {
        const sign = mScrollEn[1]!.toLowerCase() === "down" ? 1 : -1
        const qual = mScrollEn[3]?.toLowerCase()
        const n = mScrollEn[2]
          ? Math.min(30, Math.max(1, Number.parseInt(mScrollEn[2], 10)))
          : qual === "a lot"
            ? 6
            : qual?.includes("little")
              ? 1
              : 3
        return makeScroll(0, sign * n * 120)
      }
      if (freshRepeat && ls && REPEAT_SAME_EN_RE.test(s)) return makeScroll(ls.dx, ls.dy)
    }
  }

  if (w0 === "another" || w0 === "one" || w0 === "next") {
    if (ANOTHER_PAGE_EN_RE.test(s)) {
      return makeScroll(0, freshRepeat && ls && ls.dy !== 0 ? Math.sign(ls.dy) * pagePx : pagePx)
    }
  }
  if (freshRepeat && ls) {
    if (REPEAT_SAME_EN_RE.test(s)) return makeScroll(ls.dx, ls.dy)
    if (REPEAT_HALF_EN_RE.test(s)) {
      const half = (v: number) => (v === 0 ? 0 : Math.sign(v) * Math.max(60, Math.round(Math.abs(v) / 2)))
      return makeScroll(half(ls.dx), half(ls.dy))
    }
  }

  if (w0 === "undo" || w0 === "deshacer" || w0 === "deshace") {
    if (UNDO_RE.test(s)) return [{ kind: "press", keys: [mod, "z"], raw: `press ${mod}+z` }]
  }
  if (w0 === "zoom") {
    const mZoom = ZOOM_EN_RE.exec(s)
    if (mZoom) {
      const key = mZoom[1]!.toLowerCase() === "out" ? "-" : "="
      return [{ kind: "press", keys: [mod, key], raw: `press ${mod}+${key}` }]
    }
  }

  if (isBrowser) {
    if (NEXT_TAB_EN_RE.test(s)) return [{ kind: "press", keys: ["control", "tab"], raw: "press control+tab" }]
    if (PREV_TAB_EN_RE.test(s)) return [{ kind: "press", keys: ["control", "shift", "tab"], raw: "press control+shift+tab" }]
    if (FIND_EN_RE.test(s)) return [{ kind: "press", keys: [mod, "f"], raw: `press ${mod}+f` }]
    if (NEW_TAB_EN_RE.test(s)) return [{ kind: "press", keys: [mod, "t"], raw: `press ${mod}+t` }]
    if (RELOAD_EN_RE.test(s)) return [{ kind: "press", keys: [mod, "r"], raw: `press ${mod}+r` }]
    if (BACK_EN_RE.test(s)) {
      const keys = isMac ? ["cmd", "["] : ["alt", "left"]
      return [{ kind: "press", keys, raw: `press ${keys.join("+")}` }]
    }
    if (FWD_EN_RE.test(s)) {
      const keys = isMac ? ["cmd", "]"] : ["alt", "right"]
      return [{ kind: "press", keys, raw: `press ${keys.join("+")}` }]
    }
  }

  if (!MULTI_STEP_EN_RE.test(s)) {
    const mClick = CLICK_EN_RE.exec(s)
    if (mClick) {
      const hit = matchElement(mClick[1]!.trim(), elements, 0.75)
      if (hit) {
        return [{ kind: "el_press", n: hit.element.n, element: hit.element, raw: `press #${hit.element.n}` }]
      }
    }
  }

  return undefined
}
