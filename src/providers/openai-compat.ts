import { cleanBaseUrl, redactSecret } from "./config.js"
import type { VisionDriver } from "./types.js"

/** OpenAI-compatible multimodal driver (OpenAI, OpenRouter, Qwen-VL, local Ollama / vLLM). */
export const openaiCompatibleDriver: VisionDriver = {
  kind: "openai-compatible",
  async invoke(config, req, fetchImpl, signal) {
    const mimeType = req.mimeType ?? "image/jpeg"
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
  },
}
