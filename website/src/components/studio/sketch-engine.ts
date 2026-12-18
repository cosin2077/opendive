/**
 * AI Live Drawing Engine for OpenDive Studio (`Co-Draw` / 实时画板).
 *
 * Provides:
 * - Semantic grouped vector primitives (`draw_batch`, `draw_shape`, `draw_text`) in 0..1000 coords
 * - Selective part erasure (`erase_group`, `erase_region`), `undo_strokes`, and `clear_canvas`
 * - Progressive stroke-by-stroke reveal animation with an active AI stylus tip
 * - Instant `interrupt()` hook for Full-Duplex barge-in (halts mid-draw cleanly!)
 */
import type { LiveInteractionTool } from "@opendive/stream/gemini";
import { STAGE_H, STAGE_W, type Stroke } from "./stage-renderer";

export interface CanvasEraseEffect {
    id: string;
    x: number; // stage px
    y: number;
    width: number;
    height: number;
    label: string;
    startedAt: number;
    durationMs: number;
}

export interface SketchShapeSpec {
    kind: "circle" | "ellipse" | "rect" | "line" | "polygon" | "curve" | "arc" | "text";
    color?: string;
    fill?: string;
    lineWidth?: number;
    cx?: number;
    cy?: number;
    r?: number;
    rx?: number;
    ry?: number;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    x2?: number;
    y2?: number;
    startAngle?: number; // degrees
    endAngle?: number; // degrees
    points?: Array<[number, number] | { x: number; y: number }>;
    closed?: boolean;
    text?: string;
    fontSize?: number;
}

const DEFAULT_COLOR = "#6366f1";

function clamp01k(v: unknown, fallback = 500): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1000, n));
}

function toStageX(v: unknown, fallback = 500): number {
    return (clamp01k(v, fallback) / 1000) * STAGE_W;
}

function toStageY(v: unknown, fallback = 500): number {
    return (clamp01k(v, fallback) / 1000) * STAGE_H;
}

function toStageW(v: unknown, fallback = 100): number {
    return (clamp01k(v, fallback) / 1000) * STAGE_W;
}

function toStageH(v: unknown, fallback = 100): number {
    return (clamp01k(v, fallback) / 1000) * STAGE_H;
}

function sanitizeColor(v: unknown, fallback = DEFAULT_COLOR): string {
    if (typeof v !== "string") return fallback;
    const trimmed = v.trim();
    if (!trimmed) return fallback;
    if (/^(#[0-9a-f]{3,8}|rgba?\([^)]{1,40}\)|[a-z]{3,20})$/i.test(trimmed)) return trimmed;
    return fallback;
}

function parsePoints(raw: unknown): Array<{ x: number; y: number }> {
    if (!Array.isArray(raw)) return [];
    const pts: Array<{ x: number; y: number }> = [];
    for (const item of raw) {
        if (Array.isArray(item) && item.length >= 2) {
            pts.push({ x: toStageX(item[0]), y: toStageY(item[1]) });
        } else if (item && typeof item === "object" && "x" in item && "y" in item) {
            const obj = item as { x: unknown; y: unknown };
            pts.push({ x: toStageX(obj.x), y: toStageY(obj.y) });
        }
    }
    return pts;
}

function sampleEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    startDeg = 0,
    endDeg = 360,
    steps = 36,
): Array<{ x: number; y: number }> {
    const a0 = (startDeg * Math.PI) / 180;
    const a1 = (endDeg * Math.PI) / 180;
    const count = Math.max(8, Math.round((Math.abs(endDeg - startDeg) / 360) * steps));
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= count; i++) {
        const t = a0 + ((a1 - a0) * i) / count;
        pts.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
    }
    return pts;
}

/**
 * Convert a normalized 0..1000 shape spec from an LLM tool call into one rendered `Stroke`.
 */
export function shapeSpecToStroke(spec: SketchShapeSpec, group?: string): Stroke | null {
    const kind = String(spec.kind || "").toLowerCase() as SketchShapeSpec["kind"];
    const color = sanitizeColor(spec.color, DEFAULT_COLOR);
    const fill = spec.fill ? sanitizeColor(spec.fill, "") : undefined;
    const size = Math.max(1.5, Math.min(18, Number(spec.lineWidth ?? 4)));
    const cleanGroup = typeof group === "string" && group.trim() ? group.trim().toLowerCase() : undefined;
    const base: Partial<Stroke> = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        author: "ai",
        group: cleanGroup,
        color,
        size,
        ...(fill ? { fill } : {}),
    };

    if (kind === "text") {
        const content = String(spec.text ?? "").trim();
        if (!content) return null;
        const x = toStageX(spec.x ?? spec.cx ?? 500);
        const y = toStageY(spec.y ?? spec.cy ?? 120);
        const fontSize = Math.max(11, Math.min(34, Number(spec.fontSize ?? 16)));
        return {
            ...(base as Stroke),
            points: [{ x, y }],
            label: content.slice(0, 48),
            labelPos: { x, y },
            fontSize,
        };
    }

    if (kind === "circle") {
        const cx = toStageX(spec.cx ?? spec.x ?? 500);
        const cy = toStageY(spec.cy ?? spec.y ?? 500);
        // Use STAGE_H so a circle with radius r looks circular, not stretched on 16:9!
        const r = Math.max(4, (clamp01k(spec.r ?? 60, 60) / 1000) * STAGE_H);
        return {
            ...(base as Stroke),
            points: sampleEllipse(cx, cy, r, r, 0, 360, 36),
            closed: true,
        };
    }

    if (kind === "ellipse") {
        const cx = toStageX(spec.cx ?? spec.x ?? 500);
        const cy = toStageY(spec.cy ?? spec.y ?? 500);
        const rx = Math.max(4, toStageW(spec.rx ?? spec.r ?? 70));
        const ry = Math.max(4, toStageH(spec.ry ?? spec.r ?? 50));
        return {
            ...(base as Stroke),
            points: sampleEllipse(cx, cy, rx, ry, 0, 360, 36),
            closed: true,
        };
    }

    if (kind === "arc") {
        const cx = toStageX(spec.cx ?? spec.x ?? 500);
        const cy = toStageY(spec.cy ?? spec.y ?? 500);
        const rx = Math.max(4, spec.rx !== undefined ? toStageW(spec.rx) : (clamp01k(spec.r ?? 60, 60) / 1000) * STAGE_H);
        const ry = Math.max(4, spec.ry !== undefined ? toStageH(spec.ry) : (clamp01k(spec.r ?? 60, 60) / 1000) * STAGE_H);
        const sDeg = Number.isFinite(Number(spec.startAngle)) ? Number(spec.startAngle) : 0;
        const eDeg = Number.isFinite(Number(spec.endAngle)) ? Number(spec.endAngle) : 180;
        return {
            ...(base as Stroke),
            points: sampleEllipse(cx, cy, rx, ry, sDeg, eDeg, 28),
            closed: Boolean(spec.closed),
        };
    }

    if (kind === "rect") {
        const x = toStageX(spec.x ?? 350);
        const y = toStageY(spec.y ?? 350);
        const w = Math.max(6, toStageW(spec.width ?? 180));
        const h = Math.max(6, toStageH(spec.height ?? 120));
        return {
            ...(base as Stroke),
            points: [
                { x, y },
                { x: x + w, y },
                { x: x + w, y: y + h },
                { x, y: y + h },
                { x, y },
            ],
            closed: true,
        };
    }

    if (kind === "line") {
        const pts = parsePoints(spec.points);
        if (pts.length >= 2) {
            return { ...(base as Stroke), points: pts, closed: false };
        }
        if (spec.x !== undefined && spec.y !== undefined && spec.x2 !== undefined && spec.y2 !== undefined) {
            return {
                ...(base as Stroke),
                points: [
                    { x: toStageX(spec.x), y: toStageY(spec.y) },
                    { x: toStageX(spec.x2), y: toStageY(spec.y2) },
                ],
                closed: false,
            };
        }
        return null;
    }

    if (kind === "polygon" || kind === "curve") {
        const pts = parsePoints(spec.points);
        if (pts.length < 2) return null;
        const shouldClose = kind === "polygon" ? spec.closed !== false : Boolean(spec.closed);
        const finalPts = shouldClose ? [...pts, pts[0]!] : pts;
        return {
            ...(base as Stroke),
            points: finalPts,
            closed: shouldClose,
            smooth: kind === "curve",
        };
    }

    return null;
}

/**
 * Compute bounding box (in stage px) of a list of strokes.
 */
export function computeStrokesBounds(strokes: readonly Stroke[]): { x: number; y: number; width: number; height: number } | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of strokes) {
        const pad = (s.size || 4) + 6;
        for (const p of s.points) {
            if (p.x - pad < minX) minX = p.x - pad;
            if (p.y - pad < minY) minY = p.y - pad;
            if (p.x + pad > maxX) maxX = p.x + pad;
            if (p.y + pad > maxY) maxY = p.y + pad;
        }
        if (s.labelPos) {
            if (s.labelPos.x - 40 < minX) minX = s.labelPos.x - 40;
            if (s.labelPos.y - 16 < minY) minY = s.labelPos.y - 16;
            if (s.labelPos.x + 40 > maxX) maxX = s.labelPos.x + 40;
            if (s.labelPos.y + 16 > maxY) maxY = s.labelPos.y + 16;
        }
    }
    if (!Number.isFinite(minX)) return null;
    const x = Math.max(4, minX);
    const y = Math.max(4, minY);
    const width = Math.max(36, Math.min(STAGE_W - x - 4, maxX - x));
    const height = Math.max(36, Math.min(STAGE_H - y - 4, maxY - y));
    return { x, y, width, height };
}

export function listStrokeGroups(strokes: readonly Stroke[]): string[] {
    const set = new Set<string>();
    for (const s of strokes) {
        if (s.group) set.add(s.group);
    }
    return [...set];
}

export function strokeIntersectsBox(
    stroke: Stroke,
    box: { x: number; y: number; width: number; height: number },
): boolean {
    const x2 = box.x + box.width;
    const y2 = box.y + box.height;
    for (const p of stroke.points) {
        if (p.x >= box.x && p.x <= x2 && p.y >= box.y && p.y <= y2) return true;
    }
    if (stroke.labelPos) {
        const p = stroke.labelPos;
        if (p.x >= box.x && p.x <= x2 && p.y >= box.y && p.y <= y2) return true;
    }
    return false;
}

const SHAPE_ITEM_SCHEMA = {
    type: "object",
    properties: {
        kind: {
            type: "string",
            enum: ["circle", "ellipse", "rect", "line", "polygon", "curve", "arc", "text"],
            description: "Primitive shape type.",
        },
        color: { type: "string", description: "Stroke hex color, e.g. '#6366f1', '#0f172a', '#f59e0b'." },
        fill: { type: "string", description: "Optional fill hex/rgba color, e.g. '#ffffff' or 'rgba(251,191,36,0.35)'." },
        lineWidth: { type: "number", description: "Stroke thickness 1.5..14 (default 4)." },
        cx: { type: "number", description: "Center X (0..1000) for circle/ellipse/arc." },
        cy: { type: "number", description: "Center Y (0..1000) for circle/ellipse/arc." },
        r: { type: "number", description: "Radius (0..500, relative to canvas height) for circle/arc." },
        rx: { type: "number", description: "Horizontal radius (0..500) for ellipse/arc." },
        ry: { type: "number", description: "Vertical radius (0..500) for ellipse/arc." },
        x: { type: "number", description: "X (0..1000) for rect, line start, or text." },
        y: { type: "number", description: "Y (0..1000) for rect, line start, or text." },
        width: { type: "number", description: "Width (0..1000) for rect." },
        height: { type: "number", description: "Height (0..1000) for rect." },
        x2: { type: "number", description: "End X (0..1000) for line." },
        y2: { type: "number", description: "End Y (0..1000) for line." },
        startAngle: { type: "number", description: "Start angle in degrees for arc." },
        endAngle: { type: "number", description: "End angle in degrees for arc." },
        points: {
            type: "array",
            description: "Array of [x, y] pairs (0..1000) for line, polygon, or smooth curve.",
            items: { type: "array", items: { type: "number" } },
        },
        closed: { type: "boolean", description: "Close polygon/curve path." },
        text: { type: "string", description: "Text label content when kind='text'." },
        fontSize: { type: "number", description: "Font size 11..34 when kind='text'." },
    },
    required: ["kind"],
};

/**
 * Full AI Drawing + Selective Editing + Annotation toolset for Studio Co-Draw (`sketch`) mode.
 * Works in both Gemini Live 1 and Gemini Live Duplex 1 (WebRTC & WebSocket).
 */
export const SKETCH_TOOLS: LiveInteractionTool[] = [
    {
        type: "function",
        name: "draw_batch",
        description:
            "Draw multiple vector shapes/strokes onto the live whiteboard under a named semantic group (e.g. 'bicycle', 'pelican', 'polar_bear', 'background'). Strokes animate live stroke-by-stroke! ALWAYS separate distinct objects into distinct groups (e.g. draw 'bicycle' in one call and 'pelican' in another) so any part can later be cleanly erased or replaced without touching the rest.",
        parameters: {
            type: "object",
            properties: {
                group: {
                    type: "string",
                    description: "Semantic layer/object group name, e.g. 'bicycle', 'pelican', 'polar_bear', 'sky'.",
                },
                items: {
                    type: "array",
                    description: "Ordered list of shapes/strokes to animate onto the canvas (1..24 items).",
                    items: SHAPE_ITEM_SCHEMA,
                },
            },
            required: ["group", "items"],
        },
    },
    {
        type: "function",
        name: "draw_shape",
        description:
            "Draw a single vector shape, curve, line, or text caption on the whiteboard (0..1000 coordinates) under an optional semantic group.",
        parameters: {
            type: "object",
            properties: {
                group: { type: "string", description: "Optional semantic group name, e.g. 'sun', 'hat', 'bicycle'." },
                ...SHAPE_ITEM_SCHEMA.properties,
            },
            required: ["kind"],
        },
    },
    {
        type: "function",
        name: "erase_group",
        description:
            "Selectively erase ALL strokes belonging to a named semantic group (e.g. erase 'pelican' while leaving 'bicycle' completely intact). Displays an animated eraser sweep over that object.",
        parameters: {
            type: "object",
            properties: {
                group: {
                    type: "string",
                    description: "The group name to erase, e.g. 'pelican'.",
                },
            },
            required: ["group"],
        },
    },
    {
        type: "function",
        name: "erase_region",
        description:
            "Erase any strokes (AI or user-drawn) intersecting a rectangular area in 0..1000 coordinates.",
        parameters: {
            type: "object",
            properties: {
                x: { type: "number", description: "Left X (0..1000)" },
                y: { type: "number", description: "Top Y (0..1000)" },
                width: { type: "number", description: "Region width (20..1000)" },
                height: { type: "number", description: "Region height (20..1000)" },
            },
            required: ["x", "y", "width", "height"],
        },
    },
    {
        type: "function",
        name: "undo_strokes",
        description: "Undo the most recently drawn strokes on the whiteboard.",
        parameters: {
            type: "object",
            properties: {
                count: {
                    type: "number",
                    description: "Number of recent strokes to undo (1..30, default 1).",
                },
            },
        },
    },
    {
        type: "function",
        name: "clear_canvas",
        description: "Erase everything on the whiteboard (all strokes, highlights, and notes) to start a fresh drawing.",
        parameters: { type: "object", properties: {} },
    },
    {
        type: "function",
        name: "highlight_region",
        description:
            "Draw a glowing spotlight box on the whiteboard using 0..1000 coordinates to point at something.",
        parameters: {
            type: "object",
            properties: {
                x: { type: "number", description: "Left coordinate 0..1000" },
                y: { type: "number", description: "Top coordinate 0..1000" },
                width: { type: "number", description: "Box width 60..1000" },
                height: { type: "number", description: "Box height 60..1000" },
                label: { type: "string", description: "Short caption for the spotlight box" },
            },
            required: ["x", "y", "width", "height", "label"],
        },
    },
    {
        type: "function",
        name: "add_sticky_note",
        description:
            "Pin a compact sticky note onto the whiteboard at 0..1000 coordinates (prefer open space away from the subject).",
        parameters: {
            type: "object",
            properties: {
                text: { type: "string", description: "Short note text (under 30 chars)" },
                x: { type: "number", description: "X coordinate 50..760" },
                y: { type: "number", description: "Y coordinate 120..820" },
                color: { type: "string", enum: ["indigo", "emerald", "amber"] },
            },
            required: ["text", "x", "y"],
        },
    },
    {
        type: "function",
        name: "clear_annotations",
        description: "Remove AI spotlight highlights and sticky notes without erasing strokes.",
        parameters: { type: "object", properties: {} },
    },
];

/**
 * Progressive stroke-by-stroke animation queue.
 * - Reveals queued AI strokes one by one (`progress: 0 -> 1`) so viewers watch the AI sketch live.
 * - Supports instant `interrupt()` for Full-Duplex barge-in (halts remaining strokes mid-draw!).
 */
export class SketchAnimationQueue {
    private queue: Array<{ stroke: Stroke; durationMs: number }> = [];
    private active: { stroke: Stroke; startedAt: number; durationMs: number } | null = null;
    private onStrokeAdded: (stroke: Stroke) => void;
    private onFrameDirty: () => void;

    constructor(opts: { onStrokeAdded: (stroke: Stroke) => void; onFrameDirty: () => void }) {
        this.onStrokeAdded = opts.onStrokeAdded;
        this.onFrameDirty = opts.onFrameDirty;
    }

    enqueue(strokes: Stroke[], perStrokeMs = 150) {
        for (const stroke of strokes) {
            const len = stroke.points.length;
            const dur = Math.max(85, Math.min(280, Math.round(perStrokeMs * (len > 16 ? 1.25 : 0.9))));
            stroke.progress = 0;
            this.queue.push({ stroke, durationMs: dur });
        }
    }

    /** Advance animation inside the main Studio rAF loop. Returns true if canvas changed. */
    tick(now: number): boolean {
        if (!this.active && this.queue.length > 0) {
            const next = this.queue.shift()!;
            next.stroke.progress = 0.02;
            this.active = { stroke: next.stroke, startedAt: now, durationMs: next.durationMs };
            this.onStrokeAdded(next.stroke);
            this.onFrameDirty();
            return true;
        }
        if (!this.active) return false;
        const t = Math.min(1, (now - this.active.startedAt) / this.active.durationMs);
        // Smooth ease-out curve so brush strokes feel natural
        this.active.stroke.progress = t >= 1 ? 1 : 1 - (1 - t) * (1 - t);
        if (t >= 1) {
            this.active.stroke.progress = 1;
            this.active = null;
        }
        this.onFrameDirty();
        return true;
    }

    /** Immediately stop drawing remaining strokes (called on Full-Duplex barge-in or Clear). */
    interrupt(): number {
        const dropped = this.queue.length;
        this.queue = [];
        if (this.active) {
            this.active.stroke.progress = Math.max(0.25, this.active.stroke.progress ?? 0.5);
            this.active = null;
        }
        return dropped;
    }

    isBusy(): boolean {
        return this.active !== null || this.queue.length > 0;
    }
}
