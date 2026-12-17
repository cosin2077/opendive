import type { StageMode } from "./presets";

export interface DemoActionStep {
    kind: "web" | "studio";
    name: string;
    args: Record<string, unknown>;
    /** Simulated real Gemini Live 1 inference wait (ms) matching live benchmarks */
    modelWaitMs: number;
    captionZh?: string;
    captionEn?: string;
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

    // Default / sketch demo
    return {
        mode: "sketch",
        promptZh: "看看画布上画的是什么？把画的主体高亮框出来，并贴一张便签给它起个名字。",
        promptEn: "What does my drawing look like right now? Highlight the main drawing and pin a sticky note naming it.",
        startCaptionZh: "看到了！这是一枚正在点火升空的火箭草图，正在标注主体并起名…",
        startCaptionEn: "That's a rocket launching! Highlighting the subject and pinning a name…",
        steps: [
            {
                kind: "studio",
                name: "highlight_region",
                args: { x: 345, y: 120, width: 310, height: 640, label: isZh ? "星际火箭" : "Starship Rocket" },
                modelWaitMs: 700,
            },
            {
                kind: "studio",
                name: "add_sticky_note",
                args: { text: isZh ? "OpenDive 一号 🚀" : "OpenDive-1 🚀", x: 685, y: 260, color: "indigo" },
                modelWaitMs: 480,
            },
        ],
        finalReplyZh: "画布上是一枚正在升空的火箭！我已将主体高亮框出，并贴上「OpenDive 一号 🚀」便签。",
        finalReplyEn: "It's a rocket taking off! I highlighted the main sketch and pinned an 'OpenDive-1 🚀' sticky note.",
    };
}
