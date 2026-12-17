const results = {
    generatedAt: "2026-12-16T08:55:34.598Z",
    model: "gemini-3.8-flash",
    totalTrials: 48,
    overall: {
        "computer-use": {
            trials: 12,
            passed: 4,
            passRate: 0.3333,
            avgWallMs: 65957,
            medianWallMs: 76737,
            passAvgWallMs: 38916,
            totalRequests: 58,
            totalTools: 48,
            totalModelScreenshots: 0,
            totalAttachedImages: 57,
            totalAttachedKB: 5512.9,
            totalTokens: 440021,
            instantCount: 0,
        },
        "browser-use": {
            trials: 12,
            passed: 10,
            passRate: 0.8333,
            avgWallMs: 37606,
            medianWallMs: 29654,
            passAvgWallMs: 29541,
            totalRequests: 87,
            totalTools: 76,
            totalModelScreenshots: 9,
            totalAttachedImages: 0,
            totalAttachedKB: 0,
            totalTokens: 826865,
            instantCount: 0,
        },
        freefall: {
            trials: 12,
            passed: 8,
            passRate: 0.6667,
            avgWallMs: 40595,
            medianWallMs: 24553,
            passAvgWallMs: 18570,
            totalRequests: 73,
            totalTools: 64,
            totalModelScreenshots: 6,
            totalAttachedImages: 21,
            totalAttachedKB: 2279.9,
            totalTokens: 612778,
            instantCount: 0,
        },
        opendive: {
            trials: 12,
            passed: 10,
            passRate: 0.8333,
            avgWallMs: 33816,
            medianWallMs: 27935,
            passAvgWallMs: 22539,
            totalRequests: 65,
            totalTools: 62,
            totalModelScreenshots: 1,
            totalAttachedImages: 19,
            totalAttachedKB: 1436.2,
            totalTokens: 598089,
            instantCount: 3,
        },
    },
} as const;
import type { Locale } from "../lib/docs";

export function BenchmarkExplorer({ locale }: { locale: Locale }) {
    const zh = locale === "zh";
    const rows = [
        ["opendive", zh ? "OpenDive 混合模式" : "OpenDive hybrid"],
        ["browser-use", zh ? "DOM 优先" : "DOM first"],
        ["freefall", "Freefall"],
        ["computer-use", zh ? "逐步截图" : "Screenshots"],
    ] as const;
    const { opendive, "browser-use": baseline } = results.overall;
    const savings = ((1 - opendive.totalTokens / baseline.totalTokens) * 100).toFixed(1);
    const fewer = baseline.totalRequests - opendive.totalRequests;
    return (
        <section className="border-t border-slate-900/10 py-16 dark:border-white/10">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <h2 className="text-3xl font-semibold tracking-tight">
                    {zh ? "同样的 12 项网页任务，结果如何？" : "How did four approaches handle the same 12 tasks?"}
                </h2>
                <p className="mt-4 leading-relaxed text-slate-600 dark:text-slate-300">
                    {zh ? `OpenDive 混合模式和 DOM 优先模式都通过了 ${opendive.passed} 项任务。混合模式少发了 ${fewer} 次模型请求，总 Token 用量低 ${savings}%。`
                        : `OpenDive hybrid and the DOM-first baseline each passed ${opendive.passed} tasks. Hybrid made ${fewer} fewer model requests and used ${savings}% fewer tokens overall.`}
                </p>
                <div className="linear-card my-6 overflow-x-auto rounded-2xl">
                    <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
                        <thead>
                            <tr className="text-slate-600 dark:text-slate-300">
                                {(zh ? ["方式", "通过任务", "平均耗时", "模型请求", "总 Token"] :
                                    ["Approach", "Tasks passed", "Mean time", "Model requests", "Total tokens"]).map(label =>
                                    <th key={label} scope="col" className="px-5 py-4 font-medium first:text-left">{label}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(([id, name]) => {
                                const row = results.overall[id];
                                return (
                                    <tr key={id} className="border-t border-slate-900/10 first:bg-indigo-500/5 dark:border-white/10">
                                        <th scope="row" className="px-5 py-4 text-left font-medium">{name}</th>
                                        <td className="px-5">{row.passed}/{row.trials}</td>
                                        <td className="px-5">{(row.avgWallMs / 1000).toFixed(2)} s</td>
                                        <td className="px-5">{row.totalRequests}</td>
                                        <td className="px-5">{row.totalTokens.toLocaleString("en-US")}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                <p className="max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Chromium · {results.model} · {results.totalTrials} {zh
                        ? "轮实验。混合模式同时使用了视觉判断和本地快捷操作。这组实验早于 0.5.0，无法单独衡量持续视频的收益。"
                        : "trials. Hybrid combined visual input with local shortcuts. This test predates the 0.5.0 vision sidecar and does not isolate the effect of streaming."}
                </p>
                <a className="mt-4 inline-block text-sm font-medium text-indigo-700 dark:text-indigo-300" href={(zh ? "/zh" : "") + "/docs/benchmarks"}>
                    {zh ? "查看评测方法与逐项结果 →" : "See methodology and results →"}
                </a>
            </div>
        </section>
    );
}
