import { cleanBaseUrl, redactSecret } from "./config.js"
import type { VisionDriver } from "./types.js"

/** Google Gemini REST multimodal driver (`x-goog-api-key` header, never URL query params). */
export const geminiRestDriver: VisionDriver = {
  kind: "gemini",
  async invoke(config, req, fetchImpl, signal) {
    const mimeType = req.mimeType ?? "image/jpeg"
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
  },
}
