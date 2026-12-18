/**
 * Atomic AI Live Drawing Engine for OpenDive Studio (`Live AI Board` / 实时画板).
 *
 * Exposes 6 flat, zero-nesting atomic drawing & editing primitives designed for
 * universal generalization and 100% reliable tool calling on BOTH `gemini-live-1`
 * and `gemini-live-duplex-1`:
 *   - `draw_point`  : dots, eyes, stars, stippling
 *   - `draw_line`   : straight segments, frames, arrows, grids
 *   - `draw_curve`  : smooth freeform curves, quadratic Béziers, organic shapes & polygons
 *   - `draw_arc`    : circles, ellipses, partial arcs
 *   - `erase`       : unified `clear` | `group` | `region` | `undo`
 *   - `annotate`    : canvas `text` | `highlight` | `note`
 *
 * Also retains `shapeSpecToStroke` for keyless cinema demo choreography.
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
    kind: "circle" | "ellipse" | "rect" | "line" | "polygon" | "curve" | "arc" | "text" | "point";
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

function sanitizeGroup(v: unknown): string | undefined {
    if (typeof v !== "string") return undefined;
    const clean = v.trim().toLowerCase().slice(0, 32);
    return clean || undefined;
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

/**
 * Parse compact flat path strings like "200,400 320,250 450,400" or "200 400, 320 250".
 * Avoids nested array-of-arrays in tool JSON schemas so Duplex 1 invokes tools reliably.
 */
export function parsePathString(raw: unknown): Array<{ x: number; y: number }> {
    if (Array.isArray(raw)) return parsePoints(raw);
    if (typeof raw !== "string") return [];
    const nums = raw.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 4) return [];
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({ x: toStageX(Number(nums[i])), y: toStageY(Number(nums[i + 1])) });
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

function sampleQuadraticBezier(
    p0: { x: number; y: number },
    c: { x: number; y: number },
    p1: { x: number; y: number },
    steps = 20,
): Array<{ x: number; y: number }> {
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const inv = 1 - t;
        pts.push({
            x: inv * inv * p0.x + 2 * inv * t * c.x + t * t * p1.x,
            y: inv * inv * p0.y + 2 * inv * t * c.y + t * t * p1.y,
        });
    }
    return pts;
}

/**
 * Convert an atomic tool call (`draw_point`, `draw_line`, `draw_curve`, `draw_arc`)
 * into a rendered `Stroke`.
 */
export function atomicToolToStroke(name: string, args: Record<string, unknown>): Stroke | null {
    const color = sanitizeColor(args.color, DEFAULT_COLOR);
    const fill = args.fill ? sanitizeColor(args.fill, "") : undefined;
    const size = Math.max(1.5, Math.min(20, Number(args.lineWidth ?? 4)));
    const group = sanitizeGroup(args.group) ?? "drawing";
    const base: Partial<Stroke> = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        author: "ai",
        group,
        color,
        size,
        ...(fill ? { fill } : {}),
    };

    if (name === "draw_point") {
        const cx = toStageX(args.x ?? args.cx ?? 500);
        const cy = toStageY(args.y ?? args.cy ?? 500);
        const rUnits = Math.max(3, Math.min(120, Number(args.radius ?? args.r ?? 10)));
        const rPx = Math.max(2.5, (rUnits / 1000) * STAGE_H);
        return {
            ...(base as Stroke),
            size: Math.min(3, rPx),
            fill: fill || color,
            points: sampleEllipse(cx, cy, rPx, rPx, 0, 360, 18),
            closed: true,
        };
    }

    if (name === "draw_line") {
        const x1 = toStageX(args.x1 ?? args.x ?? 300);
        const y1 = toStageY(args.y1 ?? args.y ?? 500);
        const x2 = toStageX(args.x2 ?? 700);
        const y2 = toStageY(args.y2 ?? 500);
        return {
            ...(base as Stroke),
            points: [
                { x: x1, y: y1 },
                { x: x2, y: y2 },
            ],
            closed: false,
        };
    }

    if (name === "draw_curve") {
        let pts = parsePathString(args.path ?? args.points);
        // Also support explicit quadratic Bézier (x1, y1, cx, cy, x2, y2)
        if (pts.length < 2 && args.x1 !== undefined && args.y1 !== undefined && args.x2 !== undefined && args.y2 !== undefined) {
            const p0 = { x: toStageX(args.x1), y: toStageY(args.y1) };
            const p1 = { x: toStageX(args.x2), y: toStageY(args.y2) };
            if (args.cx !== undefined && args.cy !== undefined) {
                pts = sampleQuadraticBezier(p0, { x: toStageX(args.cx), y: toStageY(args.cy) }, p1, 20);
            } else {
                pts = [p0, p1];
            }
        }
        if (pts.length < 2) return null;
        const closed = Boolean(args.closed);
        const finalPts = closed ? [...pts, pts[0]!] : pts;
        const smooth = args.smooth !== false;
        return {
            ...(base as Stroke),
            points: finalPts,
            closed,
            smooth,
        };
    }

    if (name === "draw_arc") {
        const cx = toStageX(args.cx ?? args.x ?? 500);
        const cy = toStageY(args.cy ?? args.y ?? 500);
        const rxVal = clamp01k(args.rx ?? args.r ?? 80, 80);
        const ryRaw = args.ry !== undefined ? clamp01k(args.ry, rxVal) : undefined;
        // When ry is omitted or equals rx, draw a true circular arc/circle (un-stretched on 16:9!)
        const isCircle = ryRaw === undefined || Math.abs(rxVal - ryRaw) < 0.01;
        const rxPx = Math.max(3, isCircle ? (rxVal / 1000) * STAGE_H : (rxVal / 1000) * STAGE_W);
        const ryPx = Math.max(3, ((ryRaw ?? rxVal) / 1000) * STAGE_H);
        const sDeg = Number.isFinite(Number(args.startAngle)) ? Number(args.startAngle) : 0;
        const eDeg = Number.isFinite(Number(args.endAngle)) ? Number(args.endAngle) : 360;
        const fullLoop = Math.abs(eDeg - sDeg) >= 359;
        return {
            ...(base as Stroke),
            points: sampleEllipse(cx, cy, rxPx, ryPx, sDeg, eDeg, fullLoop ? 36 : 24),
            closed: fullLoop || Boolean(args.closed),
        };
    }

    return null;
}

/**
 * Convert a normalized 0..1000 shape spec (used by keyless demo playback) into one `Stroke`.
 */
export function shapeSpecToStroke(spec: SketchShapeSpec, group?: string): Stroke | null {
    const kind = String(spec.kind || "").toLowerCase() as SketchShapeSpec["kind"];
    const color = sanitizeColor(spec.color, DEFAULT_COLOR);
    const fill = spec.fill ? sanitizeColor(spec.fill, "") : undefined;
    const size = Math.max(1.5, Math.min(18, Number(spec.lineWidth ?? 4)));
    const cleanGroup = sanitizeGroup(group);
    const base: Partial<Stroke> = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        author: "ai",
        group: cleanGroup,
        color,
        size,
        ...(fill ? { fill } : {}),
    };

    if (kind === "point") {
        return atomicToolToStroke("draw_point", { ...spec, group: cleanGroup });
    }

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

export interface CanvasGroupSummary {
    group: string;
    strokes: number;
    /** Normalized 0..1000 bounding box of this group on the canvas. */
    bbox: { x: number; y: number; width: number; height: number };
}

/**
 * Summarize every active semantic group on the canvas with its exact 0..1000 bounding box.
 * Returned in tool results so Gemini always knows exact group names and coordinates.
 */
export function summarizeCanvasGroups(strokes: readonly Stroke[]): CanvasGroupSummary[] {
    const buckets = new Map<string, Stroke[]>();
    for (const s of strokes) {
        const key = (s.group || (s.author === "user" ? "user" : "drawing")).toLowerCase();
        const arr = buckets.get(key);
        if (arr) arr.push(s);
        else buckets.set(key, [s]);
    }
    const out: CanvasGroupSummary[] = [];
    for (const [group, items] of buckets) {
        const b = computeStrokesBounds(items);
        if (!b) continue;
        out.push({
            group,
            strokes: items.length,
            bbox: {
                x: Math.round((b.x / STAGE_W) * 1000),
                y: Math.round((b.y / STAGE_H) * 1000),
                width: Math.round((b.width / STAGE_W) * 1000),
                height: Math.round((b.height / STAGE_H) * 1000),
            },
        });
    }
    return out;
}

/**
 * Resolve a requested group name against existing groups (exact match first, then unique partial match).
 */
export function resolveStrokeGroupName(strokes: readonly Stroke[], requested: string): string | null {
    const needle = requested.trim().toLowerCase();
    if (!needle) return null;
    const groups = listStrokeGroups(strokes);
    if (groups.includes(needle)) return needle;
    const partial = groups.filter((g) => g.includes(needle) || needle.includes(g));
    if (partial.length === 1) return partial[0]!;
    return null;
}

function segmentIntersectsBox(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
): boolean {
    // Liang-Barsky segment vs AABB intersection
    let t0 = 0;
    let t1 = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const checks: Array<[number, number]> = [
        [-dx, x1 - minX],
        [dx, maxX - x1],
        [-dy, y1 - minY],
        [dy, maxY - y1],
    ];
    for (const [p, q] of checks) {
        if (Math.abs(p) < 1e-9) {
            if (q < 0) return false;
        } else {
            const r = q / p;
            if (p < 0) {
                if (r > t1) return false;
                if (r > t0) t0 = r;
            } else {
                if (r < t0) return false;
                if (r < t1) t1 = r;
            }
        }
    }
    return t0 <= t1;
}

export function strokeIntersectsBox(
    stroke: Stroke,
    box: { x: number; y: number; width: number; height: number },
): boolean {
    const pad = Math.max(4, (stroke.size || 4) / 2);
    const minX = box.x - pad;
    const minY = box.y - pad;
    const maxX = box.x + box.width + pad;
    const maxY = box.y + box.height + pad;

    const pts = stroke.points;
    if (pts.length === 1) {
        const p = pts[0]!;
        if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) return true;
    } else if (pts.length >= 2) {
        for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i]!;
            const b = pts[i + 1]!;
            if (segmentIntersectsBox(a.x, a.y, b.x, b.y, minX, minY, maxX, maxY)) return true;
        }
        // Also catch a box completely inside a filled closed shape
        if (stroke.closed && stroke.fill) {
            const sb = computeStrokesBounds([stroke]);
            if (sb && sb.x <= maxX && sb.x + sb.width >= minX && sb.y <= maxY && sb.y + sb.height >= minY) {
                return true;
            }
        }
    }
    if (stroke.labelPos) {
        const p = stroke.labelPos;
        if (p.x + 36 >= minX && p.x - 36 <= maxX && p.y + 12 >= minY && p.y - 12 <= maxY) return true;
    }
    return false;
}

/**
 * 6 ultra-clean, flat atomic drawing & editing primitives (ZERO nested arrays).
 * Verified to trigger reliably on BOTH `gemini-live-1` AND `gemini-live-duplex-1`.
 */
export const SKETCH_TOOLS: LiveInteractionTool[] = [
    {
        type: "function",
        name: "draw_point",
        description: "Draw a filled dot/point at (x, y) on the 0..1000 canvas (great for eyes, noses, joints, stars, markers).",
        parameters: {
            type: "object",
            properties: {
                x: { type: "number", description: "X coordinate 0..1000" },
                y: { type: "number", description: "Y coordinate 0..1000" },
                radius: { type: "number", description: "Dot radius 3..80 (default 10)" },
                color: { type: "string", description: "Hex color, e.g. '#0f172a', '#ef4444'" },
                group: { type: "string", description: "Semantic object group tag so this part can be erased later." },
            },
            required: ["x", "y"],
        },
    },
    {
        type: "function",
        name: "draw_line",
        description: "Draw a straight line segment from (x1, y1) to (x2, y2) on the 0..1000 canvas.",
        parameters: {
            type: "object",
            properties: {
                x1: { type: "number", description: "Start X (0..1000)" },
                y1: { type: "number", description: "Start Y (0..1000)" },
                x2: { type: "number", description: "End X (0..1000)" },
                y2: { type: "number", description: "End Y (0..1000)" },
                color: { type: "string", description: "Stroke hex color" },
                lineWidth: { type: "number", description: "Stroke thickness 1.5..18 (default 4)" },
                group: { type: "string", description: "Semantic object group tag" },
            },
            required: ["x1", "y1", "x2", "y2"],
        },
    },
    {
        type: "function",
        name: "draw_curve",
        description:
            "Draw any freeform smooth curve, Bézier arc, or closed shape through space-separated x,y points in 0..1000 coordinates, e.g. path=\"220,420 340,280 480,420\". Set closed=true and optional fill for organic silhouettes or polygons.",
        parameters: {
            type: "object",
            properties: {
                path: {
                    type: "string",
                    description: "Space-separated x,y coordinate pairs in 0..1000, e.g. \"200,300 320,180 440,300\".",
                },
                smooth: { type: "boolean", description: "Smooth curve interpolation (default true; false for sharp polygon)" },
                closed: { type: "boolean", description: "Close the path back to the first point (default false)" },
                color: { type: "string", description: "Stroke hex color" },
                fill: { type: "string", description: "Optional fill color, e.g. '#ffffff' or 'rgba(251,191,36,0.6)'" },
                lineWidth: { type: "number", description: "Stroke thickness 1.5..18 (default 4)" },
                group: { type: "string", description: "Semantic object group tag" },
            },
            required: ["path"],
        },
    },
    {
        type: "function",
        name: "draw_arc",
        description:
            "Draw a circle, ellipse, or partial arc at (cx, cy) on the 16:9 0..1000 canvas. IMPORTANT: omit ry to draw a true un-stretched circle (radius rx relative to height); pass ry ONLY when you want an ellipse.",
        parameters: {
            type: "object",
            properties: {
                cx: { type: "number", description: "Center X (0..1000)" },
                cy: { type: "number", description: "Center Y (0..1000)" },
                rx: { type: "number", description: "Circle radius (when ry omitted) or horizontal radius (4..450)" },
                ry: { type: "number", description: "Optional vertical radius — OMIT for a true circle!" },
                startAngle: { type: "number", description: "Start angle in degrees (default 0)" },
                endAngle: { type: "number", description: "End angle in degrees (default 360)" },
                color: { type: "string", description: "Stroke hex color" },
                fill: { type: "string", description: "Optional fill color" },
                lineWidth: { type: "number", description: "Stroke thickness 1.5..18 (default 4)" },
                group: { type: "string", description: "Semantic object group tag" },
            },
            required: ["cx", "cy", "rx"],
        },
    },
    {
        type: "function",
        name: "erase",
        description:
            "Erase canvas strokes: mode='clear' wipes the entire canvas; mode='group' removes only strokes in the named group; mode='region' erases strokes inside box (x,y,width,height); mode='undo' removes the last count strokes.",
        parameters: {
            type: "object",
            properties: {
                mode: {
                    type: "string",
                    enum: ["clear", "group", "region", "undo"],
                    description: "Erase mode: 'clear', 'group', 'region', or 'undo'.",
                },
                group: { type: "string", description: "Group name to remove when mode='group'." },
                count: { type: "number", description: "Number of recent strokes to undo when mode='undo' (default 1)." },
                x: { type: "number", description: "Region left X (0..1000) when mode='region'." },
                y: { type: "number", description: "Region top Y (0..1000) when mode='region'." },
                width: { type: "number", description: "Region width (20..1000) when mode='region'." },
                height: { type: "number", description: "Region height (20..1000) when mode='region'." },
            },
            required: ["mode"],
        },
    },
    {
        type: "function",
        name: "annotate",
        description: "Place a text label, spotlight highlight box, or sticky note on the 0..1000 canvas.",
        parameters: {
            type: "object",
            properties: {
                kind: { type: "string", enum: ["text", "highlight", "note"], description: "Annotation type." },
                x: { type: "number", description: "X coordinate 0..1000" },
                y: { type: "number", description: "Y coordinate 0..1000" },
                width: { type: "number", description: "Box width 60..1000 (when kind='highlight')" },
                height: { type: "number", description: "Box height 60..1000 (when kind='highlight')" },
                text: { type: "string", description: "Text caption or note content" },
                color: { type: "string", description: "Color hex or 'indigo'|'emerald'|'amber'" },
                group: { type: "string", description: "Optional group tag (when kind='text')" },
            },
            required: ["kind", "x", "y", "text"],
        },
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

    enqueue(strokes: Stroke[], perStrokeMs = 110) {
        for (const stroke of strokes) {
            const len = stroke.points.length;
            const dur = Math.max(65, Math.min(220, Math.round(perStrokeMs * (len > 16 ? 1.15 : 0.85))));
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
