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
            title: zh ? "询问画面" : "Ask about a frame",
            hint: zh ? "浏览器接入片段。由你的应用提供用户的 Gemini 密钥 apiKey 和获准分享的画面 pixels。每次提问会将该帧发给 Google，可能产生费用。"
                : "Browser integration snippet. Your app supplies the user’s Gemini apiKey and an authorized frame named pixels. Each query sends that frame to Google and may incur charges.",
            code: `import { createDuplexVisionSidecar } from '@opendive/stream/sidecar'

const vision = createDuplexVisionSidecar({ apiKey })
try {
  const { text } = await vision.observe('${zh ? "图中有哪几条线？" : "Which lines are visible?"}', { pixels })
  const { point } = await vision.locate('${zh ? "蓝色图例" : "Blue legend label"}', { pixels })
  console.log(text, point)
} finally {
  vision.close()
}`,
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
                        {isZh ? "给现有 Agent 加上视觉能力" : "Keep your agent and your model."}
                    </h2>
                    <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {isZh ? "应用负责取得授权、选择画面和执行操作。OpenDive 在本地检测变化。需要看懂画面时，可以请 Gemini Live 分析，再将文字或坐标返回给主模型。"
                            : "Your app controls permissions, capture, and actions. OpenDive can detect changes locally or ask Gemini Live to return text or coordinates to your primary model."}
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
