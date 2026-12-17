import type { LiveInteractionTool } from "@opendive/stream/gemini";

const position = {
    x: { type: "number", description: "Horizontal position, 0 at left and 1000 at right" },
    y: { type: "number", description: "Vertical position, 0 at top and 1000 at bottom" },
};
const label = {
    type: "string",
    description: "Unique visible button, layer, or field name. Prefer this over coordinates.",
};
export const sceneTools: LiveInteractionTool[] = [
    {
        type: "function",
        name: "click_at",
        description: "Click a visible control by label OR a point on the demo page.",
        parameters: { type: "object", properties: { label, ...position } },
    },
    {
        type: "function",
        name: "type_text",
        description: "Replace a visible text or number field by label or coordinates.",
        parameters: {
            type: "object",
            properties: { label, ...position, text: { type: "string" } },
            required: ["text"],
        },
    },
    {
        type: "function",
        name: "drag",
        description: "Drag the map, an object or its resize handle. All coordinates use 0..1000.",
        parameters: {
            type: "object",
            properties: { ...position, toX: position.x, toY: position.y },
            required: ["x", "y", "toX", "toY"],
        },
    },
    {
        type: "function",
        name: "scroll",
        description: "Scroll the visible list down (positive) or up (negative), in pixels.",
        parameters: { type: "object", properties: { dy: { type: "number" } }, required: ["dy"] },
    },
];

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Point = { x: number; y: number };

export interface SceneStepTiming {
    cursorMs: number;
    actionMs: number;
    captureMs: number;
    totalMs: number;
}

export function createSceneDriver(root: HTMLElement, cursor: HTMLElement, refresh: () => Promise<void>, zh = true) {
    let epoch = 0;
    let queue = Promise.resolve();
    let last: Point = { x: 470, y: 270 };
    let hide: number;
    const badge = cursor.querySelector("b");
    function setBadge(tag?: string) {
        if (badge) badge.textContent = tag ? `OpenDive · ${tag}` : "OpenDive";
    }
    function cancel() {
        epoch++;
        clearTimeout(hide);
        cursor.style.opacity = "0";
        setBadge();
    }
    function controls() {
        const bounds = root.getBoundingClientRect();
        return Array.from(root.querySelectorAll<HTMLElement>("button,input,[data-drag]")).filter((el) => {
            const rect = el.getBoundingClientRect();
            const x = rect.left + rect.width / 2,
                y = rect.top + rect.height / 2;
            if (
                !rect.width ||
                !rect.height ||
                el.matches(":disabled") ||
                x < bounds.left ||
                y < bounds.top ||
                x > bounds.right ||
                y > bounds.bottom
            )
                return false;
            return el.contains(document.elementFromPoint(x, y));
        });
    }
    const nameOf = (el: HTMLElement) => el.getAttribute("aria-label") || el.innerText.trim();
    async function perform(name: string, args: Record<string, unknown>, version: number) {
        const tTotal0 = performance.now();
        function check() {
            if (version !== epoch || !root.isConnected) throw Error("Action cancelled");
        }
        check();
        if (!sceneTools.some((tool) => tool.name === name)) throw Error("Unknown tool");
        // The chat sits below the example on narrow screens. Bring it back into view
        // before hit testing, without scrolling the hotel's internal results list.
        const panel = root.parentElement?.parentElement;
        const rect = panel?.getBoundingClientRect();
        if (rect && (rect.top < 56 || rect.bottom > window.innerHeight)) {
            panel?.scrollIntoView({ block: "center", behavior: "instant" });
        }
        const bounds = root.getBoundingClientRect();
        const scale = bounds.width / 960;
        if (!scale) throw Error("Page not visible");
        const center = (el: HTMLElement) => {
            const r = el.getBoundingClientRect();
            return { x: (r.left + r.width / 2 - bounds.left) / scale, y: (r.top + r.height / 2 - bounds.top) / scale };
        };
        const point = (x: unknown, y: unknown) => {
            if (typeof x !== "number" || typeof y !== "number" || !(x >= 0 && x < 1000 && y >= 0 && y < 1000))
                throw Error("Expected x,y within the page (0..999)");
            return { x: x * 0.96, y: y * 0.54 };
        };
        const at = (p: Point) => document.elementFromPoint(bounds.left + p.x * scale, bounds.top + p.y * scale);
        const selector = name === "type_text" ? "input" : name === "drag" ? "[data-drag]" : "button,input,[data-drag]";
        const label = String(args.label ?? "")
            .trim()
            .toLowerCase();
        let el: HTMLElement | null;
        let p: Point;
        if (name === "scroll") {
            el = root.querySelector("[data-scroll]");
            if (!el || typeof args.dy !== "number" || !Number.isFinite(args.dy)) throw Error("No list or invalid dy");
            p = center(el);
        } else if (label && name !== "drag") {
            const options = controls().filter((node) => node.matches(selector));
            const exact = options.filter((node) => nameOf(node).toLowerCase() === label);
            let matches = exact.length ? exact : options.filter((node) => nameOf(node).toLowerCase().includes(label));
            if (matches.length > 1) {
                const foreground = matches.filter((node) => node.closest(".od-price, .od-detail, .od-preview-bar"));
                if (foreground.length === 1) matches = foreground;
            }
            if (matches.length === 0) throw Error(`Control not found: ${label}`);
            if (matches.length > 1) throw Error(`Multiple controls match: ${label}`);
            el = matches[0]!;
            p = center(el);
        } else {
            p = point(args.x, args.y);
            el = at(p)?.closest<HTMLElement>(selector) ?? null;
        }
        if (!el || !root.contains(el) || !el.contains(at(p)) || el.matches(":disabled"))
            throw Error("No active target here");
        const target = el;
        async function move(end: Point, duration: number, drag = false) {
            const start = last;
            const t0 = performance.now();
            cursor.style.opacity = "1";
            for (;;) {
                check();
                const t = Math.min(1, (performance.now() - t0) / duration);
                const k = t * t * (3 - 2 * t);
                last = { x: start.x + (end.x - start.x) * k, y: start.y + (end.y - start.y) * k };
                cursor.style.transform = "translate(" + last.x + "px," + last.y + "px)";
                cursor.dataset.flipX = last.x > 800 ? "true" : "";
                cursor.dataset.flipY = last.y > 475 ? "true" : "";
                if (drag) pointer("pointermove", last);
                if (t >= 1) break;
                await pause(16);
            }
        }
        function pointer(type: string, pos: Point) {
            target.dispatchEvent(
                new PointerEvent(type, {
                    bubbles: true,
                    pointerId: 99,
                    clientX: bounds.left + pos.x * scale,
                    clientY: bounds.top + pos.y * scale,
                    buttons: type === "pointerup" ? 0 : 1,
                }),
            );
        }
        clearTimeout(hide);
        const actionTag =
            name === "type_text"
                ? zh
                    ? "输入"
                    : "Type"
                : name === "drag"
                  ? zh
                      ? "拖动"
                      : "Drag"
                  : name === "scroll"
                    ? zh
                        ? "滚动"
                        : "Scroll"
                    : zh
                      ? "点击"
                      : "Click";
        setBadge(actionTag);
        const tCursor0 = performance.now();
        await move(p, 150);
        const cursorMs = Math.round(performance.now() - tCursor0);
        check();
        if (!target.isConnected || !target.contains(at(p))) throw Error("Target moved. Inspect the new frame.");
        cursor.firstElementChild?.animate(
            [
                { transform: "scale(.3)", opacity: 1 },
                { transform: "scale(2.1)", opacity: 0 },
            ],
            360,
        );
        const targetName = name === "scroll" ? "list" : nameOf(target);
        const tAction0 = performance.now();
        if (name === "drag") {
            const end = point(args.toX, args.toY);
            pointer("pointerdown", p);
            try {
                await move(end, 320, true);
                pointer("pointerup", end);
            } finally {
                pointer("pointercancel", last);
            }
        } else if (name === "scroll") {
            target.scrollBy({ top: Math.max(-540, Math.min(540, Number(args.dy))), behavior: "instant" });
        } else if (name === "type_text" && target instanceof HTMLInputElement) {
            if (typeof args.text !== "string" || args.text.length > 80) throw Error("Expected up to 80 characters");
            if (target.type === "number" && (!args.text.trim() || !Number.isFinite(Number(args.text))))
                throw Error("Invalid number");
            target.focus({ preventScroll: true });
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(target, args.text);
            target.dispatchEvent(new Event("input", { bubbles: true }));
            target.dispatchEvent(new Event("change", { bubbles: true }));
            target.blur();
        } else if (target.hasAttribute("data-drag")) {
            pointer("pointerdown", p);
            pointer("pointerup", p);
        } else target.click();
        await pause(35);
        const actionMs = Math.round(performance.now() - tAction0);
        check();
        const tCapture0 = performance.now();
        await refresh();
        const captureMs = Math.round(performance.now() - tCapture0);
        check();
        const _timing: SceneStepTiming = {
            cursorMs,
            actionMs,
            captureMs,
            totalMs: Math.round(performance.now() - tTotal0),
        };
        return { ok: true, target: targetName, _timing };
    }
    return {
        cancel,
        run(name: string, args: Record<string, unknown>) {
            const version = epoch;
            const result = queue
                .then(() => perform(name, args, version))
                .catch((e: Error) => ({ error: e.message }))
                .then((result) => {
                    hide = window.setTimeout(() => {
                        cursor.style.opacity = "0";
                        setBadge();
                    }, 900);
                    return {
                        ...result,
                        visible:
                            version === epoch
                                ? controls()
                                      .map(
                                          (el) =>
                                              nameOf(el) +
                                              (el.getAttribute("aria-pressed") === "true" ? " (active)" : ""),
                                      )
                                      .filter(Boolean)
                                      .slice(0, 80)
                                : [],
                    };
                });
            queue = result.then(() => {});
            return result;
        },
    };
}
