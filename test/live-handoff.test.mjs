import assert from "node:assert/strict"
import test from "node:test"
import { shouldSuggestLive } from "../dist/hybrid.js"
import { shouldSuggestLive as shouldSuggestLiveFromLive } from "../dist/live.js"

test("shouldSuggestLive is re-exported from both @opendive/stream/hybrid and /live", () => {
  assert.equal(shouldSuggestLive, shouldSuggestLiveFromLive)
})

test("never suggests Live when Live API is not configured or already active", () => {
  const unconfigured = shouldSuggestLive({
    instruction: "开启 Live 模式帮我看这个画布",
    liveConfigured: false,
    hasCanvas: true,
    canvasCoverage: 0.8,
    domStallCount: 4,
  })
  assert.equal(unconfigured.suggest, false)
  assert.equal(unconfigured.reason, "live-not-configured")

  const already = shouldSuggestLive({
    instruction: "Turn on live mode",
    liveConfigured: true,
    alreadyLive: true,
  })
  assert.equal(already.suggest, false)
  assert.equal(already.reason, "already-live")
})

test("respects explicit decline phrasing even when user mentions Live", () => {
  for (const instruction of [
    "不要开启 live 模式，用普通模式就好",
    "关闭实时视频流",
    "Don't switch to live mode, stay in DOM mode",
    "Stop live vision",
  ]) {
    const res = shouldSuggestLive({
      instruction,
      liveConfigured: true,
      hasCanvas: true,
      canvasCoverage: 0.6,
      domStallCount: 3,
    })
    assert.equal(res.suggest, false, `Expected no suggestion for: ${instruction}`)
    assert.equal(res.reason, "explicit-decline")
  }
})

test("honors explicit EN/ZH user requests for Live or Full-Duplex mode", () => {
  const zhLive = shouldSuggestLive({
    instruction: "开启 Live 模式帮我调一下这张海报",
    liveConfigured: true,
    declinedInSession: true, // explicit request overrides prior proactive decline
  })
  assert.equal(zhLive.suggest, true)
  assert.equal(zhLive.trigger, "explicit")
  assert.equal(zhLive.recommendedMode, "live")
  assert.equal(zhLive.requiresConfirmation, true)
  assert.equal(zhLive.canAutoStart, false)

  const enAuto = shouldSuggestLive({
    instruction: "Switch to live video mode and check the chart",
    liveConfigured: true,
    allowAutoStartOnExplicit: true,
  })
  assert.equal(enAuto.suggest, true)
  assert.equal(enAuto.trigger, "explicit")
  assert.equal(enAuto.recommendedMode, "live")
  assert.equal(enAuto.canAutoStart, true)
  assert.equal(enAuto.requiresConfirmation, false)

  // Duplex / microphone ALWAYS requires user confirmation even when allowAutoStartOnExplicit is true
  const duplex = shouldSuggestLive({
    instruction: "开启全双工语音边看边说",
    liveConfigured: true,
    allowAutoStartOnExplicit: true,
  })
  assert.equal(duplex.suggest, true)
  assert.equal(duplex.trigger, "explicit")
  assert.equal(duplex.recommendedMode, "duplex")
  assert.equal(duplex.canAutoStart, false)
  assert.equal(duplex.requiresConfirmation, true)
})

test("stays strictly conservative on ordinary DOM pages and single stalls", () => {
  const ordinary = shouldSuggestLive({
    instruction: "Search for flights to Tokyo and sort by cheapest",
    liveConfigured: true,
    domCoverage: 0.95,
    hasCanvas: false,
    domStallCount: 1,
  })
  assert.equal(ordinary.suggest, false)
  assert.equal(ordinary.reason, "standard-agent-sufficient")

  // Merely having a canvas without interactive canvas intent or stalls must NOT nag
  const passiveCanvas = shouldSuggestLive({
    instruction: "Summarize the page title and footer links",
    liveConfigured: true,
    hasCanvas: true,
    canvasCoverage: 0.4,
    domCoverage: 0.85,
  })
  assert.equal(passiveCanvas.suggest, false)
  assert.equal(passiveCanvas.reason, "standard-agent-sufficient")
})

test("proactively suggests Live (always requiring confirmation) on repeated visual stall, large interactive canvas, or live monitoring", () => {
  const stall = shouldSuggestLive({
    instruction: "Click the Dataset 1 legend item",
    liveConfigured: true,
    domStallCount: 2,
    hasCanvas: true,
    allowAutoStartOnExplicit: true,
  })
  assert.equal(stall.suggest, true)
  assert.equal(stall.trigger, "proactive")
  assert.equal(stall.requiresConfirmation, true)
  assert.equal(stall.canAutoStart, false)
  assert.equal(stall.reason, "dom-stall-visual-recovery")
  assert.ok(stall.reasonTextZh.length > 0 && stall.reasonTextEn.length > 0)

  const canvasEdit = shouldSuggestLive({
    instruction: "帮我在画布上调整海报排版并居中标题",
    liveConfigured: true,
    hasCanvas: true,
    canvasCoverage: 0.55,
  })
  assert.equal(canvasEdit.suggest, true)
  assert.equal(canvasEdit.trigger, "proactive")
  assert.equal(canvasEdit.requiresConfirmation, true)
  assert.equal(canvasEdit.reason, "large-canvas-interactive")

  const monitor = shouldSuggestLive({
    instruction: "帮我盯着这个仪表盘的实时状态变化",
    liveConfigured: true,
  })
  assert.equal(monitor.suggest, true)
  assert.equal(monitor.trigger, "proactive")
  assert.equal(monitor.requiresConfirmation, true)
  assert.equal(monitor.reason, "continuous-monitoring-intent")
})

test("enforces proactive anti-nag budget and session decline memory", () => {
  const budgetUsed = shouldSuggestLive({
    instruction: "帮我盯着这个仪表盘的实时状态变化",
    liveConfigured: true,
    proactiveSuggestionsShown: 1,
    maxProactivePerSession: 1,
  })
  assert.equal(budgetUsed.suggest, false)
  assert.equal(budgetUsed.reason, "proactive-budget-exhausted")

  const declined = shouldSuggestLive({
    instruction: "帮我盯着这个仪表盘的实时状态变化",
    liveConfigured: true,
    declinedInSession: true,
  })
  assert.equal(declined.suggest, false)
  assert.equal(declined.reason, "declined-in-session")
})
