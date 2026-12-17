import { motion } from "framer-motion";
import { Crosshair, Eye, Layers, Radio, ShieldAlert, Terminal } from "lucide-react";
import type { MouseEvent } from "react";
import type { Locale } from "../lib/docs";

function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
}

export function BentoFeatures({ locale }: { locale: Locale }) {
    const isZh = locale === "zh";

    const cards = isZh
        ? [
              {
                  icon: Radio,
                  tag: "v0.4 · LIVE INTERACTIONS",
                  title: "Gemini Live 1 & Duplex 1 原生全双工",
                  desc: "零依赖接入 Live Interactions API：服务端签发临时 auth_token（store: false），WebRTC 隐私遮罩视频轨直传 + WebSocket 200ms 自动静音保活 + 3 行滚动双工字幕。",
                  span: "md:col-span-2",
              },
              {
                  icon: Eye,
                  tag: "256×144 RGB DIFF",
                  title: "三通道色度差分 & ROI 裁剪",
                  desc: "精准捕获等亮度红→绿状态翻转，零成本滤除闪烁文本光标，仅裁剪发生变化的最小包围盒上传，大幅压缩视觉 Token。",
                  span: "",
              },
              {
                  icon: ShieldAlert,
                  tag: "SAFETYGATE V2.1",
                  title: "像素级隐私遮罩 + 对抗式安全门控",
                  desc: "敏感坐标在进入 JPEG/WebRTC 编码器前物理归零；同时拦截 NFKC / 同形字混淆破坏命令与 11 语种高危点击，并放行高危弹窗内安全取消键。",
                  span: "",
              },
              {
                  icon: Crosshair,
                  tag: "0PX ERROR",
                  title: "0..1000 标尺 + 级联视觉定位器",
                  desc: "Level-0 AX 零 Token 优先 → Level-1 局部标尺网格 → Level-2 放大精修。实测 0px 零误差攻克 12px Chart.js 画布图例。",
                  span: "md:col-span-2",
              },
              {
                  icon: Layers,
                  tag: "HYBRID ROUTING",
                  title: "跨模态路由 + 0-LLM 瞬时直达",
                  desc: "结构化 DOM 页面保持 0 截图，明确中/英/西单步指令 ~1 ms 本地直达，遇到画布、像素静默变化或 DOM 停滞自动升级视觉。",
                  span: "",
              },
              {
                  icon: Terminal,
                  tag: "CODING AGENTS",
                  title: "内置 opendive-mcp 协议服务",
                  desc: "一行 npx 命令直接挂载至 Claude Code、Codex、Antigravity、Cursor 与 Hermes，让编程 Agent 获得低成本混合视觉能力。",
                  span: "md:col-span-2",
              },
          ]
        : [
              {
                  icon: Radio,
                  tag: "v0.4 · LIVE INTERACTIONS",
                  title: "Native Gemini Live 1 & Duplex 1 Full-Duplex",
                  desc: "Zero-dependency Live Interactions adapter: ephemeral auth_tokens (store: false), privacy-masked WebRTC video tracks, automatic 200ms WS silence keepalive, and 3-row Rolling Captions.",
                  span: "md:col-span-2",
              },
              {
                  icon: Eye,
                  tag: "256×144 RGB DIFF",
                  title: "Chromatic Grid Diff & ROI Cropping",
                  desc: "Catches isoluminant red→green flips that grayscale gates miss, rejects blinking text carets at zero cost, and crops only the changed bounding box.",
                  span: "",
              },
              {
                  icon: ShieldAlert,
                  tag: "SAFETYGATE V2.1",
                  title: "Pixel Privacy Masks + Adversarial Guardrails",
                  desc: "Zeroes secret regions before JPEG/WebRTC encoding; blocks NFKC/homoglyph destructive commands and enforces 11-language confirmation with safe dialog back-out.",
                  span: "",
              },
              {
                  icon: Crosshair,
                  tag: "0PX ERROR",
                  title: "0..1000 Ruler + Cascade Visual Grounder",
                  desc: "Cascades Level-0 AX (0 tokens) → Level-1 coordinate grid overlay → Level-2 zoom-in refinement. Solved 12px Chart.js canvas legend with 0px error.",
                  span: "md:col-span-2",
              },
              {
                  icon: Layers,
                  tag: "HYBRID ROUTING",
                  title: "Cross-Modal Router & 0-LLM Fast Lane",
                  desc: "Keeps structured DOM at 0 screenshots, executes unambiguous EN/ZH/ES actions in ~1 ms, and auto-escalates on canvas, silent pixel flips, or stalls.",
                  span: "",
              },
              {
                  icon: Terminal,
                  tag: "CODING AGENTS",
                  title: "Built-In opendive-mcp Server",
                  desc: "Attach via one npx command to Claude Code, Codex, Antigravity, Cursor & Hermes to give coding agents fast, hybrid visual perception.",
                  span: "md:col-span-2",
              },
          ];

    return (
        <section className="py-20 sm:py-24">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="max-w-2xl">
                    <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-indigo-600 dark:text-[#818cf8]">
                        {isZh ? "核心引擎能力" : "Core Capabilities"}
                    </div>
                    <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                        {isZh ? "为生产级多模态 Agent 而造的每一层" : "Engineered for production multimodal agents."}
                    </h2>
                    <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-[#8a8f98]">
                        {isZh
                            ? "严格 7 层无环架构，所有子路径均支持 Tree-shaking（sideEffects: false），可整套接入也可按需单模块引入。"
                            : "Strict 7-layer acyclic architecture with tree-shakeable subpath exports — adopt the full pipeline or drop in individual primitives."}
                    </p>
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
                                className={`linear-card spotlight-card rounded-2xl p-6 ${card.span}`}
                            >
                                <div className="flex items-center justify-between">
                                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-50 text-indigo-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#818cf8]">
                                        <Icon className="h-4.5 w-4.5" />
                                    </span>
                                    <span className="font-mono text-[10.5px] tracking-wider text-slate-400 dark:text-[#6b717c]">
                                        {card.tag}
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
