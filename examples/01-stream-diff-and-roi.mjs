#!/usr/bin/env node
/**
 * Example 01 — Chromatic Grid Diff, Caret Filtering, Privacy Mask & ROI Cropping
 * Zero API key required. Run with: `pnpm example:diff`
 */
import { createStream, cropPixels } from '@opendive/stream'

const W = 1280
const H = 720

function fillRect(rgba, x0, y0, w, h, r, g, b) {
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

function makeFrame({ greenBadge = false, caret = false } = {}) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  fillRect(rgba, 0, 0, W, H, 15, 23, 42) // Dark background
  fillRect(rgba, 880, 32, 360, 96, 250, 200, 80) // Top-right secret credential area
  // Isoluminant Red (214,54,54) vs Green (42,134,54) — equal grayscale luminance!
  if (greenBadge) fillRect(rgba, 80, 240, 240, 96, 42, 134, 54)
  else fillRect(rgba, 80, 240, 240, 96, 214, 54, 54)
  if (caret) fillRect(rgba, 720, 280, 2, 18, 240, 240, 240) // Standard 2x18 blinking text cursor
  return { width: W, height: H, rgba }
}

const delivered = []
const stream = createStream({
  sourceId: 'example-diff',
  maxFps: 60,
  diff: { mode: 'grid' },
  // Physically black out top-right secret area before any encoder/LLM sees pixels
  masks: [{ x: 0.67, y: 0.03, width: 0.31, height: 0.16 }],
})

const consumer = (async () => {
  for await (const frame of stream.frames) delivered.push(frame)
})()

const sleep = ms => new Promise(r => setTimeout(r, ms))

// 1) Initial keyframe
stream.push(makeFrame({ greenBadge: false, caret: false }), 100)
await sleep(25)

// 2) Identical static frame -> skipped at zero cost
stream.push(makeFrame({ greenBadge: false, caret: false }), 200)
await sleep(25)

// 3) Blinking 2x18 text caret -> filtered out (no wasted LLM frames!)
stream.push(makeFrame({ greenBadge: false, caret: true }), 300)
await sleep(25)

// 4) Isoluminant Red -> Green status flip -> caught immediately with tight ROI!
stream.push(makeFrame({ greenBadge: true, caret: false }), 400)
await sleep(25)

stream.close()
await consumer

const first = delivered[0]
const flip = delivered[1]
const secretPixelIdx = (60 * W + 1000) * 4
const secretRgb = [first.rgba[secretPixelIdx], first.rgba[secretPixelIdx + 1], first.rgba[secretPixelIdx + 2]]
const roi = flip?.changed ? cropPixels(flip, flip.changed, 16).pixels : null
const savedPct = roi ? (100 - (roi.width * roi.height * 100) / (W * H)).toFixed(1) : '0.0'

console.log('\n=== OpenDive Example 01: Chromatic Diff, Masking & ROI Cropping ===')
console.log(`Frames pushed:       ${stream.stats.accepted}`)
console.log(`Frames delivered:    ${stream.stats.delivered} (static + blinking caret skipped: ${stream.stats.unchanged})`)
console.log(`Privacy mask RGB:    [${secretRgb.join(', ')}] (physically zeroed before encoding)`)
console.log(`Isoluminant flip:    ${flip ? `CAUGHT! changedAreaRatio=${(flip.changedAreaRatio * 100).toFixed(2)}%` : 'MISSED'}`)
if (roi) {
  console.log(`Cropped ROI size:    ${roi.width}x${roi.height}px vs full ${W}x${H}px (pixel savings: ${savedPct}%)\n`)
}
