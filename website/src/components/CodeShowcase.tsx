import { Check, Copy } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../lib/docs";

function snippets(zh: boolean) {
    return {
        live: {
            title: zh ? "实时视频流 Live" : "Manual Live",
            hint: zh
                ? "按需开启单连接持久视频流，绑定宿主工具与本地隐私遮罩。平时仍用你原本的主模型，开启 Live 后视觉流即可边看边操作。"
                : "Open a single persistent Gemini Live video session with scoped host tools and local privacy masks. Keep your primary agent for everything else.",
            code: `import { createLiveSession } from '@opendive/stream/live'
import { attachVideo } from '@opendive/stream/browser'

const live = createLiveSession({
  sourceId: String(tabId),
  apiKey,
  masks, // redact sensitive regions locally before frames leave
  tools: [{
    name: 'click_at',
    description: 'Click a visible target on the bound page.',
    parameters: { type: 'object', properties: { gx: { type: 'number' }, gy: { type: 'number' } } },
    execute: (args, { sourceId, signal }) => host.approveAndClick(sourceId, args, signal)
  }],
  onEvent: event => host.render(event)
})

await live.start()
await attachVideo(live.stream, videoTrack)
live.send('${zh ? "筛选 1500 港币以内含早餐的海景酒店，并打开第一家。" : "Filter sea-view hotels under HK$1500 with breakfast, then open the #1 result."}', { withNextFrame: true })`,
        },
        demo: {
            title: zh ? "录屏学流程" : "Learn from Demo",
            hint: zh
                ? "把用户示范操作录下来的画面帧交给 learnFromDemonstration，只读输出有序步骤草稿，绝不执行副作用动作。"
                : "Feed recorded frames from a user walkthrough into learnFromDemonstration to extract an ordered reusable step draft — strictly read-only.",
            code: `import { learnFromDemonstration } from '@opendive/stream/live'

const draft = await learnFromDemonstration({
  apiKey,
  recording, // frames captured locally while user demonstrates
  goal: '${zh ? "提取用户新增待办、勾选完成并筛选已完成列表的可复用步骤。" : "Extract the reusable workflow steps shown in this walkthrough."}'
})

console.log(draft.title)
for (const step of draft.steps) {
  console.log(\`- \${step.action} -> \${step.target} (expect: \${step.expected})\`)
}`,
        },
        mcp: {
            title: zh ? "MCP（给 Coding Agent）" : "MCP (Coding Agents)",
            hint: zh
                ? "给 Claude Code、Codex、Antigravity 或 Cursor 挂上 OpenDive MCP，提供 DOM 优先 + Canvas/ROI 视觉按需介入 + SafetyGate 安全门控。"
                : "Connect OpenDive MCP to Claude Code, Codex, Antigravity, or Cursor for DOM-first observation with on-demand ROI/grid vision and SafetyGate.",
            code: `{
  "mcpServers": {
    "opendive": {
      "command": "node",
      "args": ["/path/to/node_modules/@opendive/stream/mcp/stdio.mjs"],
      "env": { "CHROMIUM": "/path/to/chromium" }
    }
  }
}`,
        },
        local: {
            title: zh ? "底层帧差分" : "Local Frame Diff",
            hint: zh
                ? "零依赖纯 TypeScript，无需 API Key。在本地以亚毫秒级速度检测色度变化与 ROI 区域，过滤闪烁光标，静止画面零传输。"
                : "Zero-dependency TypeScript with no API key required. Sub-millisecond chromatic diffing and ROI cropping skip idle frames and blinking carets.",
            code: `import { createFrameDiffer } from '@opendive/stream'

const diff = createFrameDiffer()
const frame = { width: 3, height: 1, rgba: new Uint8ClampedArray(12) }
frame.rgba.fill(255)
diff.compute(frame)?.commitBaseline()

frame.rgba.set([255, 0, 0, 255], 4)
console.log(diff.compute(frame)?.rect) // { x: 1, y: 0, width: 1, height: 1 }`,
        },
    };
}

type SnippetKey = keyof ReturnType<typeof snippets>;

export function CodeShowcase({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";
    const samples = snippets(isZh);
    const [active, setActive] = useState<SnippetKey>("live");
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(samples[active].code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {}
    };

    return (
        <section className="py-20 sm:py-24">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="max-w-2xl">
                    <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                        {isZh ? "接入方式" : "Integration"}
                    </div>
                    <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                        {isZh ? "保留你的主模型，按需插上实时视频流" : "Keep your primary model. Plug in live vision on demand."}
                    </h2>
                    <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {isZh
                            ? "既可以作为持久视频流会话给浏览器 Agent 使用，也可以录屏学步骤，或通过 MCP 直接接入 Claude Code / Codex。开放哪些工具、何时需要人工确认，完全由宿主掌控。"
                            : "Attach a persistent video session to your browser agent, extract workflows from recordings, or expose hybrid vision over MCP. Your host always owns tool permissions and approvals."}
                    </p>
                </div>

                <div className="linear-card mt-8 overflow-hidden rounded-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/[0.08] bg-slate-50/80 px-4 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
                        <div className="flex flex-wrap gap-1">
                            {(Object.keys(samples) as SnippetKey[]).map((key) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={active === key}
                                    onClick={() => {
                                        setActive(key);
                                        setCopied(false);
                                    }}
                                    className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
                                        active === key
                                            ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-900/10 dark:bg-[#191b22] dark:text-white dark:ring-white/10"
                                            : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                    }`}
                                >
                                    {samples[key].title}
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
                    <p className="px-5 pt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{samples[active].hint}</p>
                    <pre className="mt-4 overflow-x-auto bg-[#f6f8fb] p-5 font-mono text-[12.5px] leading-relaxed text-slate-800 dark:bg-[#0b0c0f] dark:text-[#d8dce6]">
                        <code>{samples[active].code}</code>
                    </pre>
                </div>
                <a
                    className="mt-5 inline-block text-sm font-medium text-indigo-700 dark:text-indigo-300"
                    href={(isZh ? "/zh" : "") + "/docs/" + (active === "mcp" ? "mcp-guide" : "getting-started")}
                >
                    {isZh ? "查看完整接入指南 →" : "Read the integration guide →"}
                </a>
            </div>
        </section>
    );
}
