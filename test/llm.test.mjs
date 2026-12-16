import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createVisionClient,
  describeLlmConfig,
  parseDotEnv,
  resolveLlmConfig,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
} from '@opendive/stream/llm'

test('parseDotEnv parses comments, exports, quotes, and inline comments', () => {
  const parsed = parseDotEnv(`
    # comment line
    GEMINI_API_KEY="secret-123"
    export GEMINI_MODEL='gemini-2.5-flash'
    OPENAI_BASE_URL=http://127.0.0.1:11434/v1 # local ollama
  `)
  assert.equal(parsed.GEMINI_API_KEY, 'secret-123')
  assert.equal(parsed.GEMINI_MODEL, 'gemini-2.5-flash')
  assert.equal(parsed.OPENAI_BASE_URL, 'http://127.0.0.1:11434/v1')
})

test('resolveLlmConfig auto-detects Gemini then OpenAI-compatible and describeLlmConfig redacts keys', () => {
  assert.equal(resolveLlmConfig({}), undefined)
  assert.deepEqual(describeLlmConfig(undefined), { configured: false })

  const gem = resolveLlmConfig({ GEMINI_API_KEY: 'gem-key-xyz' })
  assert.equal(gem?.provider, 'gemini')
  assert.equal(gem?.model, DEFAULT_GEMINI_MODEL)
  const gemSummary = describeLlmConfig(gem)
  assert.equal(gemSummary.configured, true)
  assert.equal('apiKey' in gemSummary, false)

  const oai = resolveLlmConfig({
    GEMINI_API_KEY: 'gem-key-xyz',
    OPENAI_API_KEY: 'oai-key-xyz',
    OPENDIVE_PROVIDER: 'openai-compatible',
    OPENAI_BASE_URL: 'https://openrouter.ai/api/v1/',
  })
  assert.equal(oai?.provider, 'openai-compatible')
  assert.equal(oai?.model, DEFAULT_OPENAI_MODEL)
  assert.equal(oai?.baseUrl, 'https://openrouter.ai/api/v1')
})

test('createVisionClient formats Gemini & OpenAI-compatible requests and redacts keys from errors', async () => {
  let lastUrl = ''
  let lastHeaders = {}
  let lastBody = null
  const fakeFetch = async (url, init) => {
    lastUrl = String(url)
    lastHeaders = init.headers
    lastBody = JSON.parse(init.body)
    if (lastUrl.includes(':generateContent')) {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Green badge detected.' }] } }],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 8, totalTokenCount: 128 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: 'OpenAI vision ok.' } }],
        usage: { prompt_tokens: 90, completion_tokens: 5, total_tokens: 95 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const gemClient = createVisionClient(
    {
      provider: 'gemini',
      apiKey: 'SUPER_SECRET_GEM_KEY',
      model: 'gemini-2.5-flash',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    },
    fakeFetch,
  )
  const gemRes = await gemClient.ask({ prompt: 'Check badge', imageBase64: 'AAAA', mimeType: 'image/png' })
  assert.equal(gemRes.text, 'Green badge detected.')
  assert.equal(gemRes.usage?.totalTokens, 128)
  assert.equal(lastUrl.includes('SUPER_SECRET_GEM_KEY'), false)
  assert.equal(lastHeaders['x-goog-api-key'], 'SUPER_SECRET_GEM_KEY')
  assert.equal(lastBody.contents[0].parts[1].inlineData.mimeType, 'image/png')

  const oaiClient = createVisionClient(
    {
      provider: 'openai-compatible',
      apiKey: 'SUPER_SECRET_OAI_KEY',
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    },
    fakeFetch,
  )
  const oaiRes = await oaiClient.ask({ prompt: 'Describe', imageBase64: 'BBBB' })
  assert.equal(oaiRes.text, 'OpenAI vision ok.')
  assert.equal(oaiRes.usage?.totalTokens, 95)
  assert.equal(lastHeaders.Authorization, 'Bearer SUPER_SECRET_OAI_KEY')
  assert.equal(lastBody.messages[0].content[1].image_url.url, 'data:image/jpeg;base64,BBBB')

  // Error redaction check
  const failClient = createVisionClient(
    {
      provider: 'gemini',
      apiKey: 'LEAK_TEST_TOKEN_999',
      model: 'gemini-2.5-flash',
      baseUrl: 'https://example.test/v1beta',
    },
    async () => new Response('invalid key LEAK_TEST_TOKEN_999', { status: 401 }),
  )
  await assert.rejects(
    () => failClient.ask({ prompt: 'hi' }),
    err => !String(err.message).includes('LEAK_TEST_TOKEN_999') && String(err.message).includes('[REDACTED]'),
  )

  // Custom VisionDriver injection check
  const customClient = createVisionClient(
    {
      provider: 'gemini',
      apiKey: 'CUSTOM_KEY',
      model: 'custom-vlm',
      baseUrl: 'https://custom.local',
    },
    {
      driver: {
        kind: 'gemini',
        async invoke(_cfg, req) {
          return { text: `custom:${req.prompt}`, usage: { totalTokens: 7 } }
        },
      },
    },
  )
  const customRes = await customClient.ask({ prompt: 'ping' })
  assert.equal(customRes.text, 'custom:ping')
  assert.equal(customRes.usage?.totalTokens, 7)
})

test('layered subpath exports (@opendive/stream/safety, /instant, createFrameDiffer) work standalone', async () => {
  const { createFrameDiffer } = await import('@opendive/stream')
  const { createSafetyGate, isRiskyText, isSafeBackOut } = await import('@opendive/stream/safety')
  const { matchInstantAction } = await import('@opendive/stream/instant')

  const differ = createFrameDiffer({ diff: { mode: 'exact' } })
  const f1 = { width: 2, height: 2, rgba: new Uint8ClampedArray(16).fill(10) }
  const f2 = { width: 2, height: 2, rgba: new Uint8ClampedArray(16).fill(10) }
  const d1 = differ.compute(f1)
  assert.ok(d1?.structural)
  d1.commitBaseline()
  assert.equal(differ.compute(f2), undefined)

  assert.equal(isRiskyText('确认支付'), true)
  assert.equal(isSafeBackOut('取消'), true)
  const gate = createSafetyGate()
  const verdict = await gate.assess({ kind: 'type', text: 'rm -rf /', raw: 'rm -rf /' }, [])
  assert.equal(verdict.action, 'deny')

  const hit = matchInstantAction('向下滚动一页', [], { width: 1280, height: 840 })
  assert.equal(hit?.[0]?.kind, 'scroll')
})
