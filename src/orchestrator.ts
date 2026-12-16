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

// POSIX remote-script execution (pipes through wrappers, process substitution, command substitution)
const SHELL_BIN = String.raw`(?:(?:ba|z|da|k|a|c|tc|mk|ya)?sh|fish)\b`
const FETCH_BIN = String.raw`\b(?:curl|wget)\b`
const SHELL_WRAP = String.raw`(?:env|command|exec|nohup|xargs|busybox|nice|setsid|time|stdbuf|timeout|sudo|doas|caffeinate|unbuffer)`
const SHELL_PIPE = String.raw`(?<!\|)(?<!\|\s)\|(?!\|)&?`
const SHELL_TARGET = String.raw`[({]?\s*(?:(?:[\w./-]*/)?${SHELL_WRAP}\b[^|;&()\r\n]*?\s)?(?:(?:[\w./-]*/)?${SHELL_BIN}|\$\{?SHELL\b)`
const SHELL_OPEN = String.raw`(?:\$\(|<\(|(?<![\w\]])=\(|\x60)`
const SHELL_STARTER = String.raw`(?:\b${SHELL_BIN}|\beval\b|\bsource\b|(?:^|(?<=[\s;&|(]))\.(?=\s))`
const REMOTE_SCRIPT_RE = new RegExp(
  `${FETCH_BIN}[^\\r\\n]*?(?:${SHELL_PIPE}|>\\s*>\\()\\s*${SHELL_TARGET}|${SHELL_STARTER}[^;&|\\r\\n]*?${SHELL_OPEN}[^)\\x60\\r\\n]*?${FETCH_BIN}`,
  "i",
)

const DENY_POSIX_SHELL_RE =
  /(rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r|\bsudo\b|\bmkfs\b|\bdd\s+if=|:\(\)\s*\{|\bdiskutil\s+erase|\bcsrutil\s+disable)/i

const DENY_WINDOWS_SHELL_RE =
  /(?:^|[;&|({'\r\n"]|\b(?:cmd|powershell|pwsh)(?:\.exe)?\s+(?:[/-]\w+\s+)*)\s*@?(?:(?:[a-z]:)?[\\/\w.-]*[\\/])?(?:(?:del|erase|rd|rmdir|deltree|diskpart|shutdown|taskkill|bcdedit|cipher\s+\/w|remove-item|ri|rm|clear-disk|initialize-disk|format-volume|remove-partition|remove-volume|stop-computer|restart-computer|stop-process|invoke-expression|iex)(?:\.exe)?(?=[\s/;"']|$)|format(?:\.com|\.exe)?\s+(?:[a-z]:|\/)|sc(?:\.exe)?\s+delete\b|reg(?:\.exe)?\s+(?:delete|import|restore)\b|vssadmin(?:\.exe)?\s+delete\b|(?:powershell|pwsh)(?:\.exe)?\s+(?:-\w+\s+)*-e(?:nc(?:odedcommand)?)?\s)/i

// Invisible Unicode format / zero-width characters used in obfuscated labels
const INVISIBLE_CHARS_RE =
  /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g

// Cyrillic & Greek homoglyphs visually indistinguishable from Latin letters (e.g., "Ѕеnd" -> "Send")
const CONFUSABLE_MAP: Record<string, string> = {
  а: "a", в: "b", е: "e", ё: "e", з: "3", і: "i", ї: "i", ј: "j", к: "k", м: "m", н: "h",
  о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", һ: "h",
  ӏ: "l", α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t",
  υ: "u", χ: "x", ϲ: "c", ϳ: "j",
}
const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLE_MAP).join("")}]`, "g")

// 11-language irreversible/high-risk action floor (EN, ES, FR, DE, PT, RU, AR, HI, ZH-S/T, JA, KO)
const RISKY_EN_RE =
  /\b(send(?:s|ing)?|sent|submit(?:s|ting)?|submissions?|repl(?:y|ies|ying)|forward(?:s|ing)?|publish(?:es|ing)?|post(?:s|ing)?|tweet(?:s|ing)?|delet(?:e|es|ing|ions?)|remov(?:e|es|ing|al)|eras(?:e|es|ing|ure)|trash(?:es|ing)?|empty(?:ing)?\s+(?:the\s+)?trash|permanently|uninstall(?:s|ing)?|drop\s+table|buy(?:s|ing)?|purchas(?:e|es|ing)|pay(?:s|ing)?|payments?|checkout|plac(?:e|es|ing)\s+(?:an?\s+|the\s+|your\s+)?orders?|order\s+now|transfer(?:s|ring)?|wires?|passwords?|passcodes?|passphrases?|credentials?|(?:api|secret|private)\s+keys?|unsubscrib(?:e|es|ing)|sign(?:s|ing)?[\s-]*in|log(?:s|ging)?[\s-]*in|logins?|resend(?:s|ing)?|cvv|credit|bank|cancel(?:s|ing|ling)?\s+(?:my\s+|the\s+|your\s+)?(?:subscriptions?|membership|plan|account|order))\b/i

const RISKY_I18N_BOUNDED_RE =
  /(?<![\p{L}\p{N}_])(envía|enviar|envia|manda|mandar|borra|borrar|elimina|eliminar|compra|comprar|paga|pagar|publica|publicar|transfiere|transferir|suprimir|pago|contraseña|iniciar\s+sesión|envoie|envoyer|supprime|supprimer|efface|effacer|achète|acheter|paie|paye|payer|publie|publier|transfère|transférer|virement|soumettre|retirer|paiement|mot\s+de\s+passe|sende|senden|schicke|schicken|lösche|löschen|kaufe|kaufen|bezahle|bezahlen|zahle|zahlen|veröffentliche|veröffentlichen|überweise|überweisen|absenden|einreichen|entfernen|zahlung|passwort|kennwort|anmelden|einloggen|envie|apague|apagar|exclua|excluir|compre|pague|publique|transfira|senha|pagamento|finalizar\s+compra|отправь|отправить|удали|удалить|купи|купить|оплати|оплатить|опубликуй|опубликовать|переведи|перевести|удаление|оплата|пароль|войти)(?![\p{L}\p{N}_])/iu

const RISKY_I18N_PLAIN_RE =
  /أرسل|ارسل|احذف|امسح|اشتر|ادفع|انشر|حذف|إرسال|ارسال|دفع|شراء|نشر|إزالة|ازالة|حوالة|كلمة المرور|كلمة السر|تسجيل الدخول|भेज|हटा|मिटा|डिलीट|खरीद|भुगतान|सबमिट|पासवर्ड|लॉग इन|लॉगिन|发送|删除|清空|移除|支付|付款|购买|下单|提交|转账|密码|登录|登入|退订|取消订阅|银行卡|验证码|签名|發送|刪除|購買|轉帳|密碼|取消訂閱|送信|送って|削除|購入|支払|投稿|送金|提出|ログイン|サインイン|パスワード|配信停止|注文確定|보내|전송|삭제|구매|결제|게시|송금|제출|로그인|비밀번호|구독\s*취소|주문\s*확정/

// Safe dialog back-out buttons (exempt from inherited dialog risk unless button itself is risky like "Cancel subscription")
const BACKS_OUT_RE =
  /^(cancel|no|not now|don['’]?t\b.*|keep\b.*|close|back|dismiss|never mind|cancelar|cerrar|annuler|fermer|non|abbrechen|schließen|nein|fechar|não|отмена|отменить|закрыть|нет|إلغاء|الغاء|إغلاق|اغلاق|لا|रद्द करें|रद्द|बंद करें|नहीं|取消|关闭|關閉|否|キャンセル|閉じる|いいえ|취소|닫기|아니요|아니오)$/i

const SENSITIVE_FIELD_RE =
  /\b(pass|pwd|login|sign\s*in|account|card|cvv|cvc|iban|bank|secret|token|ssn|email|mail)\b|(?:密码|登录|账号|银行|卡号|安全码|验证码|邮箱)/i

const SAFE_TEXT_ROLES = new Set(["AXTextField", "AXSearchField", "input", "searchbox", "textbox"])
const BROWSER_RE =
  /^(?:google\s+chrome|chromium|chrome|safari|firefox|mozilla\s+firefox|microsoft\s+edge|msedge|edge|arc|brave|vivaldi|opera|zen|orion|waterfox|librewolf|floorp|thorium|duckduckgo|comet|dia)/i

function normalizeForDeny(text: string): string {
  return text
    .replace(/\$\{IFS\}|\$IFS/g, " ")
    .replace(/\\\r?\n/g, " ")
    .replace(/\$'([\w./-]*)'/g, "$1")
    .replace(/(['"])([\w./-]*)\1/g, "$2")
    .replace(/\\(?=[A-Za-z0-9])/g, "")
}

function normalizeSafetyText(text: string): { clean: string; folded: string } {
  const clean = text.replace(INVISIBLE_CHARS_RE, "").normalize("NFKC").trim()
  const folded = clean.toLowerCase().replace(CONFUSABLE_RE, ch => CONFUSABLE_MAP[ch] ?? ch)
  return { clean, folded }
}

function isRiskyText(text: string): boolean {
  if (!text) return false
  const { clean, folded } = normalizeSafetyText(text)
  return (
    RISKY_EN_RE.test(clean) ||
    RISKY_EN_RE.test(folded) ||
    RISKY_I18N_BOUNDED_RE.test(clean) ||
    RISKY_I18N_PLAIN_RE.test(clean)
  )
}

function isSafeBackOut(label: string): boolean {
  const { clean } = normalizeSafetyText(label)
  return Boolean(clean) && BACKS_OUT_RE.test(clean) && !isRiskyText(clean)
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
  platform?: "macos" | "windows" | "linux"
} = {}) {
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

    // 3. Multilingual + confusable-folded risk-word floor (never overridden by fast path or low decider score)
    if (target && isRiskyText(label)) {
      return { action: "confirm", reason: `risky target label: ${label}` }
    }

    // 3b. Risky dialog context inheritance with safe back-out exemption ("Cancel" / "取消" -> allow; "OK" -> confirm)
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

/**
 * Zero-LLM Instant Lane (EN + ZH + ES):
 * Matches unambiguous single-step commands (notch/page/repeat scroll, zoom, tab nav,
 * browser-guarded shortcuts, undo) AND verified AX/DOM-grounded single-target clicks.
 * Every returned command STILL passes through the full SafetyGate.
 */
export function matchInstantAction(
  text: string,
  elements: readonly UIElement[],
  options: {
    width: number
    height: number
    app?: string
    platform?: "macos" | "windows" | "linux"
    lastScroll?: { timeSec: number; dx: number; dy: number }
    nowSec?: number
  },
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
    // 1. CJK shortcuts & repeat scroll (O(1) exact lookup first)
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

  // Latin/ASCII fast dispatch by first word
  const sp = s.indexOf(" ")
  const w0 = (sp === -1 ? s : s.slice(0, sp)).toLowerCase()

  if (w0 === "scroll" || w0 === "page" || w0 === "go" || w0 === "move") {
    const mPageEn = PAGE_EN_RE.exec(s)
    if (mPageEn) {
      const sign = mPageEn[1]!.toLowerCase() === "down" ? 1 : -1
      const pages = mPageEn[2] ? 0.5 : Math.min(10, Math.max(1, WORD_NUM[mPageEn[3]!.toLowerCase()] ?? Number.parseInt(mPageEn[3]!, 10)))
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

  // AX/DOM-grounded single-target click/press (EN), rejecting multi-step phrases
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
