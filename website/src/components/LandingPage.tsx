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

    return (
        <div className="min-h-screen bg-[#fcfcfd] text-[#0f1115] dark:bg-[#08090a] dark:text-[#f7f8f8]">
            <Navbar locale={locale} currentPath={currentPath} searchIndex={searchIndex} />

            <main>
                <HeroStage locale={locale} />

                <BentoFeatures locale={locale} />
                <CodeShowcase locale={locale} />
                <BenchmarkExplorer locale={locale} />

                <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
                    <h2 className="text-2xl font-semibold tracking-tight">
                        {isZh ? "哪些画面会发给模型？" : "What does the model see?"}
                    </h2>
                    <p className="mt-3 max-w-3xl leading-relaxed text-slate-600 dark:text-slate-300">
                        {isZh
                            ? "只检测变化时，画面留在本地。接入 Gemini Live 后，你的应用可以按需发送一帧，也可以持续提供画面。分享前请指定要遮挡的区域，例如账号或客户资料。"
                            : "Change detection runs locally. With Gemini Live, your app can send one frame or keep sharing updates. Mask sensitive areas such as account details or customer records before sharing."}
                    </p>
                    <a className="mt-4 inline-block text-sm font-medium text-indigo-700 dark:text-indigo-300" href={isZh ? "/zh/docs/llm-configuration" : "/docs/llm-configuration"}>
                        {isZh ? "了解模型与配置 →" : "Explore model options →"}
                    </a>
                </section>

                <section className="relative overflow-hidden border-t border-slate-900/[0.06] py-24 dark:border-white/[0.06]">
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_100%,rgba(94,106,210,0.11),transparent_70%)] dark:bg-[radial-gradient(ellipse_60%_50%_at_50%_100%,rgba(94,106,210,0.22),transparent_70%)]" />
                    <div className="relative mx-auto max-w-3xl px-4 text-center sm:px-6">
                        <h2 className="hero-headline-gradient text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
                            {isZh ? "画个形状，问问 AI 看到了什么" : "Draw a shape. Ask what’s on the board."}
                        </h2>
                        <p className="mx-auto mt-4 max-w-xl text-[15.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                            {isZh
                                ? "打开 Live Studio，选择 Gemini Live 1 就能打字提问。你分享的画面和问题会发送给 Google，需使用自己的 Gemini API Key，可能产生费用。"
                                : "Select Gemini Live 1 in Live Studio to ask in text. Shared frames and questions go to Google using your own Gemini API key. Usage charges may apply."}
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
                                ? "为 AI Agent 提供实时视觉能力 · MIT 许可"
                                : "Real-time vision for AI agents · MIT License · MIT License"}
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
