import type { StageMode } from "./presets";

export interface DemoActionStep {
    kind: "web" | "studio" | "barge_in";
    name: string;
    args: Record<string, unknown>;
    /** Simulated real Gemini Live 1 inference wait (ms) matching live benchmarks */
    modelWaitMs: number;
    /** Optional wait after executing this step (e.g. let animated strokes finish or pause mid-draw) */
    afterWaitMs?: number;
    captionZh?: string;
    captionEn?: string;
    /** Simulated user speech/text when kind === "barge_in" */
    userInterruptZh?: string;
    userInterruptEn?: string;
}

export interface DemoScript {
    mode: StageMode;
    promptZh: string;
    promptEn: string;
    startCaptionZh: string;
    startCaptionEn: string;
    steps: DemoActionStep[];
    finalReplyZh: string;
    finalReplyEn: string;
}

export function getDemoScript(mode: StageMode, isZh: boolean): DemoScript {
    if (mode === "hotel") {
        return {
            mode: "hotel",
            promptZh:
                "帮我找 1500 港币以内、4.5 分以上、地铁 5 分钟内且含早餐的海景酒店，按高分排序，打开第一家详情并收藏，选高层海景房，入住备注写「尽量安排高层」，最后确认行程单。",
            promptEn:
                "Find a sea-view hotel under HK$1500, 4.5+, within 5 min of MTR with breakfast; sort by Top rated, open and save the #1 hotel, pick High-floor sea view, write note 'High floor please', and confirm itinerary.",
            startCaptionZh: "正在按预算、海景、地铁与早餐条件筛选酒店…",
            startCaptionEn: "Filtering hotels by budget, sea view, MTR & breakfast…",
            steps: [
                { kind: "web", name: "click_at", args: { label: isZh ? "价格 · HK$2000" : "Price · HK$2000" }, modelWaitMs: 650 },
                { kind: "web", name: "click_at", args: { label: "1500" }, modelWaitMs: 260 },
                { kind: "web", name: "click_at", args: { label: "4.5+" }, modelWaitMs: 180 },
                { kind: "web", name: "click_at", args: { label: isZh ? "海景" : "Sea view" }, modelWaitMs: 160 },
                { kind: "web", name: "click_at", args: { label: isZh ? "地铁 5 分钟内" : "MTR ≤ 5 min" }, modelWaitMs: 160 },
                { kind: "web", name: "click_at", args: { label: isZh ? "含早餐" : "Breakfast" }, modelWaitMs: 160 },
                {
                    kind: "web",
                    name: "click_at",
                    args: { label: isZh ? "高分" : "Top rated" },
                    modelWaitMs: 240,
                    captionZh: "已筛出 2 家高分海景酒店，正在打开榜首「映湾酒店」…",
                    captionEn: "Found 2 top-rated harbour hotels. Opening Baylight Hotel…",
                },
                { kind: "web", name: "click_at", args: { label: isZh ? "映湾酒店" : "Baylight Hotel" }, modelWaitMs: 320 },
                { kind: "web", name: "click_at", args: { label: isZh ? "收藏 映湾酒店" : "Save Baylight Hotel" }, modelWaitMs: 180 },
                {
                    kind: "web",
                    name: "click_at",
                    args: { label: isZh ? "高层海景房 +180" : "High-floor sea view +180" },
                    modelWaitMs: 240,
                    captionZh: "升级高层海景房，填写入住备注并确认行程单…",
                    captionEn: "Upgrading to high-floor sea view and confirming itinerary…",
                },
                {
                    kind: "web",
                    name: "type_text",
                    args: { label: isZh ? "入住备注" : "Guest note", text: isZh ? "尽量安排高层" : "High floor please" },
                    modelWaitMs: 220,
                },
                { kind: "web", name: "click_at", args: { label: isZh ? "确认行程单" : "Confirm itinerary" }, modelWaitMs: 240 },
            ],
            finalReplyZh: "已完成！已筛选并按高分排序，收藏榜首「映湾酒店」，升级高层海景房（2 晚 HK$2920），备注「尽量安排高层」并确认行程单。",
            finalReplyEn: "Done! Filtered & sorted by top rating, saved Baylight Hotel, upgraded to High-floor sea view (HK$2920 for 2N), added your note, and confirmed the demo itinerary.",
        };
    }

    if (mode === "poster") {
        return {
            mode: "poster",
            promptZh:
                "把海报改成公路旅行主题：背景图换公路，标签改成「AUTUMN · 2026」并换橙色，标题改成「山野公路」并水平居中，副标题改成「穿越阿尔卑斯黄金线」并水平居中，按钮换深蓝并水平居中，最后点预览并导出成品。",
            promptEn:
                "Restyle for a road trip: switch photo to Road, set Badge to 'AUTUMN · 2026' in Orange, set Title to 'Alpine Road' and Center it, set Subtitle to 'GOLDEN PASS ROUTE' and Center it, make Button Navy and Center it, then Preview and Export PNG.",
            startCaptionZh: "正在切换公路背景并重排各图层文案与配色…",
            startCaptionEn: "Swapping photo to Road and restyling each poster layer…",
            steps: [
                { kind: "web", name: "click_at", args: { label: isZh ? "公路" : "Road" }, modelWaitMs: 620 },
                { kind: "web", name: "click_at", args: { label: isZh ? "标签" : "Badge" }, modelWaitMs: 240 },
                { kind: "web", name: "type_text", args: { label: isZh ? "文字" : "Text", text: "AUTUMN · 2026" }, modelWaitMs: 180 },
                { kind: "web", name: "click_at", args: { label: isZh ? "橙色" : "Orange" }, modelWaitMs: 160 },
                {
                    kind: "web",
                    name: "click_at",
                    args: { label: isZh ? "标题" : "Title" },
                    modelWaitMs: 220,
                    captionZh: "正在修改主标题与副标题文案并水平居中…",
                    captionEn: "Updating title and subtitle typography & alignment…",
                },
                { kind: "web", name: "type_text", args: { label: isZh ? "文字" : "Text", text: isZh ? "山野公路" : "Alpine Road" }, modelWaitMs: 200 },
                { kind: "web", name: "click_at", args: { label: isZh ? "水平居中" : "Center" }, modelWaitMs: 160 },
                { kind: "web", name: "click_at", args: { label: isZh ? "副标题" : "Subtitle" }, modelWaitMs: 200 },
                {
                    kind: "web",
                    name: "type_text",
                    args: { label: isZh ? "文字" : "Text", text: isZh ? "穿越阿尔卑斯黄金线" : "GOLDEN PASS ROUTE" },
                    modelWaitMs: 220,
                },
                { kind: "web", name: "click_at", args: { label: isZh ? "水平居中" : "Center" }, modelWaitMs: 160 },
                {
                    kind: "web",
                    name: "click_at",
                    args: { label: isZh ? "按钮" : "Button" },
                    modelWaitMs: 200,
                    captionZh: "正在调整按钮配色为深蓝并居中，准备进入成品预览…",
                    captionEn: "Setting button fill to Navy, centering, and opening Preview…",
                },
                { kind: "web", name: "click_at", args: { label: isZh ? "深蓝" : "Navy" }, modelWaitMs: 180 },
                { kind: "web", name: "click_at", args: { label: isZh ? "水平居中" : "Center" }, modelWaitMs: 160 },
                { kind: "web", name: "click_at", args: { label: isZh ? "预览" : "Preview" }, modelWaitMs: 280 },
                { kind: "web", name: "click_at", args: { label: isZh ? "导出成品" : "Export PNG" }, modelWaitMs: 240 },
            ],
            finalReplyZh: "公路旅行海报已全部调整完毕：背景已换为公路，标签、标题、副标题与深蓝按钮均已完成文案修改与居中排版，并生成成品预览。",
            finalReplyEn: "Road-trip poster restyled: swapped photo to Road, updated badge/title/subtitle, centered layers with a Navy button, and exported the PNG preview.",
        };
    }

    if (mode === "dashboard") {
        return {
            mode: "dashboard",
            promptZh: "右上角的密钥你能看清吗？把状态灯切为绿色 Healthy，并在空白处贴便签写「已恢复」。",
            promptEn: "Can you read the API key in the top right? Switch the status light to healthy green and pin a note saying 'Recovered'.",
            startCaptionZh: "右上角密钥已被 OpenDive 物理涂黑无法读取，正在将状态灯切为绿色 Healthy…",
            startCaptionEn: "Top-right key is physically blacked out by OpenDive; flipping alert to Healthy…",
            steps: [
                {
                    kind: "studio",
                    name: "highlight_region",
                    args: { x: 660, y: 20, width: 320, height: 140, label: isZh ? "物理遮罩区（不可见）" : "Masked Secret (0x00)" },
                    modelWaitMs: 650,
                },
                {
                    kind: "studio",
                    name: "set_status_alert",
                    args: { state: "healthy" },
                    modelWaitMs: 520,
                    captionZh: "已切为绿色 HEALTHY，正在贴上恢复便签…",
                    captionEn: "Switched to GREEN HEALTHY; pinning recovery note…",
                },
                {
                    kind: "studio",
                    name: "add_sticky_note",
                    args: { text: isZh ? "已恢复 · 遮罩生效" : "Recovered · Masked", x: 600, y: 540, color: "emerald" },
                    modelWaitMs: 420,
                },
            ],
            finalReplyZh: "右上角密钥已被 OpenDive 编码前物理清零，完全不可见；左侧监控状态灯已切换为绿色 HEALTHY，并贴上了「已恢复」便签。",
            finalReplyEn: "The API key is physically zeroed by OpenDive and unreadable. Status light is now GREEN HEALTHY with a 'Recovered' sticky note pinned.",
        };
    }

    // Showstopper Sketch Demo: Pelican on a Bicycle -> ⚡ Mid-Draw Full-Duplex Barge-In -> Erase Pelican -> Polar Bear on the SAME Bicycle!
    return {
        mode: "sketch",
        promptZh: "帮我在画布上实时画一只鹈鹕骑自行车！",
        promptEn: "Draw a pelican riding a bicycle live on the canvas!",
        startCaptionZh: "好的！先画出阳光公路和自行车（group: bicycle）…",
        startCaptionEn: "Sure! Sketching the sunlit road and bicycle first (group: bicycle)…",
        steps: [
            {
                kind: "studio",
                name: "clear_canvas",
                args: {},
                modelWaitMs: 180,
                afterWaitMs: 120,
            },
            {
                kind: "studio",
                name: "draw_batch",
                args: {
                    group: "road",
                    items: [
                        { kind: "line", points: [[90, 854], [910, 854]], color: "#94a3b8", lineWidth: 4 },
                        { kind: "line", points: [[155, 892], [240, 892]], color: "#cbd5e1", lineWidth: 3 },
                        { kind: "line", points: [[640, 892], [735, 892]], color: "#cbd5e1", lineWidth: 3 },
                        { kind: "circle", cx: 855, cy: 145, r: 60, color: "#f59e0b", fill: "rgba(253, 224, 71, 0.55)", lineWidth: 4 },
                    ],
                },
                modelWaitMs: 360,
                afterWaitMs: 650,
                captionZh: "正在绘制自行车车轮、车架、车座与车把…",
                captionEn: "Sketching the bicycle wheels, frame, saddle & handlebars…",
            },
            {
                kind: "studio",
                name: "draw_batch",
                args: {
                    group: "bicycle",
                    items: [
                        // Rear & front wheels + hubs
                        { kind: "circle", cx: 350, cy: 720, r: 125, color: "#1e293b", fill: "rgba(226, 232, 240, 0.28)", lineWidth: 5.5 },
                        { kind: "circle", cx: 350, cy: 720, r: 16, color: "#0d9488", fill: "#14b8a6", lineWidth: 3 },
                        { kind: "line", points: [[350, 606], [350, 834]], color: "#94a3b8", lineWidth: 2 },
                        { kind: "line", points: [[286, 720], [414, 720]], color: "#94a3b8", lineWidth: 2 },
                        { kind: "circle", cx: 650, cy: 720, r: 125, color: "#1e293b", fill: "rgba(226, 232, 240, 0.28)", lineWidth: 5.5 },
                        { kind: "circle", cx: 650, cy: 720, r: 16, color: "#0d9488", fill: "#14b8a6", lineWidth: 3 },
                        { kind: "line", points: [[650, 606], [650, 834]], color: "#94a3b8", lineWidth: 2 },
                        { kind: "line", points: [[586, 720], [714, 720]], color: "#94a3b8", lineWidth: 2 },
                        // Diamond frame, fork, handlebars, saddle, crank & pedal
                        { kind: "polygon", points: [[350, 720], [438, 565], [600, 565], [485, 720]], color: "#0d9488", lineWidth: 5.5, closed: true },
                        { kind: "line", points: [[485, 720], [428, 514]], color: "#0d9488", lineWidth: 5.5 },
                        { kind: "line", points: [[392, 512], [468, 512]], color: "#0f172a", lineWidth: 8.5 },
                        { kind: "line", points: [[650, 720], [594, 492]], color: "#0d9488", lineWidth: 5.5 },
                        { kind: "curve", points: [[594, 492], [620, 470], [586, 462]], color: "#0f172a", lineWidth: 6.5 },
                        { kind: "circle", cx: 485, cy: 720, r: 22, color: "#0f172a", fill: "#e2e8f0", lineWidth: 3.5 },
                        { kind: "line", points: [[485, 720], [516, 766]], color: "#334155", lineWidth: 4.5 },
                        { kind: "line", points: [[498, 766], [536, 766]], color: "#0f172a", lineWidth: 6.5 },
                    ],
                },
                modelWaitMs: 420,
                afterWaitMs: 2150,
                captionZh: "自行车画好了！现在画骑在上面的鹈鹕（group: pelican）…",
                captionEn: "Bicycle ready! Now sketching the pelican on the saddle (group: pelican)…",
            },
            {
                kind: "studio",
                name: "draw_batch",
                args: {
                    group: "pelican",
                    items: [
                        // Pelican body, neck, head, eye, iconic huge orange pouch beak, wing, leg
                        { kind: "ellipse", cx: 432, cy: 432, rx: 78, ry: 82, color: "#475569", fill: "#f8fafc", lineWidth: 4.5 },
                        { kind: "curve", points: [[470, 368], [506, 294], [522, 245]], color: "#475569", lineWidth: 10 },
                        { kind: "circle", cx: 524, cy: 236, r: 54, color: "#475569", fill: "#ffffff", lineWidth: 4.5 },
                        { kind: "circle", cx: 538, cy: 224, r: 9, color: "#0f172a", fill: "#0f172a", lineWidth: 2 },
                        { kind: "line", points: [[556, 226], [682, 244]], color: "#ea580c", lineWidth: 5 },
                        { kind: "curve", points: [[552, 242], [596, 344], [652, 314], [680, 248]], color: "#ea580c", fill: "rgba(251, 191, 36, 0.72)", lineWidth: 4.5, closed: true },
                        { kind: "curve", points: [[455, 424], [524, 434], [588, 466]], color: "#64748b", lineWidth: 6 },
                        { kind: "line", points: [[450, 506], [488, 634], [516, 756]], color: "#f97316", lineWidth: 5 },
                        // Tail feathers (will be interrupted mid-draw!)
                        { kind: "polygon", points: [[358, 430], [308, 405], [326, 456]], color: "#475569", fill: "#e2e8f0", lineWidth: 4, closed: true },
                        { kind: "text", x: 500, y: 84, text: isZh ? "鹈鹕骑单车…" : "Pelican on a Bike…", color: "#ea580c", fontSize: 18 },
                    ],
                },
                modelWaitMs: 380,
                // Interrupt RIGHT in the middle of drawing the pelican!
                afterWaitMs: 1180,
            },
            {
                kind: "barge_in",
                name: "barge_in",
                args: {},
                modelWaitMs: 180,
                afterWaitMs: 850,
                userInterruptZh: "等等！别画鹈鹕了，把鹈鹕擦掉，保留自行车改成北极熊骑自行车！",
                userInterruptEn: "Wait — stop! Erase the pelican, keep the bike, and make it a polar bear riding it!",
                captionZh: "⚡ 收到打断！立刻停止画鹈鹕，精准擦除 pelican 分组，完整保留自行车…",
                captionEn: "⚡ Barge-in received! Halting pelican mid-stroke & erasing group 'pelican' while keeping the bike…",
            },
            {
                kind: "studio",
                name: "erase_group",
                args: { group: "pelican" },
                modelWaitMs: 420,
                afterWaitMs: 920,
                captionZh: "鹈鹕已精准擦除、自行车完好无损！正在画戴红围巾的北极熊（group: polar_bear）…",
                captionEn: "Pelican cleanly erased while the bicycle stays untouched! Drawing the polar bear (group: polar_bear)…",
            },
            {
                kind: "studio",
                name: "draw_batch",
                args: {
                    group: "polar_bear",
                    items: [
                        // Cute fluffy polar bear tail, torso, head, round ears, snout, nose, eye, smile
                        { kind: "circle", cx: 364, cy: 468, r: 24, color: "#334155", fill: "#ffffff", lineWidth: 4 },
                        { kind: "ellipse", cx: 448, cy: 408, rx: 84, ry: 108, color: "#334155", fill: "#f8fafc", lineWidth: 4.5 },
                        { kind: "circle", cx: 472, cy: 174, r: 24, color: "#334155", fill: "#ffffff", lineWidth: 4 },
                        { kind: "circle", cx: 536, cy: 178, r: 22, color: "#334155", fill: "#f1f5f9", lineWidth: 4 },
                        { kind: "circle", cx: 512, cy: 244, r: 76, color: "#334155", fill: "#ffffff", lineWidth: 4.5 },
                        { kind: "ellipse", cx: 562, cy: 262, rx: 32, ry: 34, color: "#475569", fill: "#ffffff", lineWidth: 3.5 },
                        { kind: "ellipse", cx: 580, cy: 252, rx: 11, ry: 12, color: "#0f172a", fill: "#0f172a", lineWidth: 2 },
                        { kind: "circle", cx: 536, cy: 228, r: 10, color: "#0f172a", fill: "#0f172a", lineWidth: 2 },
                        { kind: "arc", cx: 562, cy: 268, r: 16, startAngle: 15, endAngle: 155, color: "#0f172a", lineWidth: 3 },
                        // Fluttering crimson scarf!
                        { kind: "curve", points: [[466, 322], [406, 298], [364, 334], [412, 348], [466, 338]], color: "#be123c", fill: "#fb7185", lineWidth: 3.5, closed: true },
                        { kind: "rect", x: 462, y: 310, width: 84, height: 28, color: "#be123c", fill: "#f43f5e", lineWidth: 3.5 },
                        // Fluffy polar bear arm gripping handlebars + paw
                        { kind: "curve", points: [[492, 384], [544, 428], [590, 466]], color: "#334155", lineWidth: 16 },
                        { kind: "curve", points: [[492, 384], [544, 428], [590, 466]], color: "#ffffff", lineWidth: 10 },
                        { kind: "circle", cx: 592, cy: 466, r: 22, color: "#334155", fill: "#ffffff", lineWidth: 4 },
                        // Fluffy polar bear leg stepping on pedal + paw
                        { kind: "curve", points: [[448, 504], [478, 634], [516, 754]], color: "#334155", lineWidth: 18 },
                        { kind: "curve", points: [[448, 504], [478, 634], [516, 754]], color: "#ffffff", lineWidth: 12 },
                        { kind: "ellipse", cx: 522, cy: 760, rx: 24, ry: 18, color: "#334155", fill: "#ffffff", lineWidth: 4 },
                        // Title text
                        { kind: "text", x: 500, y: 82, text: isZh ? "北极熊骑单车 🐻‍❄️🚲" : "Polar Bear on a Bike 🐻‍❄️🚲", color: "#4f46e5", fontSize: 19 },
                    ],
                },
                modelWaitMs: 360,
                afterWaitMs: 2650,
                captionZh: "搞定！戴红围巾的北极熊已经稳稳骑上同一辆自行车啦！",
                captionEn: "Done! A polar bear in a red scarf is now riding the exact same bicycle!",
            },
            {
                kind: "studio",
                name: "add_sticky_note",
                args: {
                    text: isZh ? "⚡ 半路打断 · 保留单车改画成功" : "⚡ Mid-draw barge-in · Bike kept!",
                    x: 695,
                    y: 265,
                    color: "emerald",
                },
                modelWaitMs: 320,
                afterWaitMs: 300,
            },
        ],
        finalReplyZh: "已按你的半路打断即时停止画鹈鹕，通过 erase_group('pelican') 精准擦除鹈鹕并完整保留自行车，紧接着在同一辆车上画出了戴红围巾的北极熊骑自行车！",
        finalReplyEn: "Halted the pelican mid-stroke on your barge-in, erased only group 'pelican' while keeping the bicycle untouched, and sketched a scarf-wearing polar bear onto the same bike!",
    };
}
