#!/usr/bin/env node
/**
 * OpenDive MCP Server (stdio JSON-RPC 2.0) for Claude Code, Codex, Antigravity, Cursor & Hermes.
 *
 * Usage:
 *   opendive-mcp
 *   # or: node mcp/stdio.mjs
 *
 * Environment (optional, for `opendive_ground` visual fallback on canvas/DOM-opaque targets):
 *   GEMINI_API_KEY / GEMINI_MODEL  (or OPENAI_API_KEY / OPENAI_MODEL / OPENAI_BASE_URL)
 *   CHROMIUM=/usr/bin/chromium     (optional custom Chromium binary)
 *   OPENDIVE_HEADLESS=0            (set 0 to show visible browser window)
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createVisionClient, createVisualGrounder, parseDotEnv, resolveLlmConfig } from '@opendive/stream/llm'
import { createOpenDiveMcpHandler } from '@opendive/stream/mcp'
import { createPlaywrightBackend } from './playwright-backend.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadEnv() {
  const merged = { ...process.env }
  for (const candidate of [join(process.cwd(), '.env'), join(ROOT, '.env')]) {
    if (existsSync(candidate)) {
      for (const [k, v] of Object.entries(parseDotEnv(readFileSync(candidate, 'utf8')))) {
        if (!merged[k]) merged[k] = v
      }
    }
  }
  return merged
}

const env = loadEnv()
const llmConfig = resolveLlmConfig(env)
const visionClient = llmConfig ? createVisionClient(llmConfig) : undefined
const grounder = createVisualGrounder(visionClient)

// Lazy-init Playwright on first tool call so `initialize` and `tools/list` respond in <10ms
let backendPromise
function getBackend() {
  backendPromise ??= createPlaywrightBackend()
  return backendPromise
}

const lazyBackend = {
  navigate: url => getBackend().then(b => b.navigate(url)),
  surface: () => getBackend().then(b => b.surface()),
  captureRgba: () => getBackend().then(b => b.captureRgba()),
  encodeImage: pixels => getBackend().then(b => b.encodeImage(pixels)),
  click: (x, y) => getBackend().then(b => b.click(x, y)),
  type: text => getBackend().then(b => b.type(text)),
  press: keys => getBackend().then(b => b.press(keys)),
  scroll: (dx, dy) => getBackend().then(b => b.scroll(dx, dy)),
  close: () => (backendPromise ? backendPromise.then(b => b.close()) : Promise.resolve()),
}

const platform = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux'
const handler = createOpenDiveMcpHandler({
  backend: lazyBackend,
  grounder,
  platform,
})

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', async line => {
  const trimmed = line.trim()
  if (!trimmed) return
  try {
    const req = JSON.parse(trimmed)
    const res = await handler.handleMessage(req)
    if (res) process.stdout.write(JSON.stringify(res) + '\n')
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
      }) + '\n',
    )
  }
})

async function shutdown() {
  await lazyBackend.close().catch(() => {})
  process.exit(0)
}
rl.on('close', shutdown)
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
