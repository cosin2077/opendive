import { createFrameDiffer, type Rect } from "@opendive/stream";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../lib/docs";

const width = 480;
const height = 144;

function draw(canvas: HTMLCanvasElement, updated: boolean) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "rgba(130, 140, 180, 0.18)";
    for (let y = 16; y <= 136; y += 30) ctx.fillRect(0, y, width, 1);
    const bars = [40, 74, 52, 94, 70, 83, 49, 65, 78, updated ? 118 : 58, 64, 86];
    bars.forEach((value, i) => {
        ctx.fillStyle = i === 9 ? "#0d9488" : "#818cf8";
        ctx.beginPath();
        ctx.roundRect(i * 40 + 7, 136 - value, 26, value, [5, 5, 0, 0]);
        ctx.fill();
    });
    return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}

export function ChartDemo({ locale }: { locale: Locale }) {
    const zh = locale === "zh";
    const original = useRef<HTMLCanvasElement>(null);
    const latest = useRef<HTMLCanvasElement>(null);
    const [updated, setUpdated] = useState(true);
    const [change, setChange] = useState<Rect>();

    useEffect(() => {
        if (!original.current || !latest.current) return;
        const before = draw(original.current, false);
        const after = draw(latest.current, updated);
        if (!before || !after) return;
        const diff = createFrameDiffer({ diff: { mode: "exact" } });
        diff.compute(before)?.commitBaseline();
        setChange(diff.compute(after)?.rect);
    }, [updated]);

    return (
        <section className="linear-card mx-auto mt-10 max-w-4xl rounded-2xl p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold tracking-tight">
                    {zh ? "刚才，哪根柱子变高了？" : "Which bar just grew?"}
                </h2>
                <button type="button" onClick={() => setUpdated(!updated)}
                    className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/30 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300">
                    <RefreshCw className="h-4 w-4" />
                    {updated ? (zh ? "还原数据" : "Reset chart") : (zh ? "更新数据" : "Update chart")}
                </button>
            </div>
            <div className="my-5 grid gap-4 sm:grid-cols-2">
                {[original, latest].map((ref, i) => (
                    <figure key={i} className="rounded-xl bg-slate-100/70 p-4 dark:bg-white/[0.04]">
                        <figcaption className="mb-2 flex justify-between text-sm font-medium">
                            {i === 0 ? (zh ? "初始截图" : "First snapshot") : (zh ? "当前画面" : "Current view")}
                            {i === 1 && <span aria-live="polite" className="text-teal-700 dark:text-teal-300">
                                {change ? (zh ? "虚线框内有变化" : "Change outlined") : (zh ? "画面相同" : "No change")}
                            </span>}
                        </figcaption>
                        <div className="relative">
                            <canvas ref={ref} width={width} height={height} className="block w-full"
                                aria-label={i === 1 && updated ? (zh ? "第十根柱子变高" : "The tenth bar is taller") : (zh ? "原始柱状图" : "Original bar chart")} />
                            {i === 1 && change && (
                                <span className="absolute rounded-sm outline-2 outline-offset-2 outline-dashed outline-teal-700 dark:outline-teal-300"
                                    style={{ left: change.x / width * 100 + "%", top: change.y / height * 100 + "%",
                                        width: change.width / width * 100 + "%", height: change.height / height * 100 + "%" }} />
                            )}
                        </div>
                    </figure>
                ))}
            </div>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {zh ? "单看当前截图，很难知道哪里变了。这里用 OpenDive 在浏览器里比较两帧，框出变化区域。只用示例数据，不读取你的屏幕，也不调用模型。"
                    : "One snapshot shows the current values. OpenDive compares two frames in your browser and outlines the difference. This local example uses sample data, with no screen capture or model calls."}
            </p>
        </section>
    );
}
