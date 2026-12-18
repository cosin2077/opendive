/**
 * Lightweight Multi-Layer Raster Painting Engine for OpenDive Studio.
 *
 * Pure HTML5 Canvas2D pixel painting — ZERO SVG, ZERO pre-baked shapes.
 * Both human users and live multimodal AI models paint directly onto the exact same
 * 800×450 layered pixel canvas using fundamental painting primitives:
 *   - `paint`       : versatile brush strokes (pen, soft airbrush, painterly wash, smudge, eraser)
 *                     supporting single dabs, short segments, smooth curves, `;`-separated multi-strokes,
 *                     optional per-point pressure, layer blend modes, and Procreate-style alphaLock.
 *   - `fill`        : scanline flood-fill paint bucket (reference-all-layers aware) & soft/crisp lasso wash.
 *   - `erase`       : clear canvas, erase named layer, erase rectangular region, or undo.
 *   - `canvas_tool` : eyedropper (`pick_color`) and `list_layers` (with exact pixel bboxes).
 *
 * Every AI brushstroke animates tip-by-tip across the actual pixel layer at 60 FPS with a visible
 * brush cursor, and supports instant full-duplex barge-in (`interrupt()`) mid-stroke.
 */
import type { LiveInteractionTool } from "@opendive/stream/gemini";
import { STAGE_H, STAGE_W } from "./stage-renderer";

export type BrushKind = "pen" | "soft" | "paint" | "smudge" | "eraser";
export type LayerBlendMode = "normal" | "multiply" | "screen";

export interface PaintPoint {
    x: number;
    y: number;
    p?: number; // optional pressure 0.1..1.5
}

export interface PaintLayerSummary {
    layer: string;
    opacity: number;
    blendMode: LayerBlendMode;
    bbox: { x: number; y: number; width: number; height: number } | null;
}

export interface ActiveBrushTip {
    x: number;
    y: number;
    color: string;
    size: number;
    brush: BrushKind;
}

export interface PaintStrokeCommand {
    layer: string;
    brush: BrushKind;
    color: string;
    size: number;
    opacity: number;
    alphaLock: boolean;
    blendMode?: LayerBlendMode;
    zOrder?: "top" | "bottom";
    points: PaintPoint[];
}

interface PaintLayer {
    name: string;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    opacity: number;
    blendMode: LayerBlendMode;
    visible: boolean;
    hasPixels: boolean;
}

interface HistorySnapshot {
    order: string[];
    layers: Array<{
        name: string;
        opacity: number;
        blendMode: LayerBlendMode;
        visible: boolean;
        hasPixels: boolean;
        imageData: ImageData;
    }>;
}

interface QueuedDabStroke {
    layer: string;
    brush: BrushKind;
    color: string;
    size: number;
    opacity: number;
    alphaLock: boolean;
    blendMode?: LayerBlendMode;
    zOrder?: "top" | "bottom";
    dabs: Array<{ x: number; y: number; r: number }>;
    cursor: number;
    dabsPerFrame: number;
    prevX?: number;
    prevY?: number;
}

const MAX_HISTORY = 24;

function clamp(v: number, lo: number, hi: number): number {
    return Math.max(lo, Math.min(hi, v));
}

function sanitizeLayerName(raw: unknown, fallback = "main"): string {
    if (typeof raw !== "string") return fallback;
    const clean = raw.trim().toLowerCase().replace(/[^a-z0-9_\-\u4e00-\u9fa5]/g, "_").slice(0, 32);
    return clean || fallback;
}

function sanitizeColor(raw: unknown, fallback = "#1e293b"): string {
    if (typeof raw !== "string") return fallback;
    const t = raw.trim();
    if (/^#[0-9a-f]{3,8}$/i.test(t) || /^rgba?\([^)]{1,48}\)$/i.test(t) || /^[a-z]{3,20}$/i.test(t)) {
        return t;
    }
    return fallback;
}

function parseHexOrCssToRgba(color: string): [number, number, number, number] {
    if (typeof document === "undefined") return [30, 41, 59, 255];
    const c = document.createElement("canvas");
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext("2d");
    if (!ctx) return [30, 41, 59, 255];
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0] ?? 30, d[1] ?? 41, d[2] ?? 59, d[3] ?? 255];
}

function rgbToHex(r: number, g: number, b: number): string {
    const h = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
    return `#${h(r)}${h(g)}${h(b)}`;
}

function toCanvasBlend(mode: LayerBlendMode): GlobalCompositeOperation {
    if (mode === "multiply") return "multiply";
    if (mode === "screen") return "screen";
    return "source-over";
}

/**
 * Parse flat stroke path string in 800×450 pixel space.
 * Supports `;` to separate multiple strokes in a single tool call:
 *   "200,300 240,260 300,250; 320,250 360,290"
 * Optional third value per point is pressure (0.1..1.5):
 *   "200,300,0.4 250,260,1.0 310,250,0.5"
 */
export function parsePaintPaths(raw: unknown): PaintPoint[][] {
    if (typeof raw !== "string") return [];
    const chunks = raw.split(/[;\n|]+/).map((s) => s.trim()).filter(Boolean);
    const strokes: PaintPoint[][] = [];
    for (const chunk of chunks) {
        const pts: PaintPoint[] = [];
        // Split by whitespace (preserving x,y or x,y,p tokens)
        const tokens = chunk.split(/\s+/).filter(Boolean);
        let parsedAsTuples = true;
        for (const tok of tokens) {
            const parts = tok.split(",").map((v) => Number(v.trim())).filter((n) => Number.isFinite(n));
            if (parts.length >= 2) {
                pts.push({
                    x: clamp(parts[0]!, 0, STAGE_W),
                    y: clamp(parts[1]!, 0, STAGE_H),
                    p: parts.length >= 3 ? clamp(parts[2]!, 0.15, 1.5) : undefined,
                });
            } else {
                parsedAsTuples = false;
                break;
            }
        }
        if (!parsedAsTuples || pts.length === 0) {
            // Fallback: flat stream of numbers "x1 y1 x2 y2 ..."
            const nums = chunk.match(/-?\d+(?:\.\d+)?/g);
            if (nums && nums.length >= 2) {
                const flatPts: PaintPoint[] = [];
                for (let i = 0; i + 1 < nums.length; i += 2) {
                    const x = Number(nums[i]);
                    const y = Number(nums[i + 1]);
                    if (Number.isFinite(x) && Number.isFinite(y)) {
                        flatPts.push({ x: clamp(x, 0, STAGE_W), y: clamp(y, 0, STAGE_H) });
                    }
                }
                if (flatPts.length > 0) strokes.push(flatPts);
            }
        } else {
            strokes.push(pts);
        }
    }
    return strokes;
}

/** Smooth Catmull-Rom interpolation + uniform spacing resampling into physical brush dabs. */
function sampleStrokeToDabs(
    rawPoints: ReadonlyArray<PaintPoint>,
    brush: BrushKind,
    size: number,
): Array<{ x: number; y: number; r: number }> {
    if (rawPoints.length === 0) return [];
    const baseR = Math.max(0.8, size / 2);
    if (rawPoints.length === 1) {
        const pt = rawPoints[0]!;
        return [{ x: pt.x, y: pt.y, r: baseR * (pt.p ?? 1) }];
    }

    // 1. Expand smooth Catmull-Rom curve if 3+ points
    const dense: PaintPoint[] = [];
    if (rawPoints.length === 2) {
        dense.push(rawPoints[0]!, rawPoints[1]!);
    } else {
        for (let i = 0; i < rawPoints.length - 1; i++) {
            const p0 = rawPoints[Math.max(0, i - 1)]!;
            const p1 = rawPoints[i]!;
            const p2 = rawPoints[i + 1]!;
            const p3 = rawPoints[Math.min(rawPoints.length - 1, i + 2)]!;
            const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            const steps = Math.max(2, Math.min(28, Math.ceil(dist / 4)));
            for (let s = 0; s < steps; s++) {
                const t = s / steps;
                const t2 = t * t;
                const t3 = t2 * t;
                const x =
                    0.5 *
                    (2 * p1.x +
                        (-p0.x + p2.x) * t +
                        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
                        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
                const y =
                    0.5 *
                    (2 * p1.y +
                        (-p0.y + p2.y) * t +
                        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
                        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
                const pr = p1.p !== undefined || p2.p !== undefined ? (p1.p ?? 1) * (1 - t) + (p2.p ?? 1) * t : undefined;
                dense.push({ x: clamp(x, 0, STAGE_W), y: clamp(y, 0, STAGE_H), p: pr });
            }
        }
        dense.push(rawPoints[rawPoints.length - 1]!);
    }

    // 2. Compute total arc length for natural entry/exit pressure tapering on `pen`
    let totalLen = 0;
    const cumLen: number[] = [0];
    for (let i = 1; i < dense.length; i++) {
        totalLen += Math.hypot(dense[i]!.x - dense[i - 1]!.x, dense[i]!.y - dense[i - 1]!.y);
        cumLen.push(totalLen);
    }

    const spacing =
        brush === "soft"
            ? Math.max(1.5, baseR * 0.28)
            : brush === "paint"
              ? Math.max(1.5, baseR * 0.24)
              : brush === "smudge"
                ? Math.max(1.2, baseR * 0.22)
                : Math.max(0.9, baseR * 0.22);

    const hasExplicitPressure = rawPoints.some((pt) => pt.p !== undefined);
    const shouldTaper = brush === "pen" && !hasExplicitPressure && totalLen > 22;

    const pressureAt = (distAlong: number, explicit?: number): number => {
        if (explicit !== undefined) return explicit;
        if (!shouldTaper || totalLen <= 1) return 1;
        const u = distAlong / totalLen;
        const head = u < 0.12 ? 0.62 + 0.38 * (u / 0.12) : 1;
        const tail = u > 0.84 ? 0.48 + 0.52 * ((1 - u) / 0.16) : 1;
        return Math.min(head, tail);
    };

    const dabs: Array<{ x: number; y: number; r: number }> = [
        { x: dense[0]!.x, y: dense[0]!.y, r: Math.max(0.7, baseR * pressureAt(0, dense[0]!.p)) },
    ];
    let nextDist = spacing;
    for (let i = 1; i < dense.length; i++) {
        const a = dense[i - 1]!;
        const b = dense[i]!;
        const segStart = cumLen[i - 1]!;
        const segEnd = cumLen[i]!;
        const segLen = segEnd - segStart;
        if (segLen <= 0.001) continue;
        while (nextDist <= segEnd) {
            const frac = (nextDist - segStart) / segLen;
            const x = a.x + (b.x - a.x) * frac;
            const y = a.y + (b.y - a.y) * frac;
            const pr = a.p !== undefined || b.p !== undefined ? (a.p ?? 1) * (1 - frac) + (b.p ?? 1) * frac : undefined;
            dabs.push({ x, y, r: Math.max(0.7, baseR * pressureAt(nextDist, pr)) });
            nextDist += spacing;
        }
    }
    const last = dense[dense.length - 1]!;
    dabs.push({ x: last.x, y: last.y, r: Math.max(0.7, baseR * pressureAt(totalLen, last.p)) });
    return dabs;
}

/**
 * Multi-layer pixel painting engine with live animated stroke playback.
 */
export class RasterPaintEngine {
    readonly width = STAGE_W;
    readonly height = STAGE_H;

    private layers = new Map<string, PaintLayer>();
    private layerOrder: string[] = [];
    private compositeCanvas: HTMLCanvasElement | null = null;
    private compositeCtx: CanvasRenderingContext2D | null = null;
    private smudgeScratch: HTMLCanvasElement | null = null;
    private smudgeScratchCtx: CanvasRenderingContext2D | null = null;
    private history: HistorySnapshot[] = [];

    // Live human stroke tracking
    private liveUserStroke: {
        layer: string;
        brush: BrushKind;
        color: string;
        size: number;
        opacity: number;
        lastX: number;
        lastY: number;
    } | null = null;

    // Animated AI stroke queue (60 FPS tip-by-tip painting)
    private queue: QueuedDabStroke[] = [];
    private activeStroke: QueuedDabStroke | null = null;
    private activeTip: ActiveBrushTip | null = null;
    private onChange?: () => void;

    constructor(onChange?: () => void) {
        this.onChange = onChange;
        if (typeof document !== "undefined") {
            this.compositeCanvas = document.createElement("canvas");
            this.compositeCanvas.width = this.width;
            this.compositeCanvas.height = this.height;
            this.compositeCtx = this.compositeCanvas.getContext("2d", { willReadFrequently: true });

            this.smudgeScratch = document.createElement("canvas");
            this.smudgeScratch.width = 160;
            this.smudgeScratch.height = 160;
            this.smudgeScratchCtx = this.smudgeScratch.getContext("2d", { willReadFrequently: true });
        }
    }

    private ensureLayer(rawName: string, blendMode?: LayerBlendMode, zOrder?: "top" | "bottom"): PaintLayer | null {
        if (typeof document === "undefined") return null;
        const name = sanitizeLayerName(rawName);
        let layer = this.layers.get(name);
        if (!layer) {
            const canvas = document.createElement("canvas");
            canvas.width = this.width;
            canvas.height = this.height;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) return null;
            layer = {
                name,
                canvas,
                ctx,
                opacity: 1,
                blendMode: blendMode ?? "normal",
                visible: true,
                hasPixels: false,
            };
            this.layers.set(name, layer);
            const looksLikeBg = /^(bg|background|backdrop|sky|paper|canvas_bg)$/.test(name);
            const looksLikeBackSubLayer = /(_back|_bg|_behind)$/.test(name);
            if (zOrder === "bottom" || (!zOrder && looksLikeBg && this.layerOrder.length > 0)) {
                this.layerOrder.unshift(name);
            } else if (!zOrder && looksLikeBackSubLayer && this.layerOrder.length > 0) {
                // Place `*_back` sub-layers (e.g. hair_back, hat_back) right above sky/background, behind foreground subjects
                let insertIdx = 0;
                while (
                    insertIdx < this.layerOrder.length &&
                    /^(bg|background|backdrop|sky|paper|canvas_bg|clouds|ground|.*_back|.*_bg)$/.test(this.layerOrder[insertIdx]!)
                ) {
                    insertIdx++;
                }
                this.layerOrder.splice(insertIdx, 0, name);
            } else {
                this.layerOrder.push(name);
            }
        } else if (blendMode) {
            layer.blendMode = blendMode;
        }
        return layer;
    }

    private pushHistory() {
        const snap: HistorySnapshot = {
            order: [...this.layerOrder],
            layers: this.layerOrder.map((name) => {
                const l = this.layers.get(name)!;
                return {
                    name: l.name,
                    opacity: l.opacity,
                    blendMode: l.blendMode,
                    visible: l.visible,
                    hasPixels: l.hasPixels,
                    imageData: l.ctx.getImageData(0, 0, this.width, this.height),
                };
            }),
        };
        this.history.push(snap);
        if (this.history.length > MAX_HISTORY) this.history.shift();
    }

    /** Stamp a single physical brush dab onto `layer` (mutates pixel buffer directly). */
    private stampDab(
        layer: PaintLayer,
        brush: BrushKind,
        color: string,
        x: number,
        y: number,
        r: number,
        opacity: number,
        alphaLock: boolean,
        prevX?: number,
        prevY?: number,
    ) {
        const ctx = layer.ctx;
        ctx.save();

        if (brush === "eraser") {
            ctx.globalCompositeOperation = "destination-out";
            const grad = ctx.createRadialGradient(x, y, r * 0.45, x, y, r);
            grad.addColorStop(0, `rgba(0,0,0,${clamp(opacity, 0.05, 1)})`);
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            return;
        }

        if (brush === "smudge") {
            if (prevX !== undefined && prevY !== undefined && this.smudgeScratch && this.smudgeScratchCtx) {
                const d = Math.max(4, Math.min(140, Math.ceil(r * 2)));
                const half = d / 2;
                const sctx = this.smudgeScratchCtx;
                sctx.clearRect(0, 0, d, d);
                sctx.save();
                sctx.beginPath();
                sctx.arc(half, half, half, 0, Math.PI * 2);
                sctx.clip();
                // Sample from current layer (or composited canvas if layer is sparse)
                const srcCanvas = layer.hasPixels ? layer.canvas : this.getCompositeCanvas();
                if (srcCanvas) {
                    sctx.drawImage(srcCanvas, prevX - half, prevY - half, d, d, 0, 0, d, d);
                }
                sctx.restore();
                ctx.globalCompositeOperation = alphaLock ? "source-atop" : "source-over";
                ctx.globalAlpha = clamp(opacity * 0.58, 0.08, 0.72);
                ctx.drawImage(this.smudgeScratch, 0, 0, d, d, x - half, y - half, d, d);
                layer.hasPixels = true;
            }
            ctx.restore();
            return;
        }

        ctx.globalCompositeOperation = alphaLock ? "source-atop" : "source-over";

        if (brush === "soft") {
            // Smooth broad radial airbrush feather — buttery gradients, glow & soft shading without banding
            const [cr, cg, cb] = parseHexOrCssToRgba(color);
            const dabAlpha = clamp(opacity * 0.28, 0.02, 0.52);
            const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
            grad.addColorStop(0, `rgba(${cr},${cg},${cb},${dabAlpha})`);
            grad.addColorStop(0.4, `rgba(${cr},${cg},${cb},${dabAlpha * 0.72})`);
            grad.addColorStop(0.75, `rgba(${cr},${cg},${cb},${dabAlpha * 0.26})`);
            grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            layer.hasPixels = true;
            ctx.restore();
            return;
        }

        if (brush === "paint") {
            // Rich painterly gouache/acrylic brush: solid pigment core with slightly soft organic edge
            const [cr, cg, cb] = parseHexOrCssToRgba(color);
            const dabAlpha = clamp(opacity * 0.68, 0.06, 0.92);
            const grad = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
            grad.addColorStop(0, `rgba(${cr},${cg},${cb},${dabAlpha})`);
            grad.addColorStop(0.76, `rgba(${cr},${cg},${cb},${dabAlpha * 0.92})`);
            grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.ellipse(x, y, r, r * 0.9, ((x + y) % 10) * 0.08, 0, Math.PI * 2);
            ctx.fill();
            layer.hasPixels = true;
            ctx.restore();
            return;
        }

        // Default `pen`: crisp anti-aliased silky ink/pencil dab
        ctx.fillStyle = color;
        ctx.globalAlpha = clamp(opacity, 0.05, 1);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        layer.hasPixels = true;
        ctx.restore();
    }

    /** Draw a complete stroke synchronously (used for presets or instant commits). */
    paintStrokeImmediate(cmd: PaintStrokeCommand, recordHistory = true): boolean {
        const layer = this.ensureLayer(cmd.layer, cmd.blendMode, cmd.zOrder);
        if (!layer || cmd.points.length === 0) return false;
        if (recordHistory) this.pushHistory();
        const dabs = sampleStrokeToDabs(cmd.points, cmd.brush, cmd.size);
        let prevX: number | undefined;
        let prevY: number | undefined;
        for (const dab of dabs) {
            this.stampDab(layer, cmd.brush, cmd.color, dab.x, dab.y, dab.r, cmd.opacity, cmd.alphaLock, prevX, prevY);
            prevX = dab.x;
            prevY = dab.y;
        }
        this.rebuildComposite();
        this.onChange?.();
        return true;
    }

    /** Enqueue one or more AI strokes for smooth 60 FPS live tip-by-tip painting. */
    enqueuePaintStrokes(commands: PaintStrokeCommand[], recordHistory = true): number {
        const valid = commands.filter((c) => c.points.length > 0);
        if (valid.length === 0) return 0;
        if (recordHistory) this.pushHistory();

        let totalDabs = 0;
        const prepared: QueuedDabStroke[] = [];
        for (const cmd of valid) {
            this.ensureLayer(cmd.layer, cmd.blendMode, cmd.zOrder);
            const dabs = sampleStrokeToDabs(cmd.points, cmd.brush, cmd.size);
            if (dabs.length === 0) continue;
            totalDabs += dabs.length;
            prepared.push({
                layer: sanitizeLayerName(cmd.layer),
                brush: cmd.brush,
                color: cmd.color,
                size: cmd.size,
                opacity: cmd.opacity,
                alphaLock: cmd.alphaLock,
                blendMode: cmd.blendMode,
                zOrder: cmd.zOrder,
                dabs,
                cursor: 0,
                dabsPerFrame: 4,
            });
        }
        // Keep a single tool call's animation brisk (~0.35s - 1.1s total) so viewers enjoy watching it paint without lag
        const targetFrames = clamp(Math.round(prepared.length * 14), 18, 65);
        const speed = Math.max(2, Math.ceil(totalDabs / targetFrames));
        for (const q of prepared) {
            q.dabsPerFrame = speed;
            this.queue.push(q);
        }
        return prepared.length;
    }

    /** Advance active AI brush animation by one animation frame (~16ms). Returns true if pixels changed. */
    tick(): boolean {
        if (!this.activeStroke && this.queue.length > 0) {
            this.activeStroke = this.queue.shift()!;
        }
        if (!this.activeStroke) {
            if (this.activeTip) {
                this.activeTip = null;
                return true;
            }
            return false;
        }

        const st = this.activeStroke;
        const layer = this.ensureLayer(st.layer, st.blendMode);
        if (!layer) {
            this.activeStroke = null;
            this.activeTip = null;
            return false;
        }

        const end = Math.min(st.dabs.length, st.cursor + st.dabsPerFrame);
        for (let i = st.cursor; i < end; i++) {
            const dab = st.dabs[i]!;
            this.stampDab(
                layer,
                st.brush,
                st.color,
                dab.x,
                dab.y,
                dab.r,
                st.opacity,
                st.alphaLock,
                st.prevX,
                st.prevY,
            );
            st.prevX = dab.x;
            st.prevY = dab.y;
            this.activeTip = { x: dab.x, y: dab.y, color: st.color, size: st.size, brush: st.brush };
        }
        st.cursor = end;
        if (st.cursor >= st.dabs.length) {
            this.activeStroke = null;
            if (this.queue.length === 0) this.activeTip = null;
        }
        this.rebuildComposite();
        return true;
    }

    /** Flush all queued strokes immediately (useful before clear/erase/fill so causal order is exact). */
    flushQueue() {
        while (this.activeStroke || this.queue.length > 0) {
            const st = this.activeStroke ?? this.queue.shift()!;
            this.activeStroke = null;
            const layer = this.ensureLayer(st.layer, st.blendMode);
            if (!layer) continue;
            for (let i = st.cursor; i < st.dabs.length; i++) {
                const dab = st.dabs[i]!;
                this.stampDab(
                    layer,
                    st.brush,
                    st.color,
                    dab.x,
                    dab.y,
                    dab.r,
                    st.opacity,
                    st.alphaLock,
                    st.prevX,
                    st.prevY,
                );
                st.prevX = dab.x;
                st.prevY = dab.y;
            }
        }
        this.activeTip = null;
        this.rebuildComposite();
    }

    /** Instant full-duplex barge-in: halt remaining queued strokes mid-brush, preserving already-painted pixels. */
    interrupt(): number {
        const dropped = this.queue.length + (this.activeStroke ? 1 : 0);
        this.queue = [];
        this.activeStroke = null;
        this.activeTip = null;
        if (dropped > 0) {
            this.rebuildComposite();
            this.onChange?.();
        }
        return dropped;
    }

    isAnimating(): boolean {
        return this.activeStroke !== null || this.queue.length > 0;
    }

    getActiveTip(): ActiveBrushTip | null {
        return this.activeTip;
    }

    // --- Interactive Human Pointer Painting ---
    beginUserStroke(pt: PaintPoint, opts: { brush: BrushKind; color: string; size: number; opacity?: number; layer?: string }) {
        this.flushQueue();
        this.pushHistory();
        const layerName = sanitizeLayerName(opts.layer ?? "user");
        const layer = this.ensureLayer(layerName);
        if (!layer) return;
        const opacity = opts.opacity ?? 1;
        this.liveUserStroke = {
            layer: layerName,
            brush: opts.brush,
            color: opts.color,
            size: opts.size,
            opacity,
            lastX: pt.x,
            lastY: pt.y,
        };
        this.stampDab(layer, opts.brush, opts.color, pt.x, pt.y, Math.max(1, opts.size / 2), opacity, false);
        this.rebuildComposite();
        this.onChange?.();
    }

    moveUserStroke(pt: PaintPoint) {
        const cur = this.liveUserStroke;
        if (!cur) return;
        const layer = this.ensureLayer(cur.layer);
        if (!layer) return;
        const dabs = sampleStrokeToDabs(
            [
                { x: cur.lastX, y: cur.lastY },
                { x: pt.x, y: pt.y },
            ],
            cur.brush,
            cur.size,
        );
        let px = cur.lastX;
        let py = cur.lastY;
        for (const dab of dabs) {
            this.stampDab(layer, cur.brush, cur.color, dab.x, dab.y, dab.r, cur.opacity, false, px, py);
            px = dab.x;
            py = dab.y;
        }
        cur.lastX = pt.x;
        cur.lastY = pt.y;
        this.rebuildComposite();
    }

    endUserStroke() {
        this.liveUserStroke = null;
        this.onChange?.();
    }

    /**
     * Real Scanline BFS Flood Fill (Paint Bucket).
     * Samples color/alpha boundaries from the composited canvas (Reference All Layers!)
     * and paints the filled region onto `layerName` with 1px edge gap-seal to eliminate anti-alias halos.
     */
    bucketFill(opts: {
        x: number;
        y: number;
        color: string;
        opacity?: number;
        layer?: string;
        tolerance?: number;
    }): { ok: boolean; filledPixels: number; layer: string } {
        this.flushQueue();
        const sx = Math.round(clamp(opts.x, 0, this.width - 1));
        const sy = Math.round(clamp(opts.y, 0, this.height - 1));
        const layerName = sanitizeLayerName(opts.layer ?? "color");
        const layer = this.ensureLayer(layerName);
        if (!layer || !this.compositeCtx) return { ok: false, filledPixels: 0, layer: layerName };

        this.pushHistory();
        this.rebuildComposite();

        const W = this.width;
        const H = this.height;
        const refData = this.compositeCtx.getImageData(0, 0, W, H).data;
        const startIdx = (sy * W + sx) * 4;
        const sr = refData[startIdx]!;
        const sg = refData[startIdx + 1]!;
        const sb = refData[startIdx + 2]!;
        const sa = refData[startIdx + 3]!;

        const tol = opts.tolerance ?? 42;
        const visited = new Uint8Array(W * H);
        const mask = new Uint8Array(W * H);

        const matches = (idx4: number): boolean => {
            const da = Math.abs(refData[idx4 + 3]! - sa);
            if (sa < 20) return refData[idx4 + 3]! < 35;
            if (da > tol + 30) return false;
            return (
                Math.abs(refData[idx4]! - sr) <= tol &&
                Math.abs(refData[idx4 + 1]! - sg) <= tol &&
                Math.abs(refData[idx4 + 2]! - sb) <= tol
            );
        };

        const stack: number[] = [sx, sy];
        let filledPixels = 0;

        while (stack.length > 0) {
            const cy = stack.pop()!;
            const cx = stack.pop()!;
            let xLeft = cx;
            while (xLeft >= 0 && !visited[cy * W + xLeft] && matches((cy * W + xLeft) * 4)) {
                xLeft--;
            }
            xLeft++;
            let spanAbove = false;
            let spanBelow = false;
            for (let x = xLeft; x < W && !visited[cy * W + x] && matches((cy * W + x) * 4); x++) {
                const pos = cy * W + x;
                visited[pos] = 1;
                mask[pos] = 1;
                filledPixels++;

                if (cy > 0) {
                    const upMatch = !visited[(cy - 1) * W + x] && matches(((cy - 1) * W + x) * 4);
                    if (!spanAbove && upMatch) {
                        stack.push(x, cy - 1);
                        spanAbove = true;
                    } else if (spanAbove && !upMatch) {
                        spanAbove = false;
                    }
                }
                if (cy < H - 1) {
                    const dnMatch = !visited[(cy + 1) * W + x] && matches(((cy + 1) * W + x) * 4);
                    if (!spanBelow && dnMatch) {
                        stack.push(x, cy + 1);
                        spanBelow = true;
                    } else if (spanBelow && !dnMatch) {
                        spanBelow = false;
                    }
                }
            }
        }

        if (filledPixels === 0) return { ok: false, filledPixels: 0, layer: layerName };

        // Paint mask into an offscreen buffer (with 1px dilation to seal anti-aliased outlines cleanly)
        const [fr, fg, fb] = parseHexOrCssToRgba(sanitizeColor(opts.color));
        const alphaByte = Math.round(clamp(opts.opacity ?? 1, 0.05, 1) * 255);
        const targetImg = layer.ctx.getImageData(0, 0, W, H);
        const out = targetImg.data;
        const srcA = alphaByte / 255;

        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const p = y * W + x;
                const hit =
                    mask[p] === 1 ||
                    (x > 0 && mask[p - 1] === 1) ||
                    (x < W - 1 && mask[p + 1] === 1) ||
                    (y > 0 && mask[p - W] === 1) ||
                    (y < H - 1 && mask[p + W] === 1);
                if (!hit) continue;
                const o = p * 4;
                const dstA = out[o + 3]! / 255;
                const outA = srcA + dstA * (1 - srcA);
                if (outA > 0) {
                    out[o] = Math.round((fr * srcA + out[o]! * dstA * (1 - srcA)) / outA);
                    out[o + 1] = Math.round((fg * srcA + out[o + 1]! * dstA * (1 - srcA)) / outA);
                    out[o + 2] = Math.round((fb * srcA + out[o + 2]! * dstA * (1 - srcA)) / outA);
                    out[o + 3] = Math.round(outA * 255);
                }
            }
        }
        layer.ctx.putImageData(targetImg, 0, 0);
        layer.hasPixels = true;
        this.rebuildComposite();
        this.onChange?.();
        return { ok: true, filledPixels, layer: layerName };
    }

    /** Freehand closed painterly region fill (Lasso Fill / Watercolor Wash). */
    lassoFill(opts: {
        points: PaintPoint[];
        color: string;
        opacity?: number;
        feather?: number;
        layer?: string;
        alphaLock?: boolean;
        blendMode?: LayerBlendMode;
        zOrder?: "top" | "bottom";
    }): { ok: boolean; layer: string } {
        this.flushQueue();
        if (opts.points.length < 3) return { ok: false, layer: sanitizeLayerName(opts.layer ?? "main") };
        const layerName = sanitizeLayerName(opts.layer ?? "main");
        const layer = this.ensureLayer(layerName, opts.blendMode, opts.zOrder);
        if (!layer) return { ok: false, layer: layerName };

        this.pushHistory();
        const ctx = layer.ctx;
        ctx.save();
        ctx.globalCompositeOperation = opts.alphaLock ? "source-atop" : "source-over";
        ctx.globalAlpha = clamp(opts.opacity ?? 1, 0.05, 1);
        const feather = clamp(opts.feather ?? 0, 0, 24);
        if (feather > 0) ctx.filter = `blur(${feather}px)`;

        ctx.fillStyle = sanitizeColor(opts.color);
        ctx.beginPath();
        const pts = opts.points;
        // Preserve sharp corners (canvas boundaries, mountain peaks, polygons) accurately!
        // Only apply gentle midpoint smoothing on densely sampled organic freehand curves (8+ points without canvas-edge corners).
        const hitsCanvasEdge = pts.some(
            (p) => p.x <= 2 || p.x >= this.width - 2 || p.y <= 2 || p.y >= this.height - 2,
        );
        ctx.moveTo(pts[0]!.x, pts[0]!.y);
        if (pts.length >= 8 && !hitsCanvasEdge) {
            for (let i = 1; i < pts.length - 1; i++) {
                const xc = (pts[i]!.x + pts[i + 1]!.x) / 2;
                const yc = (pts[i]!.y + pts[i + 1]!.y) / 2;
                ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.y, xc, yc);
            }
            const last = pts[pts.length - 1]!;
            ctx.quadraticCurveTo(last.x, last.y, pts[0]!.x, pts[0]!.y);
        } else {
            for (let i = 1; i < pts.length; i++) {
                ctx.lineTo(pts[i]!.x, pts[i]!.y);
            }
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        layer.hasPixels = true;
        this.rebuildComposite();
        this.onChange?.();
        return { ok: true, layer: layerName };
    }

    /** Clear every layer completely. */
    clearAll(recordHistory = true) {
        this.interrupt();
        if (recordHistory && this.hasAnyPixels()) this.pushHistory();
        this.layers.clear();
        this.layerOrder = [];
        this.rebuildComposite();
        this.onChange?.();
    }

    /** Resolve exact or fuzzy layer name (case-insensitive substring match). */
    resolveLayerName(requested: string): string | null {
        const q = sanitizeLayerName(requested, "");
        if (!q) return null;
        if (this.layers.has(q)) return q;
        for (const name of this.layerOrder) {
            if (name.includes(q) || q.includes(name)) return name;
        }
        return null;
    }

    /** Erase & delete one named layer, returning its pixel bounding box before deletion. */
    eraseLayer(rawName: string): {
        ok: boolean;
        layer?: string;
        erasedBbox?: { x: number; y: number; width: number; height: number } | null;
    } {
        this.flushQueue();
        const resolved = this.resolveLayerName(rawName);
        if (!resolved) return { ok: false };
        const layer = this.layers.get(resolved)!;
        const bbox = this.computeLayerBbox(layer);
        this.pushHistory();
        this.layers.delete(resolved);
        this.layerOrder = this.layerOrder.filter((n) => n !== resolved);
        this.rebuildComposite();
        this.onChange?.();
        return { ok: true, layer: resolved, erasedBbox: bbox };
    }

    /** Erase a rectangular pixel region (either on one named layer or across all layers). */
    eraseRegion(box: { x: number; y: number; width: number; height: number; layer?: string }): {
        ok: boolean;
        clearedPixels: number;
    } {
        this.flushQueue();
        const x = Math.round(clamp(box.x, 0, this.width));
        const y = Math.round(clamp(box.y, 0, this.height));
        const w = Math.round(clamp(box.width, 4, this.width - x));
        const h = Math.round(clamp(box.height, 4, this.height - y));
        const targets: PaintLayer[] = [];
        if (box.layer) {
            const resolved = this.resolveLayerName(box.layer);
            if (resolved) targets.push(this.layers.get(resolved)!);
        } else {
            for (const name of this.layerOrder) {
                const l = this.layers.get(name);
                if (l) targets.push(l);
            }
        }
        if (targets.length === 0) return { ok: false, clearedPixels: 0 };

        // Count non-transparent pixels in target box first
        let clearedPixels = 0;
        for (const l of targets) {
            const d = l.ctx.getImageData(x, y, w, h).data;
            for (let i = 3; i < d.length; i += 4) {
                if (d[i]! > 10) clearedPixels++;
            }
        }
        if (clearedPixels === 0) return { ok: false, clearedPixels: 0 };

        this.pushHistory();
        for (const l of targets) {
            l.ctx.clearRect(x, y, w, h);
            l.hasPixels = this.computeLayerBbox(l) !== null;
        }
        this.rebuildComposite();
        this.onChange?.();
        return { ok: true, clearedPixels };
    }

    /** Undo last `count` pixel operations. */
    undo(count = 1): number {
        this.interrupt();
        const steps = clamp(Math.round(count), 1, MAX_HISTORY);
        let undone = 0;
        for (let i = 0; i < steps; i++) {
            const snap = this.history.pop();
            if (!snap) break;
            this.layers.clear();
            this.layerOrder = [...snap.order];
            for (const item of snap.layers) {
                const l = this.ensureLayer(item.name, item.blendMode);
                if (!l) continue;
                l.opacity = item.opacity;
                l.visible = item.visible;
                l.hasPixels = item.hasPixels;
                l.ctx.putImageData(item.imageData, 0, 0);
            }
            undone++;
        }
        if (undone > 0) {
            this.rebuildComposite();
            this.onChange?.();
        }
        return undone;
    }

    /** Eyedropper: read composited RGB color at (x, y) over white/dark paper background. */
    pickColor(x: number, y: number, paperHex = "#ffffff"): string {
        this.flushQueue();
        this.rebuildComposite();
        const px = Math.round(clamp(x, 0, this.width - 1));
        const py = Math.round(clamp(y, 0, this.height - 1));
        if (!this.compositeCtx) return paperHex;
        const d = this.compositeCtx.getImageData(px, py, 1, 1).data;
        const a = (d[3] ?? 0) / 255;
        if (a < 0.02) return paperHex;
        const [pr, pg, pb] = parseHexOrCssToRgba(paperHex);
        const r = d[0]! * a + pr * (1 - a);
        const g = d[1]! * a + pg * (1 - a);
        const b = d[2]! * a + pb * (1 - a);
        return rgbToHex(r, g, b);
    }

    /** Compute exact non-transparent pixel bounding box for a layer (2px stride, <0.4ms). */
    private computeLayerBbox(layer: PaintLayer): { x: number; y: number; width: number; height: number } | null {
        const d = layer.ctx.getImageData(0, 0, this.width, this.height).data;
        let minX = this.width;
        let minY = this.height;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < this.height; y += 2) {
            const row = y * this.width * 4;
            for (let x = 0; x < this.width; x += 2) {
                if (d[row + x * 4 + 3]! > 12) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < minX || maxY < minY) return null;
        return { x: minX, y: minY, width: maxX - minX + 2, height: maxY - minY + 2 };
    }

    listLayerNames(): string[] {
        const names: string[] = [];
        for (const name of this.layerOrder) {
            const l = this.layers.get(name);
            if (l?.hasPixels) names.push(name);
        }
        for (const q of this.queue) {
            if (!names.includes(q.layer)) names.push(q.layer);
        }
        if (this.activeStroke && !names.includes(this.activeStroke.layer)) {
            names.push(this.activeStroke.layer);
        }
        return names;
    }

    summarizeLayers(): PaintLayerSummary[] {
        const out: PaintLayerSummary[] = [];
        for (const name of this.layerOrder) {
            const l = this.layers.get(name);
            if (!l) continue;
            const bbox = this.computeLayerBbox(l);
            if (!bbox && !this.queue.some((q) => q.layer === name) && this.activeStroke?.layer !== name) continue;
            out.push({
                layer: l.name,
                opacity: l.opacity,
                blendMode: l.blendMode,
                bbox,
            });
        }
        return out;
    }

    hasAnyPixels(): boolean {
        for (const name of this.layerOrder) {
            if (this.layers.get(name)?.hasPixels) return true;
        }
        return this.isAnimating();
    }

    rebuildComposite() {
        if (!this.compositeCtx) return;
        const ctx = this.compositeCtx;
        ctx.clearRect(0, 0, this.width, this.height);
        for (const name of this.layerOrder) {
            const l = this.layers.get(name);
            if (!l || !l.visible || !l.hasPixels) continue;
            ctx.save();
            ctx.globalAlpha = l.opacity;
            ctx.globalCompositeOperation = toCanvasBlend(l.blendMode);
            ctx.drawImage(l.canvas, 0, 0);
            ctx.restore();
        }
    }

    getCompositeCanvas(): HTMLCanvasElement | null {
        return this.compositeCanvas;
    }
}

/**
 * 4 ultra-clean, flat, fundamental raster painting tools (ZERO SVG, ZERO pre-baked shapes).
 * Works natively across Gemini Live 1 & Duplex 1!
 */
export const PAINT_TOOLS: LiveInteractionTool[] = [
    {
        type: "function",
        name: "paint",
        description:
            "PRIMARY BRUSH TOOL. Paint freehand brushstrokes directly onto the 800×450 pixel canvas (X: 0..800, Y: 0..450). Pass a single point ('400,225') to dab, two points ('200,300 260,260') for a segment, or multiple points for a smooth curved stroke. Separate multiple strokes in one call with ';' (e.g. '360,200 370,205; 430,200 440,205'). Optional third value per point is pressure 0.2..1.4 ('x,y,p'). Brush styles: 'pen' (crisp tapered ink/sketch), 'soft' (feathered airbrush for gradients/shading/glow/blush), 'paint' (painterly gouache/watercolor wash), 'smudge' (blend existing pixels), 'eraser' (erase pixels along path). Set alphaLock=true to paint shadows/highlights strictly inside existing pixels on that layer.",
        parameters: {
            type: "object",
            properties: {
                path: {
                    type: "string",
                    description:
                        "Space-separated x,y (or x,y,pressure) coordinates in 800×450 px; use ';' to paint multiple strokes with the same brush/color in one call.",
                },
                brush: {
                    type: "string",
                    enum: ["pen", "soft", "paint", "smudge", "eraser"],
                    description: "Brush tip style (default 'pen').",
                },
                color: {
                    type: "string",
                    description: "CSS hex color, e.g. '#1e293b', '#f59e0b', '#fca5a5'.",
                },
                size: {
                    type: "number",
                    description: "Brush diameter in pixels (2..220, default 8).",
                },
                opacity: {
                    type: "number",
                    description: "Brush opacity 0.05..1 (default 1; use 0.25..0.55 for soft shading/watercolor layering).",
                },
                layer: {
                    type: "string",
                    description:
                        "Semantic pixel layer name (auto-created if new, e.g. 'sky', 'sketch', 'character', 'bike'). Putting distinct subjects on separate layers makes selective erasing effortless.",
                },
                alphaLock: {
                    type: "boolean",
                    description: "If true, paint ONLY inside already-painted pixels on this layer (ideal for shading/highlights).",
                },
                blendMode: {
                    type: "string",
                    enum: ["normal", "multiply", "screen"],
                    description: "Layer blend mode ('multiply' for rich shadows, 'screen' for glow/light).",
                },
                zOrder: {
                    type: "string",
                    enum: ["top", "bottom"],
                    description: "Place a newly created layer on 'top' (default) or 'bottom' (behind existing sketches/layers; 'sky'/'background' auto-places at bottom).",
                },
                clearCanvas: {
                    type: "boolean",
                    description: "If true, atomically wipe all layers before painting this first stroke of a brand-new painting.",
                },
            },
            required: ["path"],
        },
    },
    {
        type: "function",
        name: "fill",
        description:
            "Fill an area with color on the 800×450 pixel canvas: mode='bucket' flood-fills an enclosed area starting at (x, y); mode='lasso' paints a freehand closed color wash along path ('x,y x,y ...') with optional soft feather edge (ideal for blocking in sky, silhouette base colors, skin, clothing).",
        parameters: {
            type: "object",
            properties: {
                mode: {
                    type: "string",
                    enum: ["bucket", "lasso"],
                    description: "'bucket' = flood fill at (x,y); 'lasso' = freehand closed region wash along path.",
                },
                x: { type: "number", description: "Seed X (0..800) when mode='bucket'." },
                y: { type: "number", description: "Seed Y (0..450) when mode='bucket'." },
                path: { type: "string", description: "Closed freehand boundary 'x1,y1 x2,y2 x3,y3 ...' when mode='lasso'." },
                color: { type: "string", description: "Fill hex color." },
                opacity: { type: "number", description: "Opacity 0.05..1 (default 1)." },
                feather: { type: "number", description: "Soft edge blur in px (0..24, default 0) for lasso washes." },
                layer: { type: "string", description: "Target layer name (auto-created if new)." },
                alphaLock: { type: "boolean", description: "Clip lasso fill inside existing pixels of this layer." },
                blendMode: { type: "string", enum: ["normal", "multiply", "screen"] },
                zOrder: { type: "string", enum: ["top", "bottom"], description: "Place new layer on 'top' or 'bottom' (behind existing sketch)." },
                clearCanvas: { type: "boolean", description: "Atomically wipe all layers before filling." },
            },
            required: ["mode", "color"],
        },
    },
    {
        type: "function",
        name: "erase",
        description:
            "Erase or undo on the 800×450 pixel canvas: mode='clear' wipes all layers; mode='layer' removes one named layer (check layers list in tool output); mode='region' clears a rectangular pixel box (x,y,width,height); mode='undo' reverts the last count operations.",
        parameters: {
            type: "object",
            properties: {
                mode: { type: "string", enum: ["clear", "layer", "region", "undo"] },
                layer: { type: "string", description: "Layer name for mode='layer' (or optional target layer for mode='region')." },
                count: { type: "number", description: "Steps to undo when mode='undo' (default 1)." },
                x: { type: "number", description: "Left X (0..800) for mode='region'." },
                y: { type: "number", description: "Top Y (0..450) for mode='region'." },
                width: { type: "number", description: "Width (4..800) for mode='region'." },
                height: { type: "number", description: "Height (4..450) for mode='region'." },
            },
            required: ["mode"],
        },
    },
    {
        type: "function",
        name: "canvas_tool",
        description:
            "Artist canvas utilities: action='pick_color' samples exact hex RGB at (x, y) like an eyedropper; action='list_layers' returns all non-empty layers and their exact 800×450 pixel bounding boxes.",
        parameters: {
            type: "object",
            properties: {
                action: { type: "string", enum: ["pick_color", "list_layers"] },
                x: { type: "number", description: "X coordinate (0..800) for pick_color." },
                y: { type: "number", description: "Y coordinate (0..450) for pick_color." },
            },
            required: ["action"],
        },
    },
];
