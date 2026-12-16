#!/usr/bin/env node
/**
 * Example 03 — End-to-End OpenDive Stream + Real Gemini / OpenAI-Compatible Vision
 *
 * Setup:
 *   cp .env.example .env
 *   # Put GEMINI_API_KEY=... (or OPENAI_API_KEY=...) in .env
 *   pnpm example:gemini
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { createStream, cropPixels } from '@opendive/stream'
import { createVisionClient, parseDotEnv, resolveLlmConfig } from '@opendive/stream/llm'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadEnv() {
  const env = { ...process.env }
  const dotEnv = join(ROOT, '.env')
  if (existsSync(dotEnv)) {
    for (const [k, v] of Object.entries(parseDotEnv(readFileSync(dotEnv, 'utf8')))) {
      if (!env[k]) env[k] = v
    }
  }
  return env
}

// Tiny zero-dependency RGBA -> PNG encoder for Node CLI demos
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const head = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head, data])), 0)
  return Buffer.concat([len, head, data, crc])
}
function encodePng({ width, height, rgba }) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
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
  paint(0, 0, W, H, 18, 24, 38)
  paint(200, 12, 108, 36, 250, 200, 60) // Secret box (will be blacked out by OpenDive mask!)
  paint(24, 64, 110, 56, ...statusColor) // Status indicator block
  return { width: W, height: H, rgba }
}

const config = resolveLlmConfig(loadEnv())
if (!config) {
  console.log('\n[OpenDive Example 03] No API key configured yet.')
  console.log('To run against real Gemini or OpenAI-compatible Vision:')
  console.log('  1. cp .env.example .env')
  console.log('  2. Set GEMINI_API_KEY=... (or OPENAI_API_KEY=...) in .env')
  console.log('  3. Run: pnpm example:gemini\n')
  process.exit(0)
}

const W = 320
const H = 180
const frames = []
const stream = createStream({
  sourceId: 'gemini-cli-demo',
  maxFps: 60,
  diff: { mode: 'grid' },
  masks: [{ x: 0.6, y: 0.04, width: 0.36, height: 0.24 }],
})
const reader = (async () => {
  for await (const f of stream.frames) frames.push(f)
})()

stream.push(makeScene(W, H, [214, 54, 54]), 100) // Frame 1: Red alert
await new Promise(r => setTimeout(r, 25))
stream.push(makeScene(W, H, [42, 190, 82]), 200) // Frame 2: Flips to Green!
await new Promise(r => setTimeout(r, 25))
stream.close()
await reader

const latest = frames[frames.length - 1]
const roi = latest.changed ? cropPixels(latest, latest.changed, 10).pixels : latest
const fullPng = encodePng(latest)
const roiPng = encodePng(roi)

console.log(`\n=== OpenDive Example 03: Live Vision (${config.provider} / ${config.model}) ===`)
console.log(`Full masked frame: ${latest.width}x${latest.height} (${(fullPng.length / 1024).toFixed(1)} KB)`)
console.log(`Changed ROI crop:  ${roi.width}x${roi.height} (${(roiPng.length / 1024).toFixed(1)} KB)`)

const client = createVisionClient(config)
const reply = await client.ask({
  systemPrompt: 'Answer in one concise sentence.',
  prompt: 'What dominant color is the bright rectangle inside this cropped UI region?',
  imageBase64: roiPng.toString('base64'),
  mimeType: 'image/png',
  maxOutputTokens: 120,
})

console.log(`Model latency:     ${reply.latencyMs} ms`)
if (reply.usage?.totalTokens) console.log(`Token usage:       ${reply.usage.totalTokens} tokens`)
console.log(`Model answer:      ${reply.text}\n`)
