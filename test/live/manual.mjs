// Opt-in Gemini smoke test. Synthetic pixels only. Requires Node 22+, ImageMagick and a billed API key.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { setTimeout as delay } from "node:timers/promises"
import { createLiveSession, learnFromDemonstration } from "@opendive/stream/live"

const apiKey = process.env.GEMINI_API_KEY
if (!apiKey) throw new Error("Set GEMINI_API_KEY explicitly to run this paid test")
const size = "640x320"
const options = {
  sourceId: "synthetic-board", apiKey,
  async encode({ rgba }) {
    const bytes = execFileSync("convert", ["-size", size, "-depth", "8", "rgba:-", "jpeg:-"], { input: rgba })
    return new Blob([bytes], { type: "image/jpeg" })
  },
}

function scene(color) {
  const rgba = new Uint8ClampedArray(execFileSync("convert", [
    "-size", size, "xc:white", "-fill", color, "-draw", "rectangle 40,40 600,212",
    "-fill", "black", "-font", "DejaVu-Sans", "-pointsize", "28",
    "-draw", 'text 70,270 "Color picker      RED      BLUE      GREEN"', "-depth", "8", "rgba:-",
  ]))
  return { width: 640, height: 320, rgba }
}

async function manual() {
  const received = []
  const frames = []
  let error
  const live = createLiveSession({
    ...options,
    signal: AbortSignal.timeout(35_000),
    systemInstruction: "Use report_color exactly once per request with the current panel color, then stop.",
    tools: [{
      name: "report_color", description: "Report the large rectangle color.",
      parameters: { type: "object", properties: { color: { type: "string", enum: ["red", "green", "blue"] } }, required: ["color"] },
      async execute({ color }) {
        received.push(color)
        return { ok: true }
      },
    }],
    onEvent(event) {
      if (event.type === "frameSent") frames.push(event.id)
      if (event.type === "error") error = event.error
    },
  })
  try {
    await live.start()
    for (const [i, color] of ["red", "blue"].entries()) {
      live.send("Call report_color for this frame.", { withNextFrame: true })
      live.pushFrame(scene(color))
      while (received.length <= i && live.state === "running") await delay(50)
      if (error) throw error
      assert.equal(received[i], color)
      live.pushFrame(scene("green"))
      await delay(1500)
    }
    assert.equal(frames.length, 4)
    assert.deepEqual(received, ["red", "blue"])
    console.log("Live: 1 session, 4 frames, 2 correct tool calls")
  } finally {
    live.close()
    await live.done
  }
}

async function learn() {
  const draft = await learnFromDemonstration({
    ...options, timeoutMs: 30_000,
    frames: ["red", "blue", "green"].map(scene),
    goal: "Describe the demonstrated panel color changes in English. Include the observed colors in order.",
  })
  const description = JSON.stringify(draft)
  assert.match(description, /blue.*green/i)
  console.log("Demonstration: validated draft", draft)
}

try {
  if (!process.argv.includes("--learn-only")) await manual()
  if (!process.argv.includes("--manual-only")) await learn()
} catch (error) {
  console.error(String(error).replaceAll(apiKey, "[redacted]").replace(/auth_token=[^& ]+/g, "auth_token=[redacted]"))
  process.exitCode = 1
}
