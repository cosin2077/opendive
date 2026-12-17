import assert from "node:assert/strict"
import test from "node:test"
import { createDive } from "../dist/session.js"
import {
  createLiveInteraction,
  createRollingCaptions,
  exchangeWebRtcOffer,
  GEMINI_LIVE_1_MODEL,
  GEMINI_LIVE_DUPLEX_1_MODEL,
  geminiLiveInteractions,
} from "../dist/gemini.js"

function makeMockSocket() {
  const listeners = new Map()
  const sent = []
  let closed = false
  const socket = {
    readyState: 0,
    sent,
    addEventListener(type, fn) {
      const list = listeners.get(type) ?? []
      list.push(fn)
      listeners.set(type, list)
    },
    emit(type, payload) {
      for (const fn of listeners.get(type) ?? []) fn(payload)
    },
    send(data) {
      sent.push(JSON.parse(data))
    },
    close() {
      closed = true
    },
    get isClosed() {
      return closed
    },
  }
  return socket
}

function solidFrame(width, height, r, g, b) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r
    rgba[i + 1] = g
    rgba[i + 2] = b
    rgba[i + 3] = 255
  }
  return { width, height, rgba }
}

test("createLiveInteraction enforces store:false, clamps Duplex thinkingLevel, mints auth_token, and redacts secrets", async () => {
  const requests = []
  const fakeFetch = async (url, init) => {
    requests.push({ url, init, body: JSON.parse(init.body) })
    if (url.endsWith("/interactions")) {
      return new Response(JSON.stringify({ id: "int_duplex_123", model: GEMINI_LIVE_DUPLEX_1_MODEL, status: "idle" }), {
        status: 200,
      })
    }
    if (url.endsWith("/auth_tokens")) {
      return new Response(JSON.stringify({ auth_token: "auth_tokens/ephemeral_xyz" }), { status: 200 })
    }
    throw new Error(`unexpected url ${url}`)
  }

  const created = await createLiveInteraction({
    apiKey: "AIzaSecretTestKey999",
    model: GEMINI_LIVE_DUPLEX_1_MODEL,
    thinkingLevel: "minimal",
    systemInstruction: "Be concise.",
    speechConfig: [{ voice: "Puck", language: "en-US" }],
    fetch: fakeFetch,
  })

  assert.equal(created.interactionId, "int_duplex_123")
  assert.equal(created.authToken, "auth_tokens/ephemeral_xyz")
  assert.equal(requests.length, 2)
  assert.equal(requests[0].init.headers["x-goog-api-key"], "AIzaSecretTestKey999")
  assert.equal(requests[0].body.store, false)
  assert.equal(requests[0].body.generation_config.thinking_level, "low")
  assert.equal(requests[1].url.endsWith("/interactions/int_duplex_123/auth_tokens"), true)

  // Secret redaction on failure
  await assert.rejects(
    createLiveInteraction({
      apiKey: "AIzaSecretLeakCheck",
      fetch: async () => new Response("rejected key AIzaSecretLeakCheck", { status: 401 }),
    }),
    err => {
      assert.equal(err.message.includes("AIzaSecretLeakCheck"), false)
      assert.equal(err.message.includes("[REDACTED]"), true)
      return true
    },
  )
})

test("exchangeWebRtcOffer exchanges SDP and redacts authToken on failure", async () => {
  const { answerSdp } = await exchangeWebRtcOffer({
    interactionId: "int_rtc_1",
    authToken: "auth_tokens/secret_tok",
    offerSdp: "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n",
    fetch: async (url, init) => {
      assert.equal(url.includes("/interactions/int_rtc_1:webrtc?auth_token=auth_tokens%2Fsecret_tok"), true)
      assert.equal(JSON.parse(init.body).offer_sdp.startsWith("v=0"), true)
      return new Response(JSON.stringify({ answer_sdp: "v=0\r\nanswer" }), { status: 200 })
    },
  })
  assert.equal(answerSdp, "v=0\r\nanswer")

  await assert.rejects(
    exchangeWebRtcOffer({
      interactionId: "int_rtc_1",
      authToken: "auth_tokens/secret_tok",
      offerSdp: "v=0",
      fetch: async () => new Response("bad auth_tokens/secret_tok", { status: 403 }),
    }),
    err => !err.message.includes("auth_tokens/secret_tok") && err.message.includes("[REDACTED]"),
  )
})

test("geminiLiveInteractions Duplex 1 pumps silence keepalive, guards text turns, bridges tools & reconnection", async () => {
  const sock = makeMockSocket()
  const audioChunks = []
  const provider = geminiLiveInteractions({
    interactionId: "int_duplex_live",
    model: GEMINI_LIVE_DUPLEX_1_MODEL,
    authToken: "auth_tokens/tok1",
    silenceKeepaliveMs: 25,
    minFrameIntervalMs: 1,
    encode: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
    onAudioChunk: (b64, streamId) => audioChunks.push({ b64, streamId }),
    openSocket: () => {
      setTimeout(() => {
        sock.readyState = 1
        sock.emit("open", {})
        sock.emit("message", { data: JSON.stringify({ event_type: "interaction.connected", interaction_id: "int_duplex_live" }) })
      }, 0)
      return sock
    },
  })

  const events = []
  const ac = new AbortController()
  const conn = await provider.connect(ev => events.push(ev), ac.signal)

  // Verify handshake
  assert.deepEqual(sock.sent[0], { event_type: "interaction.connect", id: "int_duplex_live" })

  // Duplex 1 rejects discrete text turns
  assert.throws(() => conn.text("hello"), /does not support mid-session discrete text turns/i)

  // Wait briefly for silence keepalive chunk
  await new Promise(r => setTimeout(r, 70))
  assert.equal(
    sock.sent.some(m => m.event_type === "input.audio.append" && typeof m.data === "string" && m.data.length > 10),
    true,
    "expected automatic zero-PCM silence keepalive on Duplex 1",
  )

  // Server emits tool call, audio, transcripts, interruption, reconnection
  sock.emit("message", {
    data: JSON.stringify({ event_type: "function_call", call_id: "call_1", name: "click_xy", arguments: { x: 420, y: 310 } }),
  })
  sock.emit("message", {
    data: JSON.stringify({ event_type: "output.audio.append", stream_id: "s1", data: "AAAA" }),
  })
  sock.emit("message", {
    data: JSON.stringify({ event_type: "interaction.requires_reconnection" }),
  })
  sock.emit("message", {
    data: JSON.stringify({ event_type: "output.interrupted" }),
  })
  await new Promise(r => setTimeout(r, 15))

  assert.equal(events.some(e => e.type === "toolCall" && e.call.id === "call_1" && e.call.name === "click_xy"), true)
  assert.equal(events.some(e => e.type === "resumptionUpdate" && e.handle === "int_duplex_live" && e.resumable), true)
  assert.equal(events.some(e => e.type === "interrupted"), true)
  assert.deepEqual(audioChunks, [{ b64: "AAAA", streamId: "s1" }])

  // Respond to tool call
  conn.respond({ id: "call_1", name: "click_xy", args: {} }, { ok: true })
  const toolReply = sock.sent.find(m => m.event_type === "function_result")
  assert.deepEqual(toolReply, {
    event_type: "function_result",
    call_id: "call_1",
    name: "click_xy",
    is_error: false,
    result: { ok: true },
  })

  conn.close()
  assert.equal(sock.sent.some(m => m.event_type === "interaction.complete"), true)
})

test("geminiLiveInteractions gemini-live-1 integrates with createDive (text array + masked 1 FPS video + overlayGrid)", async () => {
  const sock = makeMockSocket()

  let sawMaskedZero = false
  const provider = geminiLiveInteractions({
    interactionId: "int_live1",
    model: GEMINI_LIVE_1_MODEL,
    authToken: "auth_tokens/tok_live1",
    minFrameIntervalMs: 1,
    overlayGrid: true,
    encode: async frame => {
      // Mask at (0..0.25, 0..0.25) is drawn before grid; check interior pixel (13, 13) off grid lines
      const off = (13 * frame.width + 13) * 4
      sawMaskedZero = frame.rgba[off] === 0 && frame.rgba[off + 1] === 0 && frame.rgba[off + 2] === 0
      return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" })
    },
    openSocket: () => {
      setTimeout(() => {
        sock.readyState = 1
        sock.emit("open", {})
        sock.emit("message", { data: JSON.stringify({ event_type: "interaction.connected" }) })
      }, 0)
      return sock
    },
  })

  const texts = []
  const transcripts = []
  let turnDone = false
  const dive = createDive({
    sourceId: "test-screen",
    maxFps: 30,
    masks: [{ x: 0, y: 0, width: 0.25, height: 0.25 }],
    provider,
    onEvent(ev) {
      if (ev.type === "text") texts.push(ev.text)
      if (ev.type === "transcript") transcripts.push(ev.text)
      if (ev.type === "turnComplete") turnDone = true
    },
  })

  await dive.start()
  dive.send("What is on screen?", { withNextFrame: true })
  dive.stream.push(solidFrame(100, 100, 200, 80, 40), 10)
  await new Promise(r => setTimeout(r, 40))

  // Verify atomic paired image + text input payload
  const pairedMsg = sock.sent.find(m => m.event_type === "input")
  assert.ok(pairedMsg, "expected atomic paired input event")
  assert.equal(Array.isArray(pairedMsg.content), true)
  assert.equal(pairedMsg.content[0].type, "image")
  assert.equal(pairedMsg.content[0].mime_type, "image/jpeg")
  assert.deepEqual(pairedMsg.content[1], { type: "text", text: "What is on screen?" })
  assert.equal(sawMaskedZero, true, "expected privacy-masked pixels before encoding")

  // Also verify continuous background frame emits input.video.append
  dive.stream.push(solidFrame(100, 100, 40, 180, 90), 50)
  await new Promise(r => setTimeout(r, 30))
  const vidMsg = sock.sent.find(m => m.event_type === "input.video.append")
  assert.ok(vidMsg, "expected input.video.append for continuous frame")
  assert.equal(vidMsg.mime_type, "image/jpeg")

  // Simulate user + model transcripts + idle status
  sock.emit("message", { data: JSON.stringify({ event_type: "output.transcript.start", transcript_id: "t_u", source: "user" }) })
  sock.emit("message", { data: JSON.stringify({ event_type: "output.transcript.delta", transcript_id: "t_u", transcription_type: "interim", text: "ignored" }) })
  sock.emit("message", { data: JSON.stringify({ event_type: "output.transcript.delta", transcript_id: "t_u", transcription_type: "final", text: "Hi Gemini" }) })
  sock.emit("message", { data: JSON.stringify({ event_type: "output.transcript.start", transcript_id: "t_m", source: "model" }) })
  sock.emit("message", { data: JSON.stringify({ event_type: "output.transcript.delta", transcript_id: "t_m", transcription_type: "final", text: "I see an orange screen." }) })
  sock.emit("message", { data: JSON.stringify({ event_type: "interaction.status_update", status: "idle" }) })
  await new Promise(r => setTimeout(r, 20))

  assert.deepEqual(transcripts, ["Hi Gemini"])
  assert.deepEqual(texts, ["I see an orange screen."])
  assert.equal(turnDone, true)

  dive.close()
})

test("createRollingCaptions caps at 3 rows, merges within silence window, and ignores interim deltas", () => {
  const rc = createRollingCaptions({ maxRows: 3, silenceSplitMs: 900, maxWordsPerRow: 13 })
  rc.handleEvent({ event_type: "output.transcript.start", transcript_id: "m1", source: "model" }, 1000)
  rc.handleEvent({ event_type: "output.transcript.delta", transcript_id: "m1", transcription_type: "interim", text: "draft..." }, 1010)
  assert.equal(rc.rows.length, 0)

  rc.handleEvent({ event_type: "output.transcript.delta", transcript_id: "m1", transcription_type: "final", text: "Hello " }, 1020)
  rc.handleEvent({ event_type: "output.transcript.delta", transcript_id: "m1", transcription_type: "final", text: "world!" }, 1200)
  assert.equal(rc.rows.length, 1)
  assert.equal(rc.rows[0].text, "Hello world!")

  rc.handleEvent({ event_type: "output.transcript.start", transcript_id: "u1", source: "user" }, 1300)
  rc.handleEvent({ event_type: "output.transcript.delta", transcript_id: "u1", transcription_type: "final", text: "Wait stop" }, 1350)
  rc.handleEvent({ event_type: "output.transcript.delta", transcript_id: "m1", transcription_type: "final", text: "Paused now." }, 3000)
  rc.handleEvent({ event_type: "output.transcript.delta", transcript_id: "u1", transcription_type: "final", text: "Thanks!" }, 4500)

  assert.equal(rc.rows.length, 3)
  assert.deepEqual(
    rc.rows.map(r => [r.source, r.text]),
    [
      ["user", "Wait stop"],
      ["model", "Paused now."],
      ["user", "Thanks!"],
    ],
  )
})
