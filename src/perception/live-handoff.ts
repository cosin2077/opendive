/**
 * Conservative, zero-dependency Live-mode handoff policy for Browser & Coding Agents.
 *
 * Design principles:
 * 1. Invisible when Live API is not configured/enabled (zero nag, zero hallucination).
 * 2. Never auto-starts silently on proactive suggestions — always requires user confirmation.
 * 3. Respects user declines and caps proactive hints per conversation (default 1).
 * 4. Honors explicit user requests ("turn on Live", "开启 Live 模式"), while keeping
 *    microphone/duplex activation gated behind an explicit user gesture.
 */
import type { LiveHandoffDecision, LiveHandoffInput } from "./types.js"

const NEGATED_LIVE_RE =
  /\b(don'?t|do\s+not|never|stop|exit|close|disable|turn\s+off|leave|quit|no)\b[^.!?\n]{0,28}\b(live|duplex|video\s+stream|real[- ]?time\s+vision)\b|(?:不要|不用|别|关闭|退出|停止|取消|关掉)[^，。！？\n]{0,12}(?:live|实时视频|视频流|双工)/i

const EXPLICIT_DUPLEX_RE =
  /\b(enable|start|open|switch\s+to|turn\s+on|use)\b[^.!?\n]{0,24}\b(duplex|full[- ]?duplex|live\s+voice|voice\s+live)\b|(?:开启|打开|切到|切换(?:到|为)?|启用|使用)[^，。！？\n]{0,10}(?:全双工|双工语音|duplex|语音\s*live|边看边说)/i

const EXPLICIT_LIVE_RE =
  /\b(enable|start|open|switch\s+to|turn\s+on|enter|launch|use)\b[^.!?\n]{0,24}\b(live\s+mode|live\s+vision|live\s+video|live\s+stream|gemini\s+live|video\s+stream\s+mode)\b|(?:开启|打开|切到|切换(?:到|为)?|启用|进入|用)[^，。！？\n]{0,10}(?:live\s*模式|live\s*视频|实时视频流|实时视觉模式|视频流模式|gemini\s*live)/i

const CONTINUOUS_MONITOR_RE =
  /\b(watch\s+(?:this|the)\s+(?:screen|page|chart|dashboard|progress)|monitor\s+(?:this|the)\s+(?:screen|page|dashboard|chart|status)\s+(?:in\s+)?real[- ]?time|keep\s+watching\s+(?:the\s+)?(?:screen|page|status|progress)|talk\s+while\s+(?:looking|watching))\b|(?:实时盯住|帮我盯着|持续盯屏|实时监控(?:这个|当前)?(?:画面|页面|仪表盘|进度|变化)|边看边聊|边画边聊|持续看(?:着)?屏幕)/i

const CANVAS_INTERACTIVE_RE =
  /\b(draw\s+(?:a|an|the)|sketch|paint|drag\s+(?:from|on|across)|pan\s+(?:the\s+)?map|zoom\s+(?:in|out|into|map)|poster|figma|whiteboard|chart\s+legend|click\s+(?:on\s+)?(?:the\s+)?(?:canvas|map|legend|pin|marker))\b|(?:画一个|绘制|涂鸦|拖拽|调整海报|海报排版|在画布上|在地图上|点击地图|图表图例|画板|白板)/i

function noHandoff(reason: LiveHandoffDecision["reason"]): LiveHandoffDecision {
  return {
    suggest: false,
    trigger: "none",
    recommendedMode: "live",
    requiresConfirmation: true,
    canAutoStart: false,
    reason,
    reasonTextEn: "",
    reasonTextZh: "",
  }
}

/**
 * Conservatively decide whether an agent should offer or hand off to Live video mode.
 *
 * Hosts should ONLY expose Live handoff tools to their LLM when `liveConfigured === true`.
 */
export function shouldSuggestLive(input: LiveHandoffInput): LiveHandoffDecision {
  const {
    instruction,
    liveConfigured,
    alreadyLive = false,
    declinedInSession = false,
    proactiveSuggestionsShown = 0,
    maxProactivePerSession = 1,
    domStallCount = 0,
    stallThreshold = 2,
    domCoverage = 1,
    hasCanvas = false,
    canvasCoverage = 0,
    pixelDiffRatio = 0,
    domChanged = true,
    allowAutoStartOnExplicit = false,
  } = input

  if (!liveConfigured) return noHandoff("live-not-configured")
  if (alreadyLive) return noHandoff("already-live")

  const text = (instruction ?? "").trim()

  // 0. Explicit decline / turn-off phrasing always wins
  if (text && NEGATED_LIVE_RE.test(text)) {
    return noHandoff("explicit-decline")
  }

  // 1. Explicit user request in chat (honored even if an earlier proactive hint was declined)
  if (text && EXPLICIT_DUPLEX_RE.test(text)) {
    return {
      suggest: true,
      trigger: "explicit",
      recommendedMode: "duplex",
      requiresConfirmation: true,
      canAutoStart: false,
      reason: "explicit-duplex-request",
      reasonTextEn: "You asked to switch to Full-Duplex voice + video Live mode. Confirm to share this tab and enable audio.",
      reasonTextZh: "你要求开启全双工语音 + 视频 Live 模式。请点击确认以共享当前标签页并授权语音。",
    }
  }

  if (text && EXPLICIT_LIVE_RE.test(text)) {
    const canAutoStart = Boolean(allowAutoStartOnExplicit)
    return {
      suggest: true,
      trigger: "explicit",
      recommendedMode: "live",
      requiresConfirmation: !canAutoStart,
      canAutoStart,
      reason: "explicit-user-request",
      reasonTextEn: "Ready to switch to Live video mode for this tab and continue your request.",
      reasonTextZh: "已准备好为当前标签页开启 Live 实时视频流模式，并继续执行你的指令。",
    }
  }

  // 2. Proactive suggestion guardrails — strictly opt-in, never auto-start, capped per session
  if (declinedInSession) return noHandoff("declined-in-session")
  if (proactiveSuggestionsShown >= maxProactivePerSession) {
    return noHandoff("proactive-budget-exhausted")
  }

  // 2a. Explicit continuous screen-watching / real-time monitoring intent
  if (text && CONTINUOUS_MONITOR_RE.test(text)) {
    return {
      suggest: true,
      trigger: "proactive",
      recommendedMode: "live",
      requiresConfirmation: true,
      canAutoStart: false,
      reason: "continuous-monitoring-intent",
      reasonTextEn: "This task asks to watch live screen changes continuously. Switch to Live video mode?",
      reasonTextZh: "当前任务需要持续观察屏幕实时变化，是否开启 Live 实时视频流模式以更高效地完成？",
    }
  }

  // 2b. Repeated DOM stall with visual opacity or silent pixel discrepancy
  const silentVisualChange = pixelDiffRatio >= 0.0005 && domChanged === false
  const visuallyOpaque = hasCanvas || domCoverage < 0.75 || silentVisualChange
  if (domStallCount >= stallThreshold && visuallyOpaque) {
    return {
      suggest: true,
      trigger: "proactive",
      recommendedMode: "live",
      requiresConfirmation: true,
      canAutoStart: false,
      reason: "dom-stall-visual-recovery",
      reasonTextEn: `Standard DOM steps stalled ${domStallCount} times on a visual area. Switch to Live video mode to see and interact directly?`,
      reasonTextZh: `普通 DOM 操作在视觉区域已连续受阻 ${domStallCount} 次，是否切换为 Live 实时视频流模式直接看屏操作？`,
    }
  }

  // 2c. Large canvas/map/editor surface paired with explicit interactive canvas intent
  const largeVisualSurface = canvasCoverage >= 0.25 || (hasCanvas && domCoverage < 0.5)
  if (largeVisualSurface && text && CANVAS_INTERACTIVE_RE.test(text)) {
    return {
      suggest: true,
      trigger: "proactive",
      recommendedMode: "live",
      requiresConfirmation: true,
      canAutoStart: false,
      reason: "large-canvas-interactive",
      reasonTextEn: "This page is dominated by a canvas or visual editor. Switch to Live video mode for faster direct visual control?",
      reasonTextZh: "当前页面核心为画布/地图等视觉交互区域，是否开启 Live 实时视频流模式以获得更流畅的直接视觉操控？",
    }
  }

  // 3. Default conservative stance: keep standard agent mode
  return noHandoff("standard-agent-sufficient")
}
