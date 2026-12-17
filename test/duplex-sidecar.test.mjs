import assert from "node:assert/strict"
import test from "node:test"
import {
  createDuplexVisionSidecar,
  DUPLEX_VISION_TOOL_DEFINITIONS,
  resolveLiveInteractionsUrls,
  validateDuplexVisionConfig,
} from "../dist/sidecar.js"

function makePixels(width, height, rgba = [240, 240, 240, 255]) {
  const buf = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0]
    buf[i + 1] = rgba[1]
    buf[i + 2] = rgba[2]
    buf[i + 3] = rgba[3]
  }
  return { width, height, rgba: buf }
}

function createFakeSocketHarness(replyFactory) {
  const sent = []
  const listeners = new Map()
  const emit = (type, payload) => {
    for (const fn of listeners.get(type) ?? []) fn(payload)
  }
  const socket = {
    readyState: 1,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    send(raw) {
      const parsed = JSON.parse(raw)
      sent.push(parsed)
      if (parsed.event_type === "interaction.connect") {
        queueMicrotask(() => emit("message", { data: JSON.stringify({ event_type: "interaction.connected" }) }))
      } else if (parsed.event_type === "input") {
        const reply = replyFactory(parsed, sent)
        queueMicrotask(() => {
          emit("message", {
            data: JSON.stringify({
              event_type: "output.transcript.start",
              transcript_id: "t1",
              source: "model",
            }),
          })
          emit("message", {
            data: JSON.stringify({
              event_type: "output.transcript.delta",
              transcript_id: "t1",
              text: reply,
            }),
          })
          emit("message", {
            data: JSON.stringify({
              event_type: "usage_update",
              total_tokens: 312,
            }),
          })
          emit("message", {
            data: JSON.stringify({
              event_type: "interaction.status_update",
              status: "idle",
            }),
          })
        })
      }
    },
    close() {
      socket.readyState = 3
    },
  }
  return { socket, sent }
}

function createFakeFetch() {
  const calls = []
  const fakeFetch = async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).endsWith("/interactions")) {
      return new Response(JSON.stringify({ id: "int_sidecar_1", model: "gemini-live-1", status: "idle" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }
    if (String(url).includes("/auth_tokens")) {
      return new Response(JSON.stringify({ auth_token: "auth_tokens/ephemeral-test" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }
    return new Response("not found", { status: 404 })
  }
  return { fakeFetch, calls }
}

test("validateDuplexVisionConfig enforces Gemini-only key and friendly bilingual messages", () => {
  const badProvider = validateDuplexVisionConfig({ provider: "openai", apiKey: "sk-123" })
  assert.equal(badProvider.valid, false)
  assert.equal(badProvider.code, "unsupported_provider")
  assert.match(badProvider.messageZh, /仅支持 Google Gemini API Key/)

  const missingKey = validateDuplexVisionConfig({ provider: "gemini", apiKey: "   " })
  assert.equal(missingKey.valid, false)
  assert.equal(missingKey.code, "missing_api_key")

  const duplexText = validateDuplexVisionConfig({
    provider: "gemini",
    apiKey: "AIzaSyTest",
    model: "gemini-live-duplex-1",
    requiresTextQueries: true,
  })
  assert.equal(duplexText.valid, false)
  assert.equal(duplexText.code, "duplex_text_unsupported")

  const ok = validateDuplexVisionConfig({ provider: "gemini", apiKey: "AIzaSyTest", model: "gemini-live-1" })
  assert.equal(ok.valid, true)
})

test("resolveLiveInteractionsUrls handles default, custom HTTPS proxy, and direct WSS", () => {
  const def = resolveLiveInteractionsUrls()
  assert.equal(def.baseUrl, "https://generativelanguage.googleapis.com/v1beta")
  assert.equal(def.wsUrl, "wss://generativelanguage.googleapis.com/v1beta/interactions/live")

  const proxy = resolveLiveInteractionsUrls("https://proxy.example.com/google/")
  assert.equal(proxy.baseUrl, "https://proxy.example.com/google/v1beta")
  assert.equal(proxy.wsUrl, "wss://proxy.example.com/google/v1beta/interactions/live")

  const wss = resolveLiveInteractionsUrls("wss://live.example.com/custom")
  assert.equal(wss.wsUrl, "wss://live.example.com/custom")
})

test("createDuplexVisionSidecar observe() & locate() mask pixels, overlay grid, and keep main model decoupled", async () => {
  const { fakeFetch, calls } = createFakeFetch()
  const encodedFrames = []
  const { socket, sent } = createFakeSocketHarness((inputPayload) => {
    const textPart = inputPayload.content.find((c) => c.type === "text")?.text ?? ""
    if (textPart.includes("Locate the EXACT center")) {
      return JSON.stringify({ found: true, x: 500, y: 250, confidence: 0.94, reason: "green badge center" })
    }
    return "The dashboard shows a green HEALTHY badge and a blacked-out top-right mask."
  })

  const sidecar = createDuplexVisionSidecar({
    apiKey: "AIzaSyFakeKeyForUnitTest",
    model: "gemini-live-1",
    masks: [{ x: 0.5, y: 0, width: 0.5, height: 0.5 }],
    fetch: fakeFetch,
    openSocket: () => socket,
    encode: async (frame) => {
      encodedFrames.push(frame)
      return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" })
    },
    idleCloseMs: 0,
  })

  assert.equal(DUPLEX_VISION_TOOL_DEFINITIONS.length, 2)
  assert.equal(sidecar.status, "idle")

  // 1. Observe with fresh frame (verify physical privacy mask zeroed top-right pixel!)
  const px = makePixels(100, 80, [255, 200, 100, 255])
  const obs = await sidecar.observe("What status badge is visible?", { pixels: px })
  assert.equal(sidecar.status, "ready")
  assert.equal(obs.frameAttached, true)
  assert.match(obs.text, /green HEALTHY badge/)
  assert.equal(obs.totalTokens, 312)
  // Verify top-right pixel (x=75, y=10) inside mask was physically blacked out to 0,0,0
  const obsFrame = encodedFrames[0]
  const maskedIdx = (10 * obsFrame.width + 75) * 4
  assert.equal(obsFrame.rgba[maskedIdx], 0)
  assert.equal(obsFrame.rgba[maskedIdx + 1], 0)
  assert.equal(obsFrame.rgba[maskedIdx + 2], 0)
  // Verify top-left pixel (x=10, y=10) outside mask stayed intact
  const unmaskedIdx = (10 * obsFrame.width + 10) * 4
  assert.equal(obsFrame.rgba[unmaskedIdx], 255)

  // 2. Locate target inside a cropped region -> maps back to exact full-viewport coordinates
  const loc = await sidecar.locate("green badge", {
    pixels: makePixels(800, 400, [220, 220, 220, 255]),
    region: { x: 200, y: 100, width: 200, height: 100 },
  })
  assert.equal(loc.found, true)
  assert.ok(loc.point)
  // Region 200..400 (+12 padding => 188..412, center x=300), y 100..200 (+12 padding => 88..212, y=250/1000 => ~119)
  assert.equal(loc.point.x, 300)
  assert.ok(loc.point.y >= 115 && loc.point.y <= 125)
  assert.equal(loc.confidence, 0.94)

  // Verify auth_token flow & store: false
  assert.equal(calls.length, 2)
  const createBody = JSON.parse(calls[0].init.body)
  assert.equal(createBody.store, false)
  assert.equal(createBody.model, "gemini-live-1")
  assert.equal(sent.filter((m) => m.event_type === "input").length, 2)

  const tel = sidecar.getTelemetry()
  assert.equal(tel.queriesCompleted, 2)
  assert.equal(tel.framesSent, 2)
  assert.equal(tel.totalTokens, 312)

  sidecar.close()
  assert.equal(sidecar.status, "closed")
})
