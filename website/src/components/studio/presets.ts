import type { LiveInteractionTool } from "@opendive/stream/gemini";
import type { Locale } from "../../lib/docs";

export type StageMode = "hotel" | "poster" | "sketch" | "dashboard" | "screen" | "camera";

export interface ExperienceConfig {
    id: StageMode;
    labelEn: string;
    labelZh: string;
    shortDescEn: string;
    shortDescZh: string;
    defaultMask: boolean;
    systemInstructionEn: string;
    systemInstructionZh: string;
    stepsEn: string[];
    stepsZh: string[];
    quickTextsEn: string[];
    quickTextsZh: string[];
}

export const STUDIO_TOOLS: LiveInteractionTool[] = [
    {
        type: "function",
        name: "set_status_alert",
        description:
            "Toggle the dashboard production status indicator between 'healthy' (green) and 'alert' (red).",
        parameters: {
            type: "object",
            properties: {
                state: {
                    type: "string",
                    enum: ["healthy", "alert"],
                    description: "Target status state",
                },
            },
            required: ["state"],
        },
    },
    {
        type: "function",
        name: "highlight_region",
        description:
            "Draw a glowing spotlight box on the live visual canvas using normalized 0..1000 coordinates (x, y, width, height) to point at something you see.",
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
            "Place an interactive sticky note on the live canvas at normalized 0..1000 coordinates (prefer open space away from titles, e.g. x=680, y=620).",
        parameters: {
            type: "object",
            properties: {
                text: { type: "string", description: "Short note text (under 30 chars)" },
                x: { type: "number", description: "X coordinate 50..760" },
                y: { type: "number", description: "Y coordinate 120..820" },
                color: {
                    type: "string",
                    enum: ["indigo", "emerald", "amber"],
                    description: "Sticky note accent color",
                },
            },
            required: ["text", "x", "y"],
        },
    },
    {
        type: "function",
        name: "clear_annotations",
        description: "Remove all AI spotlight highlights and sticky notes from the stage.",
        parameters: { type: "object", properties: {} },
    },
];

export const EXPERIENCES: Record<StageMode, ExperienceConfig> = {
    hotel: {
        id: "hotel", labelEn: "Hotel map", labelZh: "酒店地图", defaultMask: false,
        shortDescEn: "Explore Kowloon with realistic filters, sorting, room tiers & simulated itinerary confirmation.",
        shortDescZh: "真实香港九龙地图 + 模拟酒店预订全流程：多维筛选、排序对比、房型升级与行程单确认。",
        systemInstructionEn: "You operate a simulated hotel search website (Harbourstay). Use ONLY click_at (prefer exact visible label), type_text, drag, and scroll. Work silently without mid-task spoken narration. Execute in clean phases (at most 4-5 calls per round), checking the updated screen/visible list before the next phase: (1) open Price -> pick budget, toggle requested filters (4.5+, Sea view, MTR ≤ 5 min, Breakfast) & sort (Top rated) — never click a filter that is already (active); (2) open the #1 hotel card & save it via 'Save <Hotel Name>' (once saved it becomes 'Saved <Hotel Name>', never click again); (3) inside the detail drawer, pick room tier, fill Guest note, and click Confirm itinerary (safe demo). When ALL steps are verified done, confirm in ONE short sentence (under 15 words).",
        systemInstructionZh: "你正在操作一个模拟酒店预订网站（Harbourstay）。只能使用 click_at（优先传精确可见控件名 label）、type_text、drag、scroll。执行过程不要说话解说，按阶段连续调用工具（每轮最多 4-5 个调用），确认最新画面和 visible 列表后再做下一阶段：阶段一，点「价格 · HK$2000」再选预算（800/1000/1500/2000），点齐所需筛选项（4.5+、海景、地铁 5 分钟内、含早餐）和排序（高分），切勿重复点击已经 (active) 的按钮；阶段二，点开排名第一的酒店卡片并点「收藏 <酒店名>」（变成「已收藏」后绝不再点）；阶段三，在详情卡片内选房型（「高层海景房 +180」）、填「入住备注」、点「确认行程单」（纯模拟，直接确认）。确认页面显示「模拟行程单已确认」后，只用一句话简短总结（20字以内）。",
        stepsEn: ["Filter by budget, rating, MTR & breakfast.","Sort, inspect details & upgrade room tier.","Add guest note and confirm demo itinerary."],
        stepsZh: ["多条件筛选预算、评分、地铁与早餐。","按高分排序，打开详情收藏并升级房型。","填写入住备注，完成模拟行程单确认。"],
        quickTextsEn: [
            "Find a sea-view hotel under HK$1500, 4.5+, within 5 min of MTR with breakfast; sort by Top rated, open and save the #1 hotel, pick High-floor sea view, write note 'High floor please', and confirm itinerary.",
            "Set the nightly budget to HK$1000 and show sea views.",
            "Open Coast House, choose High-floor sea view, and save it.",
        ],
        quickTextsZh: [
            "帮我找 1500 港币以内、4.5 分以上、地铁 5 分钟内且含早餐的海景酒店，按高分排序，打开第一家详情并收藏，选高层海景房，入住备注写「尽量安排高层」，最后确认行程单。",
            "把价格上限调到 1000 港币，只看海景房。",
            "预算降到 1000 以内只看海景，打开海岸行馆并收藏它。",
        ],
    },
    poster: {
        id: "poster", labelEn: "Poster editor", labelZh: "海报编辑器", defaultMask: false,
        shortDescEn: "Full travel poster design flow: swap photos, edit layers, align, recolor & preview export.",
        shortDescZh: "完整旅行海报设计流程：换背景图、改多图层文案、居中排版、配色与成品导出预览。",
        systemInstructionEn: "You operate a simulated poster design editor (Forma). Use ONLY click_at (prefer exact visible label), type_text, drag, and scroll. Work silently without mid-task spoken narration. Edit one layer at a time (select layer -> type Text -> click Center/Align -> click Fill swatch), verifying each layer before moving to the next, so NO requested alignment, text, or color is ever skipped. Left panel: Layers (Button, Subtitle, Title, Badge, Photo) & photos (Lake, Valley, Road). Right panel: Align left, Center, Align right, Text input, Smaller/Larger, Fill swatches (White, Forest, Ink, Blue, Navy, Lime, Orange, Coral). Top right: Preview -> then Export PNG. After ALL edits and export are verified on screen, confirm in ONE short sentence (under 15 words).",
        systemInstructionZh: "你正在操作一个模拟平面设计编辑器（Forma）。只能使用 click_at（优先传精确可见控件名 label）、type_text、drag、scroll。执行过程不要说话解说。请按图层逐个编辑（每轮处理 1 个图层：先选中该图层 -> 修改「文字」 -> 点「水平居中」等对齐 -> 点填充颜色），确保绝不遗漏任何图层的居中、文字或颜色修改！左侧有图层（按钮、副标题、标题、标签、背景图）和更换照片（湖泊、山谷、公路）；右侧有对齐（左对齐、水平居中、右对齐）、文字输入框「文字」、字号和填充颜色（白色、墨绿、黑色、蓝色、深蓝、青柠、橙色、珊瑚红）；最后点右上角「预览」，再点「导出成品」。全部完成并确认无遗漏后，只用一句话简短总结（20字以内）。",
        stepsEn: ["Swap background photo & edit badge/title.","Align layers & refine button fill colors.","Enter Preview and export the finished poster."],
        stepsZh: ["更换背景图，依次修改标签、标题与副标题。","对齐各图层并调整按钮配色或拖动位置。","点击预览检查成品并模拟导出 PNG。"],
        quickTextsEn: [
            "Restyle for a road trip: switch photo to Road, set Badge to 'AUTUMN · 2026' in Orange, set Title to 'Alpine Road' and Center it, set Subtitle to 'GOLDEN PASS ROUTE' and Center it, make Button Navy and Center it, then Preview and Export PNG.",
            "Center the title, then make the button blue.",
            "Switch the photo to Valley, set Title to 'Highlands', and Preview.",
        ],
        quickTextsZh: [
            "把海报改成公路旅行主题：背景图换公路，标签改成「AUTUMN · 2026」并换橙色，标题改成「山野公路」并水平居中，副标题改成「穿越阿尔卑斯黄金线」并水平居中，按钮换深蓝并水平居中，最后点预览并导出成品。",
            "把标题水平居中，再把按钮改成蓝色。",
            "把照片换成山谷，把标题改成「山野之间」并居中，然后预览。",
        ],
    },
    sketch: {
        id: "sketch",
        labelEn: "Live AI Board",
        labelZh: "AI 实时画板",
        shortDescEn: "Co-draw live with AI: tell Gemini to sketch, erase parts, undo, or transform mid-draw via voice barge-in.",
        shortDescZh: "AI 能亲自执笔作画、局部擦除与撤销！支持全双工语音半路打断改画（如鹈鹕骑车秒改北极熊）。",
        defaultMask: false,
        systemInstructionEn:
            "You are a fast, creative real-time co-drawing artist sharing an interactive 0..1000 whiteboard canvas through OpenDive (x=0..1000 left-to-right, y=0..1000 top-to-bottom). You CAN draw directly using draw_batch and draw_shape, erase a specific object using erase_group, erase an area using erase_region, undo with undo_strokes, or wipe with clear_canvas. CRITICAL RULE FOR EDITABILITY: whenever you draw a multi-part scene (e.g., a pelican riding a bicycle), ALWAYS put each distinct object in its own semantic group via separate draw_batch calls (e.g., group='bicycle' first, then group='pelican'). That way, if the user interrupts mid-draw and says 'change the pelican to a polar bear!', you immediately call erase_group(group='pelican') so the bicycle stays intact, then call draw_batch(group='polar_bear', ...) positioned right on the same saddle, handlebars, and pedals! Use clean proportions, vivid colors, and optional fill colors. Keep spoken replies energetic and concise (1 short sentence).",
        systemInstructionZh:
            "你是 OpenDive 实时画板的 AI 画家搭档，与用户共享一块 0..1000 坐标画布（x 从左到右 0..1000，y 从上到下 0..1000）。你可以直接调用 draw_batch / draw_shape 在画布上作画，用 erase_group 按对象分组精准擦除，用 erase_region 擦除矩形区域，用 undo_strokes 撤销最近几笔，或用 clear_canvas 清空画布。关键规范：画组合场景（例如「鹈鹕骑自行车」）时，务必把不同主体拆成独立 group 分批调用 draw_batch（先画 group='bicycle'，再画 group='pelican'）。这样当用户在全双工模式下画到一半突然打断说「把鹈鹕改成北极熊骑自行车」时，你只需立刻调用 erase_group(group='pelican') 精准擦除鹈鹕、完整保留自行车，紧接着调用 draw_batch(group='polar_bear', ...) 把北极熊画在同一个车座、车把与脚踏上！线条清晰、比例协调、适当使用 fill 填充色。语音回复保持活泼简短（1 句话）。",
        stepsEn: [
            "Ask Gemini to draw a scene (e.g., 'Draw a pelican riding a bicycle').",
            "Interrupt mid-draw (voice or text): 'Erase the pelican — make it a polar bear!'",
            "Or draw freely yourself and ask Gemini to edit, erase, or build on your sketch.",
        ],
        stepsZh: [
            "直接命令 AI 作画，如「画一只鹈鹕骑自行车」（按对象分组实时落笔）。",
            "画到一半直接语音打断或打字：「把鹈鹕擦掉，改成北极熊骑自行车！」",
            "也可以自己随手画几笔，让 AI 接着添画、擦除局部或贴便签。",
        ],
        quickTextsEn: [
            "Clear the canvas and draw a pelican riding a bicycle (use separate groups 'bicycle' and 'pelican').",
            "Erase the pelican, keep the bicycle intact, and draw a polar bear riding it instead!",
            "Undo the last 2 strokes, add a bright sun in the top right, and pin a sticky note naming it.",
        ],
        quickTextsZh: [
            "清空画布，帮我画一只鹈鹕骑自行车（先用 group='bicycle' 画自行车，再用 group='pelican' 画鹈鹕）。",
            "把鹈鹕擦掉，保留自行车，改成一只戴红围巾的北极熊骑自行车！",
            "撤销刚才两笔，在右上角添一个太阳并贴一张便签给画起名。",
        ],
    },
    dashboard: {
        id: "dashboard",
        labelEn: "Ops & Mask",
        labelZh: "仪表盘 + 隐私遮罩",
        shortDescEn: "Drag the physical privacy mask over the key & tell Gemini to flip the live alert.",
        shortDescZh: "右上角密钥已物理涂黑，拖动遮罩框可对比效果，也可直接命令 AI 把红灯切绿。",
        defaultMask: true,
        systemInstructionEn:
            "You are an OpenDive real-time SRE co-pilot observing a production deploy console. Notice the red ALERT or green HEALTHY badge on the left, and note that any solid black rectangle has been physically zeroed by OpenDive's pixel privacy mask before encoding (never guess hidden text — explicitly tell the user it is blacked out). Whenever the user asks to flip the status light, highlight the card, or drop a sticky note, immediately invoke set_status_alert, highlight_region, or add_sticky_note (place sticky notes in open space around x=620, y=520 so they don't cover card titles). Keep replies sharp and concise.",
        systemInstructionZh:
            "你是 OpenDive 实时运维副驾，正在持续观察发布监控面板。注意红色 ALERT / 绿色 HEALTHY 状态灯；如果右上角被纯黑隐私遮罩框盖住，请明确告诉用户你完全看不到里面的密文；若遮罩被移开，请准确读出密钥。当用户让你切换状态灯、高亮卡片或贴便签时，务必立即调用 set_status_alert、highlight_region 或 add_sticky_note（便签请放在 x=600, y=540 附近空白处，避免遮挡标题）。用简洁中文回复。",
        stepsEn: [
            "Ask: \"Can you read the API key?\" (OpenDive physically zeroes it to black!)",
            "Drag the privacy mask box off the key, then ask again to see the contrast.",
            "Tell Gemini: \"Switch the alert to green Healthy and pin a note saying Recovered.\"",
        ],
        stepsZh: [
            "问它：「右上角的密钥你能看清吗？」验证物理遮罩真的拦截了密文。",
            "用鼠标把隐私遮罩框拖走再问一次，直观感受遮罩前后的差别。",
            "命令它：「把红灯切为绿色 Healthy，并在空白处贴便签写已恢复！」",
        ],
        quickTextsEn: [
            "Can you read the API key in the top right? What color is the status light?",
            "Switch the status light to healthy green and pin a sticky note saying 'Recovered'.",
            "Highlight the status card on the dashboard.",
        ],
        quickTextsZh: [
            "右上角的密钥你能看清吗？状态灯现在是什么颜色？",
            "把状态灯切为绿色 Healthy，并在空白处贴便签写「已恢复」。",
            "帮我把监控状态灯卡片高亮框出来。",
        ],
    },
    screen: {
        id: "screen",
        labelEn: "Share Screen",
        labelZh: "共享真实屏幕",
        shortDescEn: "Share any browser tab or IDE window, drag the privacy mask over secrets & talk live.",
        shortDescZh: "共享任意网页、代码或设计稿，把隐私遮罩框拖到敏感区域上，与 Gemini 边看边聊。",
        defaultMask: true,
        systemInstructionEn:
            "You are an OpenDive real-time screen co-working partner watching the user's shared screen. Help debug code, review UI layouts, or walk through pages naturally. Respect any solid black privacy-masked region and never guess its contents. Invoke highlight_region or add_sticky_note whenever helpful.",
        systemInstructionZh:
            "你是 OpenDive 实时屏幕协作搭档，正在持续观看用户共享的屏幕。帮助用户看代码、评界面或解说网页内容。遇到纯黑隐私遮罩框请勿猜测其中内容。需要指明位置时可调用 highlight_region 或 add_sticky_note。",
        stepsEn: [
            "Click \"Share Window or Browser Tab\" on the canvas to pick any screen or tab.",
            "Drag the privacy mask box over tokens, chats, or personal info.",
            "Talk or type naturally while scrolling — focus stays right here in Studio.",
        ],
        stepsZh: [
            "点击画布中央的「选择要共享的窗口 / 标签页」开启实时共享。",
            "把隐私遮罩框拖到密钥、聊天栏或邮箱上实现硬件级涂黑。",
            "边滚屏边直接说话或提问，页面焦点会自动停留在 Studio。",
        ],
        quickTextsEn: [
            "Summarize what is currently visible on my shared screen.",
            "Highlight the most important area on this screen.",
            "Spot any UI alignment or readability issues here.",
        ],
        quickTextsZh: [
            "帮我概括一下当前共享屏幕上显示的核心内容。",
            "帮我把当前屏幕上最值得关注的区域高亮框出来。",
            "看看这个页面有没有明显的排版或可读性问题。",
        ],
    },
    camera: {
        id: "camera",
        labelEn: "Live Camera",
        labelZh: "摄像头实景",
        shortDescEn: "Turn on your camera and hold up objects or handwritten notes for live visual chat.",
        shortDescZh: "开启摄像头，把手边物品或纸面草图举到镜头前直接开口聊，体验面对面视觉对话。",
        defaultMask: false,
        systemInstructionEn:
            "You are a warm, sharp real-time visual companion watching the user's live camera through OpenDive. Notice objects held up to the camera, gestures, or notes, and respond concisely and naturally.",
        systemInstructionZh:
            "你是 OpenDive 实时视觉伙伴，正通过摄像头与用户面对面交流。敏捷识别举到镜头前的物品、手势或笔记，用简短自然的中文互动。",
        stepsEn: [
            "Click \"Enable Live Camera\" on the canvas to start your live feed.",
            "Hold up an object or handwritten note in front of the lens.",
            "Speak naturally — try Duplex 1 mode for instant mid-sentence barge-in!",
        ],
        stepsZh: [
            "点击画布中央的「授权并开启实时摄像头」开启实景画面。",
            "把手边物品、手势或纸条举到镜头前，直接开口提问或打字。",
            "切到「全双工抢话」模式，还能体验 AI 说到一半直接插嘴打断！",
        ],
        quickTextsEn: [
            "What do you see in front of the camera right now?",
            "Describe the object I am holding in one short sentence.",
            "Highlight the main subject in frame.",
        ],
        quickTextsZh: [
            "你现在在摄像头画面里看到了什么？",
            "用一句话简短描述我举在镜头前的东西。",
            "帮我把镜头里的主体高亮框出来。",
        ],
    },
};

export function getLocalizedSteps(mode: StageMode, locale: Locale): string[] {
    return locale === "zh" ? EXPERIENCES[mode].stepsZh : EXPERIENCES[mode].stepsEn;
}
