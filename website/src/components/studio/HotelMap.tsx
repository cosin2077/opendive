import { useRef, useState, type PointerEvent } from "react";
import {
    BedDouble,
    CheckCircle2,
    ChevronDown,
    Coffee,
    Heart,
    MapPin,
    Minus,
    Plus,
    Search,
    Star,
    X,
    LocateFixed,
    TrainFront,
} from "lucide-react";

const properties = [
    // [zhName, enName, price, rating, mtrMin, photoIdx, mapX, mapY, seaView, breakfast]
    ["海岸行馆", "Coast House", 980, 4.8, 3, 0, 325, 315, true, true],
    ["映湾酒店", "Baylight Hotel", 1280, 4.9, 2, 2, 405, 326, true, true],
    ["柚木居", "Teak Studios", 720, 4.5, 6, 1, 396, 254, false, false],
    ["九龙花园", "Kowloon Garden", 850, 4.6, 4, 7, 315, 186, false, true],
    ["海港阁", "Harbour Loft", 1480, 4.8, 4, 5, 452, 276, true, false],
    ["弥敦公寓", "Nathan Suites", 690, 4.3, 5, 4, 375, 137, false, false],
    ["漾日酒店", "Daybreak", 1120, 4.7, 8, 6, 496, 202, false, true],
    ["橙光旅舍", "Amber Rooms", 560, 4.2, 9, 1, 288, 118, false, false],
    ["天际客栈", "Skyline Inn", 940, 4.7, 6, 7, 442, 159, false, true],
    ["星海南岸", "South Pier", 1780, 4.9, 3, 0, 537, 245, true, true],
    ["西岸小筑", "Westside", 880, 4.6, 7, 5, 236, 205, true, false],
    ["都会酒店", "Metro Hotel", 780, 4.4, 2, 2, 558, 110, false, true],
] as const;
type Hotel = (typeof properties)[number];
const places = [
    [342, 221, "九龙公园", "Kowloon Park"],
    [389, 288, "尖沙咀", "Tsim Sha Tsui"],
    [389, 390, "维多利亚港", "Victoria Harbour"],
    [360, 165, "佐敦", "Jordan"],
    [492, 235, "红磡", "Hung Hom"],
    [300, 260, "海港城", "Harbour City"],
    [246, 145, "西九龙", "West Kowloon"],
    [489, 131, "京士柏", "King’s Park"],
    [405, 207, "天文台道", "Observatory Rd"],
    [515, 468, "湾仔", "Wan Chai"],
] as const;

export function HotelMap({ zh }: { zh: boolean }) {
    const [max, setMax] = useState(2000);
    const [rating, setRating] = useState(false);
    const [sea, setSea] = useState(false);
    const [metro, setMetro] = useState(false);
    const [breakfast, setBreakfast] = useState(false);
    const [savedOnly, setSavedOnly] = useState(false);
    const [saved, setSaved] = useState<string[]>([]);
    const [sort, setSort] = useState(0);
    const [nights, setNights] = useState(2);
    const [query, setQuery] = useState("");
    const [selected, select] = useState<Hotel>();
    const [roomTier, setRoomTier] = useState<"standard" | "deluxe">("standard");
    const [guestNote, setGuestNote] = useState("");
    const [confirmed, setConfirmed] = useState<{ hotel: string; tier: "standard" | "deluxe"; note: string; total: number; nights: number } | null>(null);
    const [price, setPrice] = useState(false);
    const [hover, setHover] = useState<Hotel>();
    const [zoom, setZoom] = useState(1.34);
    const [center, pan] = useState([385, 250]);
    const drag = useRef<number[]>([]);
    const list = useRef<HTMLDivElement>(null);
    const title = (h: Hotel) => h[zh ? 0 : 1];
    const photo = (h: Hotel) => "/scenes/" + h[5] + ".jpg";
    const results = properties.filter(
        (h) =>
            h[2] <= max &&
            (!rating || h[3] >= 4.5) &&
            (!sea || h[8]) &&
            (!metro || h[4] <= 5) &&
            (!breakfast || h[9]) &&
            (!savedOnly || saved.includes(h[1])) &&
            (h[0] + " " + h[1]).toLowerCase().includes(query.trim().toLowerCase()),
    );
    if (sort) results.sort((a, b) => (sort === 1 ? a[2] - b[2] : b[3] - a[3] || a[2] - b[2]));
    const active = selected && results.includes(selected) ? selected : undefined;
    function open(h: Hotel) {
        if (selected !== h) {
            setRoomTier("standard");
            setConfirmed(null);
        }
        select(h);
        setPrice(false);
        pan([h[6], h[7]]);
        const i = results.indexOf(h);
        if (list.current) list.current.scrollTop = Math.max(0, i * 132 - 12);
    }
    function heart(h: Hotel) {
        const on = saved.includes(h[1]);
        return (
            <button
                aria-pressed={on}
                aria-label={(on ? (zh ? "已收藏 " : "Saved ") : zh ? "收藏 " : "Save ") + title(h)}
                className="od-fav"
                onClick={() => setSaved(on ? saved.filter((id) => id !== h[1]) : [...saved, h[1]])}
            >
                <Heart size={16} color={on ? "#ed4864" : "#273041"} fill={on ? "#ed4864" : "none"} />
            </button>
        );
    }
    const filters = [
        [rating, setRating, "4.5+"],
        [sea, setSea, zh ? "海景" : "Sea view"],
        [metro, setMetro, zh ? "地铁 5 分钟内" : "MTR ≤ 5 min"],
        [breakfast, setBreakfast, zh ? "含早餐" : "Breakfast"],
        [savedOnly, setSavedOnly, (zh ? "收藏 " : "Saved ") + saved.length],
    ] as const;
    function move(e: PointerEvent<HTMLDivElement>) {
        const [id, x, y, cx, cy] = drag.current;
        if (e.pointerId !== id) return;
        const scale = (e.currentTarget.getBoundingClientRect().width / 552) * zoom;
        pan([cx - (e.clientX - x) / scale, cy - (e.clientY - y) / scale]);
    }
    const px = Math.max(276 / zoom, Math.min(750 - 276 / zoom, center[0]));
    const py = Math.max(216 / zoom, Math.min(540 - 216 / zoom, center[1]));
    const position = (x: number, y: number) => ({ left: 276 + (x - px) * zoom, top: 216 + (y - py) * zoom });
    const activeNightly = active ? active[2] + (roomTier === "deluxe" ? 180 : 0) : 0;
    const activeTotal = activeNightly * nights;
    return (
        <div className="od-stays">
            <header>
                <b>
                    <BedDouble size={22} /> Harbourstay
                </b>
                <span>
                    <MapPin size={15} />
                    {zh ? "香港 · 九龙" : "Kowloon, Hong Kong"}
                </span>
                <label>
                    <Search size={16} />
                    <input
                        aria-label={zh ? "搜索酒店" : "Search hotels"}
                        value={query}
                        maxLength={45}
                        placeholder={zh ? "搜索酒店" : "Search hotels"}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            select(undefined);
                        }}
                    />
                </label>
                <button
                    className="od-nights"
                    aria-label={zh ? "切换入住晚数" : "Switch nights"}
                    onClick={() => setNights((n) => (n >= 3 ? 1 : n + 1))}
                >
                    {zh ? `12/20–22 · ${nights} 晚` : `Dec 20–22 · ${nights}N`}
                </button>
                <span>{zh ? "模拟房源" : "Demo listings"}</span>
            </header>
            <div className="od-filters">
                <button aria-pressed={max !== 2000} onClick={() => setPrice(!price)}>
                    {zh ? "价格" : "Price"} · HK${max}
                    <ChevronDown size={14} />
                </button>
                {filters.map(([on, set, text]) => (
                    <button
                        key={text}
                        aria-pressed={on}
                        onClick={() => {
                            set(!on);
                            setPrice(false);
                            select(undefined);
                        }}
                    >
                        {text}
                    </button>
                ))}
                <button
                    onClick={() => {
                        setMax(2000);
                        setSea(false);
                        setRating(false);
                        setMetro(false);
                        setBreakfast(false);
                        setSavedOnly(false);
                        setQuery("");
                        setPrice(false);
                        setSort(0);
                        setConfirmed(null);
                        setGuestNote("");
                        select(undefined);
                    }}
                >
                    {zh ? "清空筛选" : "Clear filters"}
                </button>
                {price && (
                    <div className="od-price">
                        <strong>
                            {zh ? "每晚预算上限" : "Maximum nightly rate"} · HK${max}
                        </strong>
                        <input
                            aria-label={zh ? "最高价" : "Maximum"}
                            type="range"
                            min="500"
                            max="2000"
                            step="50"
                            value={max}
                            onChange={(e) => setMax(Number(e.target.value))}
                        />
                        <div>
                            {[800, 1000, 1500, 2000].map((v) => (
                                <button
                                    key={v}
                                    onClick={() => {
                                        setMax(v);
                                        setPrice(false);
                                    }}
                                >
                                    {v}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>
            <div className="od-results">
                <div className="od-summary">
                    <b>
                        {results.length} {zh ? "家酒店" : "stays"}
                    </b>
                    <div className="od-sort-tabs">
                        {(zh ? ["推荐", "低价", "高分"] : ["Featured", "Lowest", "Top rated"]).map((lbl, idx) => (
                            <button
                                key={lbl}
                                aria-pressed={sort === idx}
                                onClick={() => setSort(idx)}
                            >
                                {lbl}
                            </button>
                        ))}
                    </div>
                </div>
                <div data-scroll="" ref={list} className="od-list">
                    {!results.length && (
                        <p>{zh ? "没有匹配房源，请放宽筛选。" : "No matches. Try clearing filters."}</p>
                    )}
                    {results.map((h) => (
                        <div
                            key={h[1]}
                            className="od-hotel"
                            onMouseEnter={() => setHover(h)}
                            onMouseLeave={() => setHover(undefined)}
                        >
                            <button
                                className="od-card"
                                aria-label={title(h)}
                                aria-pressed={active === h}
                                onClick={() => open(h)}
                            >
                                <img src={photo(h)} alt="" />
                                <span>
                                    <strong>{title(h)}</strong>
                                    <small>
                                        <Star size={12} fill="#f3a229" color="#f3a229" /> {h[3]} ·{" "}
                                        {h[8]
                                            ? zh
                                                ? "海景双人间"
                                                : "Harbour double"
                                            : zh
                                              ? "市景双人间"
                                              : "City double"}
                                    </small>
                                    <small>
                                        <TrainFront size={12} /> {zh ? "地铁步行" : "MTR"} {h[4]} {zh ? "分钟" : "min"}
                                        {h[9] && (
                                            <>
                                                {" · "}
                                                <Coffee size={11} /> {zh ? "含早" : "Bfast"}
                                            </>
                                        )}
                                    </small>
                                    <b>
                                        HK${h[2]} <small>/ {zh ? "晚" : "night"}</small>
                                    </b>
                                </span>
                            </button>
                            {heart(h)}
                        </div>
                    ))}
                </div>
            </div>
            <div className="od-map">
                <div
                    className="od-terrain"
                    data-drag=""
                    aria-label={zh ? "地图" : "Map"}
                    onPointerDown={(e) => {
                        if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
                        drag.current = [e.pointerId, e.clientX, e.clientY, px, py];
                        setPrice(false);
                    }}
                    onPointerMove={move}
                    onPointerUp={() => (drag.current = [])}
                    onPointerCancel={() => (drag.current = [])}
                >
                    <img
                        alt=""
                        draggable={false}
                        src="/scenes/harbour.webp"
                        style={{ ...position(0, 0), width: 750 * zoom, height: 540 * zoom }}
                    />
                    {places.map(([x, y, cn, en]) => (
                        <span key={en} style={position(x, y)}>
                            {zh ? cn : en}
                        </span>
                    ))}
                </div>
                {results
                    .filter((h) => {
                        const { left, top } = position(h[6], h[7]);
                        return left > 35 && left < 517 && !(left > 466 && top < 140) && top > 15 && top < 417;
                    })
                    .map((h) => (
                        <button
                            className="od-pin"
                            aria-label={"HK$" + h[2]}
                            key={h[1]}
                            style={position(h[6], h[7])}
                            aria-pressed={h === active || h === hover}
                            onClick={() => open(h)}
                        >
                            HK${h[2]}
                        </button>
                    ))}
                <div className="od-zoom">
                    <button aria-label={zh ? "放大" : "Zoom in"} onClick={() => setZoom(Math.min(3.2, zoom * 1.25))}>
                        <Plus />
                    </button>
                    <button aria-label={zh ? "缩小" : "Zoom out"} onClick={() => setZoom(Math.max(0.84, zoom / 1.25))}>
                        <Minus />
                    </button>
                    <button
                        aria-label={zh ? "重置地图" : "Recenter"}
                        onClick={() => {
                            pan([385, 250]);
                            setZoom(1.34);
                            select(undefined);
                        }}
                    >
                        <LocateFixed />
                    </button>
                </div>
                {active && (
                    <div className="od-detail">
                        <div className="od-detail-top">
                            <img src={photo(active)} alt="" />
                            <div className="od-detail-meta">
                                <strong>
                                    {title(active)} · ★ {active[3]}
                                </strong>
                                <p>
                                    {active[8] ? (zh ? "维港海景" : "Harbour view") : zh ? "城市景观" : "City view"} ·{" "}
                                    {zh ? "地铁步行" : "MTR"} {active[4]} {zh ? "分钟" : "min"}
                                    {active[9] ? (zh ? " · 含双早" : " · Breakfast") : ""}
                                </p>
                                <div className="od-tiers">
                                    <button
                                        aria-pressed={roomTier === "standard"}
                                        onClick={() => {
                                            setRoomTier("standard");
                                            setConfirmed(null);
                                        }}
                                    >
                                        {zh ? "标准双人房" : "Standard double"}
                                    </button>
                                    <button
                                        aria-pressed={roomTier === "deluxe"}
                                        onClick={() => {
                                            setRoomTier("deluxe");
                                            setConfirmed(null);
                                        }}
                                    >
                                        {zh ? "高层海景房 +180" : "High-floor sea view +180"}
                                    </button>
                                </div>
                            </div>
                            <button
                                className="od-detail-close"
                                aria-label={zh ? "关闭详情" : "Close details"}
                                onClick={() => select(undefined)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        {confirmed && confirmed.hotel === active[1] ? (
                            <div className="od-confirmed" data-confirmed="true">
                                <CheckCircle2 size={16} />
                                <span>
                                    {zh
                                        ? `模拟行程单已确认 · ${title(active)} · ${confirmed.tier === "deluxe" ? "高层海景房" : "标准双人房"} · ${confirmed.nights}晚 HK$${confirmed.total}`
                                        : `Demo itinerary confirmed · ${title(active)} · ${confirmed.tier === "deluxe" ? "High-floor" : "Standard"} · ${confirmed.nights}N HK$${confirmed.total}`}
                                    {confirmed.note ? (zh ? ` · 备注：${confirmed.note}` : ` · Note: ${confirmed.note}`) : ""}
                                </span>
                                <button onClick={() => setConfirmed(null)}>{zh ? "修改方案" : "Edit"}</button>
                            </div>
                        ) : (
                            <div className="od-detail-book">
                                <input
                                    aria-label={zh ? "入住备注" : "Guest note"}
                                    value={guestNote}
                                    maxLength={50}
                                    placeholder={zh ? "入住备注（如：尽量安排高层）" : "Guest note (e.g. High floor)"}
                                    onChange={(e) => setGuestNote(e.target.value)}
                                />
                                <b>
                                    HK${activeTotal} <small>({nights}{zh ? "晚" : "N"})</small>
                                </b>
                                <button
                                    className="od-confirm-btn"
                                    onClick={() =>
                                        setConfirmed({
                                            hotel: active[1],
                                            tier: roomTier,
                                            note: guestNote.trim(),
                                            total: activeTotal,
                                            nights,
                                        })
                                    }
                                >
                                    {zh ? "确认行程单" : "Confirm itinerary"}
                                </button>
                            </div>
                        )}
                    </div>
                )}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                    © OpenStreetMap contributors
                </a>
            </div>
        </div>
    );
}
