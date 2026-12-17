import type { Rect } from "@opendive/stream";
import type { Locale } from "../../lib/docs";
import type { StageMode } from "./presets";

export interface Stroke {
    color: string;
    size: number;
    points: Array<{ x: number; y: number }>;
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
    highlights: AiHighlight[];
    notes: AiStickyNote[];
    videoEl: HTMLVideoElement | null;
    mirrorCamera: boolean;
}

export const STAGE_W = 800;
export const STAGE_H = 450;

export function makePresetSketch(kind: "rocket" | "diagram" | "wireframe"): Stroke[] {
    if (kind === "rocket") {
        return [
            {
                color: "#818cf8",
                size: 5,
                points: [
                    { x: 400, y: 82 },
                    { x: 446, y: 158 },
                    { x: 446, y: 292 },
                    { x: 354, y: 292 },
                    { x: 354, y: 158 },
                    { x: 400, y: 82 },
                ],
            },
            {
                color: "#38bdf8",
                size: 5,
                points: [
                    { x: 354, y: 240 },
                    { x: 310, y: 312 },
                    { x: 354, y: 292 },
                ],
            },
            {
                color: "#38bdf8",
                size: 5,
                points: [
                    { x: 446, y: 240 },
                    { x: 490, y: 312 },
                    { x: 446, y: 292 },
                ],
            },
            {
                color: "#34d399",
                size: 5,
                points: [
                    { x: 400, y: 170 },
                    { x: 420, y: 185 },
                    { x: 416, y: 208 },
                    { x: 384, y: 208 },
                    { x: 380, y: 185 },
                    { x: 400, y: 170 },
                ],
            },
            {
                color: "#f59e0b",
                size: 6,
                points: [
                    { x: 374, y: 304 },
                    { x: 388, y: 365 },
                    { x: 400, y: 328 },
                    { x: 414, y: 372 },
                    { x: 426, y: 304 },
                ],
            },
        ];
    }

    if (kind === "diagram") {
        return [
            {
                color: "#38bdf8",
                size: 4,
                points: [
                    { x: 96, y: 170 },
                    { x: 240, y: 170 },
                    { x: 240, y: 270 },
                    { x: 96, y: 270 },
                    { x: 96, y: 170 },
                ],
            },
            {
                color: "#94a3b8",
                size: 4,
                points: [
                    { x: 248, y: 220 },
                    { x: 332, y: 220 },
                ],
            },
            {
                color: "#818cf8",
                size: 5,
                points: [
                    { x: 340, y: 150 },
                    { x: 500, y: 150 },
                    { x: 500, y: 290 },
                    { x: 340, y: 290 },
                    { x: 340, y: 150 },
                ],
            },
            {
                color: "#94a3b8",
                size: 4,
                points: [
                    { x: 508, y: 220 },
                    { x: 582, y: 220 },
                ],
            },
            {
                color: "#34d399",
                size: 4,
                points: [
                    { x: 590, y: 170 },
                    { x: 710, y: 170 },
                    { x: 710, y: 270 },
                    { x: 590, y: 270 },
                    { x: 590, y: 170 },
                ],
            },
        ];
    }

    return [
        {
            color: "#818cf8",
            size: 4,
            points: [
                { x: 110, y: 74 },
                { x: 690, y: 74 },
                { x: 690, y: 386 },
                { x: 110, y: 386 },
                { x: 110, y: 74 },
            ],
        },
        {
            color: "#38bdf8",
            size: 3.5,
            points: [
                { x: 110, y: 126 },
                { x: 690, y: 126 },
            ],
        },
        {
            color: "#34d399",
            size: 4,
            points: [
                { x: 144, y: 160 },
                { x: 390, y: 160 },
                { x: 390, y: 350 },
                { x: 144, y: 350 },
                { x: 144, y: 160 },
            ],
        },
        {
            color: "#f59e0b",
            size: 4,
            points: [
                { x: 422, y: 160 },
                { x: 654, y: 160 },
                { x: 654, y: 246 },
                { x: 422, y: 246 },
                { x: 422, y: 160 },
            ],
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
        drawStrokes(ctx, state.strokes);
        drawAiAnnotations(ctx, state.highlights, state.notes, now, isZh);
        return;
    }

    // Waiting placeholder for Screen / Camera (an interactive React CTA button sits on top!)
    if (state.mode === "screen" || state.mode === "camera") {
        ctx.fillStyle = state.isDark ? "#0b0d12" : "#f5f7fb";
        ctx.fillRect(0, 0, W, H);
        drawMicroGrid(ctx, W, H, state.isDark);
        return;
    }

    // 2. Live Co-Draw Whiteboard
    if (state.mode === "sketch") {
        ctx.fillStyle = state.isDark ? "#0b0d12" : "#ffffff";
        ctx.fillRect(0, 0, W, H);
        drawMicroGrid(ctx, W, H, state.isDark);

        if (state.strokes.length === 0) {
            ctx.fillStyle = state.isDark ? "rgba(148,163,184,0.55)" : "rgba(100,116,139,0.65)";
            ctx.font = "500 16px Inter, 'PingFang SC', system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(
                isZh
                    ? "按住鼠标在这里随手涂鸦 — Gemini 会实时看着画面回应你"
                    : "Draw freely here — Gemini watches at 1 FPS & reacts live",
                W / 2,
                H / 2 - 8,
            );
            ctx.font = "12.5px 'JetBrains Mono', 'PingFang SC', monospace";
            ctx.fillText(
                isZh
                    ? "也可以直接点击下方「火箭 / 架构图 / 界面草图」一键加载示例"
                    : "Or load a Rocket / Diagram / Wireframe preset below",
                W / 2,
                H / 2 + 20,
            );
            ctx.textAlign = "left";
        }

        drawStrokes(ctx, state.strokes);
        drawAiAnnotations(ctx, state.highlights, state.notes, now, isZh);
        return;
    }

    // 3. Linear-Style Production Ops Dashboard + Privacy Mask Demo
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, W, H);
    drawMicroGrid(ctx, W, H, true);

    // Top Header Bar
    ctx.fillStyle = "#12151e";
    ctx.fillRect(0, 0, W, 76);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.moveTo(0, 76);
    ctx.lineTo(W, 76);
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 17px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(isZh ? "生产发布控制台 · us-east-1" : "Production Cluster · us-east-1", 24, 35);
    ctx.fillStyle = "#8a8f98";
    ctx.font = "12px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(
        isZh
            ? "OpenDive 色度差分 · 物理隐私遮罩 · 语音/文本实时工具控制"
            : "OpenDive RGB Chromatic Diff · Privacy Masking · Live Tools",
        24,
        57,
    );

    // Top-right Secret Credential Box (default target for privacy mask!)
    ctx.fillStyle = "#221614";
    ctx.beginPath();
    ctx.roundRect(536, 14, 240, 48, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
    ctx.stroke();
    ctx.fillStyle = "#fbbf24";
    ctx.font = "600 10px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(isZh ? "机密生产密钥（敏感区域）" : "SECRET PRODUCTION KEY", 550, 32);
    ctx.fillStyle = "#fef3c7";
    ctx.font = "600 13px 'JetBrains Mono', monospace";
    ctx.fillText("sk-live-9482-OPENDIVE", 550, 51);

    // Isoluminant Red / Green Status Card
    ctx.fillStyle = "#121620";
    ctx.beginPath();
    ctx.roundRect(24, 102, 360, 144, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 12.5px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(
        isZh ? "等亮度红/绿状态灯（可命令 AI 直接切换）" : "Isoluminant Status Badge (AI Tool Controllable)",
        42,
        128,
    );

    ctx.fillStyle = state.statusHealthy ? "rgb(42, 134, 54)" : "rgb(214, 54, 54)";
    ctx.beginPath();
    ctx.roundRect(42, 146, 184, 56, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 16px 'JetBrains Mono', monospace";
    ctx.fillText(state.statusHealthy ? "● HEALTHY" : "● ALERT", 64, 180);

    ctx.fillStyle = "#64748b";
    ctx.font = "11.5px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(
        state.statusHealthy
            ? isZh
                ? "延迟 p99: 42ms · 服务恢复正常"
                : "p99: 42ms · All checks green"
            : isZh
              ? "延迟 p99: 1,840ms · Redis 告警"
              : "p99: 1,840ms · Redis latency spike",
        42,
        226,
    );

    // Blinking Caret Search Box Card
    ctx.fillStyle = "#121620";
    ctx.beginPath();
    ctx.roundRect(408, 102, 368, 144, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 12.5px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(
        isZh ? "闪烁光标过滤（静止时 0 帧发送）" : "Blinking Caret Filter (Zero False Wakes)",
        426,
        128,
    );

    ctx.fillStyle = "#090b10";
    ctx.beginPath();
    ctx.roundRect(426, 148, 332, 44, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.stroke();

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "14px 'JetBrains Mono', monospace";
    ctx.fillText("filter: service=checkout", 440, 175);
    if (state.caretEnabled && Math.floor(now / 520) % 2 === 0) {
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(646, 160, 2, 20);
    }

    ctx.fillStyle = "#64748b";
    ctx.font = "11.5px 'JetBrains Mono', 'PingFang SC', monospace";
    ctx.fillText(
        isZh ? "2px 光标闪烁已被本地过滤（不消耗 Token）" : "2px caret rejected locally (0 frames sent)",
        426,
        226,
    );

    // Bottom Live Latency Sparkline Card
    ctx.fillStyle = "#121620";
    ctx.beginPath();
    ctx.roundRect(24, 268, 752, 156, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 12.5px Inter, 'PingFang SC', system-ui, sans-serif";
    ctx.fillText(
        isZh
            ? "实时延迟趋势 · 试试告诉 Gemini「把红灯切绿并贴便签」"
            : "Live Latency Trend · Tell Gemini to flip status or drop a sticky note",
        42,
        294,
    );

    const bars = state.statusHealthy
        ? [28, 34, 30, 26, 32, 29, 36, 31, 27, 25, 29, 24, 28, 26, 22, 25]
        : [28, 32, 30, 35, 42, 48, 62, 74, 86, 94, 88, 92, 96, 84, 90, 95];
    bars.forEach((v, i) => {
        const bx = 46 + i * 44;
        const bh = Math.round(v * 0.85);
        ctx.fillStyle = state.statusHealthy
            ? "rgba(52, 211, 153, 0.72)"
            : v > 70
              ? "rgba(239, 68, 68, 0.82)"
              : "rgba(129, 140, 248, 0.7)";
        ctx.beginPath();
        ctx.roundRect(bx, 402 - bh, 26, bh, 4);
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

    drawStrokes(ctx, state.strokes);
    drawAiAnnotations(ctx, state.highlights, state.notes, now, isZh);
}

function drawMicroGrid(ctx: CanvasRenderingContext2D, W: number, H: number, isDark: boolean) {
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.035)" : "rgba(15,23,42,0.05)";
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

function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokes) {
        if (s.points.length < 2) continue;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size;
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
            ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        ctx.stroke();
    }
    ctx.lineWidth = 1;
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

        ctx.fillStyle = `rgba(99, 102, 241, ${0.13 * pulse})`;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = `rgba(129, 140, 248, ${0.72 + 0.28 * pulse})`;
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
        ctx.fillText(h.label.slice(0, 32), rx + 9, ly + 15);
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
        ctx.roundRect(nx, ny, 198, 52, 9);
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
        ctx.strokeStyle = "rgba(245, 158, 11, 0.92)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(mx, my, mw, mh);
        ctx.setLineDash([]);
        ctx.fillStyle = "#fbbf24";
        ctx.font = "700 10.5px 'JetBrains Mono', 'PingFang SC', monospace";
        ctx.fillText(isZh ? "物理隐私遮罩（可拖动）" : "PRIVACY MASK (DRAG)", mx + 8, my + 17);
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
