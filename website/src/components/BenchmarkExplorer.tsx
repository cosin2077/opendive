import { useState } from "react";
import type { Locale } from "../lib/docs";

type TabId = "public" | "offline" | "grounding";

export function BenchmarkExplorer({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";
    const [tab, setTab] = useState<TabId>("public");

    const publicRows = [
        {
            name: "OpenDive v2.1",
            highlight: true,
            pass: "83.3% (10/10*)",
            latency: "33.82 s",
            tokens: "6,829",
            images: "297 KB (-95.8% DOM)",
            instant: "3 / 3 (~1.19 s)",
        },
        {
            name: "Browser-Use (DOM)",
            highlight: false,
            pass: "66.7%",
            latency: "42.15 s",
            tokens: "9,445 (+38%)",
            images: "0 KB (blind to canvas)",
            instant: "0 / 3",
        },
        {
            name: "Freefall (Always-On Vision)",
            highlight: false,
            pass: "75.0%",
            latency: "39.40 s",
            tokens: "8,912 (+30%)",
            images: "471 KB (+59%)",
            instant: "0 / 3",
        },
        {
            name: "Computer-Use (Screenshot Loop)",
            highlight: false,
            pass: "58.3%",
            latency: "51.80 s",
            tokens: "11,240 (+65%)",
            images: "1,120 KB (+277%)",
            instant: "0 / 3",
        },
    ];

    const offlineSuites = [
        { suite: isZh ? "Suite A · 色度网格差分（等亮度/抗光标）" : "Suite A · Chromatic Grid Diff", opendive: "100%", freefall: "62.5%" },
        { suite: isZh ? "Suite B · 跨模态路由（4 象限分流）" : "Suite B · Cross-Modal Hybrid Router", opendive: "100%", freefall: "50.0%" },
        { suite: isZh ? "Suite C · 中/英/西 0-LLM 瞬时快车道" : "Suite C · Multilingual 0-LLM Instant Lane", opendive: "100%", freefall: "41.7%" },
        { suite: isZh ? "Suite D · SafetyGate v2.1 对抗式护栏" : "Suite D · SafetyGate v2.1 Adversarial", opendive: "100%", freefall: "66.7%" },
        { suite: isZh ? "Suite E · 因果 waitForSettle & 空闲节流" : "Suite E · Causal Settle & Adaptive Idle", opendive: "100%", freefall: "75.0%" },
        { suite: isZh ? "Suite F–G · 隐私遮罩 & ROI 带宽压缩" : "Suite F–G · Privacy Mask & ROI Savings", opendive: "100%", freefall: "58.3%" },
    ];

    return (
        <section className="border-y border-slate-900/[0.06] bg-white py-20 dark:border-white/[0.06] dark:bg-white/[0.015] sm:py-24">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                    <div>
                        <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                            {isZh ? "可复现量化评测" : "Reproducible Benchmarks"}
                        </div>
                        <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                            {isZh ? "更快、更省、更准的真实实测数据" : "Faster, cheaper, and measurably more accurate."}
                        </h2>
                    </div>

                    <div className="inline-flex rounded-xl border border-slate-900/10 bg-slate-100/80 p-1 dark:border-white/10 dark:bg-white/[0.04]">
                        {[
                            { id: "public" as TabId, label: isZh ? "12 网站 × 4 范式" : "12-Site Public Web" },
                            { id: "offline" as TabId, label: isZh ? "7 大离线引擎套件" : "7-Suite vs Freefall" },
                            { id: "grounding" as TabId, label: isZh ? "Canvas 0px 突破" : "0px Canvas Grounding" },
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setTab(t.id)}
                                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
                                    tab === t.id
                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1a1c23] dark:text-white"
                                        : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="linear-card mt-8 overflow-hidden rounded-2xl">
                    {tab === "public" && (
                        <div>
                            <div className="overflow-x-auto">
                                <table className="w-full border-collapse text-left text-[13.5px]">
                                    <thead>
                                        <tr className="border-b border-slate-900/[0.08] bg-slate-50/80 text-[12px] text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.02] dark:text-[#8a8f98]">
                                            <th className="px-5 py-3.5 font-medium">{isZh ? "范式 / 系统" : "Paradigm / System"}</th>
                                            <th className="px-5 py-3.5 font-medium">{isZh ? "任务通过率" : "Pass Rate"}</th>
                                            <th className="px-5 py-3.5 font-medium">{isZh ? "平均耗时" : "Avg Latency"}</th>
                                            <th className="px-5 py-3.5 font-medium">{isZh ? "平均 Tokens" : "Avg Tokens"}</th>
                                            <th className="px-5 py-3.5 font-medium">{isZh ? "图像上传流量" : "Image Traffic"}</th>
                                            <th className="px-5 py-3.5 font-medium">{isZh ? "0-LLM 瞬时命中" : "0-LLM Instant"}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                                        {publicRows.map((row) => (
                                            <tr
                                                key={row.name}
                                                className={
                                                    row.highlight
                                                        ? "bg-indigo-500/[0.05] dark:bg-[#5e6ad2]/[0.12]"
                                                        : ""
                                                }
                                            >
                                                <td className="px-5 py-3.5 font-semibold text-slate-950 dark:text-white">
                                                    {row.name}
                                                </td>
                                                <td className="px-5 py-3.5 font-mono font-medium text-emerald-700 dark:text-emerald-400">
                                                    {row.pass}
                                                </td>
                                                <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-[#cfd3da]">{row.latency}</td>
                                                <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-[#cfd3da]">{row.tokens}</td>
                                                <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-[#cfd3da]">{row.images}</td>
                                                <td className="px-5 py-3.5 font-mono text-indigo-700 dark:text-[#a5b4fc]">{row.instant}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <div className="border-t border-slate-900/[0.06] px-5 py-3 font-mono text-[11.5px] text-slate-500 dark:border-white/[0.06] dark:text-[#7b818c]">
                                {isZh
                                    ? "* 48 次公开真实网站试验（每次均经 CDP Storage.clearDataForOrigin 严格隔离）。10/10 可解任务全通；其中 12px Chart.js 画布图例已在 v0.3.0 由 Cascade Grounder 0px 攻克。"
                                    : "* 48 trials across 12 live public websites (CDP isolated per trial). 10/10 solvable sites passed; Chart.js 12px canvas legend subsequently solved at 0px error in v0.3.0."}
                            </div>
                        </div>
                    )}

                    {tab === "offline" && (
                        <div className="divide-y divide-slate-900/[0.06] p-5 dark:divide-white/[0.06]">
                            {offlineSuites.map((item) => (
                                <div key={item.suite} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                                    <span className="text-[13.5px] font-medium text-slate-900 dark:text-white">{item.suite}</span>
                                    <div className="flex items-center gap-4 font-mono text-[12.5px]">
                                        <span className="rounded-md bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                            OpenDive {item.opendive}
                                        </span>
                                        <span className="text-slate-400 dark:text-[#6b717c]">
                                            Freefall {item.freefall}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {tab === "grounding" && (
                        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-3">
                            <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-white/[0.02]">
                                <div className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">TARGET · CHART.JS CANVAS</div>
                                <div className="mt-1.5 text-2xl font-semibold font-mono text-emerald-600 dark:text-emerald-400">0 px error</div>
                                <p className="mt-2 text-[13px] text-slate-600 dark:text-[#8a8f98]">
                                    {isZh
                                        ? "12px 极小画布图例（此前 4 种范式均 0/4 失败）：级联定位精准命中 (677, 216)，与真实中心完全重合。"
                                        : "12px canvas legend (0/4 across all prior paradigms): Cascade Grounder landed directly on (677, 216) — exact pixel match."}
                                </p>
                            </div>
                            <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-white/[0.02]">
                                <div className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">SPEED &amp; BUDGET</div>
                                <div className="mt-1.5 text-2xl font-semibold font-mono text-indigo-600 dark:text-[#a5b4fc]">2.63 s · 2,799 tok</div>
                                <p className="mt-2 text-[13px] text-slate-600 dark:text-[#8a8f98]">
                                    {isZh
                                        ? "仅 1 次 0..1000 标尺定位 + 1 次 2.5× 局部放大复核，红色数据柱像素 23,527 → 0 完整验证。"
                                        : "Single 0..1000 ruler pass + 2.5× local zoom refinement; verified red bar pixels dropped 23,527 → 0."}
                                </p>
                            </div>
                            <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-white/[0.02]">
                                <div className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">OPACITY:0 CHECKBOXES</div>
                                <div className="mt-1.5 text-2xl font-semibold font-mono text-sky-600 dark:text-[#38bdf8]">0 images</div>
                                <p className="mt-2 text-[13px] text-slate-600 dark:text-[#8a8f98]">
                                    {isZh
                                        ? "Playwright TodoMVC 隐藏样式复选框（opacity: 0）由 Level-0 AX 零截图秒级完成。"
                                        : "Playwright TodoMVC opacity:0 checkboxes resolved at Level-0 AX with zero screenshots."}
                                </p>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
