import { motion } from "framer-motion";
import { ArrowRight, BookOpen, Check, Copy, Radio, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../lib/docs";

export function HeroStage({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";
    const [copied, setCopied] = useState(false);
    const installCmd = "npm install @opendive/stream";

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(installCmd);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {}
    };

    const studioHref = isZh ? "/zh/studio" : "/studio";
    const docsHref = isZh ? "/zh/docs/getting-started" : "/docs/getting-started";

    return (
        <section className="relative overflow-hidden linear-grid-bg pb-20 pt-16 sm:pb-24 sm:pt-22">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="mx-auto max-w-3xl text-center">
                    <motion.a
                        href={studioHref}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.35 }}
                        className="inline-flex items-center gap-2 rounded-full border border-indigo-500/20 bg-white/90 px-3.5 py-1 text-[12px] font-medium text-indigo-700 shadow-2xs transition hover:border-indigo-500/40 dark:border-[#818cf8]/25 dark:bg-white/[0.04] dark:text-[#c7d2fe]"
                    >
                        <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                        </span>
                        <span>
                            {isZh
                                ? "v0.5.0 发布 · 解耦双工视频流侧车 & Gemini Live 1 / Duplex 1"
                                : "v0.5.0 Released · Decoupled Duplex Vision Sidecar & Gemini Live 1 / Duplex 1"}
                        </span>
                        <ArrowRight className="h-3 w-3" />
                    </motion.a>

                    <motion.h1
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, delay: 0.05 }}
                        className="hero-headline-gradient mt-6 text-4xl font-semibold tracking-[-0.038em] sm:text-6xl sm:leading-[1.06]"
                    >
                        {isZh ? (
                            <>
                                为 Agent 而生的
                                <br className="hidden sm:inline" />
                                <span className="accent-text-gradient">实时混合视觉感知流</span>
                            </>
                        ) : (
                            <>
                                Real-time visual perception
                                <br className="hidden sm:inline" />
                                <span className="accent-text-gradient">built for AI agents.</span>
                            </>
                        )}
                    </motion.h1>

                    <motion.p
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, delay: 0.1 }}
                        className="mx-auto mt-5 max-w-2xl text-[15.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98] sm:text-[17px]"
                    >
                        {isZh
                            ? "集 0-LLM 瞬时快车道、256×144 三通道 RGB 色度差分、像素级隐私遮罩、SafetyGate v2.1、MCP 服务与 Gemini Live Duplex 1 全双工音视频流于一体的零依赖 TypeScript SDK。"
                            : "Zero-dependency hybrid perception SDK combining a 0-LLM instant lane, 256×144 RGB chromatic diff, pixel-level privacy masks, SafetyGate v2.1, MCP, and Gemini Live Duplex 1."}
                    </motion.p>

                    <motion.div
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, delay: 0.15 }}
                        className="mt-8 flex flex-wrap items-center justify-center gap-3"
                    >
                        <a
                            href={studioHref}
                            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-[14px] font-medium text-white shadow-sm transition hover:bg-slate-800 dark:bg-[#f7f8f8] dark:text-[#08090a] dark:hover:bg-white"
                        >
                            <Radio className="h-4 w-4 text-emerald-400 dark:text-emerald-600" />
                            <span>{isZh ? "启动 Live Studio 在线体验" : "Launch Live Studio"}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                        </a>

                        <a
                            href={docsHref}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-900/12 bg-white px-5 py-2.5 text-[14px] font-medium text-slate-900 shadow-2xs transition hover:border-slate-900/25 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:shadow-none dark:hover:border-white/25 dark:hover:bg-white/[0.09]"
                        >
                            <BookOpen className="h-4 w-4 text-indigo-600 dark:text-[#818cf8]" />
                            <span>{isZh ? "阅读文档" : "Documentation"}</span>
                        </a>

                        <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-2.5 rounded-lg border border-slate-900/10 bg-white/90 px-4 py-2.5 font-mono text-[12.5px] text-slate-700 shadow-2xs transition hover:border-indigo-500/35 dark:border-white/10 dark:bg-[#0d0e11] dark:text-[#cfd3da] dark:hover:border-[#818cf8]/40"
                        >
                            <span className="text-slate-400 dark:text-[#5f6570]">$</span>
                            <span>{installCmd}</span>
                            {copied ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                                <Copy className="h-3.5 w-3.5 text-slate-400" />
                            )}
                        </button>
                    </motion.div>
                </div>

                {/* Linear-style Interactive 3-Lane Visual Architecture Diagram */}
                <motion.div
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55, delay: 0.22 }}
                    className="linear-card mx-auto mt-14 max-w-5xl overflow-hidden rounded-2xl p-5 sm:p-7"
                >
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/[0.06] pb-3.5 dark:border-white/[0.06]">
                        <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-slate-200 dark:bg-white/15" />
                            <span className="h-2.5 w-2.5 rounded-full bg-slate-200 dark:bg-white/15" />
                            <span className="h-2.5 w-2.5 rounded-full bg-slate-200 dark:bg-white/15" />
                            <span className="ml-2 font-mono text-[11.5px] text-slate-500 dark:text-[#7b818c]">
                                @opendive/stream · 3-lane perception pipeline
                            </span>
                        </div>
                        <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300">
                            {isZh ? "零外部运行时依赖 · 浏览器 / MV3 / Node 通用" : "0 runtime deps · Browser / MV3 / Node"}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        {/* Lane 0 */}
                        <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-white/[0.02]">
                            <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                    <Zap className="h-3.5 w-3.5" /> LANE 0 · INSTANT
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">~1 ms · 0 tok</span>
                            </div>
                            <h3 className="mt-2.5 text-[14.5px] font-semibold text-slate-900 dark:text-white">
                                {isZh ? "0-LLM 瞬时快车道" : "0-LLM Deterministic Fast Lane"}
                            </h3>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                                {isZh
                                    ? "中/英/西三语明确操作（滚动、快捷键、AX 点击）毫秒直达，过 SafetyGate v2.1 后直接执行。"
                                    : "EN + ZH + ES scrolls, browser shortcuts & AX clicks execute locally in ~1 ms behind SafetyGate v2.1."}
                            </p>
                            <div className="mt-3 rounded-lg border border-slate-900/[0.06] bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:border-white/[0.06] dark:bg-[#0b0c0f] dark:text-[#cfd3da]">
                                &quot;{isZh ? "点击教程" : "Click 24-Hour"}&quot; → <span className="text-emerald-600 dark:text-emerald-400">press #2</span>
                            </div>
                        </div>

                        {/* Lane 1 */}
                        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-4 dark:border-[#818cf8]/25 dark:bg-[#5e6ad2]/[0.08]">
                            <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-indigo-700 dark:text-[#a5b4fc]">
                                    <Sparkles className="h-3.5 w-3.5" /> LANE 1 · HYBRID
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">-95.8% img</span>
                            </div>
                            <h3 className="mt-2.5 text-[14.5px] font-semibold text-slate-900 dark:text-white">
                                {isZh ? "跨模态视觉路由 + 标尺定位" : "Hybrid Router & Grid Grounder"}
                            </h3>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                                {isZh
                                    ? "DOM 页保持 0 截图；遇 Canvas、图表或停滞自动切视觉流，并用 0..1000 标尺 + 局部放大实现 0px 定位。"
                                    : "0 screenshots on structured DOM; escalates on canvas/stalls with 0..1000 ruler & zoom refinement."}
                            </p>
                            <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                                <span className="rounded bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-900/10 dark:bg-[#0b0c0f] dark:text-[#cfd3da] dark:ring-white/10">dom-only</span>
                                <span className="rounded bg-white px-2 py-0.5 text-indigo-700 ring-1 ring-indigo-500/20 dark:bg-[#0b0c0f] dark:text-[#a5b4fc] dark:ring-[#818cf8]/25">dom+crop</span>
                                <span className="rounded bg-white px-2 py-0.5 text-sky-700 ring-1 ring-sky-500/20 dark:bg-[#0b0c0f] dark:text-[#38bdf8] dark:ring-[#38bdf8]/25">visual-priority</span>
                            </div>
                        </div>

                        {/* Lane 2 */}
                        <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-white/[0.02]">
                            <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-sky-700 dark:text-[#38bdf8]">
                                    <ShieldCheck className="h-3.5 w-3.5" /> LANE 2 · DUPLEX
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">WebRTC · 1 FPS</span>
                            </div>
                            <h3 className="mt-2.5 text-[14.5px] font-semibold text-slate-900 dark:text-white">
                                {isZh ? "隐私遮罩流 + Gemini Duplex 1" : "Masked Stream + Gemini Duplex 1"}
                            </h3>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                                {isZh
                                    ? "编码前物理涂黑密码/密钥，RGB 差分过滤闪烁光标，直连 Gemini Live 1 / Duplex 1 全双工音视频协作。"
                                    : "Physically zeroes secrets before encoding, filters carets via RGB diff, and streams into Gemini Live 1 / Duplex 1."}
                            </p>
                            <div className="mt-3 rounded-lg border border-slate-900/[0.06] bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:border-white/[0.06] dark:bg-[#0b0c0f] dark:text-[#cfd3da]">
                                <span className="text-amber-600 dark:text-amber-400">mask[0,0,0]</span> → WebRTC / WS
                            </div>
                        </div>
                    </div>
                </motion.div>
            </div>
        </section>
    );
}
