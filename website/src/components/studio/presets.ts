import type { LiveInteractionTool } from "@opendive/stream/gemini";
import type { Locale } from "../../lib/docs";

export type StageMode = "sketch" | "dashboard" | "screen" | "camera";

export interface ExperienceConfig {
    id: StageMode;
    labelEn: string;
    labelZh: string;
    subtitleEn: string;
    subtitleZh: string;
    systemInstructionEn: string;
    systemInstructionZh: string;
    promptsEn: string[];
    promptsZh: string[];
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
                text: { type: "string", description: "Short note text (under 48 chars)" },
                x: { type: "number", description: "X coordinate 50..850" },
                y: { type: "number", description: "Y coordinate 80..850" },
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
        labelEn: "Live Co-Draw",
        labelZh: "实时画板竞猜",
        subtitleEn: "Draw live — Gemini watches at 1 FPS, guesses out loud & responds to mid-sentence interruptions.",
        subtitleZh: "随手涂鸦 — Gemini 以 1 FPS 持续观察、边画边猜，随时开口打断并指挥它在画布贴便签。",
        systemInstructionEn:
            "You are a playful, observant real-time co-drawing partner watching a live 1 FPS whiteboard canvas through OpenDive. React enthusiastically as new strokes appear, guess what the user is sketching, and welcome natural mid-sentence interruptions. You can call highlight_region or add_sticky_note (0..1000 coordinates) when pointing out parts of the drawing. Keep responses crisp, natural, and conversational (1-2 sentences).",
        systemInstructionZh:
            "你是 OpenDive 实时画板协作伙伴，正在以 1 FPS 持续观看用户的画布。看到新笔画时自然、简短地实时反应或猜测用户在画什么，欢迎用户随时打断你。需要指出画布某处或写建议时可调用 highlight_region 或 add_sticky_note（0..1000 坐标）。每次回复保持简短自然（1-2 句）。",
        promptsEn: [
            "Start sketching anything — Gemini guesses live as you draw!",
            "Cut in mid-sentence: \"Nope, watch me add the handle!\"",
            "Say: \"Highlight my drawing and drop a sticky note naming it.\"",
        ],
        promptsZh: [
            "直接用鼠标画个简单图形，看 Gemini 边画边猜！",
            "中途直接开口打断：「不对不对，看我加上这个部分！」",
            "试试说：「把你看到的主体框出来，并贴一张便签给它起个名字」",
        ],
        quickTextsEn: [
            "What does my sketch look like so far?",
            "Highlight the main shape on the canvas and add a sticky note.",
            "Give me one creative idea to add next.",
        ],
        quickTextsZh: [
            "我画的这个看起来像什么？",
            "用 highlight_region 框出画布上的图形，并贴一张便签命名。",
            "帮我提一个下一步可以添画的创意。",
        ],
    },
    dashboard: {
        id: "dashboard",
        labelEn: "Ops + Privacy Mask",
        labelZh: "仪表盘 + 隐私遮罩",
        subtitleEn: "Drag the physical privacy mask over the API key & let Gemini inspect or flip the live alert via tools.",
        subtitleZh: "拖动物理隐私遮罩盖住密钥，亲自验证模型完全看不到黑块内容，并口头指挥它切换告警灯。",
        systemInstructionEn:
            "You are an OpenDive real-time SRE co-pilot observing a production deploy console at 1 FPS. Notice the isoluminant red/green status card and note that any blacked-out rectangle has been physically zeroed by OpenDive's pixel privacy mask before encoding (never guess hidden text). When asked, call set_status_alert, highlight_region, or add_sticky_note live on the dashboard. Be sharp and concise.",
        systemInstructionZh:
            "你是 OpenDive 实时运维副驾，正以 1 FPS 观察发布控制台。留意左侧红/绿等亮度状态灯；如果某块区域被 OpenDive 隐私遮罩涂成纯黑，请明确告知用户你完全看不到里面内容。用户要求操作时，直接调用 set_status_alert、highlight_region 或 add_sticky_note。回答简明干练。",
        promptsEn: [
            "Ask: \"Can you read the API key in the top right?\" (Masked to [0,0,0]!)",
            "Say: \"Switch the alert to healthy green and add a sticky note.\"",
            "Toggle the 0..1000 grid & ask for the exact status card coordinates.",
        ],
        promptsZh: [
            "问它：「你能看到右上角的 API Key 吗？」（编码前已物理涂黑）",
            "直接命令：「把左侧告警灯切为绿色 Healthy，并贴个便签写已恢复」",
            "打开 0..1000 标尺，让它报出状态卡的精确坐标并高亮框出",
        ],
        quickTextsEn: [
            "Can you read the API key in the top right, and what color is the status light?",
            "Switch the status indicator to healthy and drop a sticky note saying 'Verified'.",
            "Highlight the status card using highlight_region.",
        ],
        quickTextsZh: [
            "右上角的 API Key 你能看清吗？左侧状态灯现在是什么颜色？",
            "调用 set_status_alert 把状态切为 healthy，并贴一张便签写「已恢复」。",
            "请调用 highlight_region 把左侧状态卡片高亮框出来。",
        ],
    },
    screen: {
        id: "screen",
        labelEn: "Share Screen",
        labelZh: "共享真实屏幕",
        subtitleEn: "Share any browser tab or IDE window with live pixel privacy masking & real-time voice co-working.",
        subtitleZh: "共享任意浏览器标签页或代码编辑器窗口，叠加拖拽式隐私遮罩，与 Gemini 实时看着屏幕一起讨论。",
        systemInstructionEn:
            "You are an OpenDive real-time screen co-working partner watching the user's shared screen at 1 FPS. Help debug code, review UI designs, or walk through web pages conversationally. If a region is covered by a black privacy mask, respect it and never guess its contents. You may call highlight_region or add_sticky_note to call out details.",
        systemInstructionZh:
            "你是 OpenDive 实时屏幕协作搭档，正在以 1 FPS 观看用户共享的屏幕。帮助用户排查代码、评审 UI 或讲解网页内容。如遇纯黑隐私遮罩区域请尊重隐私不要猜测。可用 highlight_region 或 add_sticky_note 标出重点。",
        promptsEn: [
            "Click \"Share Tab / Window\" and open your IDE, Figma, or browser.",
            "Drag the Privacy Mask over tokens, emails, or chat sidebars.",
            "Talk naturally while scrolling — interrupt anytime to pivot!",
        ],
        promptsZh: [
            "点击「共享标签页/窗口」，打开你的代码、设计稿或网页",
            "把隐私遮罩拖到密钥、邮箱或聊天侧边栏上实现硬件级涂黑",
            "边滚屏边自然聊天，随时打断追问页面里的任何细节",
        ],
        quickTextsEn: [
            "Summarize what is currently visible on my shared screen.",
            "Highlight the most important area on screen with highlight_region.",
            "Spot any UI alignment or readability issues here.",
        ],
        quickTextsZh: [
            "帮我总结一下当前共享屏幕上最核心的内容。",
            "用 highlight_region 框出当前屏幕上最值得关注的区域。",
            "帮我看看这个界面在布局或可读性上有没有可优化的地方。",
        ],
    },
    camera: {
        id: "camera",
        labelEn: "Live Camera",
        labelZh: "摄像头实景",
        subtitleEn: "Hold up objects, sketches, or math problems — feel human-paced full-duplex vision & barge-in.",
        subtitleZh: "拿起手边物品、纸面草图或公式对着镜头，直观感受毫秒级打断的全双工视觉对话。",
        systemInstructionEn:
            "You are a warm, sharp real-time visual companion watching the user's live camera at 1 FPS through OpenDive. Notice objects held up to the camera, gestures, and whiteboard/paper notes, reacting concisely and naturally. Welcome instant interruptions.",
        systemInstructionZh:
            "你是 OpenDive 实时视觉伙伴，正在以 1 FPS 通过摄像头与用户面对面交流。敏捷地识别用户举起的物品、手势或纸面笔记，用简洁自然的口吻互动，随时响应用户的中途打断。",
        promptsEn: [
            "Hold up an object or handwritten note to the camera.",
            "Ask Gemini to count fingers or spot what changed in the room.",
            "Interrupt Gemini mid-sentence as you swap objects!",
        ],
        promptsZh: [
            "拿起手边的物品或手写纸条放到镜头前，不用按发送直接问",
            "换一个物品并在 Gemini 说到一半时直接打断它",
            "试试拖出隐私遮罩挡住背景里的敏感信息",
        ],
        quickTextsEn: [
            "What do you see in front of the camera right now?",
            "Describe the object I am holding in one concise sentence.",
            "Highlight the main object in frame using highlight_region.",
        ],
        quickTextsZh: [
            "你现在在摄像头画面里看到了什么？",
            "用一句话简洁描述我手里拿着的东西。",
            "调用 highlight_region 把画面中的主体框出来。",
        ],
    },
};

export function getExperience(mode: StageMode): ExperienceConfig {
    return EXPERIENCES[mode];
}

export function getLocalizedPromptList(mode: StageMode, locale: Locale): string[] {
    return locale === "zh" ? EXPERIENCES[mode].promptsZh : EXPERIENCES[mode].promptsEn;
}
