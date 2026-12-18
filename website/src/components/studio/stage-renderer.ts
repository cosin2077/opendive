import type { Rect } from "@opendive/stream";
import type { Locale } from "../../lib/docs";
import type { StageMode } from "./presets";
import type { ActiveBrushTip } from "./paint-engine";
import type { CanvasEraseEffect } from "./sketch-engine";

export interface Stroke {
    id?: string;
    group?: string;
    author?: "user" | "ai";
    color: string;
    /** False for fill-only SVG elements (stroke="none") */
    hasStroke?: boolean;
    fill?: string;
    size: number;
    points: Array<{ x: number; y: number }>;
    closed?: boolean;
    smooth?: boolean;
    /** Native Path2D compiled from SVG geometry for razor-sharp cubic Béziers & compound paths */
    svgPath2D?: Path2D;
    fillRule?: CanvasFillRule;
    opacity?: number;
    fillOpacity?: number;
    strokeOpacity?: number;
    /** 0..1 progressive reveal animation for AI live drawing (undefined or 1 = complete) */
    progress?: number;
    label?: string;
    labelPos?: { x: number; y: number };
    fontSize?: number;
}

export interface AiHighlight {
    id: string;
    x: number; // 0..1000
    y: number;
    width: number;
    height: number;
    label: string;
    createdAt: number;
}

export interface AiStickyNote {
    id: string;
    x: number; // 0..1000
    y: number;
    text: string;
    color: "indigo" | "emerald" | "amber";
}

export interface StageState {
    mode: StageMode;
    locale: Locale;
    isDark: boolean;
    statusHealthy: boolean;
    caretEnabled: boolean;
    toastCount: number;
    toastUntil: number;
    strokes: Stroke[];
    /** Composited multi-layer raster canvas from RasterPaintEngine (Live AI Painting Board). */
    paintCanvas?: HTMLCanvasElement | null;
    paintHasPixels?: boolean;
    paintTip?: ActiveBrushTip | null;
    highlights: AiHighlight[];
    notes: AiStickyNote[];
    eraseEffects?: CanvasEraseEffect[];
    videoEl: HTMLVideoElement | null;
    mirrorCamera: boolean;
}

export const STAGE_W = 800;
export const STAGE_H = 450;

export function makePresetSketch(kind: "rocket" | "diagram" | "wireframe"): Stroke[] {
    if (kind === "rocket") {
        return [
            {
                color: "#6366f1",
                size: 5,
                points: [
                    { x: 400, y: 78 },
                    { x: 448, y: 156 },
                    { x: 448, y: 292 },
                    { x: 352, y: 292 },
                    { x: 352, y: 156 },
                    { x: 400, y: 78 },
                ],
            },
            {
                color: "#0ea5e9",
                size: 5,
                points: [
                    { x: 352, y: 238 },
                    { x: 306, y: 312 },
                    { x: 352, y: 292 },
                ],
            },
            {
                color: "#0ea5e9",
                size: 5,
                points: [
                    { x: 448, y: 238 },
                    { x: 494, y: 312 },
                    { x: 448, y: 292 },
                ],
            },
            {
                color: "#10b981",
                size: 5,
                points: [
                    { x: 400, y: 168 },
                    { x: 421, y: 184 },
                    { x: 416, y: 209 },
                    { x: 384, y: 209 },
                    { x: 379, y: 184 },
                    { x: 400, y: 168 },
                ],
            },
            {
                color: "#f59e0b",
                size: 6,
                points: [
                    { x: 374, y: 304 },
                    { x: 388, y: 368 },
                    { x: 400, y: 328 },
                    { x: 414, y: 374 },
                    { x: 426, y: 304 },
                ],
            },
        ];
    }

    if (kind === "diagram") {
        return [
            // Node 1: Browser
            {
                color: "#0ea5e9",
                size: 4,
                points: [
                    { x: 74, y: 164 },
                    { x: 226, y: 164 },
                    { x: 226, y: 274 },
                    { x: 74, y: 274 },
                    { x: 74, y: 164 },
                ],
                label: "Browser",
                labelPos: { x: 150, y: 224 },
            },
            // Arrow 1 shaft + head
            {
                color: "#64748b",
                size: 3.5,
                points: [
                    { x: 234, y: 219 },
                    { x: 316, y: 219 },
                ],
            },
            {
                color: "#64748b",
                size: 3.5,
                points: [
                    { x: 304, y: 208 },
                    { x: 318, y: 219 },
                    { x: 304, y: 230 },
                ],
            },
            // Node 2: OpenDive Core
            {
                color: "#6366f1",
                size: 4.5,
                points: [
                    { x: 326, y: 142 },
                    { x: 494, y: 142 },
                    { x: 494, y: 296 },
                    { x: 326, y: 296 },
                    { x: 326, y: 142 },
                ],
                label: "OpenDive",
                labelPos: { x: 410, y: 224 },
            },
            // Arrow 2 shaft + head
            {
                color: "#64748b",
                size: 3.5,
                points: [
                    { x: 502, y: 219 },
                    { x: 576, y: 219 },
                ],
            },
            {
                color: "#64748b",
                size: 3.5,
                points: [
                    { x: 564, y: 208 },
                    { x: 578, y: 219 },
                    { x: 564, y: 230 },
                ],
            },
            // Node 3: Gemini Live
            {
                color: "#10b981",
                size: 4,
                points: [
                    { x: 586, y: 164 },
                    { x: 730, y: 164 },
                    { x: 730, y: 274 },
                    { x: 586, y: 274 },
                    { x: 586, y: 164 },
                ],
                label: "Gemini Live",
                labelPos: { x: 658, y: 224 },
            },
        ];
    }

    // Rich UI Wireframe
    return [
        // Outer app frame
        {
            color: "#6366f1",
            size: 4,
            points: [
                { x: 102, y: 66 },
                { x: 698, y: 66 },
                { x: 698, y: 386 },
                { x: 102, y: 386 },
                { x: 102, y: 66 },
            ],
        },
        // Top nav divider
        {
            color: "#0ea5e9",
            size: 3.5,
            points: [
                { x: 102, y: 118 },
                { x: 698, y: 118 },
            ],
            label: "NAVBAR",
            labelPos: { x: 164, y: 97 },
        },
        // Sidebar nav column
        {
            color: "#64748b",
            size: 3,
            points: [
                { x: 236, y: 118 },
                { x: 236, y: 386 },
            ],
            label: "MENU",
            labelPos: { x: 168, y: 162 },
        },
        // Sidebar items
        {
            color: "#94a3b8",
            size: 3,
            points: [
                { x: 128, y: 194 },
                { x: 208, y: 194 },
            ],
        },
        {
            color: "#94a3b8",
            size: 3,
            points: [
                { x: 128, y: 224 },
                { x: 194, y: 224 },
            ],
        },
        // Main hero card
        {
            color: "#10b981",
            size: 3.5,
            points: [
                { x: 266, y: 146 },
                { x: 668, y: 146 },
                { x: 668, y: 256 },
                { x: 266, y: 256 },
                { x: 266, y: 146 },
            ],
            label: "HERO METRICS",
            labelPos: { x: 467, y: 206 },
        },
        // Bottom two stat cards + CTA button
        {
            color: "#f59e0b",
            size: 3.5,
            points: [
                { x: 266, y: 278 },
                { x: 454, y: 278 },
                { x: 454, y: 360 },
                { x: 266, y: 360 },
                { x: 266, y: 278 },
            ],
            label: "CHART",
            labelPos: { x: 360, y: 324 },
        },
        {
            color: "#fb7185",
            size: 3.5,
            points: [
                { x: 478, y: 278 },
                { x: 668, y: 278 },
                { x: 668, y: 360 },
                { x: 478, y: 360 },
                { x: 478, y: 278 },
            ],
            label: "CTA",
            labelPos: { x: 573, y: 324 },
        },
    ];
}

export function drawSourceStage(ctx: CanvasRenderingContext2D, state: StageState, now: number) {
    const W = STAGE_W;
    const H = STAGE_H;
    const isZh = state.locale === "zh";

    // 1. Live Media Stream (Screen Share or Camera)
    if ((state.mode === "screen" || state.mode === "camera") && state.videoEl && state.videoEl.readyState >= 2) {
        ctx.save();
        if (state.mode === "camera" && state.mirrorCamera) {
            ctx.translate(W, 0);
            ctx.scale(-1, 1);
        }
        ctx.fillStyle = "#08090a";
        ctx.fillRect(0, 0, W, H);
        const vw = state.videoEl.videoWidth || W;
        const vh = state.videoEl.videoHeight || H;
        const scale = Math.min(W / vw, H / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        ctx.drawImage(state.videoEl, (W - dw) / 2, (H - dh) / 2, dw, dh);
        ctx.restore();
        drawStrokes(ctx, state.strokes, true);
        drawAiAnnotations(ctx, state.highlights, state.notes, now, isZh);
        return;
    }

    // Refined Linear empty state for Screen / Camera (interactive CTA sits cleanly over this!)
    if (state.mode === "screen" || state.mode === "camera") {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        if (state.isDark) {
            grad.addColorStop(0, "#0b0d14");
            grad.addColorStop(1, "#111626");
        } else {
            grad.addColorStop(0, "#f8fafc");
            grad.addColorStop(1, "#eef2ff");
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        drawMicroGrid(ctx, W, H, state.isDark);
        return;
    }

    // 2. Live Co-Draw Raster Painting Board
    if (state.mode === "sketch") {
        ctx.fillStyle = state.isDark ? "#0b0d12" : "#ffffff";
        ctx.fillRect(0, 0, W, H);
        drawMicroGrid(ctx, W, H, state.isDark);

        const isEmpty = !state.paintHasPixels && state.strokes.length === 0;
        if (isEmpty) {
            ctx.fillStyle = state.isDark ? "rgba(148,163,184,0.65)" : "rgba(100,116,139,0.75)";
            ctx.font = "500 15.5px Inter, 'PingFang SC', system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(
                isZh
                    ? "自由落笔绘画，或直接让 AI 用真实画笔与色彩陪你实时共创"
                    : "Paint freely — or let AI paint live with real brushes, color washes & layers",
                W / 2,
                H / 2 - 8,
            );
            ctx.font = "12px 'JetBrains Mono', 'PingFang SC', monospace";
            ctx.fillText(
                isZh
                    ? "支持全双工语音半路打断 · 钢笔 / 柔光 / 水彩 / 涂抹 / 油漆桶 / 分层擦除"
                    : "Full-duplex barge-in · Pen / Airbrush / Watercolor / Smudge / Bucket / Layers",
                W / 2,
                H / 2 + 20,
            );
            ctx.textAlign = "left";
        }

        if (state.paintCanvas && state.paintHasPixels) {
            ctx.drawImage(state.paintCanvas, 0, 0);
        }
        drawStrokes(ctx, state.strokes, state.isDark, now);
        drawActiveBrushTip(ctx, state.paintTip, now);
        drawEraseEffects(ctx, state.eraseEffects, now, isZh);
        drawAiAnnotations(ctx, state.highlights, state.notes, now, isZh);
        return;
    }

    // 3. Linear-Style Production Ops Dashboard + Privacy Mask Demo (WCAG AA high-contrast text)
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, W, H);
    drawMicroGrid(ctx, W, H, true);

    // Top Header Bar
    ctx.fillStyle = "#12151e";
    ctx.fillRect(0, 0, W, 76);
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.beginPath();
    ctx.moveTo(0, 76);
    ctx.lineTo(W, 76);
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 17px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(isZh ? "生产发布控制台 · us-east-1" : "Production Cluster · us-east-1", 24, 34);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "12px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(
        isZh
            ? "OpenDive 色度差分 · 物理隐私遮罩 · 实时工具控制"
            : "OpenDive RGB Chromatic Diff · Privacy Masking · Live Tools",
        24,
        56,
    );

    // Top-right Secret Credential Box (default target for privacy mask!)
    ctx.fillStyle = "#241714";
    ctx.beginPath();
    ctx.roundRect(536, 14, 240, 48, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.65)";
    ctx.stroke();
    ctx.fillStyle = "#fcd34d";
    ctx.font = "600 10.5px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(isZh ? "机密生产密钥（敏感区域）" : "SECRET PRODUCTION KEY", 550, 32);
    ctx.fillStyle = "#fef3c7";
    ctx.font = "600 13px 'JetBrains Mono', monospace";
    ctx.fillText("sk-live-9482-OPENDIVE", 550, 51);

    // Isoluminant Red / Green Status Card
    ctx.fillStyle = "#121722";
    ctx.beginPath();
    ctx.roundRect(24, 100, 360, 144, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.stroke();

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 12.5px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(
        isZh ? "等亮度红/绿状态灯（可命令 AI 直接切换）" : "Isoluminant Status Badge (AI Tool Controllable)",
        42,
        126,
    );

    ctx.fillStyle = state.statusHealthy ? "rgb(34, 139, 62)" : "rgb(214, 54, 54)";
    ctx.beginPath();
    ctx.roundRect(42, 144, 184, 56, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 16px 'JetBrains Mono', monospace";
    ctx.fillText(state.statusHealthy ? "● HEALTHY" : "● ALERT", 64, 178);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(
        state.statusHealthy
            ? isZh
                ? "延迟 p99: 42ms · 服务恢复正常"
                : "p99: 42ms · All checks green"
            : isZh
              ? "延迟 p99: 1,840ms · Redis 告警"
              : "p99: 1,840ms · Redis latency spike",
        42,
        225,
    );

    // Blinking Caret Search Box Card
    ctx.fillStyle = "#121722";
    ctx.beginPath();
    ctx.roundRect(408, 100, 368, 144, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.stroke();

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 12.5px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(
        isZh ? "闪烁光标过滤（静止时 0 帧发送）" : "Blinking Caret Filter (Zero False Wakes)",
        426,
        126,
    );

    ctx.fillStyle = "#090b10";
    ctx.beginPath();
    ctx.roundRect(426, 146, 332, 44, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.stroke();

    ctx.fillStyle = "#e2e8f0";
    ctx.font = "14px 'JetBrains Mono', monospace";
    ctx.fillText("filter: service=checkout", 440, 173);
    if (state.caretEnabled && Math.floor(now / 520) % 2 === 0) {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(646, 158, 2, 20);
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(
        isZh ? "2px 光标闪烁已被本地过滤（不耗 Token）" : "2px caret rejected locally (0 frames sent)",
        426,
        225,
    );

    // Bottom Live Latency Sparkline Card
    ctx.fillStyle = "#121722";
    ctx.beginPath();
    ctx.roundRect(24, 266, 752, 158, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.stroke();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 12.5px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(
        isZh
            ? "实时延迟趋势 · 试试命令 Gemini「把红灯切绿并贴便签」"
            : "Live Latency Trend · Tell Gemini to flip status or pin a note",
        42,
        292,
    );

    const bars = state.statusHealthy
        ? [28, 34, 30, 26, 32, 29, 36, 31, 27, 25, 29, 24, 28, 26, 22, 25]
        : [28, 32, 30, 35, 42, 48, 62, 74, 86, 94, 88, 92, 96, 84, 90, 95];
    bars.forEach((v, i) => {
        const bx = 46 + i * 44;
        const bh = Math.round(v * 0.85);
        ctx.fillStyle = state.statusHealthy
            ? "rgba(52, 211, 153, 0.78)"
            : v > 70
              ? "rgba(239, 68, 68, 0.85)"
              : "rgba(129, 140, 248, 0.75)";
        ctx.beginPath();
        ctx.roundRect(bx, 404 - bh, 26, bh, 4);
        ctx.fill();
    });

    if (now < state.toastUntil) {
        ctx.fillStyle = "#064e3b";
        ctx.beginPath();
        ctx.roundRect(492, 346, 264, 58, 10);
        ctx.fill();
        ctx.strokeStyle = "#34d399";
        ctx.stroke();
        ctx.fillStyle = "#ecfdf5";
        ctx.font = "600 13px Inter, 'PingFang SC', system-ui, sans-serif";
        ctx.fillText(isZh ? `✓ 发布事件 #${state.toastCount} 已完成` : `✓ Deploy Event #${state.toastCount} Live`, 510, 371);
        ctx.fillStyle = "#a7f3d0";
        ctx.font = "11px 'JetBrains Mono', 'PingFang SC', monospace";
        ctx.fillText(isZh ? "仅触发局部 ROI 变化帧" : "Localized ROI change detected", 510, 391);
    }

    drawStrokes(ctx, state.strokes, true);
    drawAiAnnotations(ctx, state.highlights, state.notes, now, isZh);
}

function drawMicroGrid(ctx: CanvasRenderingContext2D, W: number, H: number, isDark: boolean) {
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.05)";
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
    }
    for (let y = 40; y < H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
    }
}

function slicePointsByProgress(
    points: ReadonlyArray<{ x: number; y: number }>,
    progress: number,
): Array<{ x: number; y: number }> {
    if (progress >= 0.999 || points.length < 2) return [...points];
    let total = 0;
    const segLens: number[] = [];
    for (let i = 1; i < points.length; i++) {
        const dx = points[i]!.x - points[i - 1]!.x;
        const dy = points[i]!.y - points[i - 1]!.y;
        const d = Math.hypot(dx, dy);
        segLens.push(d);
        total += d;
    }
    if (total <= 0.001) return [points[0]!];
    const target = total * Math.max(0.01, progress);
    const out: Array<{ x: number; y: number }> = [points[0]!];
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
        const len = segLens[i - 1]!;
        if (acc + len >= target) {
            const frac = len > 0 ? (target - acc) / len : 0;
            const prev = points[i - 1]!;
            const cur = points[i]!;
            out.push({ x: prev.x + (cur.x - prev.x) * frac, y: prev.y + (cur.y - prev.y) * frac });
            break;
        }
        acc += len;
        out.push(points[i]!);
    }
    return out;
}

function traceSmoothPath(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<{ x: number; y: number }>, smooth?: boolean) {
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    if (!smooth || pts.length < 3) {
        for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i]!.x, pts[i]!.y);
        }
        return;
    }
    for (let i = 1; i < pts.length - 1; i++) {
        const xc = (pts[i]!.x + pts[i + 1]!.x) / 2;
        const yc = (pts[i]!.y + pts[i + 1]!.y) / 2;
        ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.y, xc, yc);
    }
    const last = pts[pts.length - 1]!;
    ctx.lineTo(last.x, last.y);
}

function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], isDark: boolean, now = 0) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    let activePenTip: { x: number; y: number; color: string } | null = null;

    for (const s of strokes) {
        const progress = s.progress === undefined ? 1 : Math.max(0, Math.min(1, s.progress));
        const baseAlpha = s.opacity ?? 1;
        const shouldStroke = s.hasStroke !== false;
        if (s.points.length >= 2) {
            if (progress >= 0.999 && s.svgPath2D) {
                // Pixel-perfect native SVG Path2D fill + stroke (handles crescent moons, cubic Béziers, holes!)
                if (s.fill) {
                    ctx.globalAlpha = baseAlpha * (s.fillOpacity ?? 1);
                    ctx.fillStyle = s.fill;
                    ctx.fill(s.svgPath2D, s.fillRule ?? "nonzero");
                }
                if (shouldStroke && s.size > 0) {
                    ctx.globalAlpha = baseAlpha * (s.strokeOpacity ?? 1);
                    ctx.strokeStyle = s.color;
                    ctx.lineWidth = s.size;
                    ctx.stroke(s.svgPath2D);
                }
                ctx.globalAlpha = 1;
            } else {
                const visiblePts = slicePointsByProgress(s.points, progress);
                if (visiblePts.length >= 2) {
                    traceSmoothPath(ctx, visiblePts, s.smooth);
                    if (s.closed && progress >= 0.999) ctx.closePath();
                    if (s.fill && progress >= 0.6) {
                        const fade = Math.min(1, (progress - 0.6) / 0.4);
                        ctx.globalAlpha = baseAlpha * (s.fillOpacity ?? 1) * fade;
                        ctx.fillStyle = s.fill;
                        if (s.svgPath2D) ctx.fill(s.svgPath2D, s.fillRule ?? "nonzero");
                        else ctx.fill();
                    }
                    if (shouldStroke || progress < 0.999) {
                        ctx.globalAlpha = baseAlpha * (s.strokeOpacity ?? 1);
                        ctx.strokeStyle = s.color;
                        ctx.lineWidth = shouldStroke ? s.size : Math.max(1.8, Math.min(3, s.size));
                        ctx.stroke();
                    }
                    ctx.globalAlpha = 1;

                    if (progress < 0.999 && s.author === "ai") {
                        const tip = visiblePts[visiblePts.length - 1]!;
                        activePenTip = { x: tip.x, y: tip.y, color: s.color };
                    }
                }
            }
        }
        if (s.label && s.labelPos && progress >= 0.35) {
            ctx.globalAlpha = baseAlpha * Math.min(1, (progress - 0.35) / 0.65);
            ctx.fillStyle = s.author === "ai" ? s.color : isDark ? "#e2e8f0" : "#1e293b";
            ctx.font = `600 ${s.fontSize ?? 13}px 'JetBrains Mono', Inter, 'PingFang SC', sans-serif`;
            ctx.textAlign = "center";
            ctx.fillText(s.label, s.labelPos.x, s.labelPos.y);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    // Glowing AI stylus nib glides right along the active stroke tip
    if (activePenTip) {
        const pulse = 0.75 + 0.25 * Math.sin(now / 80);
        ctx.save();
        ctx.translate(activePenTip.x, activePenTip.y);
        // Outer halo
        ctx.fillStyle = `rgba(99, 102, 241, ${0.26 * pulse})`;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        // Ink dot
        ctx.fillStyle = activePenTip.color;
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.75;
        ctx.stroke();
        // Stylized angled pen body
        ctx.rotate(-0.68);
        ctx.fillStyle = "#4f46e5";
        ctx.beginPath();
        ctx.roundRect(4, -4, 22, 8, 3);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
    }

    ctx.restore();
}

function drawActiveBrushTip(ctx: CanvasRenderingContext2D, tip: ActiveBrushTip | null | undefined, now: number) {
    if (!tip) return;
    const pulse = 0.78 + 0.22 * Math.sin(now / 75);
    const radius = Math.max(5, Math.min(36, tip.size / 2));
    ctx.save();
    ctx.translate(tip.x, tip.y);

    // Outer brush footprint ring
    ctx.strokeStyle = tip.brush === "eraser" ? "rgba(244, 63, 94, 0.85)" : `rgba(79, 70, 229, ${0.72 * pulse})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash(tip.brush === "soft" || tip.brush === "smudge" ? [3, 3] : []);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active pigment dot
    ctx.fillStyle = tip.brush === "eraser" ? "#fda4af" : tip.color;
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Stylized angled brush handle
    ctx.rotate(-0.72);
    ctx.fillStyle = tip.brush === "eraser" ? "#e11d48" : "#4f46e5";
    ctx.beginPath();
    ctx.roundRect(radius + 3, -3.5, 22, 7, 3);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
}

function drawEraseEffects(
    ctx: CanvasRenderingContext2D,
    effects: CanvasEraseEffect[] | undefined,
    now: number,
    isZh: boolean,
) {
    if (!effects?.length) return;
    ctx.save();
    for (const fx of effects) {
        const t = (now - fx.startedAt) / fx.durationMs;
        if (t < 0 || t > 1) continue;
        const alpha = 1 - t * t;
        const sweepX = fx.x + fx.width * Math.min(1, t * 1.15);

        ctx.fillStyle = `rgba(244, 63, 94, ${0.14 * alpha})`;
        ctx.fillRect(fx.x, fx.y, fx.width, fx.height);

        ctx.strokeStyle = `rgba(244, 63, 94, ${0.85 * alpha})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(fx.x, fx.y, fx.width, fx.height);
        ctx.setLineDash([]);

        // Animated vertical eraser sweep bar
        ctx.fillStyle = `rgba(251, 113, 133, ${0.65 * alpha})`;
        ctx.fillRect(Math.max(fx.x, sweepX - 10), fx.y, 10, fx.height);

        // Label badge
        const badge = isZh ? `擦除 · ${fx.label}` : `Erased · ${fx.label}`;
        ctx.font = "600 11px 'JetBrains Mono', 'PingFang SC', monospace";
        const tw = Math.min(200, ctx.measureText(badge).width + 16);
        const by = Math.max(8, fx.y - 24);
        ctx.fillStyle = `rgba(225, 29, 72, ${0.92 * alpha})`;
        ctx.beginPath();
        ctx.roundRect(fx.x, by, tw, 20, 6);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.fillText(badge, fx.x + 8, by + 13.5);
    }
    ctx.restore();
}

function drawAiAnnotations(
    ctx: CanvasRenderingContext2D,
    highlights: AiHighlight[],
    notes: AiStickyNote[],
    now: number,
    isZh: boolean,
) {
    const pulse = 0.65 + 0.35 * Math.sin(now / 260);
    for (const h of highlights) {
        const rx = (h.x / 1000) * STAGE_W;
        const ry = (h.y / 1000) * STAGE_H;
        const rw = (h.width / 1000) * STAGE_W;
        const rh = (h.height / 1000) * STAGE_H;

        ctx.fillStyle = `rgba(99, 102, 241, ${0.1 * pulse})`;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = `rgba(129, 140, 248, ${0.75 + 0.25 * pulse})`;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(rx, ry, rw, rh);

        ctx.font = "600 11.5px 'JetBrains Mono', 'PingFang SC', monospace";
        const textW = Math.min(240, ctx.measureText(h.label).width + 18);
        const ly = Math.max(8, ry - 26);
        ctx.fillStyle = "#4f46e5";
        ctx.beginPath();
        ctx.roundRect(rx, ly, textW, 22, 6);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(h.label.slice(0, 30), rx + 9, ly + 15);
    }

    for (const n of notes) {
        const nx = Math.max(12, Math.min(STAGE_W - 210, (n.x / 1000) * STAGE_W));
        const ny = Math.max(12, Math.min(STAGE_H - 68, (n.y / 1000) * STAGE_H));
        const palette =
            n.color === "emerald"
                ? { bg: "#064e3b", border: "#34d399", fg: "#ecfdf5" }
                : n.color === "amber"
                  ? { bg: "#451a03", border: "#fbbf24", fg: "#fef3c7" }
                  : { bg: "#1e1b4b", border: "#818cf8", fg: "#eef2ff" };

        ctx.fillStyle = palette.bg;
        ctx.beginPath();
        ctx.roundRect(nx, ny, 196, 52, 9);
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = palette.border;
        ctx.font = "700 9.5px 'JetBrains Mono', 'PingFang SC', monospace";
        ctx.fillText(isZh ? "GEMINI 便签" : "GEMINI NOTE", nx + 10, ny + 16);
        ctx.fillStyle = palette.fg;
        ctx.font = "500 12px Inter, 'PingFang SC', system-ui, sans-serif";
        ctx.fillText(n.text.slice(0, 26), nx + 10, ny + 36);
    }
    ctx.lineWidth = 1;
}

/**
 * Theme-aware crisp 0..1000 coordinate ruler overlay rendered via Canvas 2D.
 * Skips any label pill that would intersect an active Privacy Mask so labels
 * are never half-sliced, and adapts palette cleanly for Light vs Dark stages.
 */
export function drawCoordinateRuler(
    ctx: CanvasRenderingContext2D,
    opts: {
        isDarkSurface: boolean;
        maskEnabled: boolean;
        maskRect: Rect;
        /** "0-1000" (default normalized) or "px" (1:1 800x450 SVG pixel ruler for Live AI Board). */
        coordSpace?: "0-1000" | "px";
    },
) {
    const W = STAGE_W;
    const H = STAGE_H;
    const isPx = opts.coordSpace === "px";
    const xTicks = isPx ? [100, 200, 300, 400, 500, 600, 700] : [100, 200, 300, 400, 500, 600, 700, 800, 900];
    const yTicks = isPx ? [100, 200, 300, 400] : [100, 200, 300, 400, 500, 600, 700, 800, 900];
    const mx = opts.maskRect.x * W;
    const my = opts.maskRect.y * H;
    const mw = opts.maskRect.width * W;
    const mh = opts.maskRect.height * H;

    const hitsMask = (x: number, y: number, w: number, h: number) =>
        opts.maskEnabled && x < mx + mw + 4 && x + w > mx - 4 && y < my + mh + 4 && y + h > my - 4;

    ctx.save();
    ctx.lineWidth = 1;

    // Grid lines
    for (let i = 0; i < xTicks.length; i++) {
        const val = xTicks[i]!;
        const x = Math.round(isPx ? val : (val / 1000) * W) + 0.5;
        const major = val % 200 === 0;
        ctx.strokeStyle = opts.isDarkSurface
            ? major
                ? "rgba(129, 140, 248, 0.34)"
                : "rgba(129, 140, 248, 0.16)"
            : major
              ? "rgba(79, 70, 229, 0.24)"
              : "rgba(99, 102, 241, 0.13)";
        ctx.setLineDash(major ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
    }
    for (let i = 0; i < yTicks.length; i++) {
        const val = yTicks[i]!;
        const y = Math.round(isPx ? val : (val / 1000) * H) + 0.5;
        const major = val % 200 === 0;
        ctx.strokeStyle = opts.isDarkSurface
            ? major
                ? "rgba(129, 140, 248, 0.34)"
                : "rgba(129, 140, 248, 0.16)"
            : major
              ? "rgba(79, 70, 229, 0.24)"
              : "rgba(99, 102, 241, 0.13)";
        ctx.setLineDash(major ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
    }
    ctx.setLineDash([]);

    // Crisp theme-aware numeric pills
    ctx.font = "600 9.5px 'JetBrains Mono', ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const pillBg = opts.isDarkSurface ? "rgba(15, 23, 42, 0.86)" : "rgba(255, 255, 255, 0.92)";
    const pillBorder = opts.isDarkSurface ? "rgba(129, 140, 248, 0.38)" : "rgba(99, 102, 241, 0.28)";
    const pillText = opts.isDarkSurface ? "#c7d2fe" : "#4338ca";

    const drawPill = (px: number, py: number, pw: number, ph: number, label: string) => {
        if (hitsMask(px, py, pw, ph)) return;
        ctx.fillStyle = pillBg;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 4);
        ctx.fill();
        ctx.strokeStyle = pillBorder;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = pillText;
        ctx.fillText(label, px + pw / 2, py + ph / 2 + 0.5);
    };

    for (const val of xTicks) {
        const x = Math.round(isPx ? val : (val / 1000) * W);
        drawPill(x - 13, 4, 26, 14, String(val));
    }
    for (const val of yTicks) {
        const y = Math.round(isPx ? val : (val / 1000) * H);
        drawPill(2, y - 7, 22, 14, String(val));
    }

    ctx.restore();
}

export function drawHudOverlays(
    ctx: CanvasRenderingContext2D,
    opts: {
        locale: Locale;
        maskEnabled: boolean;
        maskRect: Rect;
        showRoi: boolean;
        lastChanged: { x: number; y: number; width: number; height: number } | undefined;
    },
) {
    const isZh = opts.locale === "zh";
    if (opts.maskEnabled) {
        const mx = opts.maskRect.x * STAGE_W;
        const my = opts.maskRect.y * STAGE_H;
        const mw = opts.maskRect.width * STAGE_W;
        const mh = opts.maskRect.height * STAGE_H;
        ctx.save();
        // Repaint solid black over any grid lines that might overlap the masked area
        ctx.fillStyle = "#000000";
        ctx.fillRect(mx, my, mw, mh);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.92)";
        ctx.lineWidth = 1.75;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(mx, my, mw, mh);
        ctx.setLineDash([]);
        ctx.fillStyle = "#fcd34d";
        ctx.font = "700 10.5px 'JetBrains Mono', 'PingFang SC', monospace";
        ctx.fillText(isZh ? "⋮⋮ 隐私遮罩框（按住拖动）" : "⋮⋮ PRIVACY MASK (DRAG)", mx + 8, my + 18);
        ctx.restore();
    }

    if (opts.showRoi && opts.lastChanged) {
        const r = opts.lastChanged;
        ctx.save();
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x, r.y, r.width, r.height);
        ctx.fillStyle = "rgba(52, 211, 153, 0.08)";
        ctx.fillRect(r.x, r.y, r.width, r.height);
        ctx.restore();
    }
}
