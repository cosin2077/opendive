import { motion } from "framer-motion";
import { ArrowUpRight, Film, MapPin, Mic, Palette } from "lucide-react";
import type { MouseEvent } from "react";
import type { Locale } from "../lib/docs";

function handleMouseMove(e: MouseEvent<HTMLAnchorElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
}

export function BentoFeatures({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";
    const studioBase = isZh ? "/zh/studio" : "/studio";
    const docsBase = isZh ? "/zh/docs" : "/docs";

    const cards = [
        {
            icon: MapPin,
            badge: isZh ? "免 Key 影院演示" : "Keyless Demo",
            title: isZh ? "多条件筛选与地图联动" : "Map & multi-filter workflows",
            desc: isZh
                ? "边看屏幕变化边连续完成价格、评分、海景、地铁与早餐筛选，打开榜首详情收藏并升房型——12 步一气呵成。"
                : "Follow live UI updates across budget, rating, sea-view, and transit filters, then open, save, upgrade rooms, and confirm in 12 steps.",
            cta: isZh ? "观看 12 步找房演示" : "Watch 12-step hotel demo",
            href: `${studioBase}?scene=hotel&demo=1`,
        },
        {
            icon: Palette,
            badge: isZh ? "免 Key 影院演示" : "Keyless Demo",
            title: isZh ? "Canvas 与视觉排版编辑" : "Canvas & visual layout editing",
            desc: isZh
                ? "直接看懂图层、配色、居中对齐与画布图例，不再受限于 DOM 缺失。15 步完成换图、改字、配色到导出 PNG。"
                : "See layers, color swatches, alignment, and 12px canvas legends directly — restyle backgrounds, typography, and export PNG in 15 steps.",
            cta: isZh ? "观看 15 步海报排版" : "Watch 15-step poster demo",
            href: `${studioBase}?scene=poster&demo=1`,
        },
        {
            icon: Mic,
            badge: isZh ? "全双工画板 · 打断改画" : "Full-Duplex Drawing",
            title: isZh ? "AI 实时作画、局部擦除与半路打断" : "Live AI drawing, selective erase & barge-in",
            desc: isZh
                ? "开放矢量画笔、分组精准擦除与撤销工具。让 AI 实时画「鹈鹕骑自行车」，画到一半语音打断秒擦鹈鹕、保留单车改画北极熊！"
                : "Exposes grouped vector drawing, erase_group, and undo tools. Tell AI to draw a pelican on a bike, interrupt mid-stroke, erase only the pelican, and switch to a polar bear!",
            cta: isZh ? "观看鹈鹕→北极熊改画演示" : "Watch Pelican → Polar Bear demo",
            href: `${studioBase}?scene=sketch&demo=1`,
        },
        {
            icon: Film,
            badge: isZh ? "只读录屏学习" : "Read-Only Learning",
            title: isZh ? "录屏示范一次，自动沉淀步骤" : "Learn workflows from a recording",
            desc: isZh
                ? "调用 learnFromDemonstration 对录屏视频提取结构化步骤草稿，全程严格只读不误触页面，交给主 Agent 复核执行。"
                : "Pass a recorded clip to learnFromDemonstration to extract an ordered reusable step draft — strictly read-only, zero side effects.",
            cta: isZh ? "查看 SDK 接入文档" : "Read SDK guide",
            href: `${docsBase}/getting-started`,
        },
    ];

    return (
        <section className="pt-16">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="max-w-2xl">
                    <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                        {isZh ? "实战场景" : "Live Capabilities"}
                    </div>
                    <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                        {isZh ? "从看懂画面，到丝滑完成复杂操作" : "From watching the screen to finishing real tasks."}
                    </h2>
                    <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                        {isZh
                            ? "每个场景都已在 Live Studio 中实装，点击即可直接进入对应演示或交互环境。"
                            : "Every capability ships inside Live Studio — jump straight into a keyless demo or live session."}
                    </p>
                </div>

                <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {cards.map((card, idx) => {
                        const Icon = card.icon;
                        return (
                            <motion.a
                                key={card.title}
                                href={card.href}
                                initial={{ opacity: 0, y: 12 }}
                                whileInView={{ opacity: 1, y: 0 }}
                                viewport={{ once: true }}
                                transition={{ duration: 0.4, delay: idx * 0.04 }}
                                onMouseMove={handleMouseMove}
                                className="linear-card spotlight-card group flex flex-col justify-between rounded-2xl p-6 transition hover:border-indigo-500/35"
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-50 text-indigo-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#818cf8]">
                                            <Icon className="h-4.5 w-4.5" />
                                        </span>
                                        <span className="rounded-full border border-indigo-500/20 bg-indigo-500/[0.06] px-2.5 py-0.5 font-mono text-[11px] font-medium text-indigo-700 dark:border-indigo-400/20 dark:text-indigo-300">
                                            {card.badge}
                                        </span>
                                    </div>
                                    <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.015em] text-slate-950 dark:text-white">
                                        {card.title}
                                    </h3>
                                    <p className="mt-2 text-[13.5px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                                        {card.desc}
                                    </p>
                                </div>
                                <div className="mt-5 inline-flex items-center gap-1 text-[13px] font-medium text-indigo-700 transition group-hover:translate-x-0.5 dark:text-indigo-300">
                                    <span>{card.cta}</span>
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                </div>
                            </motion.a>
                        );
                    })}
                </div>
            </div>
        </section>
    );
}
