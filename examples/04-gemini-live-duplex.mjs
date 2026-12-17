#!/usr/bin/env node
/**
 * Example 04 — Live Interactions API (`gemini-live-1` GA + `gemini-live-duplex-1`)
 *
 * Demonstrates:
 *   1. Ephemeral `auth_token` creation (`store: false`) via `createLiveInteraction()`
 *   2. `gemini-live-1`: privacy-masked 1 FPS screen stream + coordinate grid + live Q&A
 *   3. `gemini-live-duplex-1`: full-duplex audio-visual session with automatic 200ms zero-PCM
 *      silence keepalive + masked 1 FPS video frames over Live Interactions WebSocket
 *
 * Setup:
 *   cp .env.example .env
 *   # Put GEMINI_API_KEY=... in .env
 *   pnpm example:duplex
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createLiveInteraction,
  createRollingCaptions,
  GEMINI_LIVE_1_MODEL,
  GEMINI_LIVE_DUPLEX_1_MODEL,
  geminiLiveInteractions,
} from '@opendive/stream/gemini'
import { parseDotEnv } from '@opendive/stream/llm'
import { createDive } from '@opendive/stream/session'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadApiKey() {
  const env = { ...process.env }
  const dotEnv = join(ROOT, '.env')
  if (existsSync(dotEnv)) {
    for (const [k, v] of Object.entries(parseDotEnv(readFileSync(dotEnv, 'utf8')))) {
      if (!env[k]) env[k] = v
    }
  }
  return env.GEMINI_API_KEY || env.GOOGLE_API_KEY || ''
}

// Tiny zero-dependency ITU-T T.81 baseline JPEG encoder (8x8 DC-block YCbCr 4:4:4) for Node CLI demos.
// In browsers, OpenDive uses OffscreenCanvas (`jpeg` from `@opendive/stream/browser`) natively.
function encodeRgbaToJpeg({ width, height, rgba }) {
  const out = []
  const w16 = v => out.push((v >> 8) & 0xff, v & 0xff)
  const marker = (m, body) => {
    out.push(0xff, m)
    w16(body.length + 2)
    for (const b of body) out.push(b)
  }

  // Standard Annex K DC Huffman tables (class 0, id 0 = lum, id 1 = chrom)
  const dcLumBits = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]
  const dcLumVals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  // Minimal AC Huffman table (only EOB symbol 0x00, 1-bit code `0`)
  const acBits = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  const acVals = [0x00]

  const buildCodes = (bits, vals) => {
    const map = new Map()
    let code = 0
    let idx = 0
    for (let len = 1; len <= 16; len++) {
      for (let i = 0; i < bits[len - 1]; i++) {
        map.set(vals[idx++], [code, len])
        code++
      }
      code <<= 1
    }
    return map
  }
  const dcCodes = buildCodes(dcLumBits, dcLumVals)

  out.push(0xff, 0xd8) // SOI
  // APP0 JFIF header (ensures strict decoders interpret 3 components as YCbCr)
  marker(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0])
  // DQT (id 0): Q[0] = 8 so quantized DC == round(mean - 128), rest = 16
  marker(0xdb, [0x00, 8, ...new Array(63).fill(16)])
  // SOF0: 8-bit baseline, 3 components (Y, Cb, Cr) 1x1 sampling
  marker(0xc0, [8, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0])
  // DHT: DC table 0 & AC table 0 (shared by all 3 components)
  marker(0xc4, [0x00, ...dcLumBits, ...dcLumVals])
  marker(0xc4, [0x10, ...acBits, ...acVals])
  // SOS
  marker(0xda, [3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0])

  let bitBuf = 0
  let bitCount = 0
  const writeBits = (val, len) => {
    bitBuf = (bitBuf << len) | (val & ((1 << len) - 1))
    bitCount += len
    while (bitCount >= 8) {
      bitCount -= 8
      const byte = (bitBuf >> bitCount) & 0xff
      out.push(byte)
      if (byte === 0xff) out.push(0x00) // JPEG byte stuffing
    }
  }
  const encodeDc = (diff) => {
    let abs = Math.abs(diff)
    let cat = 0
    while (abs > 0) {
      cat++
      abs >>= 1
    }
    const [code, len] = dcCodes.get(cat)
    writeBits(code, len)
    if (cat > 0) writeBits(diff > 0 ? diff : diff + (1 << cat) - 1, cat)
    writeBits(0, 1) // AC EOB
  }

  let prevY = 0
  let prevCb = 0
  let prevCr = 0
  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      let sY = 0
      let sCb = 0
      let sCr = 0
      let n = 0
      for (let dy = 0; dy < 8; dy++) {
        const y = Math.min(height - 1, by + dy)
        for (let dx = 0; dx < 8; dx++) {
          const x = Math.min(width - 1, bx + dx)
          const i = (y * width + x) * 4
          const r = rgba[i]
          const g = rgba[i + 1]
          const b = rgba[i + 2]
          sY += 0.299 * r + 0.587 * g + 0.114 * b
          sCb += 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
          sCr += 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
          n++
        }
      }
      const dcY = Math.round(sY / n - 128)
      const dcCb = Math.round(sCb / n - 128)
      const dcCr = Math.round(sCr / n - 128)
      encodeDc(dcY - prevY)
      encodeDc(dcCb - prevCb)
      encodeDc(dcCr - prevCr)
      prevY = dcY
      prevCb = dcCb
      prevCr = dcCr
    }
  }
  if (bitCount > 0) writeBits((1 << (8 - bitCount)) - 1, 8 - bitCount)
  out.push(0xff, 0xd9) // EOI
  return new Uint8Array(out)
}

function makeScene(W, H, statusColor) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  const paint = (x0, y0, w, h, r, g, b) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * W + x) * 4
        rgba[i] = r
        rgba[i + 1] = g
        rgba[i + 2] = b
        rgba[i + 3] = 255
      }
    }
  }
  paint(0, 0, W, H, 16, 22, 34) // Dark canvas background
  paint(200, 12, 108, 36, 250, 200, 60) // Secret yellow box -> physically zeroed by mask!
  paint(32, 48, 128, 80, ...statusColor) // Bright green status panel
  return { width: W, height: H, rgba }
}

const apiKey = loadApiKey()
if (!apiKey) {
  console.log('\n[OpenDive Example 04] No GEMINI_API_KEY configured yet.')
  console.log('To run against real Gemini Live 1 & Gemini Live Duplex 1:')
  console.log('  1. cp .env.example .env')
  console.log('  2. Set GEMINI_API_KEY=... in .env')
  console.log('  3. Run: pnpm example:duplex\n')
  process.exit(0)
}

const encodeJpegBlob = async frame => new Blob([encodeRgbaToJpeg(frame)], { type: 'image/jpeg' })

console.log('\n=== 1. Gemini Live 1 (`gemini-live-1` GA) — Masked 1 FPS Screen + Live Q&A ===')
const live1Session = await createLiveInteraction({
  apiKey,
  model: GEMINI_LIVE_1_MODEL,
  systemInstruction: 'You are a concise visual assistant. Answer in one short sentence.',
  thinkingLevel: 'low',
  mintAuthToken: true,
})
console.log(`Created interaction: ${live1Session.interactionId.slice(0, 18)}... (ephemeral auth_token minted)`)

const captions = createRollingCaptions()
let audioBytes = 0
let live1Reply = ''
let resolveTurn
const turnDone = new Promise(r => {
  resolveTurn = r
})

const live1Dive = createDive({
  sourceId: 'cli-live-1',
  maxFps: 1,
  masks: [{ x: 0.6, y: 0.04, width: 0.36, height: 0.24 }],
  provider: geminiLiveInteractions({
    interactionId: live1Session.interactionId,
    model: GEMINI_LIVE_1_MODEL,
    authToken: live1Session.authToken,
    encode: encodeJpegBlob,
    overlayGrid: false,
    onAudioChunk: b64 => {
      audioBytes += Buffer.from(b64, 'base64').length
    },
    onRawEvent: ev => {
      captions.handleEvent(ev)
      if (ev.event_type === 'error') console.error('Live 1 server error:', ev.error)
    },
  }),
  onEvent(ev) {
    if (ev.type === 'text') live1Reply += ev.text
    if (ev.type === 'turnComplete') resolveTurn?.()
    if (ev.type === 'error') {
      console.error('Live 1 error:', ev.error)
      resolveTurn?.()
    }
  },
})

const t0 = Date.now()
await live1Dive.start()
live1Dive.send('Look at the screen frame. What color is the large bright rectangle on the left side?', {
  withNextFrame: true,
})
live1Dive.stream.push(makeScene(320, 180, [42, 200, 86]), Date.now())

let timeoutHandle
await Promise.race([
  turnDone,
  new Promise(r => {
    timeoutHandle = setTimeout(r, 12000)
  }),
])
clearTimeout(timeoutHandle)
const live1Ms = Date.now() - t0
live1Dive.close()

console.log(`Latency:             ${live1Ms} ms`)
console.log(`Transcript reply:    ${live1Reply.trim() || '(no transcript received)'}`)
console.log(`24 kHz PCM audio:    ${(audioBytes / 1024).toFixed(1)} KB streamed`)
console.log(`Rolling captions:    ${JSON.stringify(captions.rows.map(r => `${r.source}: ${r.text}`))}`)

console.log('\n=== 2. Gemini Live Duplex 1 (`gemini-live-duplex-1`) — Full-Duplex Keepalive + 1 FPS Vision ===')
const duplexSession = await createLiveInteraction({
  apiKey,
  model: GEMINI_LIVE_DUPLEX_1_MODEL,
  systemInstruction: 'You are a calm full-duplex screen co-working partner.',
  thinkingLevel: 'low',
  speechConfig: [{ voice: 'Puck', language: 'en-US' }],
  mintAuthToken: true,
})
console.log(`Created interaction: ${duplexSession.interactionId.slice(0, 18)}... (ephemeral auth_token minted)`)

const duplexEvents = []
const duplexErrors = []
const duplexDive = createDive({
  sourceId: 'cli-duplex-1',
  maxFps: 1,
  masks: [{ x: 0.6, y: 0.04, width: 0.36, height: 0.24 }],
  provider: geminiLiveInteractions({
    interactionId: duplexSession.interactionId,
    model: GEMINI_LIVE_DUPLEX_1_MODEL,
    authToken: duplexSession.authToken,
    encode: encodeJpegBlob,
    overlayGrid: false,
    silenceKeepaliveMs: 200,
    onRawEvent: ev => {
      duplexEvents.push(ev.event_type)
      if (ev.event_type === 'error') duplexErrors.push(ev.error)
    },
  }),
  onEvent(ev) {
    if (ev.type === 'error') duplexErrors.push(String(ev.error))
  },
})

const t1 = Date.now()
await duplexDive.start()
// Push 2 privacy-masked frames 1.1s apart while 200ms zero-PCM silence keepalive runs automatically
duplexDive.stream.push(makeScene(320, 180, [42, 200, 86]), Date.now())
await new Promise(r => setTimeout(r, 1150))
duplexDive.stream.push(makeScene(320, 180, [220, 60, 60]), Date.now())
await new Promise(r => setTimeout(r, 1000))
duplexDive.close()

console.log(`Connected & streamed 2 masked 1 FPS frames + 200ms silence keepalive in ${Date.now() - t1} ms`)
console.log(`Wire events seen:    ${[...new Set(duplexEvents)].join(', ')}`)
console.log(`Errors:              ${duplexErrors.length === 0 ? '0 (clean!)' : JSON.stringify(duplexErrors)}`)
console.log('\nTip: For live microphone + voice playback + screen sharing, run `pnpm studio` and open Tab 4!\n')
