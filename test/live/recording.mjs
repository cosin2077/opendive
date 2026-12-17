// Browser integration fixture. Real MediaRecorder + WebM decoder + SDK, simulated Gemini transport.
import { learnFromDemonstration } from "@opendive/stream/live"
import { jpeg } from "@opendive/stream/browser"

export async function verifyRecording() {
  const canvas = document.createElement("canvas")
  canvas.width = 320
  canvas.height = 180
  const ctx = canvas.getContext("2d")
  const stream = canvas.captureStream(10)
  const recorder = new MediaRecorder(stream, { mimeType: "video/webm" })
  const chunks = []
  recorder.ondataavailable = e => chunks.push(e.data)
  const done = new Promise(resolve => { recorder.onstop = resolve })
  try {
    recorder.start()
    for (const color of ["red", "blue", "lime"]) {
      ctx.fillStyle = color
      for (let i = 0; i < 12; i++) {
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    recorder.stop()
    await done
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }

  const samples = []
  const listeners = new Map()
  const emit = data => listeners.get("message")({ data: JSON.stringify(data) })
  let closed = false
  await learnFromDemonstration({
    apiKey: "fixture", sourceId: "test-recording", goal: "Describe colors",
    frames: new Blob(chunks, { type: recorder.mimeType }),
    masks: [{ x: 0.5, y: 0, width: 0.5, height: 1 }],
    timeoutMs: 15000,
    async encode(frame) {
      const first = [...frame.rgba.slice(0, 3)]
      const last = frame.rgba.slice(-4, -1)
      if (last.some(value => value !== 0)) throw new Error("Missing mask")
      samples.push(["red", "green", "blue"][first.indexOf(Math.max(...first))])
      return jpeg(frame)
    },
    fetch: async url => Response.json(url.endsWith("auth_tokens") ? { auth_token: "mock" } : { id: "fixture" }),
    openSocket: () => ({
      readyState: 1,
      addEventListener(name, fn) { listeners.set(name, fn) },
      close() { closed = true },
      send(data) {
        const message = JSON.parse(data)
        if (message.event_type === "interaction.connect") queueMicrotask(() => emit({ event_type: "interaction.connected" }))
        if (message.event_type === "input") setTimeout(() => emit({
          event_type: "function_call", call_id: "draft", name: "submit_demonstration",
          arguments: { title: "Test", steps: [{ action: "change", target: "swatch", expected: "new color" }] },
        }), 10)
      },
    }),
  })
  const order = samples.filter((color, i) => color !== samples[i - 1]).join(",")
  if (order !== "red,blue,green" || !closed) throw new Error("Unexpected playback: " + order)
  return { order, frames: samples.length, closed }
}
