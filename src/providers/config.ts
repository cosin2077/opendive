import {
  DEFAULT_GEMINI_BASE_URL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  type LlmConfig,
  type LlmConfigSummary,
  type LlmProviderKind,
} from "./types.js"

/** Minimal zero-dependency `.env` parser for local CLI examples and dev servers. */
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

export function cleanBaseUrl(url: string): string {
  return url.replace(/\/+$/, "")
}

export function redactSecret(text: string, secret: string): string {
  if (!secret) return text
  return text.split(secret).join("[REDACTED]")
}

/**
 * Resolve Gemini or OpenAI-compatible vision config from environment variables.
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
