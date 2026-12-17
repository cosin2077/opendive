import { motion } from "framer-motion";
import { ChartColumn, MapPin, PencilLine } from "lucide-react";
import type { MouseEvent } from "react";
import type { Locale } from "../lib/docs";

function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
}

export function BentoFeatures({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";

    const cards = [
        {
            icon: ChartColumn,
            title: isZh ? "切换筛选条件后，哪条线涨了？" : "Which line rose after I changed the filter?",
            desc: isZh ? "把筛选前后的画面交给视觉模型。即使图表里的数值不在网页文本里，Agent 也能从图上比较走势。"
                : "Share the chart before and after the filter change. The vision model can compare trends even when the values are missing from the page text.",
        },
        {
            icon: MapPin,
            title: isZh ? "地图上那个蓝色标记在哪？" : "Where’s the blue pin on this map?",
            desc: isZh ? "OpenDive 可以返回标记在当前画面中的坐标。你的 Agent 决定是否点击，缩放或平移后可以重新定位。"
                : "Ask for the pin’s coordinates in the current view. Your agent decides whether to click and can locate it again after a pan or zoom.",
        },
        {
            icon: PencilLine,
            title: isZh ? "我画的两个框对齐了吗？" : "Are these two boxes aligned?",
            desc: isZh ? "在 Live Studio 画板上画两个框，打字提问。再画一条线，接着追问，也可以开启麦克风边画边聊。"
                : "Sketch two boxes in Live Studio and type your question. Add a line and ask again, or turn on the microphone to talk as you draw.",
        },
    ];

    return (
        <section className="pt-16">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="max-w-2xl">
                    <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                        {isZh ? "使用场景" : "Use cases"}
                    </div>
                    <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                        {isZh ? "试着问问你的 Agent" : "Ask about what you see."}
                    </h2>
                </div>

                <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
                    {cards.map((card, idx) => {
                        const Icon = card.icon;
                        return (
                            <motion.div
                                key={card.title}
                                initial={{ opacity: 0, y: 12 }}
                                whileInView={{ opacity: 1, y: 0 }}
                                viewport={{ once: true }}
                                transition={{ duration: 0.4, delay: idx * 0.04 }}
                                onMouseMove={handleMouseMove}
                                className="linear-card spotlight-card rounded-2xl p-6"
                            >
                                <div className="flex items-center justify-between">
                                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-50 text-indigo-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#818cf8]">
                                        <Icon className="h-4.5 w-4.5" />
                                    </span>
                                </div>
                                <h3 className="mt-4 text-[16.5px] font-semibold tracking-[-0.015em] text-slate-950 dark:text-white">
                                    {card.title}
                                </h3>
                                <p className="mt-2 text-[13.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                                    {card.desc}
                                </p>
                            </motion.div>
                        );
                    })}
                </div>
            </div>
        </section>
    );
}
