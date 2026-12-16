import test from 'node:test'
import assert from 'node:assert/strict'
import { mapGridPointToViewport, overlayCoordinateGrid } from '@opendive/stream'
import { createVisualGrounder } from '@opendive/stream/llm'
import { createOpenDiveMcpHandler } from '@opendive/stream/mcp'

function solidPixels(width, height, r = 240, g = 240, b = 240) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r
    rgba[i + 1] = g
    rgba[i + 2] = b
    rgba[i + 3] = 255
  }
  return { width, height, rgba }
}

test('overlayCoordinateGrid draws ruler without mutating input and mapGridPointToViewport maps ROI accurately', () => {
  const orig = solidPixels(640, 360)
  const snap = orig.rgba.slice()
  const gridded = overlayCoordinateGrid(orig, { cols: 10, rows: 10, labels: true })

  // Non-mutating guarantee
  assert.deepEqual(orig.rgba, snap)
  assert.equal(gridded.width, 640)
  assert.equal(gridded.height, 360)

  // Grid pixels actually changed on line x = 64
  const idx = (100 * 640 + 64) * 4
  assert.notEqual(gridded.rgba[idx], orig.rgba[idx])

  // Full-viewport mapping
  const fullPt = mapGridPointToViewport(500, 250, 1280, 840)
  assert.equal(fullPt.x, 640)
  assert.equal(fullPt.y, 210)
  assert.equal(fullPt.nx, 0.5)
  assert.equal(fullPt.ny, 0.25)

  // Cropped ROI mapping: canvas at (360, 166, 800x400), point at (396, 125) on 0..1000 grid -> (677, 216)
  const roiPt = mapGridPointToViewport(396, 125, 1280, 840, { x: 360, y: 166, width: 800, height: 400 })
  assert.equal(roiPt.x, 677)
  assert.equal(roiPt.y, 216)
})

test('createVisualGrounder cascades Level-0 AX (0 tokens) -> Level-1 ROI grid -> Level-2 zoom refinement', async () => {
  const calls = []
  const fakeClient = {
    config: { configured: true, provider: 'gemini', model: 'fake' },
    async ask(req) {
      calls.push(req)
      if (calls.length === 1) {
        // Coarse pass on padded canvas (348,154, 824x424): estimate x=400, y=146 -> viewport (678, 216)
        return { text: '{"found":true,"x":400,"y":146,"confidence":0.86}', provider: 'gemini', model: 'fake', latencyMs: 5, usage: { totalTokens: 100 } }
      }
      // Fine zoom pass on 340x180 box centered near (678, 216): pinpoint exact center (497, 500)
      return { text: '{"found":true,"x":497,"y":500,"confidence":0.96}', provider: 'gemini', model: 'fake', latencyMs: 4, usage: { totalTokens: 80 } }
    },
  }

  const grounder = createVisualGrounder(fakeClient)
  const pixels = solidPixels(1280, 840)
  const elements = [{ n: 1, role: 'AXLink', title: '教程', x: 180, y: 240, w: 60, h: 24 }]

  // Level 0: AX hit -> 0 LLM calls
  const axRes = await grounder.ground({
    target: '教程',
    pixels,
    elements,
    encodeImage: async () => ({ base64: 'AA==', mimeType: 'image/png' }),
  })
  assert.equal(axRes.found, true)
  assert.equal(axRes.via, 'ax')
  assert.equal(axRes.tokens, 0)
  assert.equal(axRes.point?.x, 210)
  assert.equal(calls.length, 0)

  // Level 1 + Level 2: Canvas target -> 2 passes (coarse grid + zoom crop)
  const visRes = await grounder.ground({
    target: 'Dataset 1 red legend',
    pixels,
    elements,
    region: { x: 360, y: 166, width: 800, height: 400 },
    encodeImage: async () => ({ base64: 'AA==', mimeType: 'image/png' }),
    refine: true,
  })
  assert.equal(visRes.found, true)
  assert.equal(visRes.via, 'vision-zoom')
  assert.equal(visRes.passes, 2)
  assert.equal(visRes.tokens, 180)
  assert.ok(Math.abs(visRes.point.x - 677) <= 8)
  assert.ok(Math.abs(visRes.point.y - 216) <= 8)
})

test('OpenDive MCP JSON-RPC handler implements initialize, tools/list, hybrid observe, safe act, and ground', async () => {
  const actions = []
  let frameVersion = 0
  const backend = {
    async navigate(url) {
      actions.push(['navigate', url])
      return { url, title: 'Demo Page' }
    },
    async surface() {
      return {
        url: 'https://example.test/',
        title: 'Demo Page',
        width: 1280,
        height: 840,
        hasCanvas: false,
        canvasRects: [],
        domCoverage: 0.96,
        domSignature: 'sig-1',
        elements: [
          { n: 1, role: 'AXLink', title: '教程', x: 180, y: 240, w: 60, h: 24 },
          { n: 2, role: 'AXButton', title: '确认支付', x: 500, y: 300, w: 120, h: 40 },
        ],
      }
    },
    async captureRgba() {
      frameVersion++
      return solidPixels(320, 180, frameVersion > 1 ? 40 : 210, frameVersion > 1 ? 180 : 50, 50)
    },
    async encodeImage() {
      return { base64: 'iVBORw0KGgo=', mimeType: 'image/png' }
    },
    async click(x, y) {
      actions.push(['click', x, y])
    },
    async type(text) {
      actions.push(['type', text])
    },
    async press(keys) {
      actions.push(['press', keys])
    },
    async scroll(dx, dy) {
      actions.push(['scroll', dx, dy])
    },
  }

  const handler = createOpenDiveMcpHandler({ backend, platform: 'linux' })

  const init = await handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
  assert.equal(init.result.serverInfo.name, 'opendive-mcp')

  const list = await handler.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, 5)

  // Observe on high-DOM page -> dom-only, ZERO images attached!
  const obs = await handler.handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'opendive_observe', arguments: { instruction: 'Find tutorial link' } },
  })
  assert.equal(obs.result.content.length, 1)
  const obsPayload = JSON.parse(obs.result.content[0].text)
  assert.equal(obsPayload.observation.mode, 'dom-only')
  assert.equal(obsPayload.observation.imageAttached, false)

  // Act with Chinese 0-LLM instant instruction -> clicks #1 immediately
  const actOk = await handler.handleMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'opendive_act', arguments: { instruction: '点击教程' } },
  })
  const actOkPayload = JSON.parse(actOk.result.content[0].text)
  assert.equal(actOkPayload.ok, true)
  assert.equal(actOkPayload.instantMatched, true)
  assert.deepEqual(actions[0], ['click', 210, 252])

  // Act with risky button -> SafetyGate requires confirmation!
  const actRisky = await handler.handleMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'opendive_act', arguments: { elementId: 2 } },
  })
  assert.equal(actRisky.result.isError, true)
  assert.equal(JSON.parse(actRisky.result.content[0].text).needsConfirmation, true)

  // Act with destructive shell command -> SafetyGate hard denies!
  const actDeny = await handler.handleMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'opendive_act', arguments: { text: 'rm -rf /' } },
  })
  assert.equal(actDeny.result.isError, true)
  assert.equal(JSON.parse(actDeny.result.content[0].text).blocked, true)

  // Wait visual catches the isoluminant red->green flip
  const waitRes = await handler.handleMessage({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'opendive_wait_visual', arguments: { timeoutMs: 1000, pollMs: 50 } },
  })
  assert.equal(JSON.parse(waitRes.result.content[0].text).changed, true)
  assert.equal(waitRes.result.content[1].type, 'image')
})
