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

/** Pluggable multimodal transport driver (Gemini REST, OpenAI-compatible, or custom). */
export interface VisionDriver {
  readonly kind: LlmProviderKind
  invoke(
    config: LlmConfig,
    request: VisionRequest,
    fetchImpl: typeof fetch,
    signal: AbortSignal,
  ): Promise<{ text: string; usage?: VisionUsage }>
}

export interface VisionClientOptions {
  fetch?: typeof fetch
  driver?: VisionDriver
}

export interface VisionClient {
  readonly config: LlmConfigSummary
  ask(request: VisionRequest): Promise<VisionResponse>
}

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
export const DEFAULT_GEMINI_LIVE_MODEL = "gemini-live-1"
export const DEFAULT_GEMINI_DUPLEX_MODEL = "gemini-live-duplex-1"
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
