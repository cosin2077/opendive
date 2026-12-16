/**
 * Zero-dependency LLM / Vision provider configuration and REST client helpers
 * for OpenDive host integrations (Gemini & OpenAI-compatible multimodal models).
 *
 * Keeps API keys out of URLs and error messages; works identically in Node,
 * browser extensions (Chrome MV3), and edge runtimes via standard `fetch`.
 */

export type LlmProviderKind = "gemini" | "openai-compatible"

export interface LlmConfig {
  provider: LlmProviderKind
  apiKey: string
  model: string
  baseUrl: string
  timeoutMs?: number
}

export interface LlmConfigSummary {
  configured: boolean
  provider?: LlmProviderKind
  model?: string
  baseUrl?: string
}

export interface VisionRequest {
  prompt: string
  systemPrompt?: string
  /** Base64-encoded image bytes (without data: prefix). Optional for text-only / dom-only turns. */
  imageBase64?: string
  mimeType?: string
  maxOutputTokens?: number
  temperature?: number
  signal?: AbortSignal
}

export interface VisionUsage {
  promptTokens?: number
  outputTokens?: number
  totalTokens?: number
}

export interface VisionResponse {
  text: string
  provider: LlmProviderKind
  model: string
  latencyMs: number
  usage?: VisionUsage
}

export interface VisionClient {
  readonly config: LlmConfigSummary
  ask(request: VisionRequest): Promise<VisionResponse>
}

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
export const DEFAULT_GEMINI_LIVE_MODEL = "gemini-2.5-flash-native-audio-preview"
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"

/**
 * Minimal zero-dependency `.env` parser for local CLI examples and dev servers.
 */
export function parseDotEnv(source: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).replace(/^export\s+/, "").trim()
    if (!key) continue
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    } else {
      const hash = val.indexOf(" #")
      if (hash >= 0) val = val.slice(0, hash).trim()
    }
    out[key] = val
  }
  return out
}

function cleanBaseUrl(url: string): string {
  return url.replace(/\/+$/, "")
}

/**
 * Resolve Gemini or OpenAI-compatible vision config from environment variables
 * (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_BASE_URL`, `OPENAI_API_KEY`,
 * `OPENAI_MODEL`, `OPENAI_BASE_URL`, `OPENDIVE_PROVIDER`).
 * Returns `undefined` if no usable API key is present.
 */
export function resolveLlmConfig(
  env: Record<string, string | undefined>,
  overrides: Partial<LlmConfig> = {},
): LlmConfig | undefined {
  const requested = overrides.provider ?? (env.OPENDIVE_PROVIDER as LlmProviderKind | undefined)
  const geminiKey = (overrides.provider === "gemini" ? overrides.apiKey : undefined) ?? env.GEMINI_API_KEY?.trim()
  const openaiKey =
    (overrides.provider === "openai-compatible" ? overrides.apiKey : undefined) ?? env.OPENAI_API_KEY?.trim()

  const pickGemini = (): LlmConfig | undefined => {
    const apiKey = overrides.apiKey?.trim() || geminiKey
    if (!apiKey) return undefined
    return {
      provider: "gemini",
      apiKey,
      model: overrides.model?.trim() || env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      baseUrl: cleanBaseUrl(overrides.baseUrl?.trim() || env.GEMINI_BASE_URL?.trim() || DEFAULT_GEMINI_BASE_URL),
      ...(overrides.timeoutMs !== undefined ? { timeoutMs: overrides.timeoutMs } : {}),
    }
  }

  const pickOpenAI = (): LlmConfig | undefined => {
    const apiKey = overrides.apiKey?.trim() || openaiKey
    if (!apiKey) return undefined
    return {
      provider: "openai-compatible",
      apiKey,
      model: overrides.model?.trim() || env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
      baseUrl: cleanBaseUrl(overrides.baseUrl?.trim() || env.OPENAI_BASE_URL?.trim() || DEFAULT_OPENAI_BASE_URL),
      ...(overrides.timeoutMs !== undefined ? { timeoutMs: overrides.timeoutMs } : {}),
    }
  }

  if (requested === "gemini") return pickGemini()
  if (requested === "openai-compatible") return pickOpenAI()
  return pickGemini() ?? pickOpenAI()
}

export function describeLlmConfig(config: LlmConfig | undefined): LlmConfigSummary {
  if (!config) return { configured: false }
  return {
    configured: true,
    provider: config.provider,
    model: config.model,
    baseUrl: config.baseUrl,
  }
}

function redactSecret(text: string, secret: string): string {
  if (!secret) return text
  return text.split(secret).join("[REDACTED]")
}

/**
 * Create a lightweight multimodal REST client for Gemini or OpenAI-compatible
 * providers (OpenAI, OpenRouter, DeepSeek, Qwen, local Ollama / vLLM).
 */
export function createVisionClient(config: LlmConfig, fetchImpl: typeof fetch = fetch): VisionClient {
  const summary = describeLlmConfig(config)
  const timeoutMs = config.timeoutMs ?? 30_000

  async function ask(req: VisionRequest): Promise<VisionResponse> {
    if (!req.prompt.trim()) throw new Error("VisionRequest.prompt must not be empty")
    const startedAt = performance.now()
    const mimeType = req.mimeType ?? "image/jpeg"
    const signal = req.signal
      ? AbortSignal.any([req.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)

    try {
      if (config.provider === "gemini") {
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
          { text: req.prompt },
        ]
        if (req.imageBase64) {
          parts.push({ inlineData: { mimeType, data: req.imageBase64 } })
        }
        const body: Record<string, unknown> = {
          contents: [{ role: "user", parts }],
          ...(req.systemPrompt ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } } : {}),
          ...(req.maxOutputTokens !== undefined || req.temperature !== undefined
            ? {
                generationConfig: {
                  ...(req.maxOutputTokens !== undefined ? { maxOutputTokens: req.maxOutputTokens } : {}),
                  ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
                },
              }
            : {}),
        }
        const url = `${cleanBaseUrl(config.baseUrl)}/models/${encodeURIComponent(config.model)}:generateContent`
        const res = await fetchImpl(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": config.apiKey,
          },
          body: JSON.stringify(body),
          signal,
        })
        if (!res.ok) {
          const errText = await res.text().catch(() => "")
          throw new Error(`Gemini API ${res.status}: ${redactSecret(errText.slice(0, 220), config.apiKey)}`)
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
          usageMetadata?: {
            promptTokenCount?: number
            candidatesTokenCount?: number
            totalTokenCount?: number
          }
        }
        const text = (json.candidates?.[0]?.content?.parts ?? [])
          .map(p => p.text ?? "")
          .join("")
          .trim()
        const u = json.usageMetadata
        return {
          text,
          provider: "gemini",
          model: config.model,
          latencyMs: Math.round(performance.now() - startedAt),
          ...(u
            ? {
                usage: {
                  ...(u.promptTokenCount !== undefined ? { promptTokens: u.promptTokenCount } : {}),
                  ...(u.candidatesTokenCount !== undefined ? { outputTokens: u.candidatesTokenCount } : {}),
                  ...(u.totalTokenCount !== undefined ? { totalTokens: u.totalTokenCount } : {}),
                },
              }
            : {}),
        }
      }

      // OpenAI-compatible Chat Completions (OpenAI, OpenRouter, Ollama, vLLM, Qwen, etc.)
      const userContent: Array<
        { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }
      > = [{ type: "text", text: req.prompt }]
      if (req.imageBase64) {
        userContent.push({
          type: "image_url",
          image_url: { url: `data:${mimeType};base64,${req.imageBase64}` },
        })
      }
      const messages: Array<{ role: string; content: unknown }> = []
      if (req.systemPrompt) messages.push({ role: "system", content: req.systemPrompt })
      messages.push({ role: "user", content: userContent })

      const body: Record<string, unknown> = {
        model: config.model,
        messages,
        ...(req.maxOutputTokens !== undefined ? { max_tokens: req.maxOutputTokens } : {}),
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      }
      const url = `${cleanBaseUrl(config.baseUrl)}/chat/completions`
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      })
      if (!res.ok) {
        const errText = await res.text().catch(() => "")
        throw new Error(`OpenAI-compatible API ${res.status}: ${redactSecret(errText.slice(0, 220), config.apiKey)}`)
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      }
      const rawContent = json.choices?.[0]?.message?.content
      const text =
        typeof rawContent === "string"
          ? rawContent.trim()
          : Array.isArray(rawContent)
            ? rawContent
                .map(c => c.text ?? "")
                .join("")
                .trim()
            : ""
      const u = json.usage
      return {
        text,
        provider: "openai-compatible",
        model: config.model,
        latencyMs: Math.round(performance.now() - startedAt),
        ...(u
          ? {
              usage: {
                ...(u.prompt_tokens !== undefined ? { promptTokens: u.prompt_tokens } : {}),
                ...(u.completion_tokens !== undefined ? { outputTokens: u.completion_tokens } : {}),
                ...(u.total_tokens !== undefined ? { totalTokens: u.total_tokens } : {}),
              },
            }
          : {}),
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(redactSecret(msg, config.apiKey))
    }
  }

  return { config: summary, ask }
}
