import assert from "node:assert/strict"
import test from "node:test"
import { setImmediate as tick } from "node:timers/promises"
import { createLiveSession, learnFromDemonstration } from "@opendive/stream/live"

const frame = x => ({ width: 2, height: 1, rgba: Uint8ClampedArray.of(x, 0, 0, 255, 99, 0, 0, 255) })
const tool = execute => ({
  name: "select_color", description: "Pick a swatch", parameters: { type: "object" }, execute,
})
function fixture() {
  const requests = [], sent = [], encoded = [], events = []
  const listeners = new Map()
  const emit = data => listeners.get("message")({ data: JSON.stringify(data) })
  let closed = false
  const socket = {
    readyState: 1,
    addEventListener(type, receive) { listeners.set(type, receive) },
    close() { closed = true },
    send(raw) {
      const msg = JSON.parse(raw)
      sent.push(msg)
      if (msg.event_type === "interaction.connect") queueMicrotask(() => emit({ event_type: "interaction.connected" }))
    },
  }
  const opts = {
    sourceId: "tab:1", apiKey: "test-key",
    masks: [{ x: 0.5, y: 0, width: 0.5, height: 1 }],
    async fetch(url, init) {
      requests.push(JSON.parse(init.body))
      return Response.json(url.endsWith("auth_tokens") ? { auth_token: "temporary" } : { id: "session" })
    },
    openSocket: () => socket,
    async encode(pixels) {
      encoded.push([...pixels.rgba])
      return new Blob([pixels.rgba], { type: "image/jpeg" })
    },
    onEvent(event) { events.push(event) },
  }
  const call = (id, args, name = "select_color") => emit({ event_type: "function_call", call_id: id, name, arguments: args })
  return { opts, requests, sent, emit, call, encoded, events, socket, get closed() { return closed } }
}

test("manual start, masked video + paired text, host tool result, second turn and immediate stop", { timeout: 6000 }, async () => {
  const f = fixture()
  const actions = []
  let onFrame
  const live = createLiveSession({
    ...f.opts,
    onEvent(event) {
      if (event.type === "frameSent") onFrame?.()
    },
    tools: [tool(async (args, ctx) => {
      actions.push([args, ctx.sourceId, ctx.frameId])
      return { applied: true }
    })],
  })
  assert.equal(live.pushFrame(frame(5)), false)
  assert.equal(f.requests.length, 0)
  assert.throws(() => live.send("go"), /not running/)
  await live.start()
  assert.equal(f.requests[0].store, false)
  assert.deepEqual(f.requests[0].tools.map(t => t.name), ["select_color"])
  assert.equal(f.requests[0].model, "gemini-live-1")
  await f.call("0", {})
  assert.equal(f.sent.at(-1).result.skipped, "waiting-for-instruction")
  live.send("Pick red", { withNextFrame: true })
  live.pushFrame(frame(10))
  await tick()
  assert.equal(f.sent.at(-1).content[1].text, "Pick red")
  assert.equal(f.encoded[0][4], 0)
  await f.call("1", { color: "red" })
  await tick()
  assert.deepEqual(actions, [[{ color: "red" }, "tab:1", 1]])
  assert.equal(f.sent.at(-1).result.applied, true)
  await f.call("1", { color: "red" })
  await f.call("2", {}, "unknown")
  assert.equal(f.sent.at(-1).result.skipped, "unknown")
  const next = new Promise(resolve => {
    onFrame = resolve
  })
  live.pushFrame(frame(20))
  await next
  assert.equal(f.sent.at(-1).event_type, "input.video.append")
  await f.call("3", { color: "red" })
  assert.equal(f.sent.at(-1).result.skipped, "duplicate")
  live.send("Again")
  await f.call("4", { color: "red" })
  await tick()
  assert.equal(actions.length, 2)
  assert.equal(f.requests.length, 2)
  assert.equal(f.sent.some(msg => msg.event_type.includes("audio")), false)
  live.close()
  await live.done
  assert.equal(f.closed, true)
  assert.equal(live.pushFrame(frame(25)), false)
  await f.call("5", {})
  assert.equal(actions.length, 2)
  await assert.rejects(live.start())
})

test("abort cancels pending and queued actions, suppresses stale results", async () => {
  const f = fixture()
  const controller = new AbortController()
  let release
  const signals = []
  const live = createLiveSession({
    ...f.opts, signal: controller.signal,
    tools: [tool(async (_, ctx) => {
      signals.push(ctx.signal)
      return new Promise(resolve => { release = resolve })
    })],
  })
  await live.start()
  live.send("switch twice")
  await f.call("a", { color: "blue" })
  await f.call("b", { color: "green" })
  await tick()
  assert.equal(signals.length, 1)
  controller.abort()
  assert.equal(signals[0].aborted, true)
  release({ ok: true })
  await tick()
  assert.equal(signals.length, 1)
  assert.equal(f.sent.some(msg => msg.event_type === "function_result"), false)
  assert.equal(live.state, "closed")
})

test("close during socket creation releases late sockets, server termination closes the session", async () => {
  const f = fixture()
  let release
  const live = createLiveSession({ ...f.opts, openSocket: () => new Promise(resolve => { release = resolve }) })
  const starting = live.start()
  await tick()
  live.close()
  release(f.socket)
  await assert.rejects(starting)
  assert.equal(f.closed, true)
  assert.equal(f.sent.length, 0)
  const next = fixture()
  const connected = createLiveSession(next.opts)
  await connected.start()
  await next.emit({ event_type: "interaction.completed" })
  assert.equal(connected.state, "closed")
  assert.equal(next.closed, true)
})

test("read-only replay sends ordered masked samples, pairs the final frame and accepts only a reviewed draft shape", { timeout: 7000 }, async () => {
  const f = fixture()
  const draft = { title: "Test", steps: [{ action: "Select", target: "Filter", expected: "List changes" }] }
  let acted = false
  const original = f.socket.send
  f.socket.send = raw => {
    original(raw)
    if (JSON.parse(raw).event_type === "input") setImmediate(async () => {
      await f.call("write", {})
      await f.call("submit", { ...draft, code: "ignored" }, "submit_demonstration")
    })
  }
  const got = await learnFromDemonstration({
    ...f.opts, tools: [tool(async () => { acted = true })],
    goal: "Use filters", frames: [frame(21), frame(22), frame(23)],
  })
  assert.deepEqual(got, draft)
  assert.equal(acted, false)
  assert.deepEqual(f.requests[0].tools.map(t => t.name), ["submit_demonstration"])
  assert.deepEqual(f.encoded.map(f => [f[0], f[4]]), [[21, 0], [22, 0], [23, 0]])
  assert.equal(f.sent.filter(m => m.event_type === "input.video.append").length, 2)
  assert.match(f.sent.find(m => m.event_type === "input").content[1].text, /Use filters/)
  assert.equal(f.closed, true)
})

test("learning rejects invalid results, short recordings and stalled feeds, always closes", async () => {
  const f = fixture()
  const original = f.socket.send
  f.socket.send = raw => {
    original(raw)
    if (JSON.parse(raw).event_type === "input") setImmediate(() => f.call("bad", { steps: [] }, "submit_demonstration"))
  }
  await assert.rejects(learnFromDemonstration({ ...f.opts, goal: "Test", frames: [frame(1), frame(2)] }), /steps/)
  assert.equal(f.closed, true)
  const short = fixture()
  await assert.rejects(learnFromDemonstration({ ...short.opts, goal: "Test", frames: [frame(5)] }), /two frames/)
  assert.equal(short.closed, true)
  const stalled = fixture()
  async function* hang() { yield frame(1); await new Promise(() => {}) }
  await assert.rejects(learnFromDemonstration({ ...stalled.opts, goal: "Test", frames: hang(), timeoutMs: 50 }), /timed out/)
  assert.equal(stalled.closed, true)
})
