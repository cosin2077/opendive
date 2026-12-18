/**
 * Native Safe-SVG + Atomic Live Drawing Engine for OpenDive Studio (`Live AI Board` / AI 实时画板).
 *
 * Uses a 1:1 `800×450` pixel coordinate system (`viewBox="0 0 800 450"`) so LLMs can
 * leverage their full native SVG drawing ability with zero aspect-ratio distortion:
 *   - `draw_svg_layer(group, svg)` : standard safe SVG geometry (`<path>`, `<circle>`,
 *     `<ellipse>`, `<rect>`, `<line>`, `<polygon>`, `<polyline>`, `<text>`, `<g>`)
 *     parsed into progressive 60 FPS animated strokes with native `Path2D` crisp rendering!
 *   - `draw_stroke(kind, ...)`     : quick atomic `point` | `line` | `curve` touch-ups
 *   - `erase(mode, ...)`           : `clear` | `group` | `region` | `undo` with exact bboxes
 *   - `annotate(kind, ...)`        : `text` | `highlight` | `note`
 *
 * All tool schemas are flat (ZERO nested arrays) for maximum compatibility across Live models.
 */
import type { LiveInteractionTool } from "@opendive/stream/gemini";
import { STAGE_H, STAGE_W, type Stroke } from "./stage-renderer";

export interface CanvasEraseEffect {
    id: string;
    x: number; // stage px (0..800)
    y: number; // stage px (0..450)
    width: number;
    height: number;
    label: string;
    startedAt: number;
    durationMs: number;
}

export interface CanvasGroupSummary {
    group: string;
    strokes: number;
    /** Exact 800×450 pixel bounding box of this group on the canvas. */
    bbox: { x: number; y: number; width: number; height: number };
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
    startAngle?: number;
    endAngle?: number;
    points?: Array<[number, number] | { x: number; y: number }>;
    closed?: boolean;
    text?: string;
    fontSize?: number;
}

const DEFAULT_COLOR = "#334155";
const ALLOWED_SVG_TAGS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polygon", "polyline", "text"]);

function clampPxX(v: unknown, fallback = STAGE_W / 2): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(STAGE_W, n));
}

function clampPxY(v: unknown, fallback = STAGE_H / 2): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(STAGE_H, n));
}

function clamp01k(v: unknown, fallback = 500): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1000, n));
}

function toStageX01k(v: unknown, fallback = 500): number {
    return (clamp01k(v, fallback) / 1000) * STAGE_W;
}

function toStageY01k(v: unknown, fallback = 500): number {
    return (clamp01k(v, fallback) / 1000) * STAGE_H;
}

function sanitizeColor(v: unknown, fallback = DEFAULT_COLOR): string {
    if (typeof v !== "string") return fallback;
    const trimmed = v.trim();
    if (!trimmed || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "transparent") return "";
    if (/^(#[0-9a-f]{3,8}|rgba?\([^)]{1,48}\)|hsla?\([^)]{1,48}\)|[a-z]{3,22})$/i.test(trimmed)) return trimmed;
    return fallback;
}

function sanitizeGroup(v: unknown): string {
    if (typeof v !== "string") return "drawing";
    const clean = v.trim().toLowerCase().slice(0, 32);
    return clean || "drawing";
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

function parsePoints01k(raw: unknown): Array<{ x: number; y: number }> {
    if (!Array.isArray(raw)) return [];
    const pts: Array<{ x: number; y: number }> = [];
    for (const item of raw) {
        if (Array.isArray(item) && item.length >= 2) {
            pts.push({ x: toStageX01k(item[0]), y: toStageY01k(item[1]) });
        } else if (item && typeof item === "object" && "x" in item && "y" in item) {
            const obj = item as { x: unknown; y: unknown };
            pts.push({ x: toStageX01k(obj.x), y: toStageY01k(obj.y) });
        }
    }
    return pts;
}

/** Parse space/comma-separated x,y pairs in 800×450 pixel coordinates. */
export function parsePxPathString(raw: unknown): Array<{ x: number; y: number }> {
    if (typeof raw !== "string") return [];
    const nums = raw.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 4) return [];
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({ x: clampPxX(Number(nums[i])), y: clampPxY(Number(nums[i + 1])) });
    }
    return pts;
}

/**
 * Safely parse an LLM-generated SVG snippet (inside `viewBox="0 0 800 450"`) into
 * progressive, animated Canvas 2D `Stroke` objects with crisp `Path2D` geometry.
 *
 * Security: strict geometry tag allowlist — scripts, event handlers, foreignObject,
 * external hrefs, and CSS urls are never inserted into the DOM.
 */
export function parseSvgLayerToStrokes(rawSvg: string, groupName: string): Stroke[] {
    if (typeof window === "undefined" || typeof DOMParser === "undefined") return [];
    const group = sanitizeGroup(groupName);
    const cleaned = String(rawSvg ?? "")
        .replace(/```(?:svg|xml|html)?/gi, "")
        .replace(/```/g, "")
        .trim();
    if (!cleaned) return [];

    // Wrap fragment in a clean 800x450 SVG root if not already wrapped
    const wrapped = /^<svg[\s>]/i.test(cleaned)
        ? cleaned
        : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}">${cleaned}</svg>`;

    const parser = new DOMParser();
    let doc = parser.parseFromString(wrapped, "image/svg+xml");
    if (doc.querySelector("parsererror")) {
        // Fallback to forgiving HTML parser for unclosed tags (e.g., <circle ...>)
        const htmlDoc = parser.parseFromString(wrapped, "text/html");
        const foundSvg = htmlDoc.querySelector("svg");
        if (!foundSvg) return [];
        doc = parser.parseFromString(new XMLSerializer().serializeToString(foundSvg), "image/svg+xml");
        if (doc.querySelector("parsererror")) return [];
    }

    const parsedRoot = doc.documentElement;
    if (!parsedRoot) return [];

    // Mount a temporary sanitized offscreen SVG so the browser's native SVG geometry engine
    // computes exact Bézier curves, elliptical arcs (A), transforms, and bounding boxes!
    const svgNs = "http://www.w3.org/2000/svg";
    const sandbox = document.createElementNS(svgNs, "svg");
    sandbox.setAttribute("viewBox", `0 0 ${STAGE_W} ${STAGE_H}`);
    sandbox.setAttribute("width", String(STAGE_W));
    sandbox.setAttribute("height", String(STAGE_H));
    sandbox.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:800px;height:450px;visibility:hidden;pointer-events:none;";

    const SAFE_ATTRS = new Set([
        "d",
        "cx",
        "cy",
        "r",
        "rx",
        "ry",
        "x",
        "y",
        "x1",
        "y1",
        "x2",
        "y2",
        "width",
        "height",
        "points",
        "fill",
        "stroke",
        "stroke-width",
        "opacity",
        "fill-opacity",
        "stroke-opacity",
        "fill-rule",
        "transform",
        "font-size",
        "text-anchor",
    ]);

    const cloneSafe = (node: Element): SVGElement | null => {
        const tag = node.localName.toLowerCase();
        if (!ALLOWED_SVG_TAGS.has(tag)) return null;
        const el = document.createElementNS(svgNs, tag);
        for (const attr of Array.from(node.attributes)) {
            const name = attr.name.toLowerCase();
            if (!SAFE_ATTRS.has(name)) continue;
            if (/url\s*\(|javascript:/i.test(attr.value)) continue;
            el.setAttribute(name, attr.value);
        }
        if (tag === "text") {
            el.textContent = (node.textContent ?? "").trim().slice(0, 60);
            return el;
        }
        for (const child of Array.from(node.children)) {
            const c = cloneSafe(child);
            if (c) el.appendChild(c);
        }
        return el;
    };

    for (const child of Array.from(parsedRoot.children)) {
        const safeChild = cloneSafe(child);
        if (safeChild) sandbox.appendChild(safeChild);
    }

    document.body.appendChild(sandbox);
    const strokes: Stroke[] = [];

    try {
        interface InheritedStyle {
            fill?: string;
            stroke?: string;
            strokeWidth?: number;
            opacity: number;
            fillOpacity: number;
            strokeOpacity: number;
        }

        const buildPathD = (el: SVGElement, tag: string): string | null => {
            if (tag === "path") return el.getAttribute("d");
            if (tag === "circle") {
                const cx = Number(el.getAttribute("cx") ?? 0);
                const cy = Number(el.getAttribute("cy") ?? 0);
                const r = Math.max(0.5, Number(el.getAttribute("r") ?? 0));
                return `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
            }
            if (tag === "ellipse") {
                const cx = Number(el.getAttribute("cx") ?? 0);
                const cy = Number(el.getAttribute("cy") ?? 0);
                const rx = Math.max(0.5, Number(el.getAttribute("rx") ?? 0));
                const ry = Math.max(0.5, Number(el.getAttribute("ry") ?? 0));
                return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
            }
            if (tag === "rect") {
                const x = Number(el.getAttribute("x") ?? 0);
                const y = Number(el.getAttribute("y") ?? 0);
                const w = Number(el.getAttribute("width") ?? 0);
                const h = Number(el.getAttribute("height") ?? 0);
                const rx = Math.min(w / 2, Math.max(0, Number(el.getAttribute("rx") ?? 0)));
                const ry = Math.min(h / 2, Math.max(0, Number(el.getAttribute("ry") ?? rx)));
                if (w <= 0 || h <= 0) return null;
                if (rx > 0 || ry > 0) {
                    return `M ${x + rx} ${y} H ${x + w - rx} A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry} V ${y + h - ry} A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} H ${x + rx} A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry} V ${y + ry} A ${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`;
                }
                return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
            }
            if (tag === "line") {
                const x1 = Number(el.getAttribute("x1") ?? 0);
                const y1 = Number(el.getAttribute("y1") ?? 0);
                const x2 = Number(el.getAttribute("x2") ?? 0);
                const y2 = Number(el.getAttribute("y2") ?? 0);
                return `M ${x1} ${y1} L ${x2} ${y2}`;
            }
            if (tag === "polygon" || tag === "polyline") {
                const nums = (el.getAttribute("points") ?? "").match(/-?\d+(?:\.\d+)?/g);
                if (!nums || nums.length < 4) return null;
                let d = `M ${nums[0]} ${nums[1]}`;
                for (let i = 2; i + 1 < nums.length; i += 2) d += ` L ${nums[i]} ${nums[i + 1]}`;
                if (tag === "polygon") d += " Z";
                return d;
            }
            return null;
        };

        const walk = (node: SVGElement, inherited: InheritedStyle) => {
            const tag = node.localName.toLowerCase();
            const rawFill = node.getAttribute("fill");
            const rawStroke = node.getAttribute("stroke");
            const rawSw = node.getAttribute("stroke-width");
            const rawOp = node.getAttribute("opacity");
            const rawFillOp = node.getAttribute("fill-opacity");
            const rawStrokeOp = node.getAttribute("stroke-opacity");

            const style: InheritedStyle = {
                fill: rawFill !== null ? rawFill : inherited.fill,
                stroke: rawStroke !== null ? rawStroke : inherited.stroke,
                strokeWidth: rawSw !== null && Number.isFinite(Number(rawSw)) ? Number(rawSw) : inherited.strokeWidth,
                opacity: rawOp !== null && Number.isFinite(Number(rawOp)) ? inherited.opacity * Math.max(0, Math.min(1, Number(rawOp))) : inherited.opacity,
                fillOpacity: rawFillOp !== null && Number.isFinite(Number(rawFillOp)) ? Math.max(0, Math.min(1, Number(rawFillOp))) : inherited.fillOpacity,
                strokeOpacity: rawStrokeOp !== null && Number.isFinite(Number(rawStrokeOp)) ? Math.max(0, Math.min(1, Number(rawStrokeOp))) : inherited.strokeOpacity,
            };

            if (tag === "g" || tag === "svg") {
                for (const child of Array.from(node.children)) {
                    walk(child as SVGElement, style);
                }
                return;
            }

            const ctm = (node as SVGGraphicsElement).getCTM?.();
            const mapPt = (x: number, y: number) => {
                if (!ctm) return { x, y };
                return { x: ctm.a * x + ctm.c * y + ctm.e, y: ctm.b * x + ctm.d * y + ctm.f };
            };

            if (tag === "text") {
                const content = (node.textContent ?? "").trim();
                if (!content) return;
                const pos = mapPt(Number(node.getAttribute("x") ?? STAGE_W / 2), Number(node.getAttribute("y") ?? 48));
                const color = sanitizeColor(style.fill ?? style.stroke, "#334155") || "#334155";
                const fontSize = Math.max(11, Math.min(36, Number(node.getAttribute("font-size") ?? 18)));
                strokes.push({
                    id: `svg_${Date.now()}_${strokes.length}_${Math.random().toString(36).slice(2, 6)}`,
                    author: "ai",
                    group,
                    color,
                    size: 2,
                    points: [pos],
                    label: content,
                    labelPos: pos,
                    fontSize,
                    opacity: style.opacity,
                });
                return;
            }

            const geom = node as unknown as SVGGeometryElement;
            if (typeof geom.getTotalLength !== "function") return;
            let totalLen = 0;
            try {
                totalLen = geom.getTotalLength();
            } catch {
                return;
            }
            if (!Number.isFinite(totalLen) || totalLen < 0.5) return;

            const isLineLike = tag === "line" || tag === "polyline";
            const fillAttr = style.fill !== undefined ? style.fill.trim().toLowerCase() : isLineLike ? "none" : "#1e293b";
            const fill = fillAttr === "none" || fillAttr === "transparent" ? undefined : sanitizeColor(fillAttr, "");
            const strokeAttr = style.stroke !== undefined ? style.stroke.trim().toLowerCase() : isLineLike ? "#1e293b" : "none";
            const strokeColor =
                strokeAttr === "none" || strokeAttr === "transparent"
                    ? ""
                    : sanitizeColor(strokeAttr, "");

            if (!fill && !strokeColor) return;

            // Sample points along the exact native SVG curve for 60 FPS progressive drawing & hit-testing!
            const sampleCount = Math.max(10, Math.min(64, Math.ceil(totalLen / 10)));
            const pts: Array<{ x: number; y: number }> = [];
            for (let i = 0; i <= sampleCount; i++) {
                const p = geom.getPointAtLength((totalLen * i) / sampleCount);
                pts.push(mapPt(p.x, p.y));
            }

            // Build a transformed Path2D so compound paths (crescent moons, smooth cubic Béziers, holes)
            // render with 100% native SVG precision!
            let svgPath2D: Path2D | undefined;
            const rawD = buildPathD(node, tag);
            if (rawD && typeof Path2D !== "undefined") {
                try {
                    const localPath = new Path2D(rawD);
                    if (ctm && typeof DOMMatrix !== "undefined") {
                        const transformed = new Path2D();
                        transformed.addPath(localPath, new DOMMatrix([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f]));
                        svgPath2D = transformed;
                    } else {
                        svgPath2D = localPath;
                    }
                } catch {}
            }

            const closed = tag === "circle" || tag === "ellipse" || tag === "rect" || tag === "polygon" || /z\s*$/i.test(rawD ?? "");
            const fillRule = node.getAttribute("fill-rule") === "evenodd" ? "evenodd" : "nonzero";
            const lineWidth = strokeColor ? Math.max(1, Math.min(20, style.strokeWidth ?? 2.5)) : 0;

            strokes.push({
                id: `svg_${Date.now()}_${strokes.length}_${Math.random().toString(36).slice(2, 6)}`,
                author: "ai",
                group,
                color: strokeColor || fill || DEFAULT_COLOR,
                hasStroke: Boolean(strokeColor),
                ...(fill ? { fill } : {}),
                size: lineWidth || 2,
                points: pts,
                closed,
                svgPath2D,
                fillRule,
                opacity: style.opacity,
                fillOpacity: style.fillOpacity,
                strokeOpacity: style.strokeOpacity,
            });
        };

        for (const child of Array.from(sandbox.children)) {
            walk(child as SVGElement, { opacity: 1, fillOpacity: 1, strokeOpacity: 1 });
        }
    } finally {
        sandbox.remove();
    }

    return strokes.slice(0, 60);
}

/**
 * Convert a quick atomic `draw_stroke` (or legacy `draw_point`/`draw_line`/`draw_curve`)
 * call in `800×450` pixel coordinates into a rendered `Stroke`.
 */
export function atomicStrokeToCanvas(name: string, args: Record<string, unknown>): Stroke | null {
    const kind = name === "draw_stroke" ? String(args.kind ?? "curve").toLowerCase() : name.replace(/^draw_/, "");
    const color = sanitizeColor(args.color, DEFAULT_COLOR) || DEFAULT_COLOR;
    const fill = args.fill ? sanitizeColor(args.fill, "") : undefined;
    const size = Math.max(1.5, Math.min(20, Number(args.lineWidth ?? 3.5)));
    const group = sanitizeGroup(args.group);
    const base: Partial<Stroke> = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        author: "ai",
        group,
        color,
        hasStroke: true,
        size,
        ...(fill ? { fill } : {}),
    };

    if (kind === "point") {
        const cx = clampPxX(args.x ?? args.cx);
        const cy = clampPxY(args.y ?? args.cy);
        const rPx = Math.max(2, Math.min(60, Number(args.radius ?? args.r ?? 6)));
        return {
            ...(base as Stroke),
            size: Math.min(2.5, rPx),
            fill: fill || color,
            points: sampleEllipse(cx, cy, rPx, rPx, 0, 360, 18),
            closed: true,
        };
    }

    if (kind === "line") {
        const x1 = clampPxX(args.x1 ?? args.x ?? 200);
        const y1 = clampPxY(args.y1 ?? args.y ?? 225);
        const x2 = clampPxX(args.x2 ?? 600);
        const y2 = clampPxY(args.y2 ?? 225);
        return {
            ...(base as Stroke),
            points: [
                { x: x1, y: y1 },
                { x: x2, y: y2 },
            ],
            closed: false,
        };
    }

    if (kind === "curve") {
        const pts = parsePxPathString(args.path);
        if (pts.length < 2) return null;
        const closed = Boolean(args.closed);
        return {
            ...(base as Stroke),
            points: closed ? [...pts, pts[0]!] : pts,
            closed,
            smooth: args.smooth !== false,
        };
    }

    return null;
}

/**
 * Legacy 0..1000 shape spec converter (kept for keyless cinema demo choreography).
 */
export function shapeSpecToStroke(spec: SketchShapeSpec, group?: string): Stroke | null {
    const kind = String(spec.kind || "").toLowerCase() as SketchShapeSpec["kind"];
    const color = sanitizeColor(spec.color, DEFAULT_COLOR) || DEFAULT_COLOR;
    const fill = spec.fill ? sanitizeColor(spec.fill, "") : undefined;
    const size = Math.max(1.5, Math.min(18, Number(spec.lineWidth ?? 4)));
    const cleanGroup = sanitizeGroup(group);
    const base: Partial<Stroke> = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        author: "ai",
        group: cleanGroup,
        color,
        hasStroke: true,
        size,
        ...(fill ? { fill } : {}),
    };

    if (kind === "text") {
        const content = String(spec.text ?? "").trim();
        if (!content) return null;
        const x = toStageX01k(spec.x ?? spec.cx ?? 500);
        const y = toStageY01k(spec.y ?? spec.cy ?? 120);
        const fontSize = Math.max(11, Math.min(34, Number(spec.fontSize ?? 16)));
        return { ...(base as Stroke), points: [{ x, y }], label: content.slice(0, 48), labelPos: { x, y }, fontSize };
    }
    if (kind === "circle") {
        const cx = toStageX01k(spec.cx ?? spec.x ?? 500);
        const cy = toStageY01k(spec.cy ?? spec.y ?? 500);
        const r = Math.max(4, (clamp01k(spec.r ?? 60, 60) / 1000) * STAGE_H);
        return { ...(base as Stroke), points: sampleEllipse(cx, cy, r, r, 0, 360, 36), closed: true };
    }
    if (kind === "ellipse") {
        const cx = toStageX01k(spec.cx ?? spec.x ?? 500);
        const cy = toStageY01k(spec.cy ?? spec.y ?? 500);
        const rx = Math.max(4, (clamp01k(spec.rx ?? spec.r ?? 70) / 1000) * STAGE_W);
        const ry = Math.max(4, (clamp01k(spec.ry ?? spec.r ?? 50) / 1000) * STAGE_H);
        return { ...(base as Stroke), points: sampleEllipse(cx, cy, rx, ry, 0, 360, 36), closed: true };
    }
    if (kind === "arc") {
        const cx = toStageX01k(spec.cx ?? spec.x ?? 500);
        const cy = toStageY01k(spec.cy ?? spec.y ?? 500);
        const rx = Math.max(4, spec.rx !== undefined ? (clamp01k(spec.rx) / 1000) * STAGE_W : (clamp01k(spec.r ?? 60) / 1000) * STAGE_H);
        const ry = Math.max(4, spec.ry !== undefined ? (clamp01k(spec.ry) / 1000) * STAGE_H : (clamp01k(spec.r ?? 60) / 1000) * STAGE_H);
        const sDeg = Number.isFinite(Number(spec.startAngle)) ? Number(spec.startAngle) : 0;
        const eDeg = Number.isFinite(Number(spec.endAngle)) ? Number(spec.endAngle) : 180;
        return { ...(base as Stroke), points: sampleEllipse(cx, cy, rx, ry, sDeg, eDeg, 28), closed: Boolean(spec.closed) };
    }
    if (kind === "rect") {
        const x = toStageX01k(spec.x ?? 350);
        const y = toStageY01k(spec.y ?? 350);
        const w = Math.max(6, (clamp01k(spec.width ?? 180) / 1000) * STAGE_W);
        const h = Math.max(6, (clamp01k(spec.height ?? 120) / 1000) * STAGE_H);
        return {
            ...(base as Stroke),
            points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }],
            closed: true,
        };
    }
    if (kind === "line") {
        const pts = parsePoints01k(spec.points);
        if (pts.length >= 2) return { ...(base as Stroke), points: pts, closed: false };
        if (spec.x !== undefined && spec.y !== undefined && spec.x2 !== undefined && spec.y2 !== undefined) {
            return { ...(base as Stroke), points: [{ x: toStageX01k(spec.x), y: toStageY01k(spec.y) }, { x: toStageX01k(spec.x2), y: toStageY01k(spec.y2) }], closed: false };
        }
        return null;
    }
    if (kind === "polygon" || kind === "curve") {
        const pts = parsePoints01k(spec.points);
        if (pts.length < 2) return null;
        const shouldClose = kind === "polygon" ? spec.closed !== false : Boolean(spec.closed);
        return { ...(base as Stroke), points: shouldClose ? [...pts, pts[0]!] : pts, closed: shouldClose, smooth: kind === "curve" };
    }
    return null;
}

export function computeStrokesBounds(strokes: readonly Stroke[]): { x: number; y: number; width: number; height: number } | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of strokes) {
        const pad = (s.size || 3) + 4;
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
    const x = Math.max(2, minX);
    const y = Math.max(2, minY);
    const width = Math.max(20, Math.min(STAGE_W - x - 2, maxX - x));
    const height = Math.max(20, Math.min(STAGE_H - y - 2, maxY - y));
    return { x, y, width, height };
}

export function listStrokeGroups(strokes: readonly Stroke[]): string[] {
    const set = new Set<string>();
    for (const s of strokes) {
        if (s.group) set.add(s.group);
    }
    return [...set];
}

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
                x: Math.round(b.x),
                y: Math.round(b.y),
                width: Math.round(b.width),
                height: Math.round(b.height),
            },
        });
    }
    return out;
}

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
    const pad = Math.max(4, (stroke.size || 3) / 2);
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
 * 4 ultra-clean, flat, 1:1 `800×450` tools led by native SVG layered drawing.
 * Zero nested arrays — works reliably on Gemini Live 1 & Duplex 1!
 */
export const SKETCH_TOOLS: LiveInteractionTool[] = [
    {
        type: "function",
        name: "draw_svg_layer",
        description:
            "PRIMARY DRAWING TOOL. Draw any detailed, well-proportioned illustration object onto a semantic layer using standard SVG elements inside viewBox=\"0 0 800 450\" (1:1 pixels, X: 0..800, Y: 0..450). Supports <path d=\"M... C... Q... A... Z\"/>, <circle>, <ellipse>, <rect>, <line>, <polygon>, <polyline>, <text>, and <g transform=\"...\"> with fill, stroke, stroke-width, opacity. Each SVG element animates live stroke-by-stroke! Put each distinct object in its own semantic group (separate calls) so any single object can later be erased or replaced cleanly. Set clearCanvas=true ONLY on the first layer of a brand-new scene to atomically wipe the board before drawing.",
        parameters: {
            type: "object",
            properties: {
                group: {
                    type: "string",
                    description: "Semantic object layer name, e.g. 'background', 'main_object', 'vehicle', 'character'.",
                },
                svg: {
                    type: "string",
                    description:
                        "Standard SVG geometry markup (viewBox 0 0 800 450), e.g. '<path d=\"...\" fill=\"#facc15\" stroke=\"#ca8a04\" stroke-width=\"2.5\"/><circle cx=\"400\" cy=\"260\" r=\"40\" fill=\"#fff\" stroke=\"#334155\" stroke-width=\"3\"/>'. Include rich visual details (silhouettes, faces, shading, highlights)!",
                },
                replace: {
                    type: "boolean",
                    description: "If true, automatically replaces any existing strokes in this same group name.",
                },
                clearCanvas: {
                    type: "boolean",
                    description: "If true, atomically clears the entire canvas right before drawing this layer (use only on the first layer of a fresh scene).",
                },
            },
            required: ["group", "svg"],
        },
    },
    {
        type: "function",
        name: "draw_stroke",
        description:
            "Quick atomic touch-up stroke in 800×450 pixel coordinates: kind='point' (dot at x,y), kind='line' (x1,y1 to x2,y2), or kind='curve' (space-separated x,y path).",
        parameters: {
            type: "object",
            properties: {
                kind: { type: "string", enum: ["point", "line", "curve"] },
                group: { type: "string", description: "Semantic group name" },
                x: { type: "number" },
                y: { type: "number" },
                radius: { type: "number" },
                x1: { type: "number" },
                y1: { type: "number" },
                x2: { type: "number" },
                y2: { type: "number" },
                path: { type: "string", description: "Space-separated x,y pairs in 0..800 x 0..450" },
                color: { type: "string" },
                fill: { type: "string" },
                lineWidth: { type: "number" },
                closed: { type: "boolean" },
            },
            required: ["kind"],
        },
    },
    {
        type: "function",
        name: "erase",
        description:
            "Erase canvas content in 800×450 pixel space: mode='clear' wipes all; mode='group' removes one named group (check canvasGroups!); mode='region' erases strokes intersecting box (x,y,width,height); mode='undo' removes last count strokes.",
        parameters: {
            type: "object",
            properties: {
                mode: { type: "string", enum: ["clear", "group", "region", "undo"] },
                group: { type: "string", description: "Exact group name when mode='group'" },
                count: { type: "number", description: "Strokes to undo when mode='undo' (default 1)" },
                x: { type: "number", description: "Left X (0..800) when mode='region'" },
                y: { type: "number", description: "Top Y (0..450) when mode='region'" },
                width: { type: "number", description: "Width (10..800) when mode='region'" },
                height: { type: "number", description: "Height (10..450) when mode='region'" },
            },
            required: ["mode"],
        },
    },
    {
        type: "function",
        name: "annotate",
        description: "Add a text label, highlight box, or sticky note on the 800×450 canvas.",
        parameters: {
            type: "object",
            properties: {
                kind: { type: "string", enum: ["text", "highlight", "note"] },
                x: { type: "number", description: "X coordinate 0..800" },
                y: { type: "number", description: "Y coordinate 0..450" },
                width: { type: "number", description: "Box width when kind='highlight'" },
                height: { type: "number", description: "Box height when kind='highlight'" },
                text: { type: "string" },
                color: { type: "string" },
                group: { type: "string" },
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
        // Scale down per-stroke duration slightly for rich 20+ element SVG layers so drawing feels snappy & lively
        const adaptive = strokes.length > 16 ? Math.max(55, Math.round(perStrokeMs * 0.6)) : perStrokeMs;
        for (const stroke of strokes) {
            const len = stroke.points.length;
            const dur = Math.max(50, Math.min(200, Math.round(adaptive * (len > 24 ? 1.2 : 0.9))));
            stroke.progress = 0;
            this.queue.push({ stroke, durationMs: dur });
        }
    }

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

    interrupt(): number {
        const dropped = this.queue.length;
        this.queue = [];
        if (this.active) {
            this.active.stroke.progress = Math.max(0.25, this.active.stroke.progress ?? 0.5);
            this.active = null;
        }
        return dropped;
    }

    peekQueued(): Stroke[] {
        return this.queue.map((item) => item.stroke);
    }

    dropGroup(group: string): void {
        const target = group.trim().toLowerCase();
        if (!target) return;
        this.queue = this.queue.filter((item) => (item.stroke.group ?? "").toLowerCase() !== target);
        if (this.active && (this.active.stroke.group ?? "").toLowerCase() === target) {
            this.active = null;
        }
    }

    isBusy(): boolean {
        return this.active !== null || this.queue.length > 0;
    }
}
