import { motion } from "framer-motion";
import { ArrowRight, BookOpen, FileCode2, Github, Radio } from "lucide-react";
import type { Locale, SearchIndexItem } from "../lib/docs";
import { BenchmarkExplorer } from "./BenchmarkExplorer";
import { BentoFeatures } from "./BentoFeatures";
import { CodeShowcase } from "./CodeShowcase";
import { HeroStage } from "./HeroStage";
import { Navbar } from "./Navbar";

interface LandingPageProps {
    locale: Locale;
    currentPath: string;
    searchIndex: SearchIndexItem[];
}

export function LandingPage({ locale, currentPath, searchIndex }: LandingPageProps) {
    const isZh = locale === "zh";

    const metrics = isZh
        ? [
              { value: "0 依赖", label: "纯 TypeScript SDK · 支持 Tree-shaking" },
              { value: "~1 ms", label: "中/英/西 0-LLM 瞬时快车道（0 Token）" },
              { value: "-95.8%", label: "结构化 DOM 站图像流量节省（vs Freefall）" },
              { value: "0 px", label: "12px Chart.js 画布图例级联定位误差" },
          ]
        : [
              { value: "0 deps", label: "Pure TypeScript SDK · Tree-shakeable" },
              { value: "~1 ms", label: "EN/ZH/ES 0-LLM instant lane (0 tokens)" },
              { value: "-95.8%", label: "Image traffic saved on DOM sites vs Freefall" },
              { value: "0 px", label: "Error on 12px Chart.js canvas legend" },
          ];

    return (
        <div className="min-h-screen bg-[#fcfcfd] text-[#0f1115] dark:bg-[#08090a] dark:text-[#f7f8f8]">
            <Navbar locale={locale} currentPath={currentPath} searchIndex={searchIndex} />

            <main>
                <HeroStage locale={locale} />

                {/* Linear Metrics Strip */}
                <section className="border-y border-slate-900/[0.06] bg-white dark:border-white/[0.06] dark:bg-white/[0.015]">
                    <div className="mx-auto grid max-w-6xl grid-cols-2 divide-x divide-y divide-slate-900/[0.06] dark:divide-white/[0.06] sm:grid-cols-4 sm:divide-y-0">
                        {metrics.map((m, idx) => (
                            <motion.div
                                key={m.label}
                                initial={{ opacity: 0, y: 10 }}
                                whileInView={{ opacity: 1, y: 0 }}
                                viewport={{ once: true }}
                                transition={{ duration: 0.4, delay: idx * 0.05 }}
                                className="px-5 py-7 text-center"
                            >
                                <div className="accent-text-gradient font-mono text-2xl font-semibold tracking-tight sm:text-3xl">
                                    {m.value}
                                </div>
                                <div className="mt-1.5 text-[12.5px] text-slate-600 dark:text-[#8a8f98]">
                                    {m.label}
                                </div>
                            </motion.div>
                        ))}
                    </div>
                </section>

                <BentoFeatures locale={locale} />
                <BenchmarkExplorer locale={locale} />
                <CodeShowcase locale={locale} />

                {/* Final Linear CTA Banner */}
                <section className="relative overflow-hidden border-t border-slate-900/[0.06] py-24 dark:border-white/[0.06]">
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_100%,rgba(94,106,210,0.11),transparent_70%)] dark:bg-[radial-gradient(ellipse_60%_50%_at_50%_100%,rgba(94,106,210,0.22),transparent_70%)]" />
                    <div className="relative mx-auto max-w-3xl px-4 text-center sm:px-6">
                        <h2 className="hero-headline-gradient text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
                            {isZh ? "立即亲身体验全双工多模态视频流" : "Experience full-duplex agent vision live."}
                        </h2>
                        <p className="mx-auto mt-4 max-w-xl text-[15.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                            {isZh
                                ? "在 OpenDive Live Studio 填入你的 Gemini API Key（纯浏览器直连 Google，绝不经第三方中转），立刻体验边画边聊、实时打断、物理遮罩与语音工具调用。"
                                : "Open Live Studio, drop in your Gemini API key (direct browser-to-Google connection, zero relay servers), and experience live co-drawing, instant barge-in, privacy masking, and tool calling."}
                        </p>
                        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                            <a
                                href={isZh ? "/zh/studio" : "/studio"}
                                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-[14px] font-medium text-white shadow-sm transition hover:bg-slate-800 dark:bg-[#f7f8f8] dark:text-[#08090a] dark:hover:bg-white"
                            >
                                <Radio className="h-4 w-4 text-emerald-400 dark:text-emerald-600" />
                                <span>{isZh ? "打开 Live Studio" : "Launch Live Studio"}</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                            </a>
                            <a
                                href={isZh ? "/zh/docs/getting-started" : "/docs/getting-started"}
                                className="inline-flex items-center gap-2 rounded-lg border border-slate-900/12 bg-white px-5 py-2.5 text-[14px] font-medium text-slate-900 shadow-2xs transition hover:border-slate-900/25 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.05] dark:text-white dark:shadow-none dark:hover:border-white/25 dark:hover:bg-white/[0.1]"
                            >
                                <BookOpen className="h-4 w-4" />
                                <span>{isZh ? "阅读文档" : "Read Docs"}</span>
                            </a>
                            <a
                                href="https://github.com/cosin2077/opendive"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 rounded-lg border border-slate-900/10 bg-white/80 px-4 py-2.5 text-[13.5px] text-slate-700 transition hover:border-slate-900/25 dark:border-white/10 dark:bg-transparent dark:text-[#9ea4b0] dark:hover:text-white"
                            >
                                <Github className="h-4 w-4" />
                                <span>GitHub</span>
                            </a>
                            <a
                                href="/llms.txt"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-white/80 px-4 py-2.5 font-mono text-[13px] text-slate-600 transition hover:border-sky-500/40 hover:text-sky-600 dark:border-white/10 dark:bg-transparent dark:text-[#9ea4b0] dark:hover:border-[#38bdf8]/40 dark:hover:text-[#38bdf8]"
                            >
                                <FileCode2 className="h-4 w-4" />
                                <span>/llms.txt</span>
                            </a>
                        </div>
                    </div>
                </section>
            </main>

            <footer className="border-t border-slate-900/[0.07] bg-slate-50/70 py-10 dark:border-white/[0.07] dark:bg-[#060708]">
                <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-[12.5px] text-slate-500 dark:text-[#6b717c] sm:flex-row sm:px-6">
                    <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-[#cfd3da]">opendive</span>
                        <span>·</span>
                        <span>
                            {isZh
                                ? "混合视觉感知流、0-LLM 快车道与 Gemini Live Duplex 1 · MIT License"
                                : "Hybrid Visual Perception Stream, 0-LLM Fast Lane & Gemini Live Duplex 1 · MIT License"}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-5">
                        <a href={isZh ? "/zh/studio" : "/studio"} className="hover:text-slate-950 dark:hover:text-white">
                            Live Studio
                        </a>
                        <a href={isZh ? "/zh/docs/architecture" : "/docs/architecture"} className="hover:text-slate-950 dark:hover:text-white">
                            {isZh ? "架构" : "Architecture"}
                        </a>
                        <a href={isZh ? "/zh/docs/benchmarks" : "/docs/benchmarks"} className="hover:text-slate-950 dark:hover:text-white">
                            {isZh ? "评测" : "Benchmarks"}
                        </a>
                        <a href={isZh ? "/zh/docs/mcp-guide" : "/docs/mcp-guide"} className="hover:text-slate-950 dark:hover:text-white">
                            MCP
                        </a>
                        <a
                            href="https://www.npmjs.com/package/@opendive/stream"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono hover:text-slate-950 dark:hover:text-white"
                        >
                            npm
                        </a>
                    </div>
                </div>
            </footer>
        </div>
    );
}
