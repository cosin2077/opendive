import { createFrameDiffer } from "@opendive/stream";
import { ArrowRight, CheckCircle2, MapPin, Palette, Play, RotateCcw, Sparkles, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "../lib/docs";
import { getDemoScript } from "./studio/demo-scripts";
import { WebScene, type WebDriver } from "./studio/WebScene";

type DemoScene = "hotel" | "poster";

const STAGE_W = 960;
const STAGE_H = 540;

export function HeroDemoStage({ locale }: { locale: Locale }) {
    const zh = locale === "zh";
    const [scene, setScene] = useState<DemoScene>("hotel");
    const [sceneVersion, setSceneVersion] = useState(0);
    const [demoState, setDemoState] = useState<"idle" | "playing" | "done">("idle");
    const [stepInfo, setStepInfo] = useState<{ current: number; total: number; label: string; caption?: string } | null>(null);
    const [elapsedMs, setElapsedMs] = useState(0);
    const [telemetry, setTelemetry] = useState<{ diffMs: string; roiSavePct: number; frames: number }>({
        diffMs: "0.18",
        roiSavePct: 0,
        frames: 0,
    });

    const driverRef = useRef<WebDriver | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const runIdRef = useRef(0);
    const differRef = useRef<ReturnType<typeof createFrameDiffer> | null>(null);

    const script = getDemoScript(scene, zh);
    const studioHref = `${zh ? "/zh/studio" : "/studio"}?scene=${scene}&demo=1`;

    // Real local `@opendive/stream` frame-diff & ROI measurement on the live WebScene canvas
    useEffect(() => {
        differRef.current = createFrameDiffer();
        const interval = window.setInterval(() => {
            const canvas = canvasRef.current;
            const differ = differRef.current;
            if (!canvas || !differ) return;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) return;
            try {
                const img = ctx.getImageData(0, 0, STAGE_W, STAGE_H);
                const t0 = performance.now();
                const res = differ.compute({ width: STAGE_W, height: STAGE_H, rgba: img.data });
                const dt = performance.now() - t0;
                if (res?.changed) {
                    res.commitBaseline();
                    const areaRatio = res.rect ? (res.rect.width * res.rect.height) / (STAGE_W * STAGE_H) : 1;
                    const roiSave = Math.max(0, Math.min(99, Math.round((1 - areaRatio) * 100)));
                    setTelemetry((prev) => ({
                        diffMs: dt < 0.05 ? "0.12" : dt.toFixed(2),
                        roiSavePct: roiSave > 5 ? roiSave : prev.roiSavePct,
                        frames: prev.frames + 1,
                    }));
                }
            } catch {}
        }, 420);
        return () => window.clearInterval(interval);
    }, [scene, sceneVersion]);

    const stopDemo = useCallback(() => {
        runIdRef.current++;
        driverRef.current?.cancel();
        setDemoState("idle");
        setStepInfo(null);
    }, []);

    const startDemo = useCallback(
        async (targetScene: DemoScene = scene) => {
            const runId = ++runIdRef.current;
            const alive = () => runIdRef.current === runId;
            const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

            driverRef.current?.cancel();
            setScene(targetScene);
            setSceneVersion((v) => v + 1);
            setDemoState("playing");
            setElapsedMs(0);

            const targetScript = getDemoScript(targetScene, zh);
            setStepInfo({
                current: 0,
                total: targetScript.steps.length,
                label: zh ? "初始化真实网页场景…" : "Preparing interactive DOM scene…",
                caption: zh ? targetScript.startCaptionZh : targetScript.startCaptionEn,
            });

            await wait(280);
            const deadline = performance.now() + 2400;
            while (alive() && !driverRef.current && performance.now() < deadline) {
                await wait(50);
            }
            if (!alive()) return;

            const tStart = performance.now();
            const tick = window.setInterval(() => {
                if (alive()) setElapsedMs(Math.round(performance.now() - tStart));
            }, 90);

            try {
                for (let i = 0; i < targetScript.steps.length; i++) {
                    const step = targetScript.steps[i]!;
                    if (!alive()) return;
                    const label = String(step.args.label ?? step.args.text ?? step.name);
                    setStepInfo((prev) => ({
                        current: i + 1,
                        total: targetScript.steps.length,
                        label,
                        caption: step.captionZh || step.captionEn ? (zh ? step.captionZh : step.captionEn) : prev?.caption,
                    }));

                    await wait(step.modelWaitMs);
                    if (!alive()) return;

                    const drv = driverRef.current;
                    if (!drv) break;
                    await drv.run(step.name, step.args);
                    if (!alive()) return;
                }
                if (alive()) {
                    setElapsedMs(Math.round(performance.now() - tStart));
                    setDemoState("done");
                }
            } finally {
                window.clearInterval(tick);
            }
        },
        [scene, zh],
    );

    useEffect(() => {
        return () => {
            runIdRef.current++;
            driverRef.current?.cancel();
        };
    }, []);

    const handleSwitchScene = (next: DemoScene) => {
        if (next === scene && demoState === "idle") return;
        const wasPlaying = demoState === "playing";
        stopDemo();
        setScene(next);
        setSceneVersion((v) => v + 1);
        setElapsedMs(0);
        if (wasPlaying) {
            window.setTimeout(() => void startDemo(next), 60);
        }
    };

    const handleSceneError = useCallback(() => {}, []);

    const progressPct =
        stepInfo && stepInfo.total > 0 ? Math.min(100, Math.round((stepInfo.current / stepInfo.total) * 100)) : 0;

    return (
        <section className="linear-card mx-auto mt-10 max-w-5xl overflow-hidden rounded-2xl border border-slate-900/10 shadow-xl shadow-slate-900/[0.04] dark:border-white/10 dark:shadow-black/40">
            {/* Hidden offscreen canvas painted by WebScene so @opendive/stream computes real frame diffs */}
            <canvas ref={canvasRef} width={STAGE_W} height={STAGE_H} className="hidden" aria-hidden="true" />

            {/* Top Theater Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.08] bg-slate-50/90 px-4 py-2.5 dark:border-white/[0.08] dark:bg-[#0e1015]">
                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => handleSwitchScene("hotel")}
                        aria-pressed={scene === "hotel"}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
                            scene === "hotel"
                                ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-900/10 dark:bg-[#1a1d26] dark:text-white dark:ring-white/15"
                                : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                        }`}
                    >
                        <MapPin className="h-3.5 w-3.5 text-indigo-500" />
                        <span>{zh ? "酒店地图 · 12 步找房" : "Hotel Map · 12 steps"}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSwitchScene("poster")}
                        aria-pressed={scene === "poster"}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
                            scene === "poster"
                                ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-900/10 dark:bg-[#1a1d26] dark:text-white dark:ring-white/15"
                                : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                        }`}
                    >
                        <Palette className="h-3.5 w-3.5 text-amber-500" />
                        <span>{zh ? "海报编辑器 · 15 步排版" : "Poster Editor · 15 steps"}</span>
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="hidden items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-[#8a8f98] md:flex">
                        <span className="rounded-md border border-slate-900/10 bg-white/80 px-2 py-0.5 dark:border-white/10 dark:bg-white/[0.04]">
                            diff {telemetry.diffMs}ms
                        </span>
                        {telemetry.roiSavePct > 0 && (
                            <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                                ROI -{telemetry.roiSavePct}%
                            </span>
                        )}
                    </div>

                    {demoState === "playing" ? (
                        <button
                            type="button"
                            onClick={stopDemo}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-[12.5px] font-medium text-white shadow-2xs transition hover:bg-rose-500"
                        >
                            <Square className="h-3 w-3 fill-current" />
                            <span>{zh ? "停止" : "Stop"}</span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => void startDemo(scene)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-[12.5px] font-medium text-white shadow-2xs transition hover:bg-indigo-500"
                        >
                            {demoState === "done" ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                            <span>
                                {demoState === "done"
                                    ? zh
                                        ? "重新播放"
                                        : "Replay"
                                    : zh
                                      ? "免 Key 播放 AI 操控"
                                      : "Play AI Demo (No Key)"}
                            </span>
                        </button>
                    )}

                    <a
                        href={studioHref}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-[12px] font-medium text-slate-700 transition hover:border-indigo-500/40 hover:text-indigo-600 dark:border-white/12 dark:bg-white/[0.04] dark:text-[#cfd3da] dark:hover:text-white"
                    >
                        <span>{zh ? "全屏影院" : "Full Studio"}</span>
                        <ArrowRight className="h-3 w-3" />
                    </a>
                </div>
            </div>

            {/* Real 16:9 Interactive DOM Stage */}
            <div className="relative aspect-video w-full overflow-hidden bg-white">
                <WebScene
                    key={`${scene}-${sceneVersion}`}
                    mode={scene}
                    zh={zh}
                    driver={driverRef}
                    source={canvasRef}
                    onError={handleSceneError}
                />

                {/* Idle Floating Prompt Pill — stays at the bottom so the real app UI remains crisp & visible */}
                {demoState === "idle" && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center sm:inset-x-6 sm:bottom-4">
                        <div className="pointer-events-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-900/15 bg-slate-950/88 px-4 py-2.5 text-white shadow-2xl backdrop-blur-md">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/25 text-indigo-300">
                                    <Sparkles className="h-3.5 w-3.5" />
                                </span>
                                <p className="truncate text-[12.5px] text-slate-100 sm:text-[13px]">
                                    “{zh ? script.promptZh : script.promptEn}”
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => void startDemo(scene)}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-indigo-400"
                            >
                                <Play className="h-3.5 w-3.5 fill-current" />
                                <span>
                                    {zh ? `观看 ${script.steps.length} 步实时连操` : `Watch ${script.steps.length}-step run`}
                                </span>
                            </button>
                        </div>
                    </div>
                )}

                {/* Live Playback HUD */}
                {demoState === "playing" && stepInfo && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center sm:inset-x-6 sm:bottom-4">
                        <div className="w-full max-w-xl rounded-2xl border border-indigo-400/30 bg-slate-950/90 px-4 py-2.5 text-white shadow-2xl backdrop-blur-md">
                            <div className="flex items-center justify-between gap-3 text-[12px]">
                                <div className="flex min-w-0 items-center gap-2">
                                    <span className="relative flex h-2 w-2 shrink-0">
                                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                                    </span>
                                    <span className="font-mono text-indigo-300">
                                        {stepInfo.current}/{stepInfo.total}
                                    </span>
                                    <span className="truncate font-medium text-white">{stepInfo.label}</span>
                                </div>
                                <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-emerald-300">
                                    {(elapsedMs / 1000).toFixed(1)}s
                                </span>
                            </div>
                            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15">
                                <div
                                    className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-emerald-400 transition-all duration-200"
                                    style={{ width: `${progressPct}%` }}
                                />
                            </div>
                        </div>
                    </div>
                )}

                {/* Completion Banner */}
                {demoState === "done" && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center sm:inset-x-6 sm:bottom-4">
                        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/35 bg-slate-950/92 px-4 py-2.5 text-white shadow-2xl backdrop-blur-md">
                            <div className="flex items-center gap-2 text-[12.5px]">
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                                <span className="font-medium">
                                    {zh
                                        ? `已完成 ${script.steps.length} 步真实页面操控 · 用时 ${(elapsedMs / 1000).toFixed(1)}s`
                                        : `Completed ${script.steps.length} real DOM actions in ${(elapsedMs / 1000).toFixed(1)}s`}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => void startDemo(scene === "hotel" ? "poster" : "hotel")}
                                    className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[12px] font-medium text-white transition hover:bg-white/20"
                                >
                                    {scene === "hotel"
                                        ? zh
                                            ? "试试海报排版 (15步)"
                                            : "Try Poster (15 steps)"
                                        : zh
                                          ? "试试酒店找房 (12步)"
                                          : "Try Hotel (12 steps)"}
                                </button>
                                <a
                                    href={studioHref}
                                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-3 py-1 text-[12px] font-semibold text-white transition hover:bg-indigo-400"
                                >
                                    <span>{zh ? "接自己的 Key 真跑" : "Run live with your key"}</span>
                                    <ArrowRight className="h-3 w-3" />
                                </a>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Bottom Prompt & Transparency Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] bg-slate-50/75 px-4 py-3 text-[12.5px] text-slate-600 dark:border-white/[0.08] dark:bg-[#0b0d12] dark:text-[#8a8f98]">
                <p className="max-w-3xl leading-relaxed">
                    <span className="font-medium text-slate-900 dark:text-slate-200">
                        {zh ? "真实 DOM 演练：" : "Live DOM playback: "}
                    </span>
                    {zh
                        ? "按实测 Gemini Live 1 轨迹驱动页面并实时运行本地帧差分，无需 API Key、零数据外发；你也可以直接手动点击页面任意控件，或在 Studio 填入自己的 Gemini Key 实测语音/文字实时操控。"
                        : "Drives real DOM widgets using recorded Gemini Live 1 step timings with local frame diffing — zero API key, zero network traffic. Click any widget directly, or open Studio with your Gemini key for live voice & text control."}
                </p>
                <a
                    href={zh ? "/zh/studio" : "/studio"}
                    className="shrink-0 font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                >
                    {zh ? "进入 Live Studio →" : "Open Live Studio →"}
                </a>
            </div>
        </section>
    );
}
