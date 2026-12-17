import { motion } from "framer-motion";
import { ArrowRight, BookOpen, Check, Copy, Play, Radio } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../lib/docs";
import { HeroDemoStage } from "./HeroDemoStage";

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
    const studioDemoHref = isZh ? "/zh/studio?scene=hotel&demo=1" : "/studio?scene=hotel&demo=1";
    const docsHref = isZh ? "/zh/docs/getting-started" : "/docs/getting-started";

    return (
        <section className="relative overflow-hidden linear-grid-bg pb-14 pt-12 sm:pb-16 sm:pt-16">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="mx-auto max-w-3xl text-center">
                    <motion.a
                        href={studioDemoHref}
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
                                ? "免 Key 影院演示上线 · 酒店找房 & 海报排版 15 步实时操控"
                                : "Keyless Cinema Demo · 15-step Hotel Map & Poster Editor control"}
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
                                让 AI Agent 看见
                                <br />
                                <span className="accent-text-gradient">正在发生的事</span>
                            </>
                        ) : (
                            <>
                                Real-time vision
                                <br />
                                <span className="accent-text-gradient">for AI agents.</span>
                            </>
                        )}
                    </motion.h1>

                    <motion.p
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, delay: 0.1 }}
                        className="mx-auto mt-5 max-w-2xl text-pretty text-[15.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98] sm:text-[17px]"
                    >
                        {isZh
                            ? "告别逐轮整屏截图与高延迟。OpenDive 通过持续视频流与本地帧差分，让你的 Agent 在亚秒级内边看画面边连操复杂网页——保留原有主模型，支持文字、全双工语音打断与录屏学流程。"
                            : "Leave slow per-turn screenshots behind. OpenDive pairs persistent video streams with local frame diffing so agents see and operate complex UIs in sub-second steps — keep your primary model, with text, full-duplex voice, and demo learning."}
                    </motion.p>

                    <motion.div
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, delay: 0.15 }}
                        className="mt-8 flex flex-wrap items-center justify-center gap-3"
                    >
                        <a
                            href={studioDemoHref}
                            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-[14px] font-medium text-white shadow-sm transition hover:bg-slate-800 dark:bg-[#f7f8f8] dark:text-[#08090a] dark:hover:bg-white"
                        >
                            <Play className="h-3.5 w-3.5 fill-current text-emerald-400 dark:text-emerald-600" />
                            <span>{isZh ? "免 Key 观看影院 Demo" : "Watch Keyless Demo"}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                        </a>

                        <a
                            href={studioHref}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-900/12 bg-white px-4 py-2.5 text-[14px] font-medium text-slate-900 shadow-2xs transition hover:border-slate-900/25 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:shadow-none dark:hover:border-white/25 dark:hover:bg-white/[0.09]"
                        >
                            <Radio className="h-4 w-4 text-indigo-600 dark:text-[#818cf8]" />
                            <span>{isZh ? "接 Key 实测 Studio" : "Try with Gemini Key"}</span>
                        </a>

                        <a
                            href={docsHref}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-900/12 bg-white px-4 py-2.5 text-[14px] font-medium text-slate-900 shadow-2xs transition hover:border-slate-900/25 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:shadow-none dark:hover:border-white/25 dark:hover:bg-white/[0.09]"
                        >
                            <BookOpen className="h-4 w-4 text-slate-500 dark:text-[#8a8f98]" />
                            <span>{isZh ? "快速接入" : "Docs"}</span>
                        </a>

                        <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-2.5 rounded-lg border border-slate-900/10 bg-white/90 px-4 py-2.5 font-mono text-[12.5px] text-slate-700 shadow-2xs transition hover:border-indigo-500/35 dark:border-white/10 dark:bg-[#0d0e11] dark:text-[#cfd3da] dark:hover:border-[#818cf8]/40"
                        >
                            <span className="text-slate-400 dark:text-[#5f6570]">$</span>
                            <span>{installCmd}</span>
                            <span className="sr-only" aria-live="polite">{copied ? (isZh ? "已复制" : "Copied") : (isZh ? "复制安装命令" : "Copy install command")}</span>
                            {copied ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                                <Copy className="h-3.5 w-3.5 text-slate-400" />
                            )}
                        </button>
                    </motion.div>
                </div>

                <HeroDemoStage locale={locale} />
            </div>
        </section>
    );
}
