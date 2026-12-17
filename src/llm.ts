export {
  DEFAULT_GEMINI_BASE_URL,
  DEFAULT_GEMINI_DUPLEX_MODEL,
  DEFAULT_GEMINI_LIVE_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  type LlmConfig,
  type LlmConfigSummary,
  type LlmProviderKind,
  type VisionClient,
  type VisionClientOptions,
  type VisionDriver,
  type VisionRequest,
  type VisionResponse,
  type VisionUsage,
} from "./providers/types.js"
export { cleanBaseUrl, describeLlmConfig, parseDotEnv, redactSecret, resolveLlmConfig } from "./providers/config.js"
export { geminiRestDriver } from "./providers/gemini-rest.js"
export { openaiCompatibleDriver } from "./providers/openai-compat.js"
export { createVisionClient } from "./providers/client.js"
export { createVisualGrounder, type GroundRequest, type GroundResult } from "./providers/grounder.js"
