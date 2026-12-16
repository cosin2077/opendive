#!/usr/bin/env node
/**
 * OpenDive Visual Studio — local interactive server (`pnpm studio` / `pnpm dev`).
 *
 * - Serves an interactive browser workbench demonstrating:
 *   1) 256x144 RGB chromatic diff, ROI cropping, blinking-caret rejection & privacy masks
 *   2) Hybrid observation router, EN+CJK 0-LLM instant actions & SafetyGate v2.1
 *   3) Live Gemini / OpenAI-compatible vision calls via a safe loopback proxy
 * - Reads `.env` strictly on the local server; API keys are NEVER sent to the browser.
 */
import http from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createVisionClient, describeLlmConfig, parseDotEnv, resolveLlmConfig } from '@opendive/stream/llm'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')

function loadEnv() {
  const merged = { ...process.env }
  const envPath = join(ROOT, '.env')
  if (existsSync(envPath)) {
    const parsed = parseDotEnv(readFileSync(envPath, 'utf8'))
    for (const [k, v] of Object.entries(parsed)) {
      if (!merged[k]) merged[k] = v
    }
  }
  return merged
}

const env = loadEnv()
const llmConfig = resolveLlmConfig(env)
const visionClient = llmConfig ? createVisionClient(llmConfig) : null

const portArgIdx = process.argv.indexOf('--port')
const PORT = Number(
  (portArgIdx >= 0 ? process.argv[portArgIdx + 1] : undefined) || env.OPENDIVE_STUDIO_PORT || 4173,
)

const bundle = await build({
  entryPoints: [join(HERE, 'client.js')],
  bundle: true,
  format: 'esm',
  write: false,
  minify: false,
  sourcemap: 'inline',
})
const clientJs = bundle.outputFiles[0].text
const indexHtml = readFileSync(join(HERE, 'index.html'), 'utf8')

function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let total = 0
    req.on('data', chunk => {
      total += chunk.length
      if (total > maxBytes) {
        rejectBody(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
      } catch {
        rejectBody(new Error('Invalid JSON body'))
      }
    })
    req.on('error', rejectBody)
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(indexHtml)
    return
  }

  if (req.method === 'GET' && url.pathname === '/studio.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' })
    res.end(clientJs)
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(describeLlmConfig(llmConfig)))
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/vision') {
    if (!visionClient) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'No GEMINI_API_KEY or OPENAI_API_KEY found in .env or environment.' }))
      return
    }
    try {
      const body = await readJsonBody(req)
      const reply = await visionClient.ask({
        systemPrompt: 'You are an accurate, concise visual UI observer for OpenDive.',
        prompt: String(body.prompt || 'Describe what you see.'),
        ...(typeof body.imageBase64 === 'string' && body.imageBase64 ? { imageBase64: body.imageBase64 } : {}),
        ...(typeof body.mimeType === 'string' && body.mimeType ? { mimeType: body.mimeType } : {}),
        maxOutputTokens: 512,
      })
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(reply))
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
    }
    return
  }

  res.writeHead(404, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: 'Not found' }))
})

server.listen(PORT, '127.0.0.1', () => {
  const summary = describeLlmConfig(llmConfig)
  console.log(`\n  OpenDive Visual Studio running at: http://127.0.0.1:${PORT}`)
  console.log(
    summary.configured
      ? `  LLM Vision Proxy: READY (${summary.provider} / ${summary.model})`
      : `  LLM Vision Proxy: OFFLINE (copy .env.example -> .env and set GEMINI_API_KEY to enable Tab 3)`,
  )
  console.log(`  Press Ctrl+C to stop.\n`)
})
