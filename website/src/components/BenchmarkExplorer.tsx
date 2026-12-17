import { Activity, Layers, Mic, Zap } from "lucide-react";
import { useState } from "react";
import liveResults from "../data/live-benchmarks.json";
import publicResults from "../data/public-4way-pooled.json";
import type { Locale } from "../lib/docs";

type BenchTab = "live" | "hybrid";

export function BenchmarkExplorer({ locale }: { locale: Locale }) {
    const zh = locale === "zh";
    const [tab, setTab] = useState<BenchTab>("live");

    const s1Rest38 = liveResults.suite1["rest-3.8-flash"];
    const s1Rest25 = liveResults.suite1["rest-2.5-flash"];
    const s1Cold = liveResults.suite1["live-1-cold"];
    const s1Warm = liveResults.suite1["live-1-warm-tool"];

    const s2Rest38 = liveResults.suite2["rest-3.8-flash"];
    const s2Rest25 = liveResults.suite2["rest-2.5-flash"];
    const s2LiveWarm = liveResults.suite2["live-1-warm"];
    const s2Sdk = liveResults.suite2["sdk-createLiveSession"];

    const s2Rest38Tokens = s2Rest38.reduce((sum, r) => sum + r.tokens, 0);
    const s2Rest25Tokens = s2Rest25.reduce((sum, r) => sum + r.tokens, 0);
    const s2LiveTokens = s2LiveWarm[s2LiveWarm.length - 1]?.cumulativeSessionTokens ?? 0;
    const tokenReductionPct = ((1 - s2LiveTokens / s2Rest38Tokens) * 100).toFixed(1);

    const restTodo = s2Rest38.find((r) => r.task === "todomvc")!;
    const sdkTodo = s2Sdk.find((r) => r.task === "todomvc")!;
    const liveTodo = s2LiveWarm.find((r) => r.task === "todomvc")!;
    const restCanvas = s2Rest38.find((r) => r.task === "chart_legend")!;
    const liveCanvas = s2LiveWarm.find((r) => r.task === "chart_legend")!;

    const perceptionSpeedup = (s1Rest38.avgTurnMs / s1Warm.avgTurnMs).toFixed(1);
    const todoSpeedup = (restTodo.wallMs / sdkTodo.wallMs).toFixed(1);
    const s1TokenSavePct = ((1 - s1Warm.totalTokens / s1Rest38.totalTokens) * 100).toFixed(1);

    const duplexT1 = liveResults.suite3.fullDuplex.turns[0]!;
    const duplexT2 = liveResults.suite3.fullDuplex.turns[1]!;
    const demoLearn = liveResults.suite3.demonstrationLearning;

    const kpis = [
        {
            icon: Zap,
            value: `${perceptionSpeedup}×`,
            accent: "text-indigo-600 dark:text-[#818cf8]",
            label: zh ? "持续视觉感知提速" : "Faster visual turns",
            detail: zh
                ? `中位 ${s1Warm.medianTurnMs} ms vs 逐轮 REST ${(s1Rest38.avgTurnMs / 1000).toFixed(2)} s`
                : `${s1Warm.medianTurnMs} ms median vs ${(s1Rest38.avgTurnMs / 1000).toFixed(2)} s per-turn REST`,
        },
        {
            icon: Activity,
            value: `-${tokenReductionPct}%`,
            accent: "text-emerald-600 dark:text-emerald-400",
            label: zh ? "多步任务 Token 降幅" : "Multi-step token reduction",
            detail: zh
                ? `${s2LiveTokens.toLocaleString("en-US")} vs ${s2Rest38Tokens.toLocaleString("en-US")}（打破历史 O(N²) 膨胀）`
                : `${s2LiveTokens.toLocaleString("en-US")} vs ${s2Rest38Tokens.toLocaleString("en-US")} (no O(N²) history replay)`,
        },
        {
            icon: Layers,
            value: `${(sdkTodo.wallMs / 1000).toFixed(2)} s`,
            accent: "text-amber-600 dark:text-amber-400",
            label: zh ? "5 步 TodoMVC 执行耗时" : "5-step TodoMVC live run",
            detail: zh
                ? `createLiveSession 比 REST 3.8-flash 快 ${todoSpeedup}×（均步 ${sdkTodo.avgStepMs} ms）`
                : `${todoSpeedup}× faster than REST 3.8-flash (${sdkTodo.avgStepMs} ms avg step)`,
        },
        {
            icon: Mic,
            value: `${duplexT2.ttfaAfterSpeechMs}–${duplexT1.ttfaAfterSpeechMs} ms`,
            accent: "text-sky-600 dark:text-sky-400",
            label: zh ? "全双工语音首音响应" : "Full-duplex first audio",
            detail: zh
                ? `gemini-live-duplex-1 实测 · 录屏学流程 ${(demoLearn.wallMs / 1000).toFixed(1)} s 提取 ${demoLearn.stepsExtracted} 步`
                : `gemini-live-duplex-1 · ${(demoLearn.wallMs / 1000).toFixed(1)} s read-only demo extraction`,
        },
    ];

    const hybridRows = [
        ["opendive", zh ? "OpenDive 混合路由" : "OpenDive hybrid"],
        ["browser-use", zh ? "DOM 优先 (Browser-Use)" : "DOM first (Browser-Use)"],
        ["freefall", "Freefall v0.2.0"],
        ["computer-use", zh ? "逐步截图 (CUA)" : "Screenshots (CUA)"],
    ] as const;
    const { opendive, "browser-use": baseline } = publicResults.overall;
    const hybridSavings = ((1 - opendive.totalTokens / baseline.totalTokens) * 100).toFixed(1);
    const fewerReqs = baseline.totalRequests - opendive.totalRequests;

    const perceptionBars = [
        {
            name: zh ? "OpenDive 持久流 (gemini-live-1 · minimal)" : "OpenDive persistent Live (minimal)",
            ms: s1Warm.avgTurnMs,
            tokens: s1Warm.totalTokens,
            highlight: true,
        },
        {
            name: zh ? "逐轮截图 REST (gemini-2.5-flash · 0思考)" : "Per-turn REST (gemini-2.5-flash · 0 think)",
            ms: s1Rest25.avgTurnMs,
            tokens: s1Rest25.totalTokens,
            highlight: false,
        },
        {
            name: zh ? "逐轮截图 REST (gemini-3.8-flash)" : "Per-turn REST (gemini-3.8-flash)",
            ms: s1Rest38.avgTurnMs,
            tokens: s1Rest38.totalTokens,
            highlight: false,
        },
        {
            name: zh ? "冷重启 Live（反面姿势：每轮重连+等播音）" : "Cold Live anti-pattern (reconnect + audio wait)",
            ms: s1Cold.avgTurnMs,
            tokens: s1Cold.totalTokens,
            highlight: false,
        },
    ];
    const maxPerceptionMs = Math.max(...perceptionBars.map((b) => b.ms));
    const maxPerceptionTok = Math.max(...perceptionBars.map((b) => b.tokens));

    return (
        <section className="border-t border-slate-900/10 py-16 dark:border-white/10">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div className="max-w-2xl">
                        <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                            {zh ? "实测性能" : "Live Benchmarks"}
                        </div>
                        <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                            {zh ? "持续视频流，把延迟与 Token 打下来" : "Persistent video streams slash latency and tokens."}
                        </h2>
                        <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                            {zh
                                ? "同一批真实网页与 12px Canvas 任务：相比传统每轮重发整屏截图的 REST 范式，OpenDive 持久 Live 会话让每步回到亚秒级，并消除多轮截图历史的二次方 Token 膨胀。"
                                : "On the same real public websites and 12px Canvas tasks, OpenDive persistent Live sessions drop step latency under a second and eliminate quadratic screenshot-history token growth."}
                        </p>
                    </div>

                    <div className="inline-flex rounded-xl border border-slate-900/10 bg-slate-100/80 p-1 dark:border-white/10 dark:bg-white/[0.04]">
                        <button
                            type="button"
                            onClick={() => setTab("live")}
                            aria-pressed={tab === "live"}
                            className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition ${
                                tab === "live"
                                    ? "bg-white text-slate-950 shadow-2xs dark:bg-[#191b22] dark:text-white"
                                    : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                            }`}
                        >
                            {zh ? "持续视频流实测（最新）" : "Live Streaming (Latest)"}
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab("hybrid")}
                            aria-pressed={tab === "hybrid"}
                            className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition ${
                                tab === "hybrid"
                                    ? "bg-white text-slate-950 shadow-2xs dark:bg-[#191b22] dark:text-white"
                                    : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                            }`}
                        >
                            {zh ? "混合路由 · 12 项公开站基线" : "Hybrid Routing (12 Public Sites)"}
                        </button>
                    </div>
                </div>

                {/* Top KPI Strip */}
                <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {kpis.map((item) => {
                        const Icon = item.icon;
                        return (
                            <div key={item.label} className="linear-card rounded-2xl p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-[12.5px] font-medium text-slate-600 dark:text-[#9ea4b0]">
                                        {item.label}
                                    </span>
                                    <Icon className={`h-4 w-4 ${item.accent}`} />
                                </div>
                                <div className={`mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums ${item.accent}`}>
                                    {item.value}
                                </div>
                                <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500 dark:text-[#8a8f98]">
                                    {item.detail}
                                </p>
                            </div>
                        );
                    })}
                </div>

                {tab === "live" ? (
                    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
                        {/* Left: 4-Turn Continuous Perception Visual Bars */}
                        <div className="linear-card rounded-2xl p-5 sm:p-6">
                            <div className="flex items-center justify-between gap-2">
                                <h3 className="text-[16px] font-semibold text-slate-950 dark:text-white">
                                    {zh ? "4 轮连续屏幕感知（均轮耗时 & 总 Token）" : "4-Turn Continuous Perception (Latency & Tokens)"}
                                </h3>
                                <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                    -{s1TokenSavePct}% tokens
                                </span>
                            </div>
                            <p className="mt-1.5 text-[12.5px] text-slate-500 dark:text-[#8a8f98]">
                                {zh
                                    ? "告警遮罩 → 状态翻转 → 解遮罩读密钥 → Chart.js 画布图例。逐轮 REST 历史 Token 从 1,238 涨到 5,157；持久 Live 保持平稳。"
                                    : "Alert+Mask → Healthy flip → Unmasked key → Chart.js canvas. REST grows 1,238 → 5,157 tokens/turn; persistent Live stays flat."}
                            </p>

                            <div className="mt-5 space-y-4">
                                {perceptionBars.map((bar) => (
                                    <div key={bar.name}>
                                        <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                                            <span
                                                className={
                                                    bar.highlight
                                                        ? "font-semibold text-slate-950 dark:text-white"
                                                        : "text-slate-600 dark:text-[#9ea4b0]"
                                                }
                                            >
                                                {bar.name}
                                            </span>
                                            <span className="shrink-0 font-mono text-[12px] tabular-nums text-slate-700 dark:text-slate-200">
                                                {(bar.ms / 1000).toFixed(2)}s · {bar.tokens.toLocaleString("en-US")} tok
                                            </span>
                                        </div>
                                        <div className="mt-1.5 grid grid-cols-2 gap-2">
                                            <div className="h-2 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
                                                <div
                                                    className={`h-full rounded-full ${
                                                        bar.highlight
                                                            ? "bg-indigo-500"
                                                            : "bg-slate-400/70 dark:bg-slate-600"
                                                    }`}
                                                    style={{ width: `${Math.max(8, Math.round((bar.ms / maxPerceptionMs) * 100))}%` }}
                                                />
                                            </div>
                                            <div className="h-2 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
                                                <div
                                                    className={`h-full rounded-full ${
                                                        bar.highlight
                                                            ? "bg-emerald-500"
                                                            : "bg-slate-400/60 dark:bg-slate-600"
                                                    }`}
                                                    style={{
                                                        width: `${Math.max(8, Math.round((bar.tokens / maxPerceptionTok) * 100))}%`,
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Right: Real Public Web Multi-Step Execution Table */}
                        <div className="linear-card overflow-hidden rounded-2xl p-5 sm:p-6">
                            <h3 className="text-[16px] font-semibold text-slate-950 dark:text-white">
                                {zh ? "真实公开网站多步操作（TodoMVC + 12px Canvas）" : "Real Public Web Multi-Step (TodoMVC + 12px Canvas)"}
                            </h3>
                            <p className="mt-1.5 text-[12.5px] text-slate-500 dark:text-[#8a8f98]">
                                {zh
                                    ? "持续长连接共享同一视觉上下文：TodoMVC 5 步连操仅 1.52–4.23s，双任务累计仅 3,704 Token（省 84.8%）。"
                                    : "One persistent session across tasks: 5-step TodoMVC finishes in 1.52–4.23s with 3,704 cumulative tokens (-84.8%)."}
                            </p>

                            <div className="mt-4 overflow-x-auto">
                                <table className="w-full whitespace-nowrap text-right text-[12.5px] tabular-nums">
                                    <thead>
                                        <tr className="border-b border-slate-900/10 text-slate-500 dark:border-white/10 dark:text-[#8a8f98]">
                                            <th className="py-2.5 pr-3 text-left font-medium">{zh ? "方案" : "Approach"}</th>
                                            <th className="px-2 py-2.5 font-medium">TodoMVC (5步)</th>
                                            <th className="px-2 py-2.5 font-medium">Canvas 12px</th>
                                            <th className="pl-2 py-2.5 font-medium">{zh ? "双任务总 Token" : "Total Tokens"}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                                        <tr className="bg-indigo-500/[0.06] font-medium text-slate-950 dark:text-white">
                                            <td className="py-3 pr-3 text-left">
                                                {zh ? "OpenDive 持久 Live" : "OpenDive Persistent Live"}
                                            </td>
                                            <td className="px-2 py-3 text-emerald-700 dark:text-emerald-300">
                                                {(liveTodo.wallMs / 1000).toFixed(2)}s ✓
                                            </td>
                                            <td className="px-2 py-3 text-emerald-700 dark:text-emerald-300">
                                                {(liveCanvas.wallMs / 1000).toFixed(2)}s ✓
                                            </td>
                                            <td className="pl-2 py-3 font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                                {s2LiveTokens.toLocaleString("en-US")}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="py-3 pr-3 text-left text-slate-700 dark:text-slate-200">
                                                SDK <code className="font-mono text-[11.5px]">createLiveSession</code>
                                            </td>
                                            <td className="px-2 py-3 font-semibold text-emerald-700 dark:text-emerald-300">
                                                {(sdkTodo.wallMs / 1000).toFixed(2)}s ✓
                                            </td>
                                            <td className="px-2 py-3 text-slate-500 dark:text-[#8a8f98]">
                                                {zh ? "1 FPS 节流调优中" : "1 FPS pacing tuning"}
                                            </td>
                                            <td className="pl-2 py-3 font-mono text-slate-500 dark:text-[#8a8f98]">—</td>
                                        </tr>
                                        <tr>
                                            <td className="py-3 pr-3 text-left text-slate-600 dark:text-[#9ea4b0]">
                                                REST <span className="font-mono text-[11.5px]">gemini-2.5-flash</span>
                                            </td>
                                            <td className="px-2 py-3">
                                                {(s2Rest25[0]!.wallMs / 1000).toFixed(2)}s ✓
                                            </td>
                                            <td className="px-2 py-3">
                                                {(s2Rest25[1]!.wallMs / 1000).toFixed(2)}s ✓
                                            </td>
                                            <td className="pl-2 py-3 font-mono">{s2Rest25Tokens.toLocaleString("en-US")}</td>
                                        </tr>
                                        <tr>
                                            <td className="py-3 pr-3 text-left text-slate-600 dark:text-[#9ea4b0]">
                                                REST <span className="font-mono text-[11.5px]">gemini-3.8-flash</span>
                                            </td>
                                            <td className="px-2 py-3">{(restTodo.wallMs / 1000).toFixed(2)}s ✓</td>
                                            <td className="px-2 py-3">{(restCanvas.wallMs / 1000).toFixed(2)}s ✓</td>
                                            <td className="pl-2 py-3 font-mono">{s2Rest38Tokens.toLocaleString("en-US")}</td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            <p className="mt-4 text-[11.5px] leading-relaxed text-slate-500 dark:text-[#8a8f98]">
                                {zh
                                    ? `数据来自 bench/live/run.mjs 真实 API 实测（无 Mock，SDK v${liveResults.sdkVersion}）。关键最佳实践：复用单条 WebSocket 长连接、开启 minimal 思考档位，并在视觉点击后补发一帧。`
                                    : `Real Gemini API measurements from bench/live/run.mjs (no mocks, SDK v${liveResults.sdkVersion}): warm persistent WS, minimal thinking, and post-action frame sync.`}
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="mt-6">
                        <p className="max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                            {zh
                                ? `即使在不切换主模型、仅用常规 REST 模型（${publicResults.model}）的场景下，OpenDive 混合路由与 DOM 优先基线并列通过 ${opendive.passed}/12 项公开网站任务，少发 ${fewerReqs} 次请求、总 Token 降 ${hybridSavings}%，比 Freefall 高出 16.7 个百分点。`
                                : `Even without switching your primary REST model (${publicResults.model}), OpenDive hybrid routing matches the top ${opendive.passed}/12 pass rate with ${fewerReqs} fewer requests and ${hybridSavings}% fewer tokens than DOM-first, beating Freefall by +16.7 pp.`}
                        </p>
                        <div className="linear-card my-5 overflow-x-auto rounded-2xl">
                            <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
                                <thead>
                                    <tr className="text-slate-600 dark:text-slate-300">
                                        {(zh
                                            ? ["方式", "通过任务", "平均耗时", "模型请求", "总 Token"]
                                            : ["Approach", "Tasks passed", "Mean time", "Model requests", "Total tokens"]
                                        ).map((label) => (
                                            <th key={label} scope="col" className="px-5 py-4 font-medium first:text-left">
                                                {label}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {hybridRows.map(([id, name]) => {
                                        const row = publicResults.overall[id];
                                        return (
                                            <tr
                                                key={id}
                                                className="border-t border-slate-900/10 first:bg-indigo-500/5 dark:border-white/10"
                                            >
                                                <th scope="row" className="px-5 py-4 text-left font-medium">
                                                    {name}
                                                </th>
                                                <td className="px-5">
                                                    {row.passed}/{row.trials}
                                                </td>
                                                <td className="px-5">{(row.avgWallMs / 1000).toFixed(2)} s</td>
                                                <td className="px-5">{row.totalRequests}</td>
                                                <td className="px-5">{row.totalTokens.toLocaleString("en-US")}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        <p className="max-w-3xl text-xs leading-relaxed text-slate-500 dark:text-[#8a8f98]">
                            DuoFlow {publicResults.duoflowVersion} · {publicResults.model} · {publicResults.totalTrials}{" "}
                            {zh
                                ? "轮对照实验（0.5.0 之前的 REST 混合路由基线，不含持久视频流加速）。"
                                : "trials (pre-0.5.0 REST hybrid routing baseline, without persistent Live video streaming)."}
                        </p>
                    </div>
                )}

                <a
                    className="mt-6 inline-block text-sm font-medium text-indigo-700 dark:text-indigo-300"
                    href={(zh ? "/zh" : "") + "/docs/benchmarks"}
                >
                    {zh ? "查看完整评测方法、原始 JSON 与复现命令 →" : "See full methodology, raw JSON & reproduction steps →"}
                </a>
            </div>
        </section>
    );
}
