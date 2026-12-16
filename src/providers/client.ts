import { describeLlmConfig, redactSecret } from "./config.js"
import { geminiRestDriver } from "./gemini-rest.js"
import { openaiCompatibleDriver } from "./openai-compat.js"
import type {
  LlmConfig,
  LlmProviderKind,
  VisionClient,
  VisionClientOptions,
  VisionDriver,
  VisionRequest,
  VisionResponse,
} from "./types.js"

const DEFAULT_DRIVERS: Record<LlmProviderKind, VisionDriver> = {
  gemini: geminiRestDriver,
  "openai-compatible": openaiCompatibleDriver,
}

/**
 * Create a lightweight multimodal REST client backed by a pluggable `VisionDriver`
 * (defaults to `geminiRestDriver` or `openaiCompatibleDriver`).
 * Accepts either a `fetch` function (backwards-compatible) or `VisionClientOptions`.
 */
export function createVisionClient(
  config: LlmConfig,
  optionsOrFetch: VisionClientOptions | typeof fetch = {},
): VisionClient {
  const opts: VisionClientOptions =
    typeof optionsOrFetch === "function" ? { fetch: optionsOrFetch } : optionsOrFetch
  const fetchImpl = opts.fetch ?? fetch
  const driver = opts.driver ?? DEFAULT_DRIVERS[config.provider]
  const summary = describeLlmConfig(config)
  const timeoutMs = config.timeoutMs ?? 30_000

  async function ask(req: VisionRequest): Promise<VisionResponse> {
    if (!req.prompt.trim()) throw new Error("VisionRequest.prompt must not be empty")
    const startedAt = performance.now()
    const signal = req.signal
      ? AbortSignal.any([req.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)

    try {
      const result = await driver.invoke(config, req, fetchImpl, signal)
      return {
        text: result.text,
        provider: config.provider,
        model: config.model,
        latencyMs: Math.round(performance.now() - startedAt),
        ...(result.usage ? { usage: result.usage } : {}),
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(redactSecret(msg, config.apiKey))
    }
  }

  return { config: summary, ask }
}
