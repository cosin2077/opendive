import { useRef, useState, type PointerEvent } from "react";
import {
    AlignHorizontalJustifyCenter,
    AlignHorizontalJustifyStart,
    AlignHorizontalJustifyEnd,
    Eye,
    EyeOff,
    Image,
    Layers,
    Minus,
    Plus,
    Redo2,
    Undo2,
    Type,
    Palette,
    ArrowUp,
    ArrowDown,
    Square,
} from "lucide-react";

const colors = [
    ["#ffffff", "白色", "White"],
    ["#163631", "墨绿", "Forest"],
    ["#212635", "黑色", "Ink"],
    ["#1659e5", "蓝色", "Blue"],
    ["#233498", "深蓝", "Navy"],
    ["#c4f876", "青柠", "Lime"],
    ["#ffbd50", "橙色", "Orange"],
    ["#f5676b", "珊瑚红", "Coral"],
] as const;
const first = [
    { id: "photo", x: 0, y: 0, w: 360, h: 432, color: "#14241d", size: 0, text: "10", hidden: false },
    { id: "badge", x: 26, y: 25, w: 147, h: 29, color: "#c4f876", size: 12, text: "N° 04   /   ALPINE", hidden: false },
    { id: "title", x: 16, y: 208, w: 300, h: 80, color: "#ffffff", size: 65, text: "Wild Alps", hidden: false },
    {
        id: "subtitle",
        x: 27,
        y: 295,
        w: 300,
        h: 30,
        color: "#ffffff",
        size: 15,
        text: "A FIELD GUIDE TO THE DOLOMITES",
        hidden: false,
    },
    { id: "button", x: 26, y: 359, w: 156, h: 45, color: "#c4f876", size: 15, text: "Explore   ↗", hidden: false },
];
type Layer = (typeof first)[number];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const labels: Record<string, string[]> = {
    photo: ["背景图", "Photo"],
    badge: ["标签", "Badge"],
    title: ["标题", "Title"],
    subtitle: ["副标题", "Subtitle"],
    button: ["按钮", "Button"],
};
export function PosterEditor({ zh }: { zh: boolean }) {
    const [history, setHistory] = useState([first]);
    const [index, setIndex] = useState(0);
    const [id, select] = useState("title");
    const [zoom, setZoom] = useState(1);
    const [preview, setPreview] = useState(false);
    const [exported, setExported] = useState(false);
    const [draft, setDraft] = useState<Layer>();
    const layers = history[index]!;
    const current = layers.find((l) => l.id === id)!;
    const item = draft ?? current;
    const label = (key: string) => labels[key]![zh ? 0 : 1];
    const drag = useRef<
        { start: Layer; x: number; y: number; scale: number; resize: boolean; last: Layer; pointer: number } | undefined
    >(undefined);
    const art = useRef<HTMLDivElement>(null);
    function save(next: Layer[]) {
        const updated = [...history.slice(0, index + 1), next].slice(-60);
        setHistory(updated);
        setIndex(updated.length - 1);
    }
    function edit(change: Partial<Layer>, key = id) {
        save(layers.map((l) => (l.id === key ? { ...l, ...change } : l)));
    }
    function start(e: PointerEvent<HTMLDivElement>, l: Layer, resize = false) {
        e.stopPropagation();
        select(l.id);
        if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
            x: e.clientX,
            y: e.clientY,
            start: l,
            last: l,
            resize,
            scale: art.current!.getBoundingClientRect().width / 360,
            pointer: e.pointerId,
        };
    }
    function move(e: PointerEvent<HTMLDivElement>) {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        const x = Math.round((e.clientX - d.x) / d.scale),
            y = Math.round((e.clientY - d.y) / d.scale);
        const l = d.start;
        d.last = d.resize
            ? { ...l, w: clamp(l.w + x, 40, 720), h: clamp(l.h + y, 18, 864) }
            : { ...l, x: clamp(l.x + x, 24 - l.w, 336), y: clamp(l.y + y, 16 - l.h, 416) };
        setDraft(d.last);
    }
    function finish(cancel = false) {
        const d = drag.current;
        drag.current = undefined;
        setDraft(undefined);
        if (d && !cancel && d.last !== d.start) edit(d.last, d.start.id);
    }
    function reorder(by: number) {
        const n = layers.indexOf(current);
        const next = layers.slice();
        next.splice(n, 1);
        next.splice(n + by, 0, current);
        save(next);
    }
    const names = zh ? ["左对齐", "水平居中", "右对齐"] : ["Align left", "Center", "Align right"];
    return (
        <div className="od-editor">
            <header>
                <span>
                    <Palette size={19} /> Forma
                </span>
                <button disabled={!index} aria-label={zh ? "撤销" : "Undo"} onClick={() => setIndex(index - 1)}>
                    <Undo2 />
                </button>
                <button
                    disabled={index === history.length - 1}
                    aria-label={zh ? "重做" : "Redo"}
                    onClick={() => setIndex(index + 1)}
                >
                    <Redo2 />
                </button>
                <b>{zh ? "旅行海报" : "Travel poster"} / Alpine 04</b>
                <button aria-label={zh ? "缩小" : "Zoom out"} onClick={() => setZoom(Math.max(0.6, zoom - 0.1))}>
                    <Minus />
                </button>
                {Math.round(zoom * 100)}%
                <button aria-label={zh ? "放大" : "Zoom in"} onClick={() => setZoom(Math.min(1.5, zoom + 0.1))}>
                    <Plus />
                </button>
                <button
                    className="od-preview"
                    onClick={() => {
                        setPreview(!preview);
                        setExported(false);
                    }}
                >
                    {preview ? (zh ? "返回编辑" : "Edit") : zh ? "预览" : "Preview"}
                </button>
            </header>
            <aside>
                <h4>
                    <Layers size={15} />
                    {zh ? "图层" : "Layers"} <small>{layers.length}</small>
                </h4>
                {[...layers].reverse().map((l) => (
                    <div key={l.id} className="od-layer" data-active={id === l.id}>
                        <button
                            aria-label={label(l.id)}
                            onClick={() => {
                                select(l.id);
                                setPreview(false);
                            }}
                        >
                            {l.id === "photo" ? (
                                <Image />
                            ) : l.id === "button" || l.id === "badge" ? (
                                <Square />
                            ) : (
                                <Type />
                            )}
                            {label(l.id)}
                        </button>
                        <button
                            aria-label={(l.hidden ? (zh ? "显示 " : "Show ") : zh ? "隐藏 " : "Hide ") + label(l.id)}
                            onClick={() => edit({ hidden: !l.hidden }, l.id)}
                        >
                            {l.hidden ? <EyeOff /> : <Eye />}
                        </button>
                    </div>
                ))}
                <h4>{zh ? "更换照片" : "Change photo"}</h4>
                <div className="od-photos">
                    {["10", "9", "11"].map((key, i) => (
                        <button
                            key={key}
                            aria-label={(zh ? ["湖泊", "山谷", "公路"] : ["Lake", "Valley", "Road"])[i]}
                            onClick={() => edit({ text: key, hidden: false }, "photo")}
                        >
                            <img alt="" src={"/scenes/" + key + ".jpg"} />
                        </button>
                    ))}
                </div>
            </aside>
            <div className="od-desk" data-scroll="">
                {preview && (
                    <div className="od-preview-bar" data-preview-bar="true">
                        <span>{zh ? "成品预览 · 1080 × 1296 px" : "Final preview · 1080 × 1296 px"}</span>
                        {exported ? (
                            <b className="od-exported">{zh ? "✓ 已生成 PNG 预览" : "✓ PNG preview ready"}</b>
                        ) : (
                            <button className="od-export-btn" onClick={() => setExported(true)}>
                                {zh ? "导出成品" : "Export PNG"}
                            </button>
                        )}
                    </div>
                )}
                <div className="od-page" style={{ width: 360 * zoom, height: 432 * zoom }}>
                    <div
                        ref={art}
                        className="od-art"
                        style={{ transform: "scale(" + zoom + ")" }}
                        onPointerMove={move}
                        onPointerUp={() => finish()}
                        onPointerCancel={() => finish(true)}
                    >
                        {layers.map((original) => {
                            const l = original.id === draft?.id ? draft : original;
                            if (l.hidden) return null;
                            const chip = l.id === "button" || l.id === "badge";
                            return (
                                <div
                                    key={l.id}
                                    data-drag=""
                                    aria-label={(zh ? "画布 " : "Canvas ") + label(l.id)}
                                    className={"od-object od-" + l.id}
                                    data-selected={!preview && id === l.id}
                                    onPointerDown={(e) => start(e, l)}
                                    style={{
                                        left: l.x,
                                        top: l.y,
                                        width: l.w,
                                        height: l.h,
                                        fontSize: l.size,
                                        color: chip
                                            ? ["#1659e5", "#233498", "#163631", "#212635"].includes(l.color)
                                                ? "white"
                                                : "#172c21"
                                            : l.color,
                                        background: chip ? l.color : undefined,
                                    }}
                                >
                                    {l.id === "photo" ? (
                                        <>
                                            <img draggable={false} alt="" src={"/scenes/" + l.text + ".jpg"} />
                                            <div className="od-shade" />
                                        </>
                                    ) : (
                                        <span>{l.text}</span>
                                    )}
                                    {!preview && id === l.id && (
                                        <div
                                            data-drag=""
                                            aria-label={zh ? "缩放手柄" : "Resize handle"}
                                            className="od-handle"
                                            onPointerDown={(e) => start(e, l, true)}
                                        />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
            <aside className="od-props">
                <h4>
                    {label(id)} · {zh ? "属性" : "Properties"}
                </h4>
                <div className="od-align">
                    {[AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd].map(
                        (Icon, i) => (
                            <button
                                aria-label={names[i]}
                                key={i}
                                onClick={() => edit({ x: Math.round(((360 - item.w) * i) / 2) })}
                            >
                                <Icon />
                            </button>
                        ),
                    )}
                    <button
                        aria-label={zh ? "上移一层" : "Raise"}
                        disabled={layers.at(-1) === current}
                        onClick={() => reorder(1)}
                    >
                        <ArrowUp />
                    </button>
                    <button
                        aria-label={zh ? "下移一层" : "Lower"}
                        disabled={layers[0] === current}
                        onClick={() => reorder(-1)}
                    >
                        <ArrowDown />
                    </button>
                </div>
                <div className="od-geometry">
                    {(["x", "y", "w", "h"] as const).map((key) => (
                        <label key={key}>
                            {key.toUpperCase()}
                            <input
                                aria-label={key.toUpperCase()}
                                type="number"
                                key={id + key + item[key]}
                                defaultValue={item[key]}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") e.currentTarget.blur();
                                }}
                                onBlur={(e) => {
                                    if (e.target.value !== "" && Number(e.target.value) !== item[key])
                                        edit({
                                            [key]: clamp(
                                                Number(e.target.value),
                                                key === "x" || key === "y" ? -360 : 10,
                                                864,
                                            ),
                                        });
                                }}
                            />
                        </label>
                    ))}
                </div>
                {id !== "photo" && (
                    <>
                        <h4>{zh ? "文字" : "Text"}</h4>
                        <input
                            className="od-caption"
                            aria-label={zh ? "文字" : "Text"}
                            maxLength={60}
                            value={item.text}
                            onChange={(e) => edit({ text: e.target.value.slice(0, 60) })}
                        />
                        <div className="od-size">
                            {zh ? "字号" : "Size"}
                            <button
                                aria-label={zh ? "减小字号" : "Smaller"}
                                onClick={() => edit({ size: Math.max(8, item.size - 2) })}
                            >
                                <Minus />
                            </button>
                            {item.size}
                            <button
                                aria-label={zh ? "增大字号" : "Larger"}
                                onClick={() => edit({ size: Math.min(110, item.size + 2) })}
                            >
                                <Plus />
                            </button>
                        </div>
                        <h4>
                            {zh ? "填充颜色" : "Fill"} <small>{item.color.toUpperCase()}</small>
                        </h4>
                        <div className="od-palette">
                            {colors.map(([color, cn, en]) => (
                                <button
                                    key={color}
                                    aria-pressed={item.color === color}
                                    aria-label={zh ? cn : en}
                                    title={zh ? cn : en}
                                    style={{ background: color }}
                                    onClick={() => edit({ color })}
                                />
                            ))}
                        </div>
                    </>
                )}
            </aside>
        </div>
    );
}
