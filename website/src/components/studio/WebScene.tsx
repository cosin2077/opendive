import { memo, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { captureScene } from "./capture-scene";
import { HotelMap } from "./HotelMap";
import { PosterEditor } from "./PosterEditor";
import { createSceneDriver } from "./scene-tools";
import "./scenes.css";

export type WebDriver = ReturnType<typeof createSceneDriver>;

export const WebScene = memo(function WebScene({
    mode,
    zh,
    driver,
    source,
    onError,
}: {
    mode: "hotel" | "poster";
    zh: boolean;
    driver: RefObject<WebDriver | null>;
    source: RefObject<HTMLCanvasElement | null>;
    onError: () => void;
}) {
    const page = useRef<HTMLDivElement>(null);
    const cursor = useRef<HTMLDivElement>(null);
    const viewport = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    useLayoutEffect(() => {
        const host = viewport.current!,
            root = page.current!,
            canvas = source.current!;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        const resize = new ResizeObserver(() => setScale(host.clientWidth / 960));
        resize.observe(host);
        let stopped = false,
            dirty = false,
            pending: Promise<void> | undefined;
        // Render just the isolated example. Never include chat, keys, or the cursor overlay.
        function refresh(): Promise<void> {
            clearTimeout(timer);
            dirty = true;
            if (!pending)
                pending = (async () => {
                    while (dirty && !stopped) {
                        dirty = false;
                        const image = await captureScene(root);
                        if (!stopped) ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                    }
                })().finally(() => {
                    pending = undefined;
                });
            return pending;
        }
        let timer = 0;
        function schedule() {
            clearTimeout(timer);
            timer = window.setTimeout(
                () =>
                    void refresh().catch(() => {
                        if (!stopped) onError();
                    }),
                55,
            );
        }
        const observer = new MutationObserver(schedule);
        observer.observe(root, { subtree: true, attributes: true, childList: true, characterData: true });
        root.addEventListener("scroll", schedule, true);
        root.addEventListener("load", schedule, true);
        root.addEventListener("input", schedule);
        driver.current = createSceneDriver(root, cursor.current!, refresh, zh);
        schedule();
        return () => {
            stopped = true;
            clearTimeout(timer);
            driver.current?.cancel();
            driver.current = null;
            root.removeEventListener("scroll", schedule, true);
            root.removeEventListener("load", schedule, true);
            root.removeEventListener("input", schedule);
            observer.disconnect();
            resize.disconnect();
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        };
    }, [driver, source, onError, zh]);
    return (
        <div
            ref={viewport}
            className="od-viewport"
            onPointerDownCapture={(e) => {
                if (e.isTrusted) driver.current?.cancel();
            }}
            onKeyDownCapture={() => driver.current?.cancel()}
            onWheelCapture={() => driver.current?.cancel()}
        >
            <div className="od-scale" style={{ transform: "scale(" + scale + ")" }}>
                <div className="od-page-root" ref={page}>
                    {mode === "hotel" ? <HotelMap zh={zh} /> : <PosterEditor zh={zh} />}
                </div>
                <div ref={cursor} className="od-ai" aria-hidden="true">
                    <i />
                    <svg width="26" height="29" viewBox="0 0 26 29">
                        <path
                            d="M2 2L23 16L13 17L8 26Z"
                            fill="#7047ef"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinejoin="round"
                        />
                    </svg>
                    <b>OpenDive</b>
                </div>
            </div>
        </div>
    );
});
