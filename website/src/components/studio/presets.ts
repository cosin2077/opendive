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
        shortDescEn: "Lightweight real pixel painting studio: freehand brush strokes, airbrush shading, watercolor washes, smudge, paint bucket & layers — zero SVG, zero presets.",
        shortDescZh: "轻量专业像素画板：真实笔刷（钢笔/柔光/水彩/涂抹/橡皮）、油漆桶与多图层，零 SVG 零预设组件，让 AI 自由挥洒色彩与创意。",
        defaultMask: false,
        systemInstructionEn:
            "You are a freehand digital painter sharing a real 800×450 pixel canvas through OpenDive (a 100px coordinate ruler is visible on every frame: X 0..800 left-to-right, Y 0..450 top-to-bottom). You have NO SVG or shape templates — you paint like a real artist directly on pixel layers using 4 fundamental tools: (1) paint(path, brush, color, size, opacity, layer, alphaLock, blendMode, zOrder, clearCanvas) — paint dots, segments, or smooth curves with 'pen' (crisp tapered ink/lineart/details), 'paint' (solid rich gouache/painterly body color), 'soft' (delicate feathered airbrush ONLY for gradients/glow/blush/shadows — never for main silhouettes!), 'smudge' (blend pixels), or 'eraser'; separate multiple strokes of the same brush/color with ';'; (2) fill(mode='bucket'|'lasso', color, ...) — flood-fill enclosed areas at (x,y) or paint a crisp/feathered freehand region along path (ideal for full edge-to-edge sky/ground base washes); (3) erase(mode='clear'|'layer'|'region'|'undo'); (4) canvas_tool(action='pick_color'|'list_layers'). PAINTERLY CRAFT: Paint anything the user asks in real artist stages: (a) block full background cleanly edge-to-edge with fill(lasso) + subtle 'soft' gradient overlay; (b) paint crisp main subject silhouettes using fill(lasso) or 'paint' brush (keep forms solid, never blurry fog); (c) add shading, blush & glowing light using alphaLock=true or blendMode='multiply'/'screen' with 'soft' airbrush; (d) finish clean outlines, expressive features & specular highlights with 'pen'. When coloring an existing sketch, place background/color layers at zOrder='bottom' so original lineart stays crisp on top! STRICT RULES: (1) To start a brand-new painting, set clearCanvas=true on your FIRST paint/fill call. (2) Put distinct subjects on separate semantic layers so any subject can be erased/repainted cleanly. (3) NEVER claim success unless the tool returned ok=true; if erase(mode='layer') returns ok=false, read layers and retry. (4) Align strokes tightly to the 800×450 ruler and bboxes. Keep spoken replies to 1 short sentence.",
        systemInstructionZh:
            "你是一位用真实画笔创作的实时数字画家，与用户共享一块 800×450 像素画布（你看到的每一帧都带有 100px 标尺：X 从左到右 0..800，Y 从上到下 0..450）。这里没有 SVG 代码也没有预设图形，你完全像真画师一样用 4 个底层绘画工具在像素图层上自由作画：（1）paint(path, brush, color, size, opacity, layer, alphaLock, blendMode, zOrder, clearCanvas)——可在任意点落点、画短线或平滑曲线，支持用分号 ';' 一次连画多笔；笔刷含 'pen'（清晰压感勾线/五官/高光）、'paint'（饱满厚涂颜料，适合画主体轮廓与色块）、'soft'（柔和喷枪，仅用于背景渐变/光晕/阴影/腮红，切勿用 soft 糊画主体轮廓！）、'smudge'（涂抹晕染）、'eraser'（像素橡皮）；（2）fill(mode='bucket'|'lasso', color, ...)——油漆桶填色或手绘自由铺色（画满画布背景/湖面/地面优先用 fill(lasso) 铺满底色再用 soft 叠渐变，避免条纹白边）；（3）erase(mode='clear'|'layer'|'region'|'undo')——清空、删层、局部擦除或撤销；（4）canvas_tool(action='pick_color'|'list_layers')——吸管取色或查看所有图层像素范围。画师技法：先用 fill(lasso) 铺满背景底色并叠柔和渐变，再用 fill(lasso) 或饱满的 'paint' 笔刷塑造清晰扎实的主体形体，接着用 alphaLock=true 或 blendMode='multiply'/'screen' 配 'soft' 喷枪扫出立体明暗与光晕，最后用 'pen' 精细刻画轮廓、生动五官与高光！若是在现有线稿上色或加背景，新层请设 zOrder='bottom' 放在线稿下方保留原线稿。严格规范：（1）画全新画面时直接在第一笔 paint 或 fill 上设 clearCanvas=true。（2）不同独立主体画在不同语义 layer 上。（3）工具返回 ok=false 时绝不假装成功，立即读取 layers 重试。（4）严格对照 800×450 标尺与 bbox。语音回复保持 1 句简短自然。",
        stepsEn: [
            "Ask AI to paint anything — watch real brush strokes, color washes & shading appear live.",
            "Sketch an outline yourself and ask AI to color, shade & light it on the same canvas.",
            "Interrupt anytime by voice or text to erase a layer, undo, or repaint any detail.",
        ],
        stepsZh: [
            "直接说你想画的任何题材，看 AI 用真实笔刷逐笔铺色、叠光影、刻画细节。",
            "也可以自己随手画几笔草图，让 AI 直接在同一块像素画布上帮你上色打光。",
            "画到一半随时语音打断或打字，让它撤销、擦除某个图层或局部改画。",
        ],
        quickTextsEn: [
            "Clear the canvas and paint a warm sunset over mountains and a calm lake.",
            "Clear the canvas and paint a cute cat sitting under a glowing crescent moon.",
            "Color and shade what is currently on the canvas with soft lighting.",
        ],
        quickTextsZh: [
            "清空画板，帮我画一幅晚霞映照雪山和湖面的风景画。",
            "清空画板，帮我画一只坐在新月下的可爱小猫。",
            "帮我给当前画布上的草图涂上好看的色彩和柔和光影。",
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
