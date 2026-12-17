import { Check, Copy } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../lib/docs";

const SNIPPETS = {
    duplex: {
        titleEn: "Gemini Live Duplex 1 (WebRTC + Mask)",
        titleZh: "Gemini Live Duplex 1（WebRTC + 遮罩）",
        code: `import { createStream } from '@opendive/stream'
import { attachVideo, createMaskedVideoTrack } from '@opendive/stream/browser'
import { createLiveInteraction, exchangeWebRtcOffer, GEMINI_LIVE_DUPLEX_1_MODEL } from '@opendive/stream/gemini'

// 1. Mint ephemeral auth_token (store: false)
const session = await createLiveInteraction({
  apiKey: process.env.GEMINI_API_KEY!,
  model: GEMINI_LIVE_DUPLEX_1_MODEL, // or 'gemini-live-1' (GA)
  thinkingLevel: 'low',
  speechConfig: [{ voice: 'Puck', language: 'en-US' }],
  mintAuthToken: true,
})

// 2. Physically zero secrets BEFORE pixels hit WebRTC
const stream = createStream({
  sourceId: 'cowork',
  maxFps: 1,
  masks: [{ x: 0.67, y: 0.04, width: 0.30, height: 0.16 }],
})
await attachVideo(stream, displayTrack)
const { track: maskedTrack } = createMaskedVideoTrack(stream, { fps: 1, overlayGrid: true })
pc.addTrack(maskedTrack)`,
    },
    ws: {
        titleEn: "createDive + Live Interactions WS",
        titleZh: "createDive + Live Interactions WS",
        code: `import { createDive } from '@opendive/stream/session'
import { geminiLiveInteractions, createRollingCaptions, GEMINI_LIVE_1_MODEL } from '@opendive/stream/gemini'

const captions = createRollingCaptions({ maxRows: 3 })

const dive = createDive({
  sourceId: 'screen',
  maxFps: 1,
  provider: geminiLiveInteractions({
    interactionId: session.interactionId,
    authToken: session.authToken,
    model: GEMINI_LIVE_1_MODEL, // Duplex 1 auto-enables 200ms silence keepalive
    overlayGrid: true,
    onAudioChunk: b64 => playPcm24k(b64),
    onRawEvent: ev => captions.handleEvent(ev),
  }),
  onEvent: ev => console.log(ev.type),
})

await dive.start()
dive.send('What color is the status indicator?', { withNextFrame: true })`,
    },
    mcp: {
        titleEn: "MCP for Coding Agents",
        titleZh: "Coding Agent 一键接入 MCP",
        code: `{
  "mcpServers": {
    "opendive": {
      "command": "npx",
      "args": ["-y", "-p", "@opendive/stream", "opendive-mcp"],
      "env": {
        "GEMINI_API_KEY": "optional_only_for_canvas_grounding"
      }
    }
  }
}

// Exposes 5 hybrid tools:
// opendive_navigate · opendive_observe (0-img on DOM) · opendive_act (SafetyGate v2.1)
// opendive_wait_visual (causal settle) · opendive_ground (0..1000 grid + zoom)`,
    },
    hybrid: {
        titleEn: "0-LLM Instant + SafetyGate v2.1",
        titleZh: "0-LLM 瞬时直达 + SafetyGate v2.1",
        code: `import { decideObservation } from '@opendive/stream/hybrid'
import { matchInstantAction } from '@opendive/stream/instant'
import { createSafetyGate } from '@opendive/stream/safety'

// 1. Try 0-LLM deterministic fast lane (~1 ms, 0 tokens)
const fast = matchInstantAction('点击教程', elements, viewport)

// 2. Enforce adversarial & 11-language guardrails
const gate = createSafetyGate()
const verdict = await gate.assess(fast?.[0] ?? plannedAction, elements)
// -> 'allow' | 'confirm' | 'deny'

// 3. Cross-modal routing (0 screenshots on structured DOM)
const route = decideObservation({ instruction, domCoverage, hasCanvas, pixelDiffRatio })`,
    },
};

type SnippetKey = keyof typeof SNIPPETS;

export function CodeShowcase({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";
    const [active, setActive] = useState<SnippetKey>("duplex");
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(SNIPPETS[active].code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {}
    };

    return (
        <section className="py-20 sm:py-24">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="max-w-2xl">
                    <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                        {isZh ? "开发者体验" : "Developer Ergonomics"}
                    </div>
                    <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                        {isZh ? "几行代码，接入全双工视觉流与 MCP" : "Drop-in TypeScript primitives."}
                    </h2>
                </div>

                <div className="linear-card mt-8 overflow-hidden rounded-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/[0.08] bg-slate-50/80 px-4 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
                        <div className="flex flex-wrap gap-1">
                            {(Object.keys(SNIPPETS) as SnippetKey[]).map((key) => (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => setActive(key)}
                                    className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
                                        active === key
                                            ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-900/10 dark:bg-[#191b22] dark:text-white dark:ring-white/10"
                                            : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                    }`}
                                >
                                    {isZh ? SNIPPETS[key].titleZh : SNIPPETS[key].titleEn}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-900/10 bg-white px-2.5 py-1 font-mono text-[11.5px] text-slate-600 transition hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ea4b0] dark:hover:text-white"
                        >
                            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                            <span>{copied ? (isZh ? "已复制" : "Copied") : isZh ? "复制" : "Copy"}</span>
                        </button>
                    </div>
                    <pre className="overflow-x-auto bg-[#f6f8fb] p-5 font-mono text-[12.5px] leading-relaxed text-slate-800 dark:bg-[#0b0c0f] dark:text-[#d8dce6]">
                        <code>{SNIPPETS[active].code}</code>
                    </pre>
                </div>
            </div>
        </section>
    );
}
