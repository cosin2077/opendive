import { Check, Copy } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../lib/docs";

function snippets(zh: boolean) {
    return {
        local: {
            title: zh ? "本地检测" : "Local changes",
            hint: zh ? "用 Node.js 22+ 安装 @opendive/stream，保存为 demo.mjs 并运行 node demo.mjs。中间像素变红，输出的变化区域从 x = 1 开始。无需密钥。"
                : "Install @opendive/stream with Node.js 22+, save as demo.mjs and run node demo.mjs. The middle pixel turns red, so the changed region starts at x = 1. No key needed.",
            code: `import { createFrameDiffer } from '@opendive/stream'

const diff = createFrameDiffer()
const frame = { width: 3, height: 1, rgba: new Uint8ClampedArray(12) }
frame.rgba.fill(255)
diff.compute(frame)?.commitBaseline()
frame.rgba.set([255, 0, 0, 255], 4)
console.log(diff.compute(frame)?.rect)`,
        },
        vision: {
            title: "Live",
            hint: zh ? "手动开启后，Live 可以看画面并请求翻页。示例需要源码版 SDK、用户授权的视频轨和宿主回调。停止时释放视频轨。"
                : "Start Live manually to let it see the slides and request a page turn. This snippet requires a source build, an authorized track and host callbacks. Release the track on stop.",
            code: `import { createLiveSession } from '@opendive/stream/live'
import { attachVideo } from '@opendive/stream/browser'

const live = createLiveSession({
  sourceId: String(tabId), apiKey, masks,
  tools: [{
    name: 'advance_slide',
    description: 'Go to the next slide in this presentation.',
    parameters: { type: 'object', properties: {} },
    execute: (_, { sourceId, signal }) =>
      host.approveAndAdvance(sourceId, signal)
  }],
  onEvent: event => host.render(event)
})

await live.start()
await attachVideo(live.stream, videoTrack)
live.send('${zh ? "翻到下一页，读出标题。" : "Advance one slide and read the title."}', { withNextFrame: true })`,
        },
        mcp: {
            title: zh ? "浏览器工具" : "Browser tools",
            hint: zh ? "在项目内安装 SDK 和 playwright-core，准备 Chromium，再将以下配置加入支持 mcpServers 的客户端。按实际路径替换占位符。"
                : "Install the SDK and playwright-core locally and provide Chromium. For clients that use mcpServers, replace the example paths with your own.",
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
    };
}

type SnippetKey = keyof ReturnType<typeof snippets>;

export function CodeShowcase({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";
    const samples = snippets(isZh);
    const [active, setActive] = useState<SnippetKey>("local");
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
                        {isZh ? "让 Agent 看画面，也能动手操作" : "Give Live the tools it needs."}
                    </h2>
                    <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {isZh ? "平时照常使用你的 Agent。手动开启 Live 后，视觉模型能边看边操作。哪些工具可以用、哪些动作要确认，由你的应用决定。"
                            : "Keep your usual agent until you start Live. The vision model can then request actions as the screen changes. Your app controls the tools and approvals."}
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
                                    onClick={() => { setActive(key); setCopied(false); }}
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
                <a className="mt-5 inline-block text-sm font-medium text-indigo-700 dark:text-indigo-300" href={(isZh ? "/zh" : "") + "/docs/" + (active === "mcp" ? "mcp-guide" : "getting-started")}>
                    {isZh ? "查看完整接入指南 →" : "Read the integration guide →"}
                </a>
            </div>
        </section>
    );
}
