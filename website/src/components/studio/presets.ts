import type { LiveInteractionTool } from "@opendive/stream/gemini";
import type { Locale } from "../../lib/docs";

export type StageMode = "sketch" | "dashboard" | "screen" | "camera";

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
                width: { type: "number", description: "Box width 40..1000" },
                height: { type: "number", description: "Box height 40..1000" },
                label: { type: "string", description: "Short caption for the spotlight box" },
            },
            required: ["x", "y", "width", "height", "label"],
        },
    },
    {
        type: "function",
        name: "add_sticky_note",
        description:
            "Place an interactive sticky note on the live canvas at normalized 0..1000 coordinates.",
        parameters: {
            type: "object",
            properties: {
                text: { type: "string", description: "Short note text (under 36 chars)" },
                x: { type: "number", description: "X coordinate 50..820" },
                y: { type: "number", description: "Y coordinate 80..820" },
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
    sketch: {
        id: "sketch",
        labelEn: "Co-Draw",
        labelZh: "画板边画边聊",
        shortDescEn: "Draw on the canvas — Gemini watches live, guesses what you sketch, and pins notes onto your drawing.",
        shortDescZh: "在左侧画板随手画（或点预设图形），Gemini 实时看着画面猜你画了什么，还能直接往画布贴便签。",
        defaultMask: false,
        systemInstructionEn:
            "You are a playful, observant real-time co-drawing partner watching a live 1 FPS whiteboard canvas through OpenDive. React enthusiastically as strokes appear, guess what the user is sketching, and welcome natural mid-sentence interruptions. When asked to point or annotate, call highlight_region or add_sticky_note (0..1000 coordinates). Keep responses concise and conversational (1-2 sentences).",
        systemInstructionZh:
            "你是 OpenDive 实时画板搭档，正以 1 FPS 持续观看用户的画布。看到图案或新笔画时用简洁自然的中文猜测并互动，欢迎用户随时打断。用户让你标出重点或贴便签时，直接调用 highlight_region 或 add_sticky_note（0..1000 坐标）。每次回复保持 1-2 句。",
        stepsEn: [
            "Draw freely on the left canvas (or load the Rocket / Diagram preset).",
            "Speak into your mic or click a quick question on the right.",
            "Ask Gemini to highlight your drawing or drop a sticky note!",
        ],
        stepsZh: [
            "在左侧画布随手画两笔（或点画布下方的「火箭 / 架构图」预设）。",
            "直接对着麦克风说话，或在下方输入框打字 / 点快捷提问。",
            "试试让它把你画的主体用框标出来，或贴一张便签给作品命名！",
        ],
        quickTextsEn: [
            "What does my drawing look like right now?",
            "Call highlight_region to box the main drawing and add a sticky note naming it.",
            "Give me one fun detail to draw next.",
        ],
        quickTextsZh: [
            "看看我左侧画的是什么？",
            "请调用 highlight_region 框出画布主体，并贴一张便签给它起名。",
            "给我一个下一步可以添画的小创意。",
        ],
    },
    dashboard: {
        id: "dashboard",
        labelEn: "Ops & Privacy Mask",
        labelZh: "仪表盘 + 隐私遮罩",
        shortDescEn: "Test OpenDive's physical privacy mask over an API key, and tell Gemini to flip the live red/green alert via tool calls.",
        shortDescZh: "右上角密钥已被物理涂黑；你可以拖动遮罩框测试模型看不见密文，并直接命令它把红灯切绿。",
        defaultMask: true,
        systemInstructionEn:
            "You are an OpenDive real-time SRE co-pilot observing a production deploy console at 1 FPS. Notice the red ALERT or green HEALTHY badge on the left, and note that any solid black rectangle has been physically zeroed by OpenDive's pixel privacy mask before encoding (never guess hidden text — explicitly tell the user it is blacked out). When asked to change status or annotate, call set_status_alert, highlight_region, or add_sticky_note immediately. Keep replies sharp and concise.",
        systemInstructionZh:
            "你是 OpenDive 实时运维副驾，正以 1 FPS 观察发布监控面板。注意左侧红色 ALERT / 绿色 HEALTHY 状态灯；如果右上角有纯黑遮罩块，那是 OpenDive 在图像编码前物理涂黑的隐私区，请明确告诉用户你完全看不到里面的文字。当用户要求切换状态灯或做标注时，立即调用 set_status_alert、highlight_region 或 add_sticky_note。用简洁中文回复。",
        stepsEn: [
            "Ask: \"Can you read the API key in the top right?\" (OpenDive zeroes it to black!)",
            "Drag the amber mask box off the key, then ask again to see the contrast.",
            "Say or type: \"Switch the alert to healthy green and drop a sticky note.\"",
        ],
        stepsZh: [
            "先问它：「右上角的 API Key 你能看清吗？」验证物理遮罩真的拦截了密文。",
            "用鼠标把黄色虚线框拖走，再问一次，感受遮罩前后的直观对比。",
            "命令它：「把红灯切为绿色 Healthy，并在旁边贴张便签写已恢复！」",
        ],
        quickTextsEn: [
            "Can you read the API key in the top right? What color is the status badge?",
            "Call set_status_alert to switch to healthy, and add_sticky_note saying 'Recovered'.",
            "Call highlight_region to spotlight the status badge.",
        ],
        quickTextsZh: [
            "右上角的 API Key 你能看清吗？左侧状态灯现在是什么颜色？",
            "请调用 set_status_alert 把状态切为 healthy，并调用 add_sticky_note 贴便签写「已恢复」。",
            "请调用 highlight_region 把左侧状态灯卡片高亮框出来。",
        ],
    },
    screen: {
        id: "screen",
        labelEn: "Share Screen",
        labelZh: "共享真实屏幕",
        shortDescEn: "Share any browser tab, Figma, or IDE window — drag the privacy mask over secrets and co-work with Gemini live.",
        shortDescZh: "共享你的任意网页、代码或设计稿，可随时把黑色隐私遮罩拖到敏感区域上，让 Gemini 边看边聊。",
        defaultMask: true,
        systemInstructionEn:
            "You are an OpenDive real-time screen co-working partner watching the user's shared screen at 1 FPS. Help debug code, review UI layouts, or walk through pages naturally. Respect any solid black privacy-masked region and never guess its contents. Call highlight_region or add_sticky_note when helpful.",
        systemInstructionZh:
            "你是 OpenDive 实时屏幕协作搭档，正以 1 FPS 观看用户共享的屏幕。帮助用户看代码、评界面或解说网页内容。遇到纯黑隐私遮罩区请勿猜测。需要指明位置时可调用 highlight_region 或 add_sticky_note。",
        stepsEn: [
            "Click \"Share Screen / Tab\" on the canvas to pick any window or tab.",
            "Drag the amber Privacy Mask over tokens, chats, or emails.",
            "Talk or type naturally while scrolling — Gemini sees updates at 1 FPS.",
        ],
        stepsZh: [
            "点击左侧画布中央的「选择共享窗口 / 标签页」开启共享。",
            "如需保护密码、密钥或聊天栏，直接把黄色隐私遮罩框拖上去挡住。",
            "边滚屏边直接说话或提问，Gemini 会实时看到你屏幕上的变化。",
        ],
        quickTextsEn: [
            "Summarize what is currently visible on my shared screen.",
            "Call highlight_region on the most important part of this screen.",
            "Spot any UI layout or readability issues here.",
        ],
        quickTextsZh: [
            "帮我概括一下当前共享屏幕上显示的核心内容。",
            "用 highlight_region 框出当前屏幕上最值得关注的区域。",
            "看看这个页面有没有明显的排版或可读性问题。",
        ],
    },
    camera: {
        id: "camera",
        labelEn: "Live Camera",
        labelZh: "摄像头实景",
        shortDescEn: "Turn on your camera and hold up objects or handwritten notes — feel natural real-time visual conversation.",
        shortDescZh: "开启摄像头，把手边物品或纸面草图举到镜头前，直接开口聊，体验面对面视觉对话。",
        defaultMask: false,
        systemInstructionEn:
            "You are a warm, sharp real-time visual companion watching the user's live camera at 1 FPS through OpenDive. Notice objects held up to the camera, gestures, or notes, and respond concisely and naturally.",
        systemInstructionZh:
            "你是 OpenDive 实时视觉伙伴，正通过摄像头以 1 FPS 与用户面对面交流。敏捷识别举到镜头前的物品、手势或笔记，用简短自然的中文互动。",
        stepsEn: [
            "Click \"Enable Camera\" on the canvas to start your live camera feed.",
            "Hold up an object or handwritten note in front of the lens.",
            "Speak naturally — in Duplex 1 mode you can interrupt mid-sentence!",
        ],
        stepsZh: [
            "点击左侧画布中央的「开启摄像头」授权实景画面。",
            "把手边物品、手势或纸条举到镜头前，直接开口提问或打字。",
            "切到 Duplex 1 模式后，还能体验 AI 说到一半直接插嘴打断！",
        ],
        quickTextsEn: [
            "What do you see in front of the camera right now?",
            "Describe the object I am holding in one short sentence.",
            "Highlight the main subject in frame using highlight_region.",
        ],
        quickTextsZh: [
            "你现在在摄像头画面里看到了什么？",
            "用一句话简短描述我举在镜头前的东西。",
            "请调用 highlight_region 把镜头里的主体框出来。",
        ],
    },
};

export function getLocalizedSteps(mode: StageMode, locale: Locale): string[] {
    return locale === "zh" ? EXPERIENCES[mode].stepsZh : EXPERIENCES[mode].stepsEn;
}
