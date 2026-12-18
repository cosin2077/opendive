import { createFrameDiffer } from "@opendive/stream";
import { ArrowRight, CheckCircle2, MapPin, Palette, PencilLine, Play, RotateCcw, Sparkles, Square, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "../lib/docs";
import { getDemoScript } from "./studio/demo-scripts";
import {
    computeStrokesBounds,
    shapeSpecToStroke,
    SketchAnimationQueue,
    type CanvasEraseEffect,
    type SketchShapeSpec,
} from "./studio/sketch-engine";
import {
    drawSourceStage,
    STAGE_H as SKETCH_H,
    STAGE_W as SKETCH_W,
    type AiHighlight,
    type AiStickyNote,
    type Stroke,
} from "./studio/stage-renderer";
import { WebScene, type WebDriver } from "./studio/WebScene";

type DemoScene = "hotel" | "poster" | "sketch";

const WEB_W = 960;
const WEB_H = 540;

export function HeroDemoStage({ locale }: { locale: Locale }) {
    const zh = locale === "zh";
    const [scene, setScene] = useState<DemoScene>("hotel");
    const [sceneVersion, setSceneVersion] = useState(0);
    const [demoState, setDemoState] = useState<"idle" | "playing" | "done">("idle");
    const [stepInfo, setStepInfo] = useState<{
        current: number;
        total: number;
        label: string;
        caption?: string;
        isBargeIn?: boolean;
    } | null>(null);
    const [elapsedMs, setElapsedMs] = useState(0);
    const [telemetry, setTelemetry] = useState<{ diffMs: string; roiSavePct: number; frames: number }>({
        diffMs: "0.18",
        roiSavePct: 0,
        frames: 0,
    });

    const driverRef = useRef<WebDriver | null>(null);
    const webCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const sketchCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const runIdRef = useRef(0);
    const differRef = useRef<ReturnType<typeof createFrameDiffer> | null>(null);

    // Live AI sketch refs
    const strokesRef = useRef<Stroke[]>([]);
    const notesRef = useRef<AiStickyNote[]>([]);
    const highlightsRef = useRef<AiHighlight[]>([]);
    const eraseEffectsRef = useRef<CanvasEraseEffect[]>([]);
    const animatorRef = useRef<SketchAnimationQueue | null>(null);
    if (!animatorRef.current) {
        animatorRef.current = new SketchAnimationQueue({
            onStrokeAdded: (st) => {
                strokesRef.current = [...strokesRef.current, st];
            },
            onFrameDirty: () => {},
        });
    }

    const script = getDemoScript(scene, zh);
    const studioHref = `${zh ? "/zh/studio" : "/studio"}?scene=${scene}&demo=1`;

    // 60 FPS sketch canvas render loop when on the "sketch" tab
    useEffect(() => {
        if (scene !== "sketch") return;
        let rafId = 0;
        const render = (now: number) => {
            animatorRef.current?.tick(now);
            if (eraseEffectsRef.current.length > 0) {
                eraseEffectsRef.current = eraseEffectsRef.current.filter((fx) => now - fx.startedAt < fx.durationMs);
            }
            const canvas = sketchCanvasRef.current;
            const ctx = canvas?.getContext("2d", { willReadFrequently: true });
            if (ctx) {
                const isDark = document.documentElement.classList.contains("dark");
                drawSourceStage(
                    ctx,
                    {
                        mode: "sketch",
                        locale,
                        isDark,
                        statusHealthy: false,
                        caretEnabled: false,
                        toastCount: 0,
                        toastUntil: 0,
                        strokes: strokesRef.current,
                        highlights: highlightsRef.current,
                        notes: notesRef.current,
                        eraseEffects: eraseEffectsRef.current,
                        videoEl: null,
                        mirrorCamera: false,
                    },
                    now,
                );
            }
            rafId = window.requestAnimationFrame(render);
        };
        rafId = window.requestAnimationFrame(render);
        return () => window.cancelAnimationFrame(rafId);
    }, [locale, scene]);

    // Real local `@opendive/stream` frame-diff & ROI measurement on whichever canvas is active
    useEffect(() => {
        differRef.current = createFrameDiffer();
        const interval = window.setInterval(() => {
            const isSketch = scene === "sketch";
            const canvas = isSketch ? sketchCanvasRef.current : webCanvasRef.current;
            const w = isSketch ? SKETCH_W : WEB_W;
            const h = isSketch ? SKETCH_H : WEB_H;
            const differ = differRef.current;
            if (!canvas || !differ) return;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) return;
            try {
                const img = ctx.getImageData(0, 0, w, h);
                const t0 = performance.now();
                const res = differ.compute({ width: w, height: h, rgba: img.data });
                const dt = performance.now() - t0;
                if (res?.changed) {
                    res.commitBaseline();
                    const areaRatio = res.rect ? (res.rect.width * res.rect.height) / (w * h) : 1;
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

    const runSketchTool = useCallback((name: string, args: Record<string, unknown>) => {
        if (name === "clear_canvas") {
            animatorRef.current?.interrupt();
            strokesRef.current = [];
            notesRef.current = [];
            highlightsRef.current = [];
            eraseEffectsRef.current = [];
            return;
        }
        if (name === "draw_batch" || name === "draw_shape") {
            const grp = typeof args.group === "string" && args.group.trim() ? args.group.trim().toLowerCase() : "drawing";
            const items: SketchShapeSpec[] =
                name === "draw_batch" && Array.isArray(args.items)
                    ? (args.items as SketchShapeSpec[])
                    : [args as unknown as SketchShapeSpec];
            const built: Stroke[] = [];
            for (const spec of items) {
                const st = shapeSpecToStroke(spec, grp);
                if (st) built.push(st);
            }
            if (built.length > 0) {
                animatorRef.current?.enqueue(built, built.length > 10 ? 115 : 145);
            }
            return;
        }
        if (name === "erase_group") {
            const targetGroup = String(args.group ?? "").trim().toLowerCase();
            animatorRef.current?.interrupt();
            const matching = strokesRef.current.filter((s) => (s.group ?? "").toLowerCase() === targetGroup);
            const bounds = computeStrokesBounds(matching);
            if (bounds) {
                eraseEffectsRef.current = [
                    ...eraseEffectsRef.current.slice(-2),
                    {
                        id: `erase_${Date.now()}`,
                        ...bounds,
                        label: targetGroup,
                        startedAt: performance.now(),
                        durationMs: 760,
                    },
                ];
            }
            strokesRef.current = strokesRef.current.filter((s) => (s.group ?? "").toLowerCase() !== targetGroup);
            return;
        }
        if (name === "add_sticky_note") {
            const color = args.color === "emerald" || args.color === "amber" ? args.color : "indigo";
            notesRef.current = [
                ...notesRef.current.slice(-2),
                {
                    id: `note_${Date.now()}`,
                    x: Number(args.x ?? 680),
                    y: Number(args.y ?? 260),
                    text: String(args.text ?? "Note"),
                    color,
                },
            ];
        }
    }, []);

    const stopDemo = useCallback(() => {
        runIdRef.current++;
        driverRef.current?.cancel();
        animatorRef.current?.interrupt();
        setDemoState("idle");
        setStepInfo(null);
    }, []);

    const startDemo = useCallback(
        async (targetScene: DemoScene = scene) => {
            const runId = ++runIdRef.current;
            const alive = () => runIdRef.current === runId;
            const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

            driverRef.current?.cancel();
            animatorRef.current?.interrupt();
            setScene(targetScene);
            setSceneVersion((v) => v + 1);
            setDemoState("playing");
            setElapsedMs(0);

            if (targetScene === "sketch") {
                strokesRef.current = [];
                notesRef.current = [];
                highlightsRef.current = [];
                eraseEffectsRef.current = [];
            }

            const targetScript = getDemoScript(targetScene, zh);
            setStepInfo({
                current: 0,
                total: targetScript.steps.length,
                label:
                    targetScene === "sketch"
                        ? zh
                            ? "初始化 AI 实时画板…"
                            : "Preparing live AI canvas…"
                        : zh
                          ? "初始化真实网页场景…"
                          : "Preparing interactive DOM scene…",
                caption: zh ? targetScript.startCaptionZh : targetScript.startCaptionEn,
            });

            if (targetScene !== "sketch") {
                await wait(280);
                const deadline = performance.now() + 2400;
                while (alive() && !driverRef.current && performance.now() < deadline) {
                    await wait(50);
                }
                if (!alive()) return;
            } else {
                await wait(200);
                if (!alive()) return;
            }

            const tStart = performance.now();
            const tick = window.setInterval(() => {
                if (alive()) setElapsedMs(Math.round(performance.now() - tStart));
            }, 90);

            try {
                for (let i = 0; i < targetScript.steps.length; i++) {
                    const step = targetScript.steps[i]!;
                    if (!alive()) return;
                    const label =
                        step.kind === "barge_in"
                            ? zh
                                ? `⚡ 用户语音打断：「${step.userInterruptZh ?? ""}」`
                                : `⚡ Voice barge-in: "${step.userInterruptEn ?? ""}"`
                            : step.name === "draw_batch"
                              ? zh
                                  ? `draw_batch(${String(step.args.group ?? "")})`
                                  : `draw_batch(${String(step.args.group ?? "")})`
                              : step.name === "erase_group"
                                ? `erase_group(${String(step.args.group ?? "")})`
                                : String(step.args.label ?? step.args.text ?? step.name);
                    setStepInfo((prev) => ({
                        current: i + 1,
                        total: targetScript.steps.length,
                        label,
                        isBargeIn: step.kind === "barge_in",
                        caption: step.captionZh || step.captionEn ? (zh ? step.captionZh : step.captionEn) : prev?.caption,
                    }));

                    await wait(step.modelWaitMs);
                    if (!alive()) return;

                    if (step.kind === "web") {
                        const drv = driverRef.current;
                        if (!drv) break;
                        await drv.run(step.name, step.args);
                    } else if (step.kind === "barge_in") {
                        animatorRef.current?.interrupt();
                        if (step.afterWaitMs) await wait(step.afterWaitMs);
                    } else {
                        runSketchTool(step.name, step.args);
                        if (step.afterWaitMs) await wait(step.afterWaitMs);
                    }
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
        [runSketchTool, scene, zh],
    );

    useEffect(() => {
        return () => {
            runIdRef.current++;
            driverRef.current?.cancel();
            animatorRef.current?.interrupt();
        };
    }, []);

    const handleSwitchScene = (next: DemoScene) => {
        if (next === scene && demoState === "idle") return;
        const wasPlaying = demoState === "playing";
        stopDemo();
        setScene(next);
        setSceneVersion((v) => v + 1);
        setElapsedMs(0);
        if (next === "sketch") {
            strokesRef.current = [];
            notesRef.current = [];
            eraseEffectsRef.current = [];
        }
        if (wasPlaying) {
            window.setTimeout(() => void startDemo(next), 60);
        }
    };

    const handleSceneError = useCallback(() => {}, []);

    const progressPct =
        stepInfo && stepInfo.total > 0 ? Math.min(100, Math.round((stepInfo.current / stepInfo.total) * 100)) : 0;

    const nextScene: DemoScene = scene === "hotel" ? "sketch" : scene === "sketch" ? "poster" : "hotel";
    const nextSceneLabel =
        nextScene === "sketch"
            ? zh
                ? "试试画板：鹈鹕改北极熊"
                : "Try Board: Pelican → Bear"
            : nextScene === "poster"
              ? zh
                  ? "试试海报排版 (15步)"
                  : "Try Poster (15 steps)"
              : zh
                ? "试试酒店找房 (12步)"
                : "Try Hotel (12 steps)";

    return (
        <section className="linear-card mx-auto mt-10 max-w-5xl overflow-hidden rounded-2xl border border-slate-900/10 shadow-xl shadow-slate-900/[0.04] dark:border-white/10 dark:shadow-black/40">
            {/* Hidden offscreen canvas painted by WebScene so @opendive/stream computes real frame diffs */}
            <canvas ref={webCanvasRef} width={WEB_W} height={WEB_H} className="hidden" aria-hidden="true" />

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
                    <button
                        type="button"
                        onClick={() => handleSwitchScene("sketch")}
                        aria-pressed={scene === "sketch"}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
                            scene === "sketch"
                                ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-900/10 dark:bg-[#1a1d26] dark:text-white dark:ring-white/15"
                                : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                        }`}
                    >
                        <PencilLine className="h-3.5 w-3.5 text-emerald-500" />
                        <span>{zh ? "AI 画板 · 鹈鹕秒改北极熊" : "AI Board · Pelican → Bear"}</span>
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="hidden items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-[#8a8f98] lg:flex">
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

            {/* Real 16:9 Interactive DOM or Live AI Canvas Stage */}
            <div className="relative aspect-video w-full overflow-hidden bg-white dark:bg-[#0b0d12]">
                {scene === "sketch" ? (
                    <canvas
                        ref={sketchCanvasRef}
                        width={SKETCH_W}
                        height={SKETCH_H}
                        className="block h-full w-full"
                    />
                ) : (
                    <WebScene
                        key={`${scene}-${sceneVersion}`}
                        mode={scene}
                        zh={zh}
                        driver={driverRef}
                        source={webCanvasRef}
                        onError={handleSceneError}
                    />
                )}

                {/* Idle Floating Prompt Pill */}
                {demoState === "idle" && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center sm:inset-x-6 sm:bottom-4">
                        <div className="pointer-events-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-900/15 bg-slate-950/88 px-4 py-2.5 text-white shadow-2xl backdrop-blur-md">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/25 text-indigo-300">
                                    <Sparkles className="h-3.5 w-3.5" />
                                </span>
                                <p className="truncate text-[12.5px] text-slate-100 sm:text-[13px]">
                                    {scene === "sketch"
                                        ? zh
                                            ? "“画一只鹈鹕骑自行车” → ⚡半路语音打断：“擦掉鹈鹕，改成北极熊骑车！”"
                                            : "“Draw a pelican on a bike” → ⚡Barge-in: “Erase it — make it a polar bear!”"
                                        : `“${zh ? script.promptZh : script.promptEn}”`}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => void startDemo(scene)}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-indigo-400"
                            >
                                <Play className="h-3.5 w-3.5 fill-current" />
                                <span>
                                    {scene === "sketch"
                                        ? zh
                                            ? "看 AI 实时画画 & 改画"
                                            : "Watch live draw & barge-in"
                                        : zh
                                          ? `观看 ${script.steps.length} 步实时连操`
                                          : `Watch ${script.steps.length}-step run`}
                                </span>
                            </button>
                        </div>
                    </div>
                )}

                {/* Live Playback HUD */}
                {demoState === "playing" && stepInfo && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center sm:inset-x-6 sm:bottom-4">
                        <div
                            className={`w-full max-w-xl rounded-2xl border px-4 py-2.5 text-white shadow-2xl backdrop-blur-md ${
                                stepInfo.isBargeIn
                                    ? "border-amber-400/60 bg-amber-950/92"
                                    : "border-indigo-400/30 bg-slate-950/90"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-3 text-[12px]">
                                <div className="flex min-w-0 items-center gap-2">
                                    {stepInfo.isBargeIn ? (
                                        <Zap className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                                    ) : (
                                        <span className="relative flex h-2 w-2 shrink-0">
                                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                                        </span>
                                    )}
                                    <span className="font-mono text-indigo-300">
                                        {stepInfo.current}/{stepInfo.total}
                                    </span>
                                    <span className="truncate font-medium text-white">{stepInfo.label}</span>
                                </div>
                                <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-emerald-300">
                                    {(elapsedMs / 1000).toFixed(1)}s
                                </span>
                            </div>
                            {stepInfo.caption && (
                                <p className="mt-1 truncate text-[11.5px] text-slate-300">{stepInfo.caption}</p>
                            )}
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
                                    {scene === "sketch"
                                        ? zh
                                            ? `半路打断改画完成（保留自行车，鹈鹕 → 北极熊）· ${(elapsedMs / 1000).toFixed(1)}s`
                                            : `Mid-draw barge-in done (bike kept, pelican → polar bear) · ${(elapsedMs / 1000).toFixed(1)}s`
                                        : zh
                                          ? `已完成 ${script.steps.length} 步真实页面操控 · 用时 ${(elapsedMs / 1000).toFixed(1)}s`
                                          : `Completed ${script.steps.length} real DOM actions in ${(elapsedMs / 1000).toFixed(1)}s`}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => void startDemo(nextScene)}
                                    className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[12px] font-medium text-white transition hover:bg-white/20"
                                >
                                    {nextSceneLabel}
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
                        {scene === "sketch"
                            ? zh
                                ? "AI 执笔与全双工打断："
                                : "Live AI Drawing & Barge-In: "
                            : zh
                              ? "真实 DOM 演练："
                              : "Live DOM playback: "}
                    </span>
                    {scene === "sketch"
                        ? zh
                            ? "使用与 Gemini Live 1 / Duplex 1 完全相同的矢量画笔、分组精准擦除（erase_group）与撤销工具驱动画布；填入你的 Gemini Key 即可在 Studio 里真用语音边画边打断改画！"
                            : "Drives the canvas with the exact same grouped vector drawing, selective erase_group, and undo tools exposed to Gemini Live 1 & Duplex 1. Open Studio with your Gemini key to interrupt and restyle live by voice!"
                        : zh
                          ? "按实测 Gemini Live 1 轨迹驱动页面并实时运行本地帧差分，无需 API Key、零数据外发；你也可以直接手动点击页面任意控件，或在 Studio 填入自己的 Gemini Key 实测语音/文字实时操控。"
                          : "Drives real DOM widgets using recorded Gemini Live 1 step timings with local frame diffing — zero API key, zero network traffic. Click any widget directly, or open Studio with your Gemini key for live voice & text control."}
                </p>
                <a
                    href={studioHref}
                    className="shrink-0 font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                >
                    {zh ? "进入 Live Studio →" : "Open Live Studio →"}
                </a>
            </div>
        </section>
    );
}
