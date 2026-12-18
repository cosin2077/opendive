import { createStream, type Rect } from "@opendive/stream";
import {
    createLiveInteraction,
    exchangeWebRtcOffer,
    GEMINI_LIVE_1_MODEL,
    GEMINI_LIVE_DUPLEX_1_MODEL,
    geminiLiveInteractions,
    type LiveInteractionEvent,
} from "@opendive/stream/gemini";
import { createDive } from "@opendive/stream/session";
import { AnimatePresence, motion } from "framer-motion";
import {
    Activity,
    AlertCircle,
    Camera,
    CheckCircle2,
    ChevronDown,
    Eraser,
    Eye,
    EyeOff,
    Grid3X3,
    KeyRound,
    LayoutDashboard,
    MapPinned,
    Maximize2,
    Minimize2,
    PanelsTopLeft,
    PanelRightClose,
    PanelRightOpen,
    MessageSquare,
    Mic,
    MicOff,
    Monitor,
    PenTool,
    PhoneOff,
    Play,
    Radio,
    RotateCcw,
    Send,
    Settings2,
    Shield,
    Sparkles,
    Square,
    Terminal,
    Timer,
    Trash2,
    Undo2,
    Volume2,
    VolumeX,
    Wrench,
    X,
    Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale, SearchIndexItem } from "../../lib/docs";
import { Navbar } from "../Navbar";
import { WebScene, type WebDriver } from "./WebScene";
import { sceneTools, type SceneStepTiming } from "./scene-tools";
import { getDemoScript } from "./demo-scripts";
import { EXPERIENCES, getLocalizedSteps, STUDIO_TOOLS, type StageMode } from "./presets";
import {
    PAINT_TOOLS,
    parsePaintPaths,
    RasterPaintEngine,
    type BrushKind,
    type LayerBlendMode,
    type PaintStrokeCommand,
} from "./paint-engine";
import {
    computeStrokesBounds,
    listStrokeGroups,
    resolveStrokeGroupName,
    shapeSpecToStroke,
    SketchAnimationQueue,
    strokeIntersectsBox,
    summarizeCanvasGroups,
    type CanvasEraseEffect,
    type SketchShapeSpec,
} from "./sketch-engine";
import {
    drawCoordinateRuler,
    drawHudOverlays,
    drawSourceStage,
    makePresetSketch,
    STAGE_H,
    STAGE_W,
    type AiHighlight,
    type AiStickyNote,
    type Stroke,
} from "./stage-renderer";

interface StudioAppProps {
    locale: Locale;
    currentPath: string;
    searchIndex: SearchIndexItem[];
}

interface ChatMessage {
    id: string;
    role: "user" | "model" | "tool" | "system" | "error";
    text: string;
    time: string;
    hasAudio?: boolean;
    interrupted?: boolean;
    toolName?: string;
    timingLabel?: string;
    isAuthError?: boolean;
}

interface TurnStepRecord {
    step: number;
    name: string;
    argsLabel?: string;
    target: string;
    ok: boolean;
    error?: string;
    batched: boolean;
    modelWaitMs: number;
    cursorMs: number;
    actionMs: number;
    captureMs: number;
    framePushMs: number;
    execTotalMs: number;
    elapsedSinceTurnMs: number;
}

interface TurnTimingSnapshot {
    mode: StageMode;
    transport: "ws" | "webrtc";
    connectApiMs: number;
    connectTransportMs: number;
    connectTotalMs: number;
    prompt: string;
    turnStartedAt: number;
    steps: TurnStepRecord[];
    modelStepsMs: number;
    execTotalMs: number;
    actionsDoneElapsedMs: number;
    finalReplyMs: number;
    turnTotalMs: number;
    completed: boolean;
}

interface WireLogItem {
    id: number;
    time: string;
    tag: string;
    tone: "info" | "ok" | "warn" | "tool" | "err";
    text: string;
}

const BASE_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#fb7185"];
const DEFAULT_MASK: Rect = { x: 0.665, y: 0.025, width: 0.31, height: 0.125 };
const KEY_STORAGE = "opendive-gemini-api-key";

function formatClock(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function nowStamp(): string {
    return new Date().toTimeString().slice(0, 8);
}

function formatFriendlyApiError(raw: string, isZh: boolean): { message: string; isAuthError: boolean } {
    const lower = raw.toLowerCase();
    if (
        lower.includes("api_key_invalid") ||
        lower.includes("api key not valid") ||
        lower.includes("(401)") ||
        lower.includes("(403)")
    ) {
        return {
            isAuthError: true,
            message: isZh
                ? "Gemini API Key 无效或未开通 Live API 权限，请检查并重新填写。"
                : "Your Gemini API key was rejected or lacks Live API access. Please check and re-enter it.",
        };
    }
    if (lower.includes("(429)") || lower.includes("quota") || lower.includes("resource_exhausted")) {
        return {
            isAuthError: false,
            message: isZh
                ? "当前 API Key 配额已达上限（HTTP 429），请稍后重试或在 Google AI Studio 检查额度。"
                : "API quota exceeded (HTTP 429). Please wait a moment or check your Google AI Studio quota.",
        };
    }
    if (lower.includes("failed to fetch") || lower.includes("network")) {
        return {
            isAuthError: false,
            message: isZh
                ? "无法连接 Google API，请检查网络环境后重试。"
                : "Network error reaching Google API. Please check your connection and try again.",
        };
    }
    return {
        isAuthError: false,
        message: isZh
            ? `连接未成功：${raw.slice(0, 140)}（完整详情见下方协议日志）`
            : `Connection failed: ${raw.slice(0, 140)} (see wire logs for details)`,
    };
}

export function StudioApp({ locale, currentPath, searchIndex }: StudioAppProps) {
    const isZh = locale === "zh";

    // --- Theme Observer (keeps 6th ink swatch & canvas palette synced with Light/Dark) ---
    const [isDarkTheme, setIsDarkTheme] = useState(false);
    useEffect(() => {
        const update = () => setIsDarkTheme(document.documentElement.classList.contains("dark"));
        update();
        const obs = new MutationObserver(update);
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        return () => obs.disconnect();
    }, []);

    const paletteColors = [...BASE_COLORS, isDarkTheme ? "#f8fafc" : "#1e293b"];

    // --- BYOK Key State ---
    const [apiKey, setApiKey] = useState("");
    const [keyInvalid, setKeyInvalid] = useState(false);
    const [rememberKey, setRememberKey] = useState(true);
    const [keyModalOpen, setKeyModalOpen] = useState(false);
    const [keyDraft, setKeyDraft] = useState("");
    const [showKeyPlain, setShowKeyPlain] = useState(false);

    // --- Model & Advanced Settings (WebRTC default for instant voice + 2 FPS video) ---
    const [model, setModel] = useState<string>(GEMINI_LIVE_1_MODEL);
    const [transport, setTransport] = useState<"ws" | "webrtc">("webrtc");
    const [voice, setVoice] = useState("Puck");
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [moreScenesOpen, setMoreScenesOpen] = useState(false);
    const moreScenesRef = useRef<HTMLDivElement | null>(null);
    const [speakerMuted, setSpeakerMuted] = useState(false);
    const [micActive, setMicActive] = useState(false);

    // --- Stage & OpenDive Perception State ---
    const [stageMode, setStageMode] = useState<StageMode>("hotel");
    const [brushTool, setBrushTool] = useState<BrushKind | "bucket">("pen");
    const [brushColor, setBrushColor] = useState(BASE_COLORS[0]);
    const [brushSize, setBrushSize] = useState(6);
    const [maskEnabled, setMaskEnabled] = useState(false);
    const [maskRect, setMaskRect] = useState<Rect>(DEFAULT_MASK);
    const [draggingMask, setDraggingMask] = useState(false);
    const [hoveringMask, setHoveringMask] = useState(false);
    const [overlayGrid, setOverlayGrid] = useState(false);
    const [showRoiBox, setShowRoiBox] = useState(false);
    const [showSubtitles, setShowSubtitles] = useState(true);
    const [statusHealthy, setStatusHealthy] = useState(false);
    const [mediaActive, setMediaActive] = useState<StageMode | null>(null);
    const [annotationCount, setAnnotationCount] = useState(0);
    const [sketchGroups, setSketchGroups] = useState<string[]>([]);

    // --- Live Connection, Conversation & Telemetry ---
    const [connState, setConnState] = useState<"idle" | "connecting" | "connected">("idle");
    const [duplexPhase, setDuplexPhase] = useState<"idle" | "listening" | "thinking" | "speaking" | "interrupted">("idle");
    const [elapsedSec, setElapsedSec] = useState(0);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [liveSubtitle, setLiveSubtitle] = useState<{ source: "user" | "model"; text: string } | null>(null);
    const [logs, setLogs] = useState<WireLogItem[]>([]);
    const [showLogs, setShowLogs] = useState(false);
    const [textInput, setTextInput] = useState("");
    const [sendingTurn, setSendingTurn] = useState(false);
    const [micLevel, setMicLevel] = useState(0);
    const [aiLevel, setAiLevel] = useState(0);
    const [telemetry, setTelemetry] = useState({
        accepted: 0,
        delivered: 0,
        skipPct: "0.0",
        diffMs: "0.0",
        roiSavePct: "0",
    });

    // --- Stage Layout, Cinema Theater Focus Mode & Keyless Demo Playback ---
    const [focusMode, setFocusMode] = useState(false);
    const [autoFocus, setAutoFocus] = useState(true);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
    const [dockPromptsOpen, setDockPromptsOpen] = useState(false);
    const dockPromptsRef = useRef<HTMLDivElement | null>(null);
    const [demoState, setDemoState] = useState<"idle" | "playing" | "done">("idle");
    const [demoStepInfo, setDemoStepInfo] = useState<{ current: number; total: number; label: string } | null>(null);
    const demoRunIdRef = useRef(0);

    // --- Refs ---
    const webDriver = useRef<WebDriver | null>(null);
    const [sceneVersion, resetScene] = useState(0);
    const webMode = stageMode === "hotel" || stageMode === "poster";
    const autoFocusRef = useRef(true);
    const pushWsFrameRef = useRef<((forceKeyframe?: boolean) => void) | null>(null);
    const repaintWebRtcRef = useRef<(() => void) | null>(null);
    const sessionTimingRef = useRef({
        startedAt: 0,
        connectApiMs: 0,
        connectTransportMs: 0,
        connectTotalMs: 0,
    });
    const turnTimingRef = useRef<{
        active: boolean;
        mode: StageMode;
        transport: "ws" | "webrtc";
        prompt: string;
        startedAt: number;
        lastModelWaitAt: number;
        pendingBatch: number;
        steps: TurnStepRecord[];
    } | null>(null);
    const publishTiming = useCallback((snap: TurnTimingSnapshot) => {
        try {
            (window as unknown as { __opendiveTiming?: TurnTimingSnapshot }).__opendiveTiming = snap;
        } catch {}
    }, []);
    const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const outboundCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const chatScrollRef = useRef<HTMLDivElement | null>(null);
    const advancedPopoverRef = useRef<HTMLDivElement | null>(null);
    const lastOutboundImgRef = useRef<ImageData | null>(null);
    const webrtcVideoPumpRef = useRef<number | null>(null);
    const subtitleFadeTimerRef = useRef<number | null>(null);
    const transcriptSourcesRef = useRef<Map<string, "user" | "model">>(new Map());

    const strokesRef = useRef<Stroke[]>([]);
    const highlightsRef = useRef<AiHighlight[]>([]);
    const notesRef = useRef<AiStickyNote[]>([]);
    const eraseEffectsRef = useRef<CanvasEraseEffect[]>([]);
    const paintEngineRef = useRef<RasterPaintEngine | null>(null);
    const getPaintEngine = useCallback((): RasterPaintEngine | null => {
        if (typeof document === "undefined") return null;
        if (!paintEngineRef.current) {
            paintEngineRef.current = new RasterPaintEngine(() => {
                streamRef.current?.markActive();
            });
        }
        return paintEngineRef.current;
    }, []);
    const syncSketchGroups = useCallback(() => {
        const rasterLayers = paintEngineRef.current?.listLayerNames() ?? [];
        const demoGroups = listStrokeGroups(strokesRef.current);
        setSketchGroups([...new Set([...rasterLayers, ...demoGroups])]);
    }, []);
    const loadPresetIntoRaster = useCallback(
        (kind: "rocket" | "diagram" | "wireframe") => {
            const eng = getPaintEngine();
            sketchAnimatorRef.current?.interrupt();
            strokesRef.current = [];
            eraseEffectsRef.current = [];
            if (!eng) return;
            eng.clearAll(false);
            const preset = makePresetSketch(kind);
            for (const s of preset) {
                if (s.points.length > 0) {
                    eng.paintStrokeImmediate(
                        {
                            layer: "sketch",
                            brush: "pen",
                            color: s.color,
                            size: s.size,
                            opacity: 1,
                            alphaLock: false,
                            points: s.points,
                        },
                        false,
                    );
                }
            }
            syncSketchGroups();
            streamRef.current?.markActive();
            streamRef.current?.requestKeyframe();
        },
        [getPaintEngine, syncSketchGroups],
    );
    const sketchAnimatorRef = useRef<SketchAnimationQueue | null>(null);
    if (!sketchAnimatorRef.current) {
        sketchAnimatorRef.current = new SketchAnimationQueue({
            onStrokeAdded: (stroke) => {
                strokesRef.current = [...strokesRef.current, stroke];
                syncSketchGroups();
            },
            onFrameDirty: () => {
                streamRef.current?.markActive();
            },
        });
    }
    useEffect(() => {
        // Initialize starter raster sketch once on client mount
        const eng = getPaintEngine();
        if (eng && !eng.hasAnyPixels() && strokesRef.current.length === 0) {
            loadPresetIntoRaster("rocket");
        }
    }, [getPaintEngine, loadPresetIntoRaster]);
    const videoElRef = useRef<HTMLVideoElement | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);
    const toastRef = useRef({ count: 0, until: 0 });
    const maskRectRef = useRef<Rect>(DEFAULT_MASK);
    const effectiveMaskRef = useRef(false);
    const overlayGridRef = useRef(false);
    const showRoiRef = useRef(false);
    const stageModeRef = useRef<StageMode>("hotel");
    const statusHealthyRef = useRef(false);
    const isDarkThemeRef = useRef(false);
    const mediaActiveRef = useRef<StageMode | null>(null);
    const speakerMutedRef = useRef(false);
    const sendingTurnRef = useRef(false);
    const connectSeqRef = useRef(0);
    const streamRef = useRef<ReturnType<typeof createStream> | null>(null);
    const dragRef = useRef<
        | { kind: "draw" }
        | { kind: "mask"; offsetX: number; offsetY: number }
        | null
    >(null);

    // Live session refs
    const pcRef = useRef<RTCPeerConnection | null>(null);
    const dcRef = useRef<RTCDataChannel | null>(null);
    const micStreamRef = useRef<MediaStream | null>(null);
    const wsMicCtxRef = useRef<AudioContext | null>(null);
    const wsMicBindingRef = useRef<ReturnType<ReturnType<typeof createDive>["attachAudio"]> | null>(null);
    const canvasTrackRef = useRef<MediaStreamTrack | null>(null);
    const diveRef = useRef<ReturnType<typeof createDive> | null>(null);
    const wsFeedTimerRef = useRef<number | null>(null);
    const audioCtxRef = useRef<AudioContext | null>(null);
    const activeAudioSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
    const nextAudioAtRef = useRef(0);
    const bargeInTimerRef = useRef<number | null>(null);
    const meterRafRef = useRef<number | null>(null);
    const meterCtxRef = useRef<AudioContext | null>(null);
    const activeModelMsgIdRef = useRef<string | null>(null);
    const activeUserMsgIdRef = useRef<string | null>(null);
    const turnUnlockTimerRef = useRef<number | null>(null);
    const logIdRef = useRef(1);

    const needsMediaPrompt =
        (stageMode === "screen" && mediaActive !== "screen") ||
        (stageMode === "camera" && mediaActive !== "camera");
    // Suppress privacy mask over idle Screen/Camera empty states so no blurry artifact appears!
    const effectiveMaskEnabled = maskEnabled && !needsMediaPrompt && !webMode;

    // Auto-flip 6th brush ink when user toggles theme while selected
    useEffect(() => {
        setBrushColor((prev) => {
            if (prev === "#f8fafc" && !isDarkTheme) return "#1e293b";
            if (prev === "#1e293b" && isDarkTheme) return "#f8fafc";
            return prev;
        });
    }, [isDarkTheme]);

    // Sync refs
    useEffect(() => { autoFocusRef.current = autoFocus; }, [autoFocus]);
    useEffect(() => { maskRectRef.current = maskRect; }, [maskRect]);
    useEffect(() => { effectiveMaskRef.current = effectiveMaskEnabled; }, [effectiveMaskEnabled]);
    useEffect(() => { overlayGridRef.current = overlayGrid; }, [overlayGrid]);
    useEffect(() => { showRoiRef.current = showRoiBox; }, [showRoiBox]);
    useEffect(() => { stageModeRef.current = stageMode; }, [stageMode]);
    useEffect(() => { statusHealthyRef.current = statusHealthy; }, [statusHealthy]);
    useEffect(() => { isDarkThemeRef.current = isDarkTheme; }, [isDarkTheme]);
    useEffect(() => { mediaActiveRef.current = mediaActive; }, [mediaActive]);
    useEffect(() => {
        speakerMutedRef.current = speakerMuted;
        if (audioElRef.current) audioElRef.current.muted = speakerMuted;
        if (speakerMuted) {
            for (const src of activeAudioSourcesRef.current) {
                try { src.stop(); src.disconnect(); } catch {}
            }
            activeAudioSourcesRef.current.clear();
            if (audioCtxRef.current) nextAudioAtRef.current = audioCtxRef.current.currentTime;
        }
    }, [speakerMuted]);

    const stopDemoPlayback = useCallback(
        (exitFocus = false) => {
            demoRunIdRef.current += 1;
            webDriver.current?.cancel();
            sketchAnimatorRef.current?.interrupt();
            setDemoState("idle");
            setDemoStepInfo(null);
            setDuplexPhase("idle");
            if (exitFocus) {
                setFocusMode(false);
                setChatDrawerOpen(false);
                setDockPromptsOpen(false);
            }
        },
        [],
    );

    // Dismiss Settings popover on outside click & Escape; dismiss BYOK modal on Escape (capture phase!)
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                if (keyModalOpen) {
                    e.preventDefault();
                    setKeyModalOpen(false);
                }
                if (advancedOpen) {
                    e.preventDefault();
                    setAdvancedOpen(false);
                    return;
                }
                if (moreScenesOpen) {
                    e.preventDefault();
                    setMoreScenesOpen(false);
                    return;
                }
                if (dockPromptsOpen) {
                    e.preventDefault();
                    setDockPromptsOpen(false);
                    return;
                }
                if (chatDrawerOpen) {
                    e.preventDefault();
                    setChatDrawerOpen(false);
                    return;
                }
                if (focusMode) {
                    e.preventDefault();
                    if (demoState !== "idle") stopDemoPlayback(true);
                    else {
                        setFocusMode(false);
                        setSidebarCollapsed(false);
                    }
                }
            }
        };
        const onPointerDown = (e: PointerEvent) => {
            if (
                advancedOpen &&
                advancedPopoverRef.current &&
                !advancedPopoverRef.current.contains(e.target as Node)
            ) {
                setAdvancedOpen(false);
            }
            if (
                moreScenesOpen &&
                moreScenesRef.current &&
                !moreScenesRef.current.contains(e.target as Node)
            ) {
                setMoreScenesOpen(false);
            }
            if (
                dockPromptsOpen &&
                dockPromptsRef.current &&
                !dockPromptsRef.current.contains(e.target as Node)
            ) {
                setDockPromptsOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("pointerdown", onPointerDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("pointerdown", onPointerDown);
        };
    }, [advancedOpen, chatDrawerOpen, demoState, dockPromptsOpen, focusMode, keyModalOpen, moreScenesOpen, stopDemoPlayback]);

    // Auto-scroll ONLY inside the chat container (NEVER scroll the outer browser page!)
    useEffect(() => {
        const el = chatScrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [messages, chatDrawerOpen]);

    // Load saved BYOK key
    useEffect(() => {
        try {
            const saved = localStorage.getItem(KEY_STORAGE);
            if (saved) {
                setApiKey(saved);
                setKeyDraft(saved);
            }
        } catch {}
    }, []);

    const pushLog = useCallback((tag: string, tone: WireLogItem["tone"], text: string) => {
        setLogs((prev) => [{ id: logIdRef.current++, time: nowStamp(), tag, tone, text }, ...prev].slice(0, 50));
    }, []);

    const scheduleSubtitleFade = useCallback((delayMs = 5200) => {
        if (subtitleFadeTimerRef.current !== null) window.clearTimeout(subtitleFadeTimerRef.current);
        subtitleFadeTimerRef.current = window.setTimeout(() => {
            setLiveSubtitle(null);
            subtitleFadeTimerRef.current = null;
        }, delayMs);
    }, []);

    const appendSystemMessage = useCallback((text: string) => {
        setMessages((prev) => {
            const last = prev[prev.length - 1];
            // Avoid stacking identical consecutive system notices
            if (last?.role === "system" && last.text === text) return prev;
            return [...prev, { id: `sys_${Date.now()}_${Math.random()}`, role: "system", text, time: nowStamp() }];
        });
    }, []);

    const appendTranscriptDelta = useCallback(
        (source: "user" | "model", delta: string) => {
            if (!delta) return;
            if (subtitleFadeTimerRef.current !== null) {
                window.clearTimeout(subtitleFadeTimerRef.current);
                subtitleFadeTimerRef.current = null;
            }
            setLiveSubtitle((prev) => {
                const combined = prev && prev.source === source ? prev.text + delta : delta.trimStart();
                // Keep clean single rolling line (last ~88 chars) without duplicating speaker badges
                const trimmed = combined.length > 96 ? "…" + combined.slice(-94) : combined;
                return { source, text: trimmed };
            });

            setMessages((prev) => {
                const ref = source === "model" ? activeModelMsgIdRef : activeUserMsgIdRef;
                const currentId = ref.current;
                if (currentId) {
                    const idx = prev.findIndex((m) => m.id === currentId);
                    if (idx >= 0) {
                        const copy = [...prev];
                        copy[idx] = { ...copy[idx], text: copy[idx].text + delta };
                        return copy;
                    }
                }
                const id = `${source}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                ref.current = id;
                return [...prev, { id, role: source, text: delta.trimStart(), time: nowStamp() }];
            });
        },
        [],
    );

    const markModelAudioReceived = useCallback(() => {
        const id = activeModelMsgIdRef.current;
        if (!id) return;
        setMessages((prev) =>
            prev.map((m) => (m.id === id && !m.hasAudio ? { ...m, hasAudio: true } : m)),
        );
    }, []);

    // Session elapsed timer
    useEffect(() => {
        if (connState !== "connected") {
            setElapsedSec(0);
            return;
        }
        const start = Date.now();
        const t = window.setInterval(() => setElapsedSec(Math.floor((Date.now() - start) / 1000)), 1000);
        return () => window.clearInterval(t);
    }, [connState]);

    // Rebuild local OpenDive perceptual stream whenever mask state/position changes
    const rebuildPerceptionStream = useCallback(() => {
        streamRef.current?.close();
        const s = createStream({
            sourceId: "opendive-web-studio",
            maxFps: 10,
            diff: { mode: "grid", minChangedCells: 10 },
            masks: effectiveMaskRef.current ? [maskRectRef.current] : [],
        });
        streamRef.current = s;
        void (async () => {
            for await (const frame of s.frames) {
                const imgData = new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height);
                const isDarkSurface =
                    stageModeRef.current === "dashboard" || isDarkThemeRef.current || mediaActiveRef.current !== null;

                const outCtx = outboundCanvasRef.current?.getContext("2d", { willReadFrequently: true });
                const isSketch = stageModeRef.current === "sketch";
                const sendRulerToModel = overlayGridRef.current || isSketch;
                if (outCtx) {
                    outCtx.putImageData(imgData, 0, 0);
                    if (sendRulerToModel) {
                        drawCoordinateRuler(outCtx, {
                            isDarkSurface,
                            maskEnabled: effectiveMaskRef.current,
                            maskRect: maskRectRef.current,
                            coordSpace: isSketch ? "px" : "0-1000",
                        });
                    }
                    lastOutboundImgRef.current = outCtx.getImageData(0, 0, frame.width, frame.height);
                } else {
                    lastOutboundImgRef.current = imgData;
                }

                const dispCtx = displayCanvasRef.current?.getContext("2d");
                if (dispCtx) {
                    dispCtx.putImageData(imgData, 0, 0);
                    if (overlayGridRef.current) {
                        drawCoordinateRuler(dispCtx, {
                            isDarkSurface,
                            maskEnabled: effectiveMaskRef.current,
                            maskRect: maskRectRef.current,
                            coordSpace: isSketch ? "px" : "0-1000",
                        });
                    }
                    drawHudOverlays(dispCtx, {
                        locale,
                        maskEnabled: effectiveMaskRef.current,
                        maskRect: maskRectRef.current,
                        showRoi: showRoiRef.current,
                        lastChanged: frame.changed,
                    });
                }

                const roiSavePct =
                    frame.changed && frame.changedAreaRatio > 0.005 && frame.changedAreaRatio < 0.85
                        ? Math.max(0, 100 - frame.changedAreaRatio * 100).toFixed(0)
                        : "0";
                setTelemetry((prev) => ({ ...prev, roiSavePct }));
            }
        })();
    }, [locale]);

    useEffect(() => {
        rebuildPerceptionStream();
        return () => streamRef.current?.close();
    }, [effectiveMaskEnabled, maskRect, rebuildPerceptionStream]);

    // Smooth 60 FPS paint loop while AI brushstrokes or eraser sweep FX are active
    useEffect(() => {
        let rafId = 0;
        const step = (now: number) => {
            const animator = sketchAnimatorRef.current;
            const activeAnim = animator ? animator.tick(now) : false;
            const paintEng = paintEngineRef.current;
            const activePaint = paintEng ? paintEng.tick() : false;
            const hasFx = eraseEffectsRef.current.length > 0;
            if (hasFx) {
                eraseEffectsRef.current = eraseEffectsRef.current.filter((fx) => now - fx.startedAt < fx.durationMs);
            }
            if ((activeAnim || activePaint || hasFx) && stageModeRef.current === "sketch") {
                const srcCanvas = srcCanvasRef.current;
                const dispCanvas = displayCanvasRef.current;
                const srcCtx = srcCanvas?.getContext("2d", { willReadFrequently: true });
                const dispCtx = dispCanvas?.getContext("2d");
                if (srcCtx && dispCtx) {
                    const isDark = document.documentElement.classList.contains("dark");
                    drawSourceStage(
                        srcCtx,
                        {
                            mode: "sketch",
                            locale,
                            isDark,
                            statusHealthy: statusHealthyRef.current,
                            caretEnabled: true,
                            toastCount: toastRef.current.count,
                            toastUntil: toastRef.current.until,
                            strokes: strokesRef.current,
                            paintCanvas: paintEng?.getCompositeCanvas() ?? null,
                            paintHasPixels: paintEng?.hasAnyPixels() ?? false,
                            paintTip: paintEng?.getActiveTip() ?? null,
                            highlights: highlightsRef.current,
                            notes: notesRef.current,
                            eraseEffects: eraseEffectsRef.current,
                            videoEl: null,
                            mirrorCamera: true,
                        },
                        now,
                    );
                    dispCtx.drawImage(srcCanvas!, 0, 0);
                    if (overlayGridRef.current) {
                        drawCoordinateRuler(dispCtx, {
                            isDarkSurface: isDark,
                            maskEnabled: effectiveMaskRef.current,
                            maskRect: maskRectRef.current,
                            coordSpace: "px",
                        });
                    }
                    drawHudOverlays(dispCtx, {
                        locale,
                        maskEnabled: effectiveMaskRef.current,
                        maskRect: maskRectRef.current,
                        showRoi: showRoiRef.current,
                        lastChanged: undefined,
                    });
                }
            }
            rafId = window.requestAnimationFrame(step);
        };
        rafId = window.requestAnimationFrame(step);
        return () => window.cancelAnimationFrame(rafId);
    }, [locale]);

    // Continuous 120ms source capture -> OpenDive chromatic diff loop
    useEffect(() => {
        const timer = window.setInterval(() => {
            const srcCanvas = srcCanvasRef.current;
            const stream = streamRef.current;
            if (!srcCanvas || !stream) return;
            const ctx = srcCanvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) return;

            const now = performance.now();
            const isDark = document.documentElement.classList.contains("dark");
            if (eraseEffectsRef.current.length > 0) {
                eraseEffectsRef.current = eraseEffectsRef.current.filter((fx) => now - fx.startedAt < fx.durationMs);
            }
            const paintEng = paintEngineRef.current;
            if (stageModeRef.current !== "hotel" && stageModeRef.current !== "poster") drawSourceStage(
                ctx,
                {
                    mode: stageModeRef.current,
                    locale,
                    isDark,
                    statusHealthy: statusHealthyRef.current,
                    caretEnabled: true,
                    toastCount: toastRef.current.count,
                    toastUntil: toastRef.current.until,
                    strokes: strokesRef.current,
                    paintCanvas: stageModeRef.current === "sketch" ? paintEng?.getCompositeCanvas() ?? null : null,
                    paintHasPixels: stageModeRef.current === "sketch" ? paintEng?.hasAnyPixels() ?? false : false,
                    paintTip: stageModeRef.current === "sketch" ? paintEng?.getActiveTip() ?? null : null,
                    highlights: highlightsRef.current,
                    notes: notesRef.current,
                    eraseEffects: eraseEffectsRef.current,
                    videoEl: videoElRef.current,
                    mirrorCamera: true,
                },
                now,
            );

            const img = ctx.getImageData(0, 0, STAGE_W, STAGE_H);
            const t0 = performance.now();
            stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, now);
            const dt = performance.now() - t0;

            const st = stream.stats;
            const skipPct =
                st.accepted > 0 ? (((st.unchanged + st.replaced) / st.accepted) * 100).toFixed(1) : "0.0";
            setTelemetry((prev) => ({
                ...prev,
                accepted: st.accepted,
                delivered: st.delivered,
                skipPct,
                diffMs: dt.toFixed(2),
            }));
        }, 120);
        return () => window.clearInterval(timer);
    }, [locale]);

    useEffect(() => {
        streamRef.current?.requestKeyframe();
    }, [overlayGrid, showRoiBox, stageMode, statusHealthy, isDarkTheme]);

    // --- Execute Live AI Tools on Stage (with smart collision avoidance & deduplication!) ---
    const executeStudioTool = useCallback(
        (name: string, args: Record<string, unknown>): Record<string, unknown> => {
            if (name === "paint") {
                const eng = getPaintEngine();
                if (!eng) return { ok: false, error: "Canvas not mounted" };
                const paths = parsePaintPaths(args.path);
                if (paths.length === 0) {
                    return {
                        ok: false,
                        error: "Invalid path. Pass space-separated x,y coordinates in 800x450 px (e.g. '200,300 260,260 320,270'; separate multiple strokes with ';').",
                        layers: eng.summarizeLayers(),
                    };
                }
                const rawBrush = String(args.brush ?? "pen").toLowerCase();
                const brush: BrushKind =
                    rawBrush === "soft" || rawBrush === "paint" || rawBrush === "smudge" || rawBrush === "eraser"
                        ? rawBrush
                        : "pen";
                const color = typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#1e293b";
                const size = Math.max(2, Math.min(220, Number(args.size ?? 8) || 8));
                const opacity = Math.max(0.05, Math.min(1, Number(args.opacity ?? 1) || 1));
                const layer = typeof args.layer === "string" && args.layer.trim() ? args.layer.trim().toLowerCase().slice(0, 32) : "main";
                const alphaLock = args.alphaLock === true;
                const rawBlend = typeof args.blendMode === "string" ? args.blendMode.toLowerCase() : "";
                const blendMode: LayerBlendMode | undefined =
                    rawBlend === "multiply" || rawBlend === "screen" || rawBlend === "normal" ? rawBlend : undefined;
                const zOrder = args.zOrder === "bottom" || args.zOrder === "top" ? args.zOrder : undefined;
                const clearFirst = args.clearCanvas === true;

                if (clearFirst) {
                    eng.clearAll(true);
                    sketchAnimatorRef.current?.interrupt();
                    strokesRef.current = [];
                    highlightsRef.current = [];
                    notesRef.current = [];
                    eraseEffectsRef.current = [];
                    setAnnotationCount(0);
                }
                const cmds: PaintStrokeCommand[] = paths.map((points) => ({
                    layer,
                    brush,
                    color,
                    size,
                    opacity,
                    alphaLock,
                    blendMode,
                    zOrder,
                    points,
                }));
                const queued = eng.enqueuePaintStrokes(cmds, true);
                syncSketchGroups();
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const brushLbl: Record<BrushKind, [string, string]> = {
                    pen: ["画笔", "Pen"],
                    soft: ["柔光喷枪", "Airbrush"],
                    paint: ["水彩厚涂", "Paint"],
                    smudge: ["涂抹晕染", "Smudge"],
                    eraser: ["橡皮擦", "Eraser"],
                };
                const [zhB, enB] = brushLbl[brush];
                const summary = isZh
                    ? `${clearFirst ? "清空并 " : ""}${zhB}绘制「${layer}」（${queued} 笔）`
                    : `${clearFirst ? "Cleared & " : ""}${enB} on "${layer}" (${queued} stroke${queued > 1 ? "s" : ""})`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `paint(brush="${brush}", layer="${layer}", strokes=${queued}, size=${size}${alphaLock ? ", alphaLock" : ""})`);
                return { ok: true, layer, brush, strokes: queued, layers: eng.summarizeLayers() };
            }
            if (name === "fill") {
                const eng = getPaintEngine();
                if (!eng) return { ok: false, error: "Canvas not mounted" };
                const mode = String(args.mode ?? "bucket").toLowerCase();
                const color = typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#6366f1";
                const opacity = Math.max(0.05, Math.min(1, Number(args.opacity ?? 1) || 1));
                const layer = typeof args.layer === "string" && args.layer.trim() ? args.layer.trim().toLowerCase().slice(0, 32) : "color";
                const clearFirst = args.clearCanvas === true;
                if (clearFirst) {
                    eng.clearAll(true);
                    sketchAnimatorRef.current?.interrupt();
                    strokesRef.current = [];
                    highlightsRef.current = [];
                    notesRef.current = [];
                    eraseEffectsRef.current = [];
                    setAnnotationCount(0);
                }
                if (mode === "lasso") {
                    const paths = parsePaintPaths(args.path);
                    const pts = paths[0] ?? [];
                    if (pts.length < 3) {
                        return { ok: false, error: "fill(mode='lasso') requires at least 3 x,y points in path.", layers: eng.summarizeLayers() };
                    }
                    const feather = Math.max(0, Math.min(24, Number(args.feather ?? 0) || 0));
                    const alphaLock = args.alphaLock === true;
                    const rawBlend = typeof args.blendMode === "string" ? args.blendMode.toLowerCase() : "";
                    const blendMode: LayerBlendMode | undefined =
                        rawBlend === "multiply" || rawBlend === "screen" || rawBlend === "normal" ? rawBlend : undefined;
                    const zOrder = args.zOrder === "bottom" || args.zOrder === "top" ? args.zOrder : undefined;
                    const res = eng.lassoFill({ points: pts, color, opacity, feather, layer, alphaLock, blendMode, zOrder });
                    syncSketchGroups();
                    streamRef.current?.markActive();
                    streamRef.current?.requestKeyframe();
                    const summary = isZh
                        ? `${clearFirst ? "清空并 " : ""}自由铺色「${res.layer}」`
                        : `${clearFirst ? "Cleared & " : ""}Lasso wash on "${res.layer}"`;
                    setMessages((prev) => [
                        ...prev,
                        { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                    ]);
                    pushLog("TOOL", "tool", `fill(lasso, layer="${res.layer}", color=${color}, feather=${feather})`);
                    return { ok: res.ok, layer: res.layer, layers: eng.summarizeLayers() };
                }
                const fx = Number(args.x ?? STAGE_W / 2);
                const fy = Number(args.y ?? STAGE_H / 2);
                const res = eng.bucketFill({ x: fx, y: fy, color, opacity, layer });
                syncSketchGroups();
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const summary = isZh
                    ? `油漆桶填色「${res.layer}」（${Math.round(fx)},${Math.round(fy)}）`
                    : `Bucket fill "${res.layer}" at (${Math.round(fx)},${Math.round(fy)})`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `fill(bucket, ${Math.round(fx)},${Math.round(fy)}, layer="${res.layer}", px=${res.filledPixels})`);
                return { ok: res.ok, layer: res.layer, filledPixels: res.filledPixels, layers: eng.summarizeLayers() };
            }
            if (name === "canvas_tool") {
                const eng = getPaintEngine();
                if (!eng) return { ok: false, error: "Canvas not mounted" };
                const action = String(args.action ?? "list_layers").toLowerCase();
                if (action === "pick_color") {
                    const px = Number(args.x ?? STAGE_W / 2);
                    const py = Number(args.y ?? STAGE_H / 2);
                    const paper = isDarkThemeRef.current ? "#0b0d12" : "#ffffff";
                    const hex = eng.pickColor(px, py, paper);
                    pushLog("TOOL", "tool", `pick_color(${Math.round(px)},${Math.round(py)}) -> ${hex}`);
                    return { ok: true, x: Math.round(px), y: Math.round(py), color: hex };
                }
                const layers = eng.summarizeLayers();
                pushLog("TOOL", "tool", `list_layers() -> [${layers.map((l) => l.layer).join(", ")}]`);
                return { ok: true, layers };
            }
            if (name === "erase") {
                const mode = String(args.mode ?? "clear").toLowerCase();
                const eng = paintEngineRef.current;
                const useRaster = Boolean(eng && (eng.hasAnyPixels() || strokesRef.current.length === 0));
                if (useRaster && eng) {
                    if (mode === "clear") {
                        eng.clearAll(true);
                        sketchAnimatorRef.current?.interrupt();
                        strokesRef.current = [];
                        highlightsRef.current = [];
                        notesRef.current = [];
                        eraseEffectsRef.current = [];
                        setAnnotationCount(0);
                        syncSketchGroups();
                        streamRef.current?.markActive();
                        streamRef.current?.requestKeyframe();
                        const summary = isZh ? "已清空整个画布" : "Cleared the canvas";
                        setMessages((prev) => [
                            ...prev,
                            { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                        ]);
                        pushLog("TOOL", "tool", "erase(clear)");
                        return { ok: true, layers: [] };
                    }
                    if (mode === "layer" || mode === "group") {
                        const rawTarget = String(args.layer ?? args.group ?? "").trim();
                        const res = eng.eraseLayer(rawTarget);
                        if (!res.ok) {
                            const layers = eng.summarizeLayers();
                            const avail = layers.map((l) => l.layer).join(", ") || "none";
                            const summary = isZh
                                ? `未找到「${rawTarget}」图层（当前可用：${avail}）`
                                : `Layer "${rawTarget}" not found (available: ${avail})`;
                            setMessages((prev) => [
                                ...prev,
                                { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                            ]);
                            pushLog("TOOL", "warn", `erase(layer="${rawTarget}") -> not found; available=[${avail}]`);
                            return {
                                ok: false,
                                error: `Layer "${rawTarget}" not found. Call erase(mode="layer") with an exact layer name from layers, or erase(mode="region") with 800x450 coordinates.`,
                                layers,
                            };
                        }
                        if (res.erasedBbox) {
                            eraseEffectsRef.current = [
                                ...eraseEffectsRef.current.slice(-2),
                                {
                                    id: `erase_${Date.now()}`,
                                    ...res.erasedBbox,
                                    label: res.layer!,
                                    startedAt: performance.now(),
                                    durationMs: 760,
                                },
                            ];
                        }
                        syncSketchGroups();
                        streamRef.current?.markActive();
                        streamRef.current?.requestKeyframe();
                        const summary = isZh
                            ? `已擦除「${res.layer}」图层（保留其余图层）`
                            : `Erased layer "${res.layer}" (other layers kept)`;
                        setMessages((prev) => [
                            ...prev,
                            { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                        ]);
                        pushLog("TOOL", "tool", `erase(layer="${res.layer}")`);
                        return { ok: true, layer: res.layer, erasedBbox: res.erasedBbox, layers: eng.summarizeLayers() };
                    }
                    if (mode === "region") {
                        const rx = Math.max(0, Math.min(STAGE_W, Number(args.x ?? 0)));
                        const ry = Math.max(0, Math.min(STAGE_H, Number(args.y ?? 0)));
                        const rw = Math.max(12, Math.min(STAGE_W, Number(args.width ?? 160)));
                        const rh = Math.max(12, Math.min(STAGE_H, Number(args.height ?? 160)));
                        const targetLayer = typeof args.layer === "string" && args.layer.trim() ? args.layer.trim() : undefined;
                        const res = eng.eraseRegion({ x: rx, y: ry, width: rw, height: rh, layer: targetLayer });
                        eraseEffectsRef.current = [
                            ...eraseEffectsRef.current.slice(-2),
                            {
                                id: `erase_r_${Date.now()}`,
                                x: rx,
                                y: ry,
                                width: rw,
                                height: rh,
                                label: targetLayer ?? (isZh ? "局部区域" : "region"),
                                startedAt: performance.now(),
                                durationMs: 700,
                            },
                        ];
                        syncSketchGroups();
                        streamRef.current?.markActive();
                        streamRef.current?.requestKeyframe();
                        const layers = eng.summarizeLayers();
                        const summary = isZh
                            ? `已擦除指定区域（清除 ${res.clearedPixels} 像素）`
                            : `Erased region (${res.clearedPixels} px cleared)`;
                        setMessages((prev) => [
                            ...prev,
                            { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                        ]);
                        pushLog("TOOL", "tool", `erase(region) -> clearedPx=${res.clearedPixels}`);
                        if (!res.ok) {
                            return {
                                ok: false,
                                clearedPixels: 0,
                                error: "No painted pixels inside that box. Check layers bboxes or the 800x450 ruler and retry.",
                                layers,
                            };
                        }
                        return { ok: true, clearedPixels: res.clearedPixels, layers };
                    }
                    if (mode === "undo") {
                        const count = Math.max(1, Math.min(20, Math.round(Number(args.count ?? 1))));
                        const undone = eng.undo(count);
                        syncSketchGroups();
                        streamRef.current?.markActive();
                        streamRef.current?.requestKeyframe();
                        const summary = isZh ? `已撤销最近 ${undone} 步绘制` : `Undid last ${undone} paint step(s)`;
                        setMessages((prev) => [
                            ...prev,
                            { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                        ]);
                        pushLog("TOOL", "tool", `erase(undo=${count}) -> undone=${undone}`);
                        return { ok: undone > 0, undone, layers: eng.summarizeLayers() };
                    }
                }
                if (mode === "group" || mode === "layer") return executeStudioTool("erase_group", { ...args, group: args.group ?? args.layer });
                if (mode === "region") return executeStudioTool("erase_region", args);
                if (mode === "undo") return executeStudioTool("undo_strokes", args);
                return executeStudioTool("clear_canvas", args);
            }
            if (name === "annotate") {
                const kind = String(args.kind ?? "text").toLowerCase();
                const isPx = stageModeRef.current === "sketch";
                if (kind === "highlight") {
                    const x01k = isPx ? (Number(args.x ?? 100) / STAGE_W) * 1000 : Number(args.x ?? 100);
                    const y01k = isPx ? (Number(args.y ?? 100) / STAGE_H) * 1000 : Number(args.y ?? 100);
                    const w01k = isPx ? (Number(args.width ?? 180) / STAGE_W) * 1000 : Number(args.width ?? 220);
                    const h01k = isPx ? (Number(args.height ?? 120) / STAGE_H) * 1000 : Number(args.height ?? 160);
                    return executeStudioTool("highlight_region", {
                        x: x01k,
                        y: y01k,
                        width: w01k,
                        height: h01k,
                        label: args.text,
                    });
                }
                if (kind === "note") {
                    const x01k = isPx ? (Number(args.x ?? 520) / STAGE_W) * 1000 : Number(args.x ?? 620);
                    const y01k = isPx ? (Number(args.y ?? 260) / STAGE_H) * 1000 : Number(args.y ?? 540);
                    return executeStudioTool("add_sticky_note", {
                        x: x01k,
                        y: y01k,
                        text: args.text,
                        color: args.color,
                    });
                }
                const labelText = String(args.text ?? "").trim().slice(0, 64);
                if (!labelText) return { ok: false, error: "Missing text content" };
                const tx = isPx
                    ? Math.max(10, Math.min(STAGE_W - 10, Number(args.x ?? STAGE_W / 2)))
                    : (Math.max(0, Math.min(1000, Number(args.x ?? 500))) / 1000) * STAGE_W;
                const ty = isPx
                    ? Math.max(20, Math.min(STAGE_H - 10, Number(args.y ?? 60)))
                    : (Math.max(0, Math.min(1000, Number(args.y ?? 100))) / 1000) * STAGE_H;
                const grp = typeof args.group === "string" && args.group.trim() ? args.group.trim().toLowerCase().slice(0, 32) : "label";
                const st: Stroke = {
                    color: typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#4f46e5",
                    size: 18,
                    points: [{ x: tx, y: ty }],
                    group: grp,
                    by: "ai",
                    label: labelText,
                    progress: 0,
                };
                sketchAnimatorRef.current?.enqueue([st], 90);
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const allStrokes = [...strokesRef.current, ...(sketchAnimatorRef.current?.peekQueued() ?? [])];
                const allGroups = listStrokeGroups(allStrokes);
                setSketchGroups(allGroups);
                const summary = isZh ? `画布写字：「${st.label}」` : `Wrote "${st.label}"`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `annotate(text="${st.label}")`);
                return { ok: true, groups: allGroups, canvasGroups: summarizeCanvasGroups(allStrokes) };
            }
            if (name === "draw_batch" || name === "draw_shape") {
                const rawGroup = typeof args.group === "string" && args.group.trim() ? args.group.trim().toLowerCase() : "drawing";
                const rawItems: SketchShapeSpec[] =
                    name === "draw_batch" && Array.isArray(args.items)
                        ? (args.items as SketchShapeSpec[]).slice(0, 28)
                        : [args as unknown as SketchShapeSpec];
                const built: Stroke[] = [];
                for (const spec of rawItems) {
                    const st = shapeSpecToStroke(spec, rawGroup);
                    if (st) built.push(st);
                }
                if (built.length === 0) {
                    return { error: "No valid shapes supplied. Pass kind + coordinates (0..1000)." };
                }
                sketchAnimatorRef.current?.enqueue(built, built.length > 10 ? 115 : 145);
                streamRef.current?.markActive();
                const allGroups = [...new Set([...listStrokeGroups(strokesRef.current), rawGroup])];
                setSketchGroups(allGroups);
                const summary = isZh
                    ? `正在画布绘制「${rawGroup}」（${built.length} 笔）`
                    : `Drawing "${rawGroup}" (${built.length} strokes)`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `${name}(group="${rawGroup}", strokes=${built.length})`);
                return { ok: true, group: rawGroup, drawn: built.length, groups: allGroups };
            }
            if (name === "erase_group") {
                const rawGroup = String(args.group ?? "").trim().toLowerCase();
                const allCurrent = [...strokesRef.current, ...(sketchAnimatorRef.current?.peekQueued() ?? [])];
                if (!rawGroup) return { ok: false, error: "Missing group name to erase", canvasGroups: summarizeCanvasGroups(allCurrent) };
                const resolvedGroup = resolveStrokeGroupName(allCurrent, rawGroup);
                if (!resolvedGroup) {
                    const currentGroups = summarizeCanvasGroups(allCurrent);
                    const available = currentGroups.map((g) => g.group).join(", ") || "none";
                    const summary = isZh
                        ? `未找到「${rawGroup}」分组（当前可用：${available}）`
                        : `Group "${rawGroup}" not found (available: ${available})`;
                    setMessages((prev) => [
                        ...prev,
                        { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                    ]);
                    pushLog("TOOL", "warn", `erase_group("${rawGroup}") -> not found; available=[${available}]`);
                    return {
                        ok: false,
                        error: `Group "${rawGroup}" not found on canvas. Call erase(mode="group") with an exact group name from canvasGroups, or use erase(mode="region") with 800x450 pixel coordinates from canvasGroups / the ruler.`,
                        canvasGroups: currentGroups,
                    };
                }
                const matching = allCurrent.filter((s) => (s.group ?? "").toLowerCase() === resolvedGroup);
                const bounds = computeStrokesBounds(matching);
                const isPx = stageModeRef.current === "sketch";
                const erasedBbox = bounds
                    ? isPx
                        ? {
                              x: Math.round(bounds.x),
                              y: Math.round(bounds.y),
                              width: Math.round(bounds.width),
                              height: Math.round(bounds.height),
                          }
                        : {
                              x: Math.round((bounds.x / STAGE_W) * 1000),
                              y: Math.round((bounds.y / STAGE_H) * 1000),
                              width: Math.round((bounds.width / STAGE_W) * 1000),
                              height: Math.round((bounds.height / STAGE_H) * 1000),
                          }
                    : undefined;
                if (bounds) {
                    eraseEffectsRef.current = [
                        ...eraseEffectsRef.current.slice(-2),
                        {
                            id: `erase_${Date.now()}`,
                            ...bounds,
                            label: resolvedGroup,
                            startedAt: performance.now(),
                            durationMs: 760,
                        },
                    ];
                }
                // Drop ONLY this group's queued strokes — never interrupt unrelated newly queued groups!
                sketchAnimatorRef.current?.dropGroup(resolvedGroup);
                const remaining = strokesRef.current.filter((s) => (s.group ?? "").toLowerCase() !== resolvedGroup);
                const removed = matching.length;
                strokesRef.current = remaining;
                const allRemaining = [...remaining, ...(sketchAnimatorRef.current?.peekQueued() ?? [])];
                const groupsLeft = listStrokeGroups(allRemaining);
                setSketchGroups(groupsLeft);
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const summary = isZh
                    ? `已精准擦除「${resolvedGroup}」（移除 ${removed} 笔，保留其余图层）`
                    : `Erased "${resolvedGroup}" (${removed} strokes removed; other layers kept)`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `erase_group("${resolvedGroup}") -> removed=${removed}`);
                return {
                    ok: true,
                    group: resolvedGroup,
                    removed,
                    erasedBbox,
                    canvasGroups: summarizeCanvasGroups(allRemaining),
                };
            }
            if (name === "erase_region") {
                sketchAnimatorRef.current?.interrupt();
                const isPx = stageModeRef.current === "sketch";
                const rx = isPx
                    ? Math.max(0, Math.min(STAGE_W, Number(args.x ?? 0)))
                    : (Math.max(0, Math.min(1000, Number(args.x ?? 0))) / 1000) * STAGE_W;
                const ry = isPx
                    ? Math.max(0, Math.min(STAGE_H, Number(args.y ?? 0)))
                    : (Math.max(0, Math.min(1000, Number(args.y ?? 0))) / 1000) * STAGE_H;
                const rw = isPx
                    ? Math.max(16, Math.min(STAGE_W, Number(args.width ?? 160)))
                    : (Math.max(20, Math.min(1000, Number(args.width ?? 200))) / 1000) * STAGE_W;
                const rh = isPx
                    ? Math.max(16, Math.min(STAGE_H, Number(args.height ?? 160)))
                    : (Math.max(20, Math.min(1000, Number(args.height ?? 200))) / 1000) * STAGE_H;
                const box = { x: rx, y: ry, width: rw, height: rh };
                eraseEffectsRef.current = [
                    ...eraseEffectsRef.current.slice(-2),
                    {
                        id: `erase_r_${Date.now()}`,
                        ...box,
                        label: isZh ? "局部区域" : "region",
                        startedAt: performance.now(),
                        durationMs: 720,
                    },
                ];
                const before = strokesRef.current.length;
                strokesRef.current = strokesRef.current.filter((s) => !strokeIntersectsBox(s, box));
                const removed = before - strokesRef.current.length;
                const groupsLeft = listStrokeGroups(strokesRef.current);
                const currentGroups = summarizeCanvasGroups(strokesRef.current);
                setSketchGroups(groupsLeft);
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const summary = isZh
                    ? `已擦除指定区域（清除 ${removed} 笔）`
                    : `Erased region (${removed} strokes removed)`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `erase_region() -> removed=${removed}`);
                if (removed === 0) {
                    return {
                        ok: false,
                        removed: 0,
                        error: "No strokes intersected that region. Use the visible 800x450 pixel ruler or canvasGroups bboxes to retry with accurate coordinates or erase(mode='group').",
                        canvasGroups: currentGroups,
                    };
                }
                return { ok: true, removed, canvasGroups: currentGroups };
            }
            if (name === "undo_strokes") {
                sketchAnimatorRef.current?.interrupt();
                const count = Math.max(1, Math.min(30, Math.round(Number(args.count ?? 1))));
                const before = strokesRef.current.length;
                strokesRef.current = strokesRef.current.slice(0, Math.max(0, before - count));
                const removed = before - strokesRef.current.length;
                const groupsLeft = listStrokeGroups(strokesRef.current);
                setSketchGroups(groupsLeft);
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const summary = isZh ? `已撤销最近 ${removed} 笔` : `Undid last ${removed} stroke(s)`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `undo_strokes(${count}) -> removed=${removed}`);
                return { ok: true, removed, remainingStrokes: strokesRef.current.length, remainingGroups: groupsLeft };
            }
            if (name === "clear_canvas") {
                sketchAnimatorRef.current?.interrupt();
                strokesRef.current = [];
                highlightsRef.current = [];
                notesRef.current = [];
                eraseEffectsRef.current = [];
                setAnnotationCount(0);
                setSketchGroups([]);
                streamRef.current?.markActive();
                streamRef.current?.requestKeyframe();
                const summary = isZh ? "已清空整个画布" : "Cleared the canvas";
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", "clear_canvas()");
                return { ok: true };
            }
            if (name === "set_status_alert") {
                const healthy = args.state === "healthy";
                setStatusHealthy(healthy);
                statusHealthyRef.current = healthy;
                streamRef.current?.markActive();
                const summary = isZh
                    ? `已将监控状态灯切换为 ${healthy ? "绿色 HEALTHY" : "红色 ALERT"}`
                    : `Switched status light to ${healthy ? "GREEN HEALTHY" : "RED ALERT"}`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `${name} -> ${healthy ? "healthy" : "alert"}`);
                return { ok: true, state: healthy ? "healthy" : "alert" };
            }
            if (name === "highlight_region") {
                const h: AiHighlight = {
                    id: `hl_${Date.now()}`,
                    x: Math.max(10, Math.min(920, Number(args.x ?? 100))),
                    y: Math.max(40, Math.min(900, Number(args.y ?? 100))),
                    width: Math.max(60, Math.min(960, Number(args.width ?? 220))),
                    height: Math.max(60, Math.min(900, Number(args.height ?? 160))),
                    label: String(args.label || (isZh ? "重点区域" : "Focus")),
                    createdAt: Date.now(),
                };
                // Deduplicate overlapping highlights with same label or close center
                const filtered = highlightsRef.current.filter(
                    (existing) =>
                        existing.label !== h.label &&
                        (Math.abs(existing.x - h.x) > 80 || Math.abs(existing.y - h.y) > 80),
                );
                highlightsRef.current = [...filtered.slice(-2), h];
                setAnnotationCount(highlightsRef.current.length + notesRef.current.length);
                streamRef.current?.markActive();
                const summary = isZh
                    ? `已在画布框出「${h.label}」`
                    : `Highlighted "${h.label}"`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `${name}("${h.label}" @ ${Math.round(h.x)},${Math.round(h.y)})`);
                return { ok: true, id: h.id };
            }
            if (name === "add_sticky_note") {
                const color = args.color === "emerald" || args.color === "amber" ? args.color : "indigo";
                let nx = Math.max(40, Math.min(730, Number(args.x ?? 620)));
                let ny = Math.max(90, Math.min(780, Number(args.y ?? 540)));

                // Smart collision avoidance: don't cover Dashboard left status card or active highlight borders
                const hitsDashboardCard = stageModeRef.current === "dashboard" && nx < 490 && ny < 560;
                const hitsHighlight = highlightsRef.current.some(
                    (hl) => nx < hl.x + hl.width + 20 && nx + 245 > hl.x && ny < hl.y + hl.height + 20 && ny + 120 > hl.y,
                );
                if (hitsDashboardCard || hitsHighlight) {
                    const slotIdx = notesRef.current.length % 3;
                    nx = 560 + slotIdx * 24;
                    ny = 620 + slotIdx * 70;
                }

                const text = String(args.text || "Note").trim();
                const n: AiStickyNote = { id: `note_${Date.now()}`, x: nx, y: ny, text, color };
                const deduped = notesRef.current.filter((existing) => existing.text !== text);
                notesRef.current = [...deduped.slice(-2), n];
                setAnnotationCount(highlightsRef.current.length + notesRef.current.length);
                streamRef.current?.markActive();
                const summary = isZh ? `已在画布贴上便签：「${n.text}」` : `Pinned sticky note: "${n.text}"`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `${name}("${n.text}")`);
                return { ok: true, id: n.id };
            }
            if (name === "clear_annotations") {
                highlightsRef.current = [];
                notesRef.current = [];
                setAnnotationCount(0);
                setTelemetry((prev) => ({ ...prev, roiSavePct: "0" }));
                streamRef.current?.markActive();
                pushLog("TOOL", "tool", "clear_annotations()");
                return { ok: true };
            }
            return { error: `Unknown tool: ${name}` };
        },
        [getPaintEngine, isZh, pushLog, syncSketchGroups],
    );

    // --- Flush queued WebAudio PCM playback immediately (barge-in / stop / mute) ---
    const flushPcmQueue = useCallback(() => {
        for (const src of activeAudioSourcesRef.current) {
            try {
                src.onended = null;
                src.stop();
                src.disconnect();
            } catch {}
        }
        activeAudioSourcesRef.current.clear();
        if (audioCtxRef.current) {
            nextAudioAtRef.current = audioCtxRef.current.currentTime;
        } else {
            nextAudioAtRef.current = 0;
        }
    }, []);

    // --- Unified Barge-In Handler (WebRTC + WebSocket, Live 1 + Duplex 1) ---
    const handleBargeIn = useCallback(() => {
        webDriver.current?.cancel();
        const droppedStrokes = (sketchAnimatorRef.current?.interrupt() ?? 0) + (paintEngineRef.current?.interrupt() ?? 0);
        flushPcmQueue();
        const interruptedId = activeModelMsgIdRef.current;
        activeModelMsgIdRef.current = null;
        if (interruptedId) {
            setMessages((prev) =>
                prev.map((m) => (m.id === interruptedId ? { ...m, interrupted: true } : m)),
            );
        }
        sendingTurnRef.current = false;
        setSendingTurn(false);
        if (turnUnlockTimerRef.current !== null) {
            window.clearTimeout(turnUnlockTimerRef.current);
            turnUnlockTimerRef.current = null;
        }
        setAiLevel(0);
        setLiveSubtitle((prev) => (prev?.source === "model" ? null : prev));
        setDuplexPhase("interrupted");
        if (droppedStrokes > 0) {
            streamRef.current?.requestKeyframe();
            pushWsFrameRef.current?.(true);
            repaintWebRtcRef.current?.();
        }
        pushLog(
            "BARGE-IN",
            "warn",
            droppedStrokes > 0
                ? isZh
                    ? `⚡ 已即时打断语音与作画（中断剩余 ${droppedStrokes} 笔）`
                    : `⚡ Barge-in — flushed audio & halted ${droppedStrokes} queued strokes`
                : isZh
                  ? "⚡ 已即时打断 AI 语音并清空播放缓冲"
                  : "⚡ Barge-in — audio queue flushed",
        );
        if (bargeInTimerRef.current !== null) window.clearTimeout(bargeInTimerRef.current);
        bargeInTimerRef.current = window.setTimeout(() => {
            setDuplexPhase((cur) => (cur === "interrupted" ? "listening" : cur));
            bargeInTimerRef.current = null;
        }, 1200);
    }, [flushPcmQueue, isZh, pushLog]);

    // --- 24 kHz WebAudio PCM Playback (WebSocket mode) ---
    const playPcm24kBase64 = useCallback(
        (b64: string) => {
            markModelAudioReceived();
            if (speakerMutedRef.current) return;
            try {
                if (!audioCtxRef.current) {
                    audioCtxRef.current = new AudioContext({ sampleRate: 24000 });
                    nextAudioAtRef.current = audioCtxRef.current.currentTime;
                }
                const ctx = audioCtxRef.current;
                if (ctx.state === "suspended") void ctx.resume();
                const bin = atob(b64);
                const samples = Math.floor(bin.length / 2);
                const f32 = new Float32Array(samples);
                let sumSq = 0;
                for (let i = 0; i < samples; i++) {
                    let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
                    if (v >= 0x8000) v -= 0x10000;
                    const f = v / 32768;
                    f32[i] = f;
                    sumSq += f * f;
                }
                setAiLevel(Math.min(1, Math.sqrt(sumSq / Math.max(1, samples)) * 3.4));
                setDuplexPhase("speaking");

                const buf = ctx.createBuffer(1, samples, 24000);
                buf.copyToChannel(f32, 0);
                const src = ctx.createBufferSource();
                src.buffer = buf;
                src.connect(ctx.destination);
                activeAudioSourcesRef.current.add(src);
                src.onended = () => {
                    activeAudioSourcesRef.current.delete(src);
                    if (activeAudioSourcesRef.current.size === 0) setAiLevel(0);
                };
                const now = ctx.currentTime;
                if (nextAudioAtRef.current < now) nextAudioAtRef.current = now + 0.02;
                src.start(nextAudioAtRef.current);
                nextAudioAtRef.current += buf.duration;
            } catch {}
        },
        [markModelAudioReceived],
    );

    // --- External Media Helpers (Screen / Camera) ---
    const stopExternalMedia = useCallback(() => {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        if (videoElRef.current) {
            videoElRef.current.srcObject = null;
            videoElRef.current = null;
        }
        setMediaActive(null);
    }, []);

    const startScreenShare = useCallback(async () => {
        stopExternalMedia();
        try {
            const displayOpts: Record<string, unknown> = {
                video: { frameRate: 10 },
                audio: false,
                selfBrowserSurface: "exclude",
                surfaceSwitching: "include",
            };
            const CaptureCtrl = (window as unknown as { CaptureController?: new () => { setFocusBehavior?: (b: string) => void } })
                .CaptureController;
            if (CaptureCtrl) {
                const ctrl = new CaptureCtrl();
                try { ctrl.setFocusBehavior?.("no-focus-change"); } catch {}
                displayOpts.controller = ctrl;
            }
            const ms = await navigator.mediaDevices.getDisplayMedia(displayOpts as DisplayMediaStreamOptions);
            const v = document.createElement("video");
            v.srcObject = ms;
            v.muted = true;
            v.playsInline = true;
            await v.play();
            ms.getVideoTracks()[0]?.addEventListener("ended", () => stopExternalMedia());
            mediaStreamRef.current = ms;
            videoElRef.current = v;
            setMediaActive("screen");
            streamRef.current?.requestKeyframe();
            pushLog("MEDIA", "ok", isZh ? "已接入实时屏幕共享（焦点保留在 Studio）" : "Screen share active (focus kept on Studio)");
        } catch {
            pushLog("MEDIA", "warn", isZh ? "已取消屏幕共享" : "Screen share cancelled");
        }
    }, [isZh, pushLog, stopExternalMedia]);

    const startCamera = useCallback(async () => {
        stopExternalMedia();
        try {
            const ms = await navigator.mediaDevices.getUserMedia({ video: { width: 960, height: 540 }, audio: false });
            const v = document.createElement("video");
            v.srcObject = ms;
            v.muted = true;
            v.playsInline = true;
            await v.play();
            mediaStreamRef.current = ms;
            videoElRef.current = v;
            setMediaActive("camera");
            streamRef.current?.requestKeyframe();
            pushLog("MEDIA", "ok", isZh ? "已开启摄像头画面" : "Camera active");
        } catch {
            pushLog("MEDIA", "warn", isZh ? "未授予摄像头权限" : "Camera permission denied");
        }
    }, [isZh, pushLog, stopExternalMedia]);

    // --- Stop Microphone Capture ---
    const stopWsMic = useCallback(() => {
        wsMicBindingRef.current?.detach();
        wsMicBindingRef.current = null;
        void wsMicCtxRef.current?.close().catch(() => {});
        wsMicCtxRef.current = null;
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        setMicActive(false);
        setMicLevel(0);
    }, []);

    // --- Stop Live Gemini Session ---
    const stopLiveSession = useCallback(
        (reason?: string) => {
            // Invalidate any in-flight startLiveSession() promise chain immediately
            webDriver.current?.cancel();
            connectSeqRef.current += 1;
            if (wsFeedTimerRef.current !== null) {
                window.clearInterval(wsFeedTimerRef.current);
                wsFeedTimerRef.current = null;
            }
            if (webrtcVideoPumpRef.current !== null) {
                window.clearInterval(webrtcVideoPumpRef.current);
                webrtcVideoPumpRef.current = null;
            }
            if (subtitleFadeTimerRef.current !== null) {
                window.clearTimeout(subtitleFadeTimerRef.current);
                subtitleFadeTimerRef.current = null;
            }
            if (turnUnlockTimerRef.current !== null) {
                window.clearTimeout(turnUnlockTimerRef.current);
                turnUnlockTimerRef.current = null;
            }
            if (bargeInTimerRef.current !== null) {
                window.clearTimeout(bargeInTimerRef.current);
                bargeInTimerRef.current = null;
            }
            if (meterRafRef.current !== null) {
                cancelAnimationFrame(meterRafRef.current);
                meterRafRef.current = null;
            }
            flushPcmQueue();
            transcriptSourcesRef.current.clear();
            stopWsMic();
            try {
                if (dcRef.current && dcRef.current.readyState === "open") {
                    dcRef.current.send(JSON.stringify({ event_type: "interaction.complete" }));
                }
            } catch {}
            try { dcRef.current?.close(); } catch {}
            try { pcRef.current?.close(); } catch {}
            canvasTrackRef.current?.stop();
            diveRef.current?.close();
            void meterCtxRef.current?.close().catch(() => {});

            pcRef.current = null;
            dcRef.current = null;
            canvasTrackRef.current = null;
            diveRef.current = null;
            meterCtxRef.current = null;
            pushWsFrameRef.current = null;
            repaintWebRtcRef.current = null;
            turnTimingRef.current = null;
            activeModelMsgIdRef.current = null;
            activeUserMsgIdRef.current = null;
            sendingTurnRef.current = false;
            if (audioElRef.current) audioElRef.current.srcObject = null;

            setConnState("idle");
            setDuplexPhase("idle");
            setSendingTurn(false);
            setLiveSubtitle(null);
            setMicLevel(0);
            setAiLevel(0);
            setTelemetry((prev) => ({ ...prev, roiSavePct: "0" }));
            if (reason) {
                setFocusMode(false);
                setSidebarCollapsed(false);
                setChatDrawerOpen(false);
                setDockPromptsOpen(false);
                pushLog("SESSION", "info", reason);
                appendSystemMessage(reason);
            }
        },
        [appendSystemMessage, flushPcmQueue, pushLog, stopWsMic],
    );

    useEffect(() => {
        return () => {
            demoRunIdRef.current += 1;
            stopLiveSession();
            stopExternalMedia();
        };
    }, [stopLiveSession, stopExternalMedia]);

    // --- Wire Live Audio Level Meters for WebRTC ---
    const attachAudioMeters = useCallback((micStream: MediaStream | null, remoteStream: MediaStream | null) => {
        try {
            if (meterRafRef.current !== null) cancelAnimationFrame(meterRafRef.current);
            void meterCtxRef.current?.close().catch(() => {});
            const ctx = new AudioContext();
            meterCtxRef.current = ctx;

            let micAnalyser: AnalyserNode | null = null;
            let aiAnalyser: AnalyserNode | null = null;

            if (micStream && micStream.getAudioTracks().length > 0) {
                micAnalyser = ctx.createAnalyser();
                micAnalyser.fftSize = 256;
                ctx.createMediaStreamSource(micStream).connect(micAnalyser);
            }
            if (remoteStream && remoteStream.getAudioTracks().length > 0) {
                aiAnalyser = ctx.createAnalyser();
                aiAnalyser.fftSize = 256;
                ctx.createMediaStreamSource(remoteStream).connect(aiAnalyser);
            }

            const micBuf = new Uint8Array(128);
            const aiBuf = new Uint8Array(128);
            const tick = () => {
                if (micAnalyser) {
                    micAnalyser.getByteTimeDomainData(micBuf);
                    let sum = 0;
                    for (let i = 0; i < micBuf.length; i++) {
                        const d = (micBuf[i] - 128) / 128;
                        sum += d * d;
                    }
                    setMicLevel(Math.min(1, Math.sqrt(sum / micBuf.length) * 4));
                }
                if (aiAnalyser) {
                    aiAnalyser.getByteTimeDomainData(aiBuf);
                    let sum = 0;
                    for (let i = 0; i < aiBuf.length; i++) {
                        const d = (aiBuf[i] - 128) / 128;
                        sum += d * d;
                    }
                    const lvl = Math.min(1, Math.sqrt(sum / aiBuf.length) * 4);
                    setAiLevel(lvl);
                    if (lvl > 0.08) setDuplexPhase("speaking");
                    else setDuplexPhase((p) => (p === "speaking" ? "listening" : p));
                }
                meterRafRef.current = requestAnimationFrame(tick);
            };
            meterRafRef.current = requestAnimationFrame(tick);
        } catch {}
    }, []);

    // --- Toggle Live Microphone ---
    const toggleLiveMic = useCallback(async () => {
        if (connState !== "connected") return;

        if (pcRef.current) {
            if (!micStreamRef.current) {
                pushLog("MIC", "warn", isZh ? "当前会话未授权麦克风，请断开后重新授权" : "Reconnect to grant mic permission");
                return;
            }
            const next = !micActive;
            micStreamRef.current.getAudioTracks().forEach((t) => {
                t.enabled = next;
            });
            setMicActive(next);
            if (!next) setMicLevel(0);
            return;
        }

        if (micActive) {
            stopWsMic();
            pushLog("MIC", "info", isZh ? "已关闭麦克风" : "Microphone off");
            return;
        }
        if (!diveRef.current) return;
        try {
            const mic = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
            micStreamRef.current = mic;
            const binding = diveRef.current.attachAudio();
            wsMicBindingRef.current = binding;

            const ctx = new AudioContext({ sampleRate: 16000 });
            wsMicCtxRef.current = ctx;
            if (ctx.state === "suspended") await ctx.resume();
            const source = ctx.createMediaStreamSource(mic);
            const proc = ctx.createScriptProcessor(2048, 1, 1);
            proc.onaudioprocess = (ev) => {
                if (binding.signal.aborted) return;
                const f32 = ev.inputBuffer.getChannelData(0);
                const i16 = new Int16Array(f32.length);
                let sum = 0;
                for (let i = 0; i < f32.length; i++) {
                    const s = Math.max(-1, Math.min(1, f32[i]));
                    i16[i] = s < 0 ? s * 32768 : s * 32767;
                    sum += s * s;
                }
                setMicLevel(Math.min(1, Math.sqrt(sum / f32.length) * 4));
                binding.push({ samples: i16, sampleRate: ctx.sampleRate, capturedAt: performance.now() });
            };
            source.connect(proc);
            proc.connect(ctx.destination);
            setMicActive(true);
            pushLog("MIC", "ok", isZh ? "麦克风已开启，直接对着说话即可！" : "Mic active — speak directly!");
        } catch {
            stopWsMic();
            pushLog("MIC", "warn", isZh ? "未获得麦克风权限（仍可打字提问）" : "Mic denied (you can still type)");
        }
    }, [connState, isZh, micActive, pushLog, stopWsMic]);

    // --- Start Live Session ---
    const startLiveSession = useCallback(
        async (overrideKey?: string, overrideMode?: StageMode, overrideModel?: string, overrideTransport?: "ws" | "webrtc") => {
            const effectiveKey = (overrideKey ?? apiKey).trim();
            if (!effectiveKey) {
                setKeyDraft(apiKey);
                setKeyModalOpen(true);
                return;
            }

            try {
                if (!audioCtxRef.current) {
                    audioCtxRef.current = new AudioContext({ sampleRate: 24000 });
                    nextAudioAtRef.current = audioCtxRef.current.currentTime;
                }
                if (audioCtxRef.current.state === "suspended") void audioCtxRef.current.resume();
            } catch {}

            const targetMode = overrideMode ?? stageModeRef.current;
            const targetModel = overrideModel ?? model;
            const targetTransport = overrideTransport ?? transport;
            const isDuplex = targetModel === GEMINI_LIVE_DUPLEX_1_MODEL;

            stopLiveSession();
            stopDemoPlayback(false);
            const mySeq = ++connectSeqRef.current;
            setKeyInvalid(false);
            setConnState("connecting");
            const connectStartedAt = performance.now();
            sessionTimingRef.current = {
                startedAt: connectStartedAt,
                connectApiMs: 0,
                connectTransportMs: 0,
                connectTotalMs: 0,
            };

            const finalizeTurnTiming = () => {
                const tt = turnTimingRef.current;
                if (!tt || !tt.active) return;
                tt.active = false;
                const now = performance.now();
                const turnTotalMs = Math.round(now - tt.startedAt);
                const finalReplyMs = Math.max(0, Math.round(now - tt.lastModelWaitAt));
                const modelStepsMs = tt.steps.reduce((s, st) => s + st.modelWaitMs, 0);
                const execTotalMs = tt.steps.reduce((s, st) => s + st.execTotalMs, 0);
                const actionsDoneElapsedMs = tt.steps.length ? tt.steps[tt.steps.length - 1]!.elapsedSinceTurnMs : 0;
                const snap: TurnTimingSnapshot = {
                    mode: tt.mode,
                    transport: tt.transport,
                    connectApiMs: sessionTimingRef.current.connectApiMs,
                    connectTransportMs: sessionTimingRef.current.connectTransportMs,
                    connectTotalMs: sessionTimingRef.current.connectTotalMs,
                    prompt: tt.prompt,
                    turnStartedAt: tt.startedAt,
                    steps: [...tt.steps],
                    modelStepsMs,
                    execTotalMs,
                    actionsDoneElapsedMs,
                    finalReplyMs,
                    turnTotalMs,
                    completed: true,
                };
                publishTiming(snap);
                if (tt.steps.length > 0) {
                    const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);
                    const summary = isZh
                        ? `⏱ 完成 ${tt.steps.length} 步操作 · 页面操作完成 ${fmt(actionsDoneElapsedMs)}（推理 ${fmt(modelStepsMs)} + 执行抓帧 ${fmt(execTotalMs)}）· 含语音收尾总计 ${fmt(turnTotalMs)}`
                        : `⏱ ${tt.steps.length} actions done in ${fmt(actionsDoneElapsedMs)} (model ${fmt(modelStepsMs)} + UI ${fmt(execTotalMs)}) · total w/ reply ${fmt(turnTotalMs)}`;
                    appendSystemMessage(summary);
                    pushLog("TIMING", "ok", summary);
                }
            };

            const exp = EXPERIENCES[targetMode];
            const web = targetMode === "hotel" || targetMode === "poster";
            const tools = web ? sceneTools : targetMode === "sketch" ? PAINT_TOOLS : STUDIO_TOOLS;
            const seen = new Set<string>();
            const execute = async (id: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
                if (connectSeqRef.current !== mySeq) return { error: "Inactive session" };
                if (!web) {
                    const res = executeStudioTool(name, args);
                    // Push updated canvas frames after painting/erasing so Gemini sees both early & finished brushstrokes
                    const triggerSync = () => {
                        if (connectSeqRef.current !== mySeq) return;
                        if (pushWsFrameRef.current) pushWsFrameRef.current(true);
                        else {
                            streamRef.current?.requestKeyframe();
                            repaintWebRtcRef.current?.();
                        }
                    };
                    window.setTimeout(triggerSync, 260);
                    if (name === "paint" || name === "fill") {
                        window.setTimeout(triggerSync, 1150);
                    }
                    return res;
                }
                if (!webDriver.current || !id || seen.has(id)) return { error: "Inactive or duplicate action" };
                seen.add(id);
                if (turnUnlockTimerRef.current !== null) window.clearTimeout(turnUnlockTimerRef.current);
                turnUnlockTimerRef.current = window.setTimeout(() => {
                    sendingTurnRef.current = false;
                    setSendingTurn(false);
                }, 25000);

                const tt = turnTimingRef.current;
                const callArrivedAt = performance.now();
                let batched = false;
                let modelWaitMs = 0;
                if (tt && tt.active) {
                    tt.pendingBatch += 1;
                    if (tt.pendingBatch === 1) {
                        modelWaitMs = Math.max(0, Math.round(callArrivedAt - tt.lastModelWaitAt));
                    } else {
                        batched = true;
                    }
                }

                const driver = webDriver.current;
                const rawResult = await driver.run(name, args);
                if (connectSeqRef.current !== mySeq || driver !== webDriver.current) {
                    if (tt && tt.active) tt.pendingBatch = Math.max(0, tt.pendingBatch - 1);
                    return { error: "Scene changed" };
                }

                const stepTiming = (rawResult as { _timing?: SceneStepTiming })._timing;
                const wireResult: Record<string, unknown> = { ...rawResult };
                delete wireResult._timing;

                // Push updated scene frame immediately so Gemini sees post-action DOM with zero polling lag
                const tPush0 = performance.now();
                if (pushWsFrameRef.current) {
                    pushWsFrameRef.current(true);
                } else {
                    streamRef.current?.requestKeyframe();
                    repaintWebRtcRef.current?.();
                }
                const framePushMs = Math.round(performance.now() - tPush0);
                const execTotalMs = (stepTiming?.totalMs ?? 0) + framePushMs;

                const ok = !("error" in rawResult);
                const summary = ok ? String((rawResult as { target: string }).target) : String((rawResult as { error: string }).error);
                const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);
                const timingLabel = tt && tt.active
                    ? batched
                        ? isZh
                            ? `同批 · 执行 ${fmt(execTotalMs)}`
                            : `batch · ui ${fmt(execTotalMs)}`
                        : isZh
                          ? `推理 ${fmt(modelWaitMs)} · 执行 ${fmt(execTotalMs)}`
                          : `think ${fmt(modelWaitMs)} · ui ${fmt(execTotalMs)}`
                    : undefined;

                if (tt && tt.active) {
                    tt.steps.push({
                        step: tt.steps.length + 1,
                        name,
                        argsLabel: typeof args.label === "string" ? args.label : undefined,
                        target: summary,
                        ok,
                        error: ok ? undefined : summary,
                        batched,
                        modelWaitMs,
                        cursorMs: stepTiming?.cursorMs ?? 0,
                        actionMs: stepTiming?.actionMs ?? 0,
                        captureMs: stepTiming?.captureMs ?? 0,
                        framePushMs,
                        execTotalMs,
                        elapsedSinceTurnMs: Math.round(performance.now() - tt.startedAt),
                    });
                    tt.pendingBatch = Math.max(0, tt.pendingBatch - 1);
                    if (tt.pendingBatch === 0) {
                        tt.lastModelWaitAt = performance.now();
                    }
                    const modelStepsMs = tt.steps.reduce((s, st) => s + st.modelWaitMs, 0);
                    const totalExec = tt.steps.reduce((s, st) => s + st.execTotalMs, 0);
                    publishTiming({
                        mode: tt.mode,
                        transport: tt.transport,
                        connectApiMs: sessionTimingRef.current.connectApiMs,
                        connectTransportMs: sessionTimingRef.current.connectTransportMs,
                        connectTotalMs: sessionTimingRef.current.connectTotalMs,
                        prompt: tt.prompt,
                        turnStartedAt: tt.startedAt,
                        steps: [...tt.steps],
                        modelStepsMs,
                        execTotalMs: totalExec,
                        actionsDoneElapsedMs: tt.steps[tt.steps.length - 1]!.elapsedSinceTurnMs,
                        finalReplyMs: 0,
                        turnTotalMs: Math.round(performance.now() - tt.startedAt),
                        completed: false,
                    });
                }

                pushLog("TOOL", "tool", `${name} · ${summary}${timingLabel ? ` (${timingLabel})` : ""}`);
                setMessages(prev => [
                    ...prev,
                    { id: "tool_" + mySeq + "_" + id, role: "tool", toolName: name, text: summary, timingLabel, time: nowStamp() },
                ]);
                return wireResult;
            };
            const sysPrompt = isZh ? exp.systemInstructionZh : exp.systemInstructionEn;

            try {
                pushLog("API", "info", `POST /v1beta/interactions (${targetModel}, store=false)...`);
                const session = await createLiveInteraction({
                    apiKey: effectiveKey,
                    model: targetModel,
                    systemInstruction: sysPrompt,
                    tools,
                    thinkingLevel: !isDuplex && web ? "minimal" : "low",
                    speechConfig: [{ voice, language: isZh ? "zh-CN" : "en-US" }],
                    mintAuthToken: true,
                });
                if (connectSeqRef.current !== mySeq) return;
                const apiDoneAt = performance.now();
                sessionTimingRef.current.connectApiMs = Math.round(apiDoneAt - connectStartedAt);
                pushLog("TOKEN", "ok", `auth_token minted (${session.interactionId.slice(0, 14)}…, ${sessionTimingRef.current.connectApiMs}ms)`);

                if (targetTransport === "webrtc") {
                    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
                    pcRef.current = pc;

                    let remoteAudioStream: MediaStream | null = null;
                    pc.ontrack = (ev) => {
                        if (connectSeqRef.current !== mySeq) return;
                        if (ev.track.kind === "audio") {
                            remoteAudioStream = ev.streams[0] || new MediaStream([ev.track]);
                            if (audioElRef.current) {
                                audioElRef.current.srcObject = remoteAudioStream;
                                audioElRef.current.muted = speakerMutedRef.current;
                                void audioElRef.current.play().catch(() => {});
                            }
                            attachAudioMeters(micStreamRef.current, remoteAudioStream);
                            pushLog("AUDIO", "ok", isZh ? "Gemini 实时语音输出已接通" : "Gemini live voice output connected");
                        }
                    };

                    let webrtcTick = 0;
                    const repaintOutboundForWebRtc = () => {
                        const outCtx = outboundCanvasRef.current?.getContext("2d");
                        const latest = lastOutboundImgRef.current;
                        if (!outCtx || !latest) return;
                        outCtx.putImageData(latest, 0, 0);
                        webrtcTick = (webrtcTick + 1) & 1;
                        outCtx.fillStyle = webrtcTick ? "rgba(1,1,1,0.02)" : "rgba(254,254,254,0.02)";
                        outCtx.fillRect(STAGE_W - 2, STAGE_H - 2, 2, 2);
                    };
                    repaintWebRtcRef.current = repaintOutboundForWebRtc;

                    const decodeDcPayload = async (raw: unknown): Promise<LiveInteractionEvent | null> => {
                        let txt: string;
                        if (typeof raw === "string") txt = raw;
                        else if (raw instanceof Blob) txt = await raw.text();
                        else if (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw)) txt = new TextDecoder().decode(raw);
                        else return null;
                        return txt.trim() ? (JSON.parse(txt) as LiveInteractionEvent) : null;
                    };

                    // Serialize DataChannel messages so async Blob decoding never reorders events,
                    // AND coalesce sketch tool bursts (90ms) so clear/erase always run BEFORE draws in the same burst!
                    let dcWireChain: Promise<void> = Promise.resolve();
                    interface QueuedSketchCall {
                        msg: LiveInteractionEvent;
                        replyChannel?: RTCDataChannel;
                        seq: number;
                    }
                    let sketchBurstQueue: QueuedSketchCall[] = [];
                    let sketchBurstTimer: number | null = null;
                    let sketchBurstSeq = 0;

                    const sketchCallPriority = (msg: LiveInteractionEvent): number => {
                        const n = msg.name ?? "";
                        const a = (msg.arguments || {}) as Record<string, unknown>;
                        if (n === "clear_canvas" || (n === "erase" && String(a.mode ?? "clear").toLowerCase() === "clear")) return 0;
                        if (n === "erase" || n === "erase_group" || n === "erase_region" || n === "undo_strokes") return 1;
                        if ((n === "paint" || n === "fill") && a.clearCanvas === true) return 2;
                        if (n === "fill" || n === "paint" || n === "draw_batch" || n === "draw_shape") return 3;
                        return 4;
                    };

                    const flushSketchBurst = async () => {
                        sketchBurstTimer = null;
                        if (connectSeqRef.current !== mySeq || sketchBurstQueue.length === 0) return;
                        const batch = sketchBurstQueue.splice(0, sketchBurstQueue.length);
                        batch.sort((a, b) => {
                            const pa = sketchCallPriority(a.msg);
                            const pb = sketchCallPriority(b.msg);
                            return pa !== pb ? pa - pb : a.seq - b.seq;
                        });
                        for (const item of batch) {
                            if (connectSeqRef.current !== mySeq) return;
                            const { msg, replyChannel } = item;
                            const result = await execute(msg.call_id ?? "", msg.name!, (msg.arguments || {}) as Record<string, unknown>);
                            if (connectSeqRef.current !== mySeq) return;
                            const replyPayload = JSON.stringify({
                                event_type: "function_result",
                                call_id: msg.call_id ?? "",
                                name: msg.name,
                                is_error: Boolean(result.error),
                                result,
                            });
                            const outCh = replyChannel?.readyState === "open" ? replyChannel : dcRef.current;
                            if (outCh?.readyState === "open") outCh.send(replyPayload);
                        }
                    };

                    const handleWebRtcWireMessage = (ev: MessageEvent, replyChannel?: RTCDataChannel) => {
                        dcWireChain = dcWireChain.then(async () => {
                            if (connectSeqRef.current !== mySeq) return;
                            try {
                                const msg = await decodeDcPayload(ev.data);
                                if (!msg || typeof msg.event_type !== "string") return;

                                if (msg.event_type === "interaction.connected") {
                                    streamRef.current?.requestKeyframe();
                                    repaintOutboundForWebRtc();
                                    window.setTimeout(() => {
                                        if (connectSeqRef.current === mySeq) repaintOutboundForWebRtc();
                                    }, 180);
                                    window.setTimeout(() => {
                                        if (connectSeqRef.current === mySeq) repaintOutboundForWebRtc();
                                    }, 420);
                                    pushLog("LIVE", "ok", "interaction.connected");
                                } else if (msg.event_type === "output.transcript.start") {
                                    const src: "user" | "model" = msg.source === "user" ? "user" : "model";
                                    if (msg.transcript_id) transcriptSourcesRef.current.set(msg.transcript_id, src);
                                    if (src === "model") {
                                        activeUserMsgIdRef.current = null;
                                        setDuplexPhase("speaking");
                                    } else {
                                        activeModelMsgIdRef.current = null;
                                    }
                                } else if (msg.event_type === "output.transcript.delta") {
                                    if (msg.transcription_type !== "interim" && msg.text) {
                                        const src: "user" | "model" =
                                            (msg.transcript_id ? transcriptSourcesRef.current.get(msg.transcript_id) : undefined) ??
                                            (msg.source === "user" ? "user" : "model");
                                        if (src === "model") {
                                            activeUserMsgIdRef.current = null;
                                            setDuplexPhase("speaking");
                                        } else {
                                            activeModelMsgIdRef.current = null;
                                        }
                                        appendTranscriptDelta(src, msg.text);
                                        if (src === "model") markModelAudioReceived();
                                    }
                                } else if (msg.event_type === "output.transcript.stop") {
                                    if (msg.transcript_id) transcriptSourcesRef.current.delete(msg.transcript_id);
                                    activeModelMsgIdRef.current = null;
                                    activeUserMsgIdRef.current = null;
                                    scheduleSubtitleFade(5200);
                                } else if (msg.event_type === "output.interrupted") {
                                    if (sketchBurstTimer !== null) {
                                        window.clearTimeout(sketchBurstTimer);
                                        sketchBurstTimer = null;
                                    }
                                    sketchBurstQueue = [];
                                    handleBargeIn();
                                } else if (msg.event_type === "function_call" && msg.name) {
                                    if (targetMode === "sketch") {
                                        sketchBurstQueue.push({ msg, replyChannel, seq: ++sketchBurstSeq });
                                        if (sketchBurstTimer !== null) window.clearTimeout(sketchBurstTimer);
                                        sketchBurstTimer = window.setTimeout(() => {
                                            void flushSketchBurst();
                                        }, 110);
                                    } else {
                                        const result = await execute(msg.call_id ?? "", msg.name, (msg.arguments || {}) as Record<string, unknown>);
                                        if (connectSeqRef.current !== mySeq) return;
                                        const replyPayload = JSON.stringify({
                                            event_type: "function_result",
                                            call_id: msg.call_id ?? "",
                                            name: msg.name,
                                            is_error: Boolean(result.error),
                                            result,
                                        });
                                        const outCh = replyChannel?.readyState === "open" ? replyChannel : dcRef.current;
                                        if (outCh?.readyState === "open") outCh.send(replyPayload);
                                    }
                                } else if (msg.event_type === "usage_update") {
                                    pushLog("USAGE", "info", `tokens=${String(msg.total_tokens ?? "?")}`);
                                } else if (msg.event_type === "interaction.status_update" && msg.status === "idle") {
                                    if (sketchBurstTimer !== null) {
                                        window.clearTimeout(sketchBurstTimer);
                                        await flushSketchBurst();
                                    }
                                    activeModelMsgIdRef.current = null;
                                    sendingTurnRef.current = false;
                                    setSendingTurn(false);
                                    setDuplexPhase("listening");
                                    scheduleSubtitleFade(5200);
                                    finalizeTurnTiming();
                                    if (turnUnlockTimerRef.current !== null) {
                                        window.clearTimeout(turnUnlockTimerRef.current);
                                        turnUnlockTimerRef.current = null;
                                    }
                                } else if (msg.event_type === "error") {
                                    sendingTurnRef.current = false;
                                    setSendingTurn(false);
                                    pushLog("ERROR", "err", msg.error?.message || "Live server error");
                                }
                            } catch (err) {
                                pushLog("DC-ERR", "err", err instanceof Error ? err.message : String(err));
                            }
                        });
                    };

                    pc.ondatachannel = (ev) => {
                        const serverCh = ev.channel;
                        pushLog("DC", "ok", `server channel "${serverCh.label}" attached`);
                        serverCh.onmessage = (m) => {
                            void handleWebRtcWireMessage(m, serverCh);
                        };
                    };

                    pc.onconnectionstatechange = () => {
                        if (connectSeqRef.current !== mySeq) return;
                        if (pc.connectionState === "connected") {
                            const connectedAt = performance.now();
                            sessionTimingRef.current.connectTransportMs = Math.round(connectedAt - apiDoneAt);
                            sessionTimingRef.current.connectTotalMs = Math.round(connectedAt - connectStartedAt);
                            streamRef.current?.requestKeyframe();
                            repaintOutboundForWebRtc();
                            if (webrtcVideoPumpRef.current !== null) window.clearInterval(webrtcVideoPumpRef.current);
                            webrtcVideoPumpRef.current = window.setInterval(repaintOutboundForWebRtc, 500);

                            // Clear any stale invalid-key error cards once live connection succeeds
                            setMessages((prev) => prev.filter((m) => !(m.role === "error" && m.isAuthError)));
                            setConnState("connected");
                            setDuplexPhase("listening");
                            if (web && autoFocusRef.current) setFocusMode(true);
                            appendSystemMessage(
                                isDuplex
                                    ? isZh
                                        ? `🎙️ 全双工 WebRTC 已连通（duplex-1 · ${exp.labelZh}）！请直接开口说话，AI 说话时可随时插嘴打断。`
                                        : `🎙️ Full-Duplex WebRTC live (duplex-1 · ${exp.labelEn})! Speak naturally and interrupt anytime.`
                                    : isZh
                                      ? `🎙️ 实时音视频流已连通（live-1 · ${exp.labelZh}）！直接对着麦克风说话，或随时在下方打字提问。`
                                      : `🎙️ Live voice & video connected (live-1 · ${exp.labelEn})! Speak directly or type below.`,
                            );
                        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
                            stopLiveSession(isZh ? `WebRTC 连接已断开 (${pc.connectionState})` : `WebRTC ${pc.connectionState}`);
                        }
                    };

                    const dc = pc.createDataChannel("events");
                    dcRef.current = dc;
                    dc.onmessage = (m) => {
                        void handleWebRtcWireMessage(m, dc);
                    };

                    streamRef.current?.requestKeyframe();
                    repaintOutboundForWebRtc();
                    const outCanvas = outboundCanvasRef.current;
                    if (outCanvas) {
                        const canvasStream = outCanvas.captureStream(2);
                        const vTrack = canvasStream.getVideoTracks()[0];
                        if (vTrack) {
                            canvasTrackRef.current = vTrack;
                            pc.addTrack(vTrack, canvasStream);
                        }
                    }

                    if (navigator.mediaDevices?.getUserMedia) {
                        try {
                            const mic = await navigator.mediaDevices.getUserMedia({
                                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                            });
                            if (connectSeqRef.current !== mySeq) {
                                mic.getTracks().forEach((t) => t.stop());
                                pc.close();
                                return;
                            }
                            micStreamRef.current = mic;
                            for (const t of mic.getAudioTracks()) pc.addTrack(t, mic);
                            setMicActive(true);
                            attachAudioMeters(mic, remoteAudioStream);
                        } catch {
                            if (connectSeqRef.current !== mySeq) {
                                pc.close();
                                return;
                            }
                            pc.addTransceiver("audio", { direction: "recvonly" });
                            setMicActive(false);
                            pushLog("MIC", "warn", isZh ? "未获得麦克风权限，已降级为仅收听" : "Mic unavailable — receive-only");
                        }
                    } else {
                        pc.addTransceiver("audio", { direction: "recvonly" });
                    }

                    const offer = await pc.createOffer();
                    if (connectSeqRef.current !== mySeq) { pc.close(); return; }
                    await pc.setLocalDescription(offer);
                    await new Promise<void>((resolve) => {
                        if (pc.iceGatheringState === "complete") return resolve();
                        const timeout = window.setTimeout(resolve, 1500);
                        pc.onicegatheringstatechange = () => {
                            if (pc.iceGatheringState === "complete") {
                                window.clearTimeout(timeout);
                                resolve();
                            }
                        };
                    });
                    if (connectSeqRef.current !== mySeq) { pc.close(); return; }

                    const { answerSdp } = await exchangeWebRtcOffer({
                        interactionId: session.interactionId,
                        authToken: session.authToken!,
                        offerSdp: pc.localDescription!.sdp,
                    });
                    if (connectSeqRef.current !== mySeq) { pc.close(); return; }
                    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
                    pushLog("SDP", "info", isZh ? "WebRTC Answer 交换成功，等待 ICE 连通…" : "SDP answer set, connecting ICE…");
                } else {
                    const wsSketchBurst: Array<{
                        id: string;
                        name: string;
                        args: Record<string, unknown>;
                        respond: (r: Record<string, unknown>) => void;
                        seq: number;
                    }> = [];
                    let wsBurstTimer: number | null = null;
                    let wsBurstSeq = 0;
                    const wsSketchPriority = (name: string, args: Record<string, unknown>): number => {
                        if (name === "clear_canvas" || (name === "erase" && String(args.mode ?? "clear").toLowerCase() === "clear")) return 0;
                        if (name === "erase" || name === "erase_group" || name === "erase_region" || name === "undo_strokes") return 1;
                        if ((name === "paint" || name === "fill") && args.clearCanvas === true) return 2;
                        if (name === "fill" || name === "paint" || name === "draw_batch" || name === "draw_shape") return 3;
                        return 4;
                    };
                    const flushWsSketchBurst = async () => {
                        wsBurstTimer = null;
                        if (connectSeqRef.current !== mySeq || wsSketchBurst.length === 0) return;
                        const batch = wsSketchBurst.splice(0, wsSketchBurst.length);
                        batch.sort((a, b) => {
                            const pa = wsSketchPriority(a.name, a.args);
                            const pb = wsSketchPriority(b.name, b.args);
                            return pa !== pb ? pa - pb : a.seq - b.seq;
                        });
                        for (const item of batch) {
                            if (connectSeqRef.current !== mySeq) return;
                            const result = await execute(item.id, item.name, item.args);
                            item.respond(result);
                        }
                    };
                    const dive = createDive({
                        sourceId: "opendive-studio-ws",
                        maxFps: web ? 4 : 1,
                        masks: effectiveMaskRef.current ? [maskRectRef.current] : [],
                        allowedTools: tools.map((t) => t.name!).filter(Boolean),
                        provider: geminiLiveInteractions({
                            interactionId: session.interactionId,
                            model: targetModel,
                            authToken: session.authToken,
                            overlayGrid: targetMode === "sketch" ? false : overlayGridRef.current,
                            onAudioChunk: (b64) => playPcm24kBase64(b64),
                            onRawEvent: (msg) => {
                                if (msg.event_type === "usage_update") {
                                    pushLog("USAGE", "info", `tokens=${String(msg.total_tokens ?? "?")}`);
                                } else if (msg.event_type === "error") {
                                    pushLog("ERROR", "err", msg.error?.message || "WS error");
                                }
                            },
                        }),
                        onEvent: (ev) => {
                            if (connectSeqRef.current !== mySeq) return;
                            if (ev.type === "text") {
                                activeUserMsgIdRef.current = null;
                                setDuplexPhase("speaking");
                                appendTranscriptDelta("model", ev.text);
                            } else if (ev.type === "transcript") {
                                activeModelMsgIdRef.current = null;
                                appendTranscriptDelta("user", ev.text);
                            } else if (ev.type === "toolCall") {
                                if (targetMode === "sketch") {
                                    wsSketchBurst.push({
                                        id: ev.call.id,
                                        name: ev.call.name,
                                        args: ev.call.args,
                                        respond: (r) => ev.call.respond(r),
                                        seq: ++wsBurstSeq,
                                    });
                                    if (wsBurstTimer !== null) window.clearTimeout(wsBurstTimer);
                                    wsBurstTimer = window.setTimeout(() => {
                                        void flushWsSketchBurst();
                                    }, 110);
                                } else {
                                    void execute(ev.call.id, ev.call.name, ev.call.args).then((result) => ev.call.respond(result));
                                }
                            } else if (ev.type === "interrupted") {
                                if (wsBurstTimer !== null) {
                                    window.clearTimeout(wsBurstTimer);
                                    wsBurstTimer = null;
                                }
                                wsSketchBurst.length = 0;
                                handleBargeIn();
                            } else if (ev.type === "turnComplete") {
                                if (wsBurstTimer !== null) {
                                    window.clearTimeout(wsBurstTimer);
                                    void flushWsSketchBurst();
                                }
                                activeModelMsgIdRef.current = null;
                                sendingTurnRef.current = false;
                                setSendingTurn(false);
                                setDuplexPhase("listening");
                                setAiLevel(0);
                                scheduleSubtitleFade(5200);
                                finalizeTurnTiming();
                                if (turnUnlockTimerRef.current !== null) {
                                    window.clearTimeout(turnUnlockTimerRef.current);
                                    turnUnlockTimerRef.current = null;
                                }
                            } else if (ev.type === "error") {
                                sendingTurnRef.current = false;
                                setSendingTurn(false);
                                pushLog("ERROR", "err", String(ev.error));
                            }
                        },
                    });
                    diveRef.current = dive;
                    await dive.start();
                    if (connectSeqRef.current !== mySeq) {
                        dive.close();
                        return;
                    }
                    const connectedAt = performance.now();
                    sessionTimingRef.current.connectTransportMs = Math.round(connectedAt - apiDoneAt);
                    sessionTimingRef.current.connectTotalMs = Math.round(connectedAt - connectStartedAt);
                    setMessages((prev) => prev.filter((m) => !(m.role === "error" && m.isAuthError)));
                    setConnState("connected");
                    setDuplexPhase("listening");
                    if (web && autoFocusRef.current) setFocusMode(true);
                    appendSystemMessage(
                        isDuplex
                            ? isZh
                                ? `已连通 Duplex 1（WebSocket · ${exp.labelZh}），点右上「开麦说话」即可语音互动。`
                                : `Connected to Duplex 1 (WebSocket · ${exp.labelEn}). Click Mic to speak.`
                            : isZh
                              ? `已连通 Gemini Live 1（WebSocket · ${exp.labelZh}）！下方打字或点「开麦说话」均可互动。`
                              : `Connected to Gemini Live 1 (WebSocket · ${exp.labelEn})! Type below or click Mic.`,
                    );

                    const pushFrame = (forceKeyframe = false) => {
                        if (!diveRef.current || diveRef.current.state !== "running" || (!forceKeyframe && !web && sendingTurnRef.current)) return;
                        const srcCanvas = srcCanvasRef.current;
                        if (!srcCanvas) return;
                        if (forceKeyframe) diveRef.current.stream.requestKeyframe();
                        if (targetMode === "sketch") {
                            const outCanvas = outboundCanvasRef.current;
                            const outCtx = outCanvas?.getContext("2d", { willReadFrequently: true });
                            if (outCtx) {
                                outCtx.drawImage(srcCanvas, 0, 0);
                                drawCoordinateRuler(outCtx, {
                                    isDarkSurface: isDarkThemeRef.current,
                                    maskEnabled: effectiveMaskRef.current,
                                    maskRect: maskRectRef.current,
                                    coordSpace: "px",
                                });
                                const img = outCtx.getImageData(0, 0, STAGE_W, STAGE_H);
                                diveRef.current.stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, performance.now());
                                return;
                            }
                        }
                        const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
                        if (!srcCtx) return;
                        const img = srcCtx.getImageData(0, 0, STAGE_W, STAGE_H);
                        diveRef.current.stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, performance.now());
                    };
                    pushWsFrameRef.current = pushFrame;
                    pushFrame(true);
                    window.setTimeout(() => {
                        if (connectSeqRef.current === mySeq) pushFrame(true);
                    }, 350);
                    wsFeedTimerRef.current = window.setInterval(() => pushFrame(false), 1400);
                }
            } catch (err) {
                if (connectSeqRef.current !== mySeq) return;
                const raw = err instanceof Error ? err.message : String(err);
                pushLog("FAILED", "err", raw);
                const friendly = formatFriendlyApiError(raw, isZh);
                if (friendly.isAuthError) setKeyInvalid(true);
                setMessages((prev) => [
                    ...prev,
                    {
                        id: `err_${Date.now()}`,
                        role: "error",
                        text: friendly.message,
                        time: nowStamp(),
                        isAuthError: friendly.isAuthError,
                    },
                ]);
                stopLiveSession();
            }
        },
        [
            apiKey,
            appendSystemMessage,
            appendTranscriptDelta,
            attachAudioMeters,
            executeStudioTool,
            handleBargeIn,
            isZh,
            markModelAudioReceived,
            model,
            playPcm24kBase64,
            publishTiming,
            pushLog,
            scheduleSubtitleFade,
            stopDemoPlayback,
            stopLiveSession,
            transport,
            voice,
        ],
    );

    // --- Keyless Real-DOM Demo Playback (zero API key required!) ---
    const startDemoPlayback = useCallback(
        async (requestedMode?: StageMode) => {
            const targetMode: StageMode =
                requestedMode ??
                (stageModeRef.current === "screen" || stageModeRef.current === "camera"
                    ? "hotel"
                    : stageModeRef.current);

            stopLiveSession();
            const runId = ++demoRunIdRef.current;
            const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
            const alive = () => demoRunIdRef.current === runId;

            stopExternalMedia();
            highlightsRef.current = [];
            notesRef.current = [];
            setAnnotationCount(0);
            setLiveSubtitle(null);
            setDockPromptsOpen(false);
            setChatDrawerOpen(false);
            setSidebarCollapsed(false);

            const isWebTarget = targetMode === "hotel" || targetMode === "poster";
            if (isWebTarget) {
                setMaskEnabled(false);
                setOverlayGrid(false);
                setShowRoiBox(false);
            } else if (targetMode === "sketch") {
                sketchAnimatorRef.current?.interrupt();
                paintEngineRef.current?.clearAll(false);
                strokesRef.current = [];
                eraseEffectsRef.current = [];
                setSketchGroups([]);
                setMaskEnabled(false);
            } else if (targetMode === "dashboard") {
                strokesRef.current = [];
                setStatusHealthy(false);
                statusHealthyRef.current = false;
                setMaskRect(DEFAULT_MASK);
                setMaskEnabled(true);
            }

            setStageMode(targetMode);
            stageModeRef.current = targetMode;
            if (isWebTarget) resetScene((v) => v + 1);
            setFocusMode(true);
            setDemoState("playing");
            setDuplexPhase("thinking");

            const script = getDemoScript(targetMode, isZh);
            const promptText = isZh ? script.promptZh : script.promptEn;
            const expCfg = EXPERIENCES[targetMode];
            setDemoStepInfo({
                current: 0,
                total: script.steps.length,
                label: isZh ? "准备真实网页场景…" : "Preparing live scene…",
            });

            setMessages((prev) => [
                ...prev.slice(-10),
                {
                    id: `demo_sys_${runId}`,
                    role: "system",
                    text: isZh
                        ? `🎬 免 Key 演示模式（${expCfg.labelZh}）：按实测 Gemini Live 1 轨迹驱动真实网页与 AI 光标。`
                        : `🎬 Keyless Demo Mode (${expCfg.labelEn}): driving real DOM & AI cursor using recorded Gemini Live 1 traces.`,
                    time: nowStamp(),
                },
                {
                    id: `demo_u_${runId}`,
                    role: "user",
                    text: promptText,
                    time: nowStamp(),
                },
            ]);
            pushLog("DEMO", "info", `Start keyless demo (${targetMode}, ${script.steps.length} steps)`);

            // Wait for WebScene mount & fresh reset before running driver
            if (isWebTarget) {
                await wait(320);
                const deadline = performance.now() + 2500;
                while (alive() && !webDriver.current && performance.now() < deadline) {
                    await wait(60);
                }
            } else {
                await wait(350);
            }
            if (!alive()) return;

            setLiveSubtitle({ source: "model", text: isZh ? script.startCaptionZh : script.startCaptionEn });

            const tStart = performance.now();
            let modelSum = 0;
            let execSum = 0;
            const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

            for (let i = 0; i < script.steps.length; i++) {
                const step = script.steps[i]!;
                if (!alive()) return;

                if (step.captionZh || step.captionEn) {
                    setLiveSubtitle({
                        source: "model",
                        text: isZh ? (step.captionZh ?? step.captionEn!) : (step.captionEn ?? step.captionZh!),
                    });
                }

                const stepLabel = String(step.args.label ?? step.args.text ?? step.name);
                setDemoStepInfo({ current: i + 1, total: script.steps.length, label: stepLabel });
                setDuplexPhase("thinking");

                await wait(step.modelWaitMs);
                if (!alive()) return;
                modelSum += step.modelWaitMs;

                const tExec0 = performance.now();
                let summary = stepLabel;
                if (step.kind === "web") {
                    const driver = webDriver.current;
                    if (!driver) break;
                    const res = await driver.run(step.name, step.args);
                    if (!alive()) return;
                    summary = "error" in res ? String(res.error) : String(res.target);
                    const execMs = Math.round(performance.now() - tExec0);
                    execSum += execMs;
                    const timingLabel = isZh
                        ? `推理 ${fmt(step.modelWaitMs)} · 执行 ${fmt(execMs)}`
                        : `think ${fmt(step.modelWaitMs)} · ui ${fmt(execMs)}`;
                    pushLog("DEMO", "tool", `${step.name} · ${summary} (${timingLabel})`);
                    setMessages((prev) => [
                        ...prev,
                        {
                            id: `demo_t_${runId}_${i}`,
                            role: "tool",
                            toolName: step.name,
                            text: summary,
                            timingLabel,
                            time: nowStamp(),
                        },
                    ]);
                } else if (step.kind === "barge_in") {
                    const dropped = sketchAnimatorRef.current?.interrupt() ?? 0;
                    const interruptText = isZh
                        ? (step.userInterruptZh ?? "等等，改画一下！")
                        : (step.userInterruptEn ?? "Wait — stop and change the drawing!");
                    setDuplexPhase("interrupted");
                    setLiveSubtitle({ source: "user", text: `⚡ ${interruptText}` });
                    setMessages((prev) => [
                        ...prev,
                        {
                            id: `demo_barge_${runId}_${i}`,
                            role: "user",
                            text: `🎙️ ${interruptText}`,
                            interrupted: true,
                            time: nowStamp(),
                        },
                    ]);
                    pushLog(
                        "BARGE-IN",
                        "warn",
                        isZh
                            ? `⚡ 模拟全双工语音打断（中断剩余 ${dropped} 笔）`
                            : `⚡ Simulated full-duplex voice barge-in (halted ${dropped} queued strokes)`,
                    );
                    if (step.afterWaitMs) {
                        await wait(step.afterWaitMs);
                        if (!alive()) return;
                    }
                    if (step.captionZh || step.captionEn) {
                        setLiveSubtitle({
                            source: "model",
                            text: isZh ? (step.captionZh ?? step.captionEn!) : (step.captionEn ?? step.captionZh!),
                        });
                    }
                } else {
                    executeStudioTool(step.name, step.args);
                    const execMs = Math.round(performance.now() - tExec0);
                    execSum += execMs;
                    if (step.afterWaitMs) {
                        await wait(step.afterWaitMs);
                        if (!alive()) return;
                    }
                }
            }

            if (!alive()) return;
            const totalMs = Math.round(performance.now() - tStart);
            const finalReply = isZh ? script.finalReplyZh : script.finalReplyEn;
            setDuplexPhase("idle");
            setDemoState("done");
            setDemoStepInfo({
                current: script.steps.length,
                total: script.steps.length,
                label: isZh ? `演示完成 · ${fmt(totalMs)}` : `Demo finished · ${fmt(totalMs)}`,
            });
            setLiveSubtitle({ source: "model", text: finalReply });
            scheduleSubtitleFade(7000);
            setMessages((prev) => [
                ...prev,
                {
                    id: `demo_m_${runId}`,
                    role: "model",
                    text: finalReply,
                    time: nowStamp(),
                },
                {
                    id: `demo_sum_${runId}`,
                    role: "system",
                    text: isZh
                        ? `⏱ 免 Key 演示完成（${script.steps.length} 步真实操作 · 总计 ${fmt(totalMs)} · 模拟推理 ${fmt(modelSum)} + 真实页面执行 ${fmt(execSum)}）。填入 Gemini API Key 即可用任意指令实时操控！`
                        : `⏱ Keyless demo finished (${script.steps.length} real DOM actions in ${fmt(totalMs)}). Add your Gemini API key to drive it live with any prompt!`,
                    time: nowStamp(),
                },
            ]);
            pushLog("DEMO", "ok", `Finished ${script.steps.length} steps in ${fmt(totalMs)}`);
        },
        [executeStudioTool, isZh, pushLog, scheduleSubtitleFade, stopExternalMedia, stopLiveSession],
    );

    // --- Clean Scene Switcher ---
    const switchStageMode = useCallback(
        (nextMode: StageMode) => {
            if (nextMode === stageMode) return;
            const wasDemo = demoState !== "idle";
            if (wasDemo) stopDemoPlayback(false);
            stopExternalMedia();
            highlightsRef.current = [];
            notesRef.current = [];
            setAnnotationCount(0);
            setLiveSubtitle(null);
            setTelemetry((prev) => ({ ...prev, roiSavePct: "0" }));

            if (nextMode === "hotel" || nextMode === "poster") {
                setMaskEnabled(false);
                setOverlayGrid(false);
                setShowRoiBox(false);
            } else if (nextMode === "sketch") {
                loadPresetIntoRaster("rocket");
                setMaskEnabled(false);
            } else if (nextMode === "dashboard") {
                strokesRef.current = [];
                setStatusHealthy(false);
                statusHealthyRef.current = false;
                setMaskRect(DEFAULT_MASK);
                setMaskEnabled(true);
            } else if (nextMode === "screen") {
                strokesRef.current = [];
                setMaskRect(DEFAULT_MASK);
                setMaskEnabled(true);
            } else if (nextMode === "camera") {
                strokesRef.current = [];
                setMaskEnabled(false);
            }

            lastOutboundImgRef.current = null;
            for (const canvas of [srcCanvasRef.current, outboundCanvasRef.current]) {
                canvas?.getContext("2d")?.clearRect(0, 0, STAGE_W, STAGE_H);
            }
            setStageMode(nextMode);
            stageModeRef.current = nextMode;
            streamRef.current?.requestKeyframe();

            if (connState === "connected" || connState === "connecting") {
                void startLiveSession(apiKey, nextMode, model, transport);
            } else if (wasDemo && (nextMode === "hotel" || nextMode === "poster" || nextMode === "sketch" || nextMode === "dashboard")) {
                void startDemoPlayback(nextMode);
            }
        },
        [apiKey, connState, demoState, model, stageMode, startDemoPlayback, startLiveSession, stopDemoPlayback, stopExternalMedia, transport],
    );

    // --- Deep-link URL Support (?scene=hotel|poster|sketch|dashboard&demo=1) ---
    const deepLinkAppliedRef = useRef(false);
    useEffect(() => {
        if (deepLinkAppliedRef.current || typeof window === "undefined") return;
        deepLinkAppliedRef.current = true;
        const params = new URLSearchParams(window.location.search);
        const rawScene = (params.get("scene") ?? params.get("mode") ?? "").toLowerCase().trim();
        const sceneAliases: Record<string, StageMode> = {
            hotel: "hotel",
            map: "hotel",
            poster: "poster",
            sketch: "sketch",
            draw: "sketch",
            dashboard: "dashboard",
            ops: "dashboard",
            screen: "screen",
            camera: "camera",
        };
        const targetScene = sceneAliases[rawScene];
        const wantsDemo = params.get("demo") === "1" || params.get("demo") === "true";

        if (wantsDemo) {
            const demoTarget: StageMode =
                targetScene && targetScene !== "screen" && targetScene !== "camera"
                    ? targetScene
                    : "hotel";
            const timer = window.setTimeout(() => {
                void startDemoPlayback(demoTarget);
            }, 120);
            return () => window.clearTimeout(timer);
        }

        if (targetScene && targetScene !== stageModeRef.current) {
            switchStageMode(targetScene);
        }
    }, [switchStageMode, startDemoPlayback]);

    const handleSelectModel = (nextModel: string) => {
        if (connState !== "idle") return;
        setModel(nextModel);
        setTransport("webrtc");
    };

    // --- Send Text + Paired Masked Frame ---
    const sendTextTurn = useCallback(
        (overrideText?: string) => {
            const msg = (overrideText ?? textInput).trim();
            if (!msg || connState !== "connected" || model === GEMINI_LIVE_DUPLEX_1_MODEL || sendingTurnRef.current) return;

            activeModelMsgIdRef.current = null;
            activeUserMsgIdRef.current = null;
            const turnNow = performance.now();
            turnTimingRef.current = {
                active: true,
                mode: stageModeRef.current,
                transport,
                prompt: msg,
                startedAt: turnNow,
                lastModelWaitAt: turnNow,
                pendingBatch: 0,
                steps: [],
            };
            publishTiming({
                mode: stageModeRef.current,
                transport,
                connectApiMs: sessionTimingRef.current.connectApiMs,
                connectTransportMs: sessionTimingRef.current.connectTransportMs,
                connectTotalMs: sessionTimingRef.current.connectTotalMs,
                prompt: msg,
                turnStartedAt: turnNow,
                steps: [],
                modelStepsMs: 0,
                execTotalMs: 0,
                actionsDoneElapsedMs: 0,
                finalReplyMs: 0,
                turnTotalMs: 0,
                completed: false,
            });
            setMessages((prev) => [
                ...prev,
                { id: `u_${Date.now()}_${Math.random()}`, role: "user", text: msg, time: nowStamp() },
            ]);
            setDuplexPhase("thinking");

            try {
                if (diveRef.current) {
                    sendingTurnRef.current = true;
                    setSendingTurn(true);
                    diveRef.current.send(msg, { withNextFrame: true });
                    const srcCtx = srcCanvasRef.current?.getContext("2d", { willReadFrequently: true });
                    if (srcCtx) {
                        const img = srcCtx.getImageData(0, 0, STAGE_W, STAGE_H);
                        diveRef.current.stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, performance.now());
                    }
                    pushLog("SEND", "info", `Paired frame + "${msg.slice(0, 40)}"`);
                    if (turnUnlockTimerRef.current !== null) window.clearTimeout(turnUnlockTimerRef.current);
                    turnUnlockTimerRef.current = window.setTimeout(() => {
                        sendingTurnRef.current = false;
                        setSendingTurn(false);
                    }, 25000);
                } else if (dcRef.current && dcRef.current.readyState === "open") {
                    const outCanvas = outboundCanvasRef.current;
                    const outCtx = outCanvas?.getContext("2d");
                    if (outCtx && lastOutboundImgRef.current) outCtx.putImageData(lastOutboundImgRef.current, 0, 0);
                    const snapshotSource = lastOutboundImgRef.current ? outCanvas : srcCanvasRef.current;
                    const contentParts: Array<Record<string, unknown>> = [];
                    if (snapshotSource) {
                        const thumb = document.createElement("canvas");
                        thumb.width = 480;
                        thumb.height = 270;
                        thumb.getContext("2d")?.drawImage(snapshotSource, 0, 0, 480, 270);
                        const dataUrl = thumb.toDataURL("image/jpeg", 0.68);
                        const b64 = dataUrl.split(",")[1];
                        if (b64 && b64.length < 44000) {
                            contentParts.push({ type: "image", mime_type: "image/jpeg", data: b64 });
                        }
                    }
                    contentParts.push({ type: "text", text: msg });
                    sendingTurnRef.current = true;
                    setSendingTurn(true);
                    dcRef.current.send(JSON.stringify({ event_type: "input", content: contentParts }));
                    pushLog("SEND", "info", `WebRTC paired frame + "${msg.slice(0, 40)}"`);
                    if (turnUnlockTimerRef.current !== null) window.clearTimeout(turnUnlockTimerRef.current);
                    turnUnlockTimerRef.current = window.setTimeout(() => {
                        sendingTurnRef.current = false;
                        setSendingTurn(false);
                    }, 25000);
                }
            } catch (err) {
                sendingTurnRef.current = false;
                setSendingTurn(false);
                pushLog("ERR", "err", err instanceof Error ? err.message : String(err));
            }
            if (!overrideText) setTextInput("");
        },
        [connState, model, publishTiming, pushLog, textInput, transport],
    );

    // --- Pointer Drawing & Draggable Privacy Mask (prevents page text selection!) ---
    const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * STAGE_W,
            y: ((e.clientY - rect.top) / rect.height) * STAGE_H,
        };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const pt = getCanvasPoint(e);
        const nx = pt.x / STAGE_W;
        const ny = pt.y / STAGE_H;

        if (
            effectiveMaskEnabled &&
            nx >= maskRect.x &&
            nx <= maskRect.x + maskRect.width &&
            ny >= maskRect.y &&
            ny <= maskRect.y + maskRect.height
        ) {
            dragRef.current = { kind: "mask", offsetX: nx - maskRect.x, offsetY: ny - maskRect.y };
            setDraggingMask(true);
            return;
        }

        if (stageMode === "sketch") {
            const eng = getPaintEngine();
            if (eng) {
                if (brushTool === "bucket") {
                    eng.bucketFill({ x: pt.x, y: pt.y, color: brushColor, layer: "user" });
                    syncSketchGroups();
                    streamRef.current?.markActive();
                    streamRef.current?.requestKeyframe();
                    return;
                }
                dragRef.current = { kind: "draw" };
                eng.beginUserStroke(pt, {
                    brush: brushTool,
                    color: brushColor,
                    size: brushSize,
                    opacity: brushTool === "soft" ? 0.55 : brushTool === "paint" ? 0.72 : 1,
                    layer: "user",
                });
                syncSketchGroups();
                streamRef.current?.markActive();
            }
        }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const pt = getCanvasPoint(e);
        if (!dragRef.current) {
            if (effectiveMaskEnabled) {
                const nx = pt.x / STAGE_W;
                const ny = pt.y / STAGE_H;
                const over =
                    nx >= maskRect.x &&
                    nx <= maskRect.x + maskRect.width &&
                    ny >= maskRect.y &&
                    ny <= maskRect.y + maskRect.height;
                setHoveringMask((prev) => (prev === over ? prev : over));
            } else {
                setHoveringMask((prev) => (prev ? false : prev));
            }
            return;
        }
        if (dragRef.current.kind === "mask") {
            const nx = Math.max(0, Math.min(1 - maskRect.width, pt.x / STAGE_W - dragRef.current.offsetX));
            const ny = Math.max(0, Math.min(1 - maskRect.height, pt.y / STAGE_H - dragRef.current.offsetY));
            setMaskRect({ ...maskRect, x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) });
            return;
        }
        paintEngineRef.current?.moveUserStroke(pt);
    };

    const handlePointerUp = () => {
        if (dragRef.current?.kind === "draw") {
            paintEngineRef.current?.endUserStroke();
            syncSketchGroups();
        }
        dragRef.current = null;
        setDraggingMask(false);
    };

    const saveApiKey = (andStart: boolean) => {
        const cleaned = keyDraft.trim();
        if (!cleaned) return;
        setApiKey(cleaned);
        setKeyInvalid(false);
        setMessages((prev) => prev.filter((m) => !(m.role === "error" && m.isAuthError)));
        try {
            if (rememberKey) localStorage.setItem(KEY_STORAGE, cleaned);
            else localStorage.removeItem(KEY_STORAGE);
        } catch {}
        setKeyModalOpen(false);
        if (andStart && connState === "idle") {
            void startLiveSession(cleaned);
        }
    };

    const isDuplex = model === GEMINI_LIVE_DUPLEX_1_MODEL;
    const onCaptureError = useCallback(() => {
        appendSystemMessage(isZh ? "示例页面采集失败，请重置场景。" : "Could not capture the demo. Reset the scene.");
    }, [isZh, appendSystemMessage]);
    const exp = EXPERIENCES[stageMode];
    const quickTexts = isZh ? exp.quickTextsZh : exp.quickTextsEn;
    const lastToolMsg = [...messages].reverse().find((m) => m.role === "tool");
    const hasUserPrompt = messages.some((m) => m.role === "user");
    const toolStepCount = messages.filter((m) => m.role === "tool").length;

    const renderDemoHoverCard = (placement: "bottom-right" | "top-left" | "top-left-compact") => {
        const posClass =
            placement === "bottom-right"
                ? "right-0 top-full w-80 pt-2 translate-y-1"
                : placement === "top-left"
                  ? "bottom-full left-0 w-80 pb-2 -translate-y-1"
                  : "bottom-full left-0 w-72 pb-2 -translate-y-1";
        return (
            <div
                role="tooltip"
                className={`pointer-events-none invisible absolute z-50 opacity-0 transition-all duration-150 group-hover/demo:pointer-events-auto group-hover/demo:visible group-hover/demo:translate-y-0 group-hover/demo:opacity-100 ${posClass}`}
            >
                <div
                    className={`rounded-xl border p-3.5 text-left text-[12px] leading-relaxed ${
                        focusMode
                            ? "border-white/15 bg-[#121722] text-slate-200 shadow-2xl shadow-black/70"
                            : "border-slate-900/12 bg-white text-slate-600 shadow-xl shadow-slate-900/12 dark:border-white/15 dark:bg-[#12141a] dark:text-slate-300 dark:shadow-black/60"
                    }`}
                >
                    <div
                        className={`mb-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold ${
                            focusMode ? "text-emerald-300" : "text-emerald-700 dark:text-emerald-300"
                        }`}
                    >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        <span>{isZh ? "关于 Demo 模式" : "About Demo Mode"}</span>
                    </div>
                    <p className={focusMode ? "text-slate-100" : "text-slate-800 dark:text-slate-100"}>
                        {isZh
                            ? "Demo 模式是实机录制，以正常速度演示的。"
                            : "Demo Mode is recorded from a real run and replayed at normal (1x) speed."}
                    </p>
                    <p className="mt-1.5">
                        {isZh
                            ? "如果想亲自体验，可以输入 Gemini API Key 亲自体验。API Key 保存在浏览器端，随时可以清除。"
                            : "To try it yourself, enter a Gemini API key. Your key stays in your browser and can be cleared anytime."}
                    </p>
                    <div
                        className={`mt-2.5 flex items-center justify-between border-t pt-2 text-[11px] ${
                            focusMode ? "border-white/10" : "border-slate-900/[0.08] dark:border-white/10"
                        }`}
                    >
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <Shield className="h-3 w-3 shrink-0" />
                            <span>{isZh ? "仅存本机浏览器" : "Browser-only key"}</span>
                        </span>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setKeyDraft(apiKey);
                                setKeyModalOpen(true);
                            }}
                            className={`font-medium transition hover:underline ${
                                focusMode ? "text-indigo-300 hover:text-indigo-200" : "text-indigo-600 dark:text-indigo-400"
                            }`}
                        >
                            {apiKey
                                ? isZh
                                    ? "管理 / 清除 Key"
                                    : "Manage / clear key"
                                : isZh
                                  ? "输入 API Key →"
                                  : "Enter API key →"}
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div
            className={
                focusMode
                    ? "flex min-h-screen flex-col bg-[#090b10] text-[#f4f6fb] transition-colors duration-200 lg:h-screen lg:overflow-hidden"
                    : "min-h-screen bg-[#fcfcfd] text-[#0f1115] transition-colors duration-200 dark:bg-[#08090a] dark:text-[#f7f8f8]"
            }
        >
            {!focusMode && <Navbar locale={locale} currentPath={currentPath} searchIndex={searchIndex} />}

            {/* Single Unified Studio Bar: Clean scene tabs on the left, focused actions + unified Settings gear on the right */}
            <div
                className={
                    focusMode
                        ? "relative z-30 shrink-0 border-b border-white/[0.08] bg-[#0f1118]/95 backdrop-blur-md"
                        : "relative z-30 border-b border-slate-900/[0.08] bg-white/85 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0c0d10]/85"
                }
            >
                <div
                    className={`mx-auto flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 ${
                        focusMode ? "max-w-[1920px] py-1.5" : "max-w-[1680px] py-2"
                    }`}
                >
                    {/* Left: Primary 4 Scene Tabs + compact "More" menu for Screen / Camera */}
                    <div className="flex flex-wrap items-center gap-1">
                        <div
                            className={`inline-flex flex-wrap items-center gap-0.5 rounded-xl border p-0.5 ${
                                focusMode
                                    ? "border-white/10 bg-white/[0.04]"
                                    : "border-slate-900/[0.08] bg-slate-100/80 dark:border-white/10 dark:bg-white/[0.04]"
                            }`}
                        >
                            {(
                                [
                                    { id: "hotel" as StageMode, icon: MapPinned, zh: "酒店地图", en: "Hotel map" },
                                    { id: "poster" as StageMode, icon: PanelsTopLeft, zh: "海报编辑器", en: "Poster editor" },
                                    { id: "sketch" as StageMode, icon: PenTool, zh: "画板", en: "Co-Draw" },
                                    { id: "dashboard" as StageMode, icon: LayoutDashboard, zh: "仪表盘", en: "Ops & Mask" },
                                ] as const
                            ).map(({ id, icon: Icon, zh: tabZh, en: tabEn }) => {
                                const active = stageMode === id;
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        onClick={() => {
                                            setMoreScenesOpen(false);
                                            switchStageMode(id);
                                        }}
                                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition ${
                                            active
                                                ? focusMode
                                                    ? "bg-indigo-500/30 text-white shadow-2xs ring-1 ring-indigo-400/50"
                                                    : "bg-white text-slate-950 shadow-2xs dark:bg-[#1d2029] dark:text-white"
                                                : focusMode
                                                  ? "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                                                  : "text-slate-600 hover:text-slate-950 dark:text-[#9ea4b0] dark:hover:text-white"
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5 shrink-0" />
                                        <span>{isZh ? tabZh : tabEn}</span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Secondary live capture sources (Screen Share / Live Camera) tucked cleanly into "More" */}
                        <div ref={moreScenesRef} className="relative">
                            <button
                                type="button"
                                aria-expanded={moreScenesOpen}
                                onClick={() => setMoreScenesOpen((v) => !v)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition ${
                                    stageMode === "screen" || stageMode === "camera"
                                        ? focusMode
                                            ? "border-indigo-400/50 bg-indigo-500/25 text-white"
                                            : "border-indigo-500/35 bg-indigo-500/[0.09] text-indigo-700 dark:border-[#818cf8]/40 dark:bg-[#5e6ad2]/20 dark:text-white"
                                        : focusMode
                                          ? "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white"
                                          : "border-slate-900/10 bg-white text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:hover:text-white"
                                }`}
                            >
                                {stageMode === "screen" ? (
                                    <Monitor className="h-3.5 w-3.5" />
                                ) : stageMode === "camera" ? (
                                    <Camera className="h-3.5 w-3.5" />
                                ) : null}
                                <span>
                                    {stageMode === "screen"
                                        ? isZh
                                            ? "共享屏幕"
                                            : "Screen"
                                        : stageMode === "camera"
                                          ? isZh
                                              ? "摄像头"
                                              : "Camera"
                                          : isZh
                                            ? "更多"
                                            : "More"}
                                </span>
                                <ChevronDown className="h-3 w-3 opacity-70" />
                            </button>
                            {moreScenesOpen && (
                                <div
                                    className={`absolute left-0 top-9 z-50 w-48 space-y-1 rounded-xl border p-1.5 shadow-xl ${
                                        focusMode
                                            ? "border-white/15 bg-[#151824] text-slate-100"
                                            : "border-slate-900/12 bg-white text-slate-800 dark:border-white/15 dark:bg-[#12141a] dark:text-slate-100"
                                    }`}
                                >
                                    {(
                                        [
                                            { id: "screen" as StageMode, icon: Monitor, zh: "共享真实屏幕", en: "Share Screen" },
                                            { id: "camera" as StageMode, icon: Camera, zh: "摄像头实景", en: "Live Camera" },
                                        ] as const
                                    ).map(({ id, icon: Icon, zh: itemZh, en: itemEn }) => (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => {
                                                setMoreScenesOpen(false);
                                                switchStageMode(id);
                                            }}
                                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium transition ${
                                                stageMode === id
                                                    ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
                                                    : focusMode
                                                      ? "text-slate-200 hover:bg-white/[0.08]"
                                                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                                            }`}
                                        >
                                            <Icon className="h-3.5 w-3.5 shrink-0" />
                                            <span>{isZh ? itemZh : itemEn}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right: Focused Actions — [Chat (when collapsed/focus)] + [Demo] + [Settings Gear (Model/Voice/Transport/Key)] + [Theater Icon] + [Start Live] */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        {focusMode ? (
                            <button
                                type="button"
                                onClick={() => setChatDrawerOpen((v) => !v)}
                                title={chatDrawerOpen ? (isZh ? "收起悬浮对话记录" : "Close chat drawer") : isZh ? "悬浮展开对话记录与耗时明细（不缩小画面）" : "Open overlay chat & timing drawer"}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition ${
                                    chatDrawerOpen
                                        ? "border-indigo-400/50 bg-indigo-500/25 text-white"
                                        : "border-white/12 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]"
                                }`}
                            >
                                <MessageSquare className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">{isZh ? "对话记录" : "Chat"}</span>
                                {(toolStepCount > 0 || messages.length > 0) && (
                                    <span className="rounded-full bg-indigo-500/35 px-1.5 py-0.2 font-mono text-[10px] text-indigo-100">
                                        {toolStepCount > 0 ? toolStepCount : messages.length}
                                    </span>
                                )}
                            </button>
                        ) : (
                            sidebarCollapsed && (
                                <button
                                    type="button"
                                    onClick={() => setSidebarCollapsed(false)}
                                    title={isZh ? "展开右侧对话栏" : "Show chat panel"}
                                    className="hidden items-center gap-1 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-600 transition hover:border-indigo-500/35 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#cbd5e1] dark:hover:text-white lg:inline-flex"
                                >
                                    <PanelRightOpen className="h-3.5 w-3.5" />
                                    <span>{isZh ? "展开对话" : "Chat"}</span>
                                </button>
                            )
                        )}

                        {/* Keyless Demo Mode CTA */}
                        {connState === "idle" && (
                            <div className="group/demo relative">
                                {demoState === "playing" ? (
                                    <button
                                        type="button"
                                        onClick={() => stopDemoPlayback(false)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/20 px-2.5 py-1 text-[12px] font-medium text-amber-200 transition hover:bg-amber-500/30"
                                    >
                                        <Square className="h-3 w-3 fill-current" />
                                        <span>{isZh ? "停止演示" : "Stop Demo"}</span>
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => void startDemoPlayback()}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition ${
                                            focusMode
                                                ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                                                : "border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-700 hover:bg-emerald-500/15 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                                        }`}
                                    >
                                        {demoState === "done" ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                                        <span>
                                            {demoState === "done"
                                                ? isZh
                                                    ? "重播演示"
                                                    : "Replay Demo"
                                                : isZh
                                                  ? "Demo 演示"
                                                  : "Demo"}
                                        </span>
                                    </button>
                                )}
                                {renderDemoHoverCard("bottom-right")}
                            </div>
                        )}

                        {/* Unified Settings Gear Popover (Model + Voice + Transport + Key + Focus options) */}
                        <div ref={advancedPopoverRef} className="relative">
                            <button
                                type="button"
                                onClick={() => setAdvancedOpen((v) => !v)}
                                aria-expanded={advancedOpen}
                                aria-label={isZh ? "设置（模型、音色、传输与 Key）" : "Settings (Model, Voice, Transport & Key)"}
                                title={
                                    keyInvalid
                                        ? isZh
                                            ? "设置 · API Key 无效"
                                            : "Settings · Invalid API Key"
                                        : isZh
                                          ? `设置 · ${isDuplex ? "duplex-1" : "live-1"} · ${transport.toUpperCase()}${apiKey ? " · Key 已就绪" : ""}`
                                          : `Settings · ${isDuplex ? "duplex-1" : "live-1"} · ${transport.toUpperCase()}${apiKey ? " · Key Ready" : ""}`
                                }
                                className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                                    keyInvalid
                                        ? "border-rose-500/45 bg-rose-500/15 text-rose-500"
                                        : focusMode
                                          ? "border-white/12 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]"
                                          : "border-slate-900/10 bg-white text-slate-600 hover:border-indigo-500/35 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#cbd5e1] dark:hover:text-white"
                                }`}
                            >
                                <Settings2 className="h-4 w-4" />
                                {(apiKey || keyInvalid) && (
                                    <span
                                        className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
                                            keyInvalid ? "bg-rose-500" : "bg-emerald-500"
                                        }`}
                                    />
                                )}
                            </button>
                            {advancedOpen && (
                                <div className="absolute right-0 top-10 z-50 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-slate-900/12 bg-white p-3.5 text-slate-900 shadow-2xl dark:border-white/15 dark:bg-[#12141a] dark:text-slate-100">
                                    {/* API Key Row */}
                                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-900/[0.08] bg-slate-50 px-2.5 py-2 dark:border-white/10 dark:bg-white/[0.03]">
                                        <div className="flex min-w-0 items-center gap-2 text-[12px]">
                                            <KeyRound
                                                className={`h-3.5 w-3.5 shrink-0 ${
                                                    keyInvalid ? "text-rose-500" : apiKey ? "text-emerald-500" : "text-slate-400"
                                                }`}
                                            />
                                            <span className="truncate font-medium">
                                                {keyInvalid
                                                    ? isZh
                                                        ? "Gemini Key 无效"
                                                        : "Invalid Gemini Key"
                                                    : apiKey
                                                      ? isZh
                                                          ? "Gemini Key 已就绪"
                                                          : "Gemini Key Ready"
                                                      : isZh
                                                        ? "未填入 Gemini Key"
                                                        : "No Gemini Key set"}
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAdvancedOpen(false);
                                                setKeyDraft(apiKey);
                                                setKeyModalOpen(true);
                                            }}
                                            className="shrink-0 rounded-md bg-indigo-600/10 px-2 py-1 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-600/20 dark:bg-indigo-500/20 dark:text-indigo-300"
                                        >
                                            {apiKey ? (isZh ? "修改" : "Edit") : isZh ? "填入" : "Set"}
                                        </button>
                                    </div>

                                    {/* Model Switcher */}
                                    <div>
                                        <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#94a3b8]">
                                            {isZh ? "交互模式与模型" : "Interaction Mode & Model"}
                                        </label>
                                        <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-900/10 bg-slate-100/80 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
                                            <button
                                                type="button"
                                                disabled={connState !== "idle"}
                                                onClick={() => handleSelectModel(GEMINI_LIVE_1_MODEL)}
                                                className={`rounded-md px-2 py-1.5 text-[11.5px] font-medium transition disabled:opacity-60 ${
                                                    !isDuplex
                                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1c1e26] dark:text-white"
                                                        : "text-slate-600 hover:text-slate-950 dark:text-[#9ea4b0]"
                                                }`}
                                            >
                                                {isZh ? "语音+打字 live-1" : "Voice+Text live-1"}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={connState !== "idle"}
                                                onClick={() => handleSelectModel(GEMINI_LIVE_DUPLEX_1_MODEL)}
                                                className={`rounded-md px-2 py-1.5 text-[11.5px] font-medium transition disabled:opacity-60 ${
                                                    isDuplex
                                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1c1e26] dark:text-white"
                                                        : "text-slate-600 hover:text-slate-950 dark:text-[#9ea4b0]"
                                                }`}
                                            >
                                                {isZh ? "全双工 duplex-1" : "Duplex-1"}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Voice + Transport side-by-side */}
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#94a3b8]">
                                                {isZh ? "语音音色" : "Voice"}
                                            </label>
                                            <select
                                                disabled={connState !== "idle"}
                                                value={voice}
                                                onChange={(e) => setVoice(e.target.value)}
                                                className="w-full rounded-lg border border-slate-900/10 bg-slate-50 py-1.5 pl-2 pr-6 font-mono text-[12px] text-slate-800 dark:border-white/10 dark:bg-[#090a0d] dark:text-white"
                                            >
                                                {["Puck", "Aoede", "Charon", "Kore", "Fenrir"].map((v) => (
                                                    <option key={v} value={v}>{v}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#94a3b8]">
                                                {isZh ? "传输通道" : "Transport"}
                                            </label>
                                            <select
                                                disabled={connState !== "idle"}
                                                value={transport}
                                                onChange={(e) => setTransport(e.target.value as "ws" | "webrtc")}
                                                className="w-full rounded-lg border border-slate-900/10 bg-slate-50 py-1.5 pl-2 pr-6 text-[12px] text-slate-800 dark:border-white/10 dark:bg-[#090a0d] dark:text-white"
                                            >
                                                <option value="webrtc">WebRTC</option>
                                                <option value="ws">WebSocket</option>
                                            </select>
                                        </div>
                                    </div>

                                    <div className="space-y-1.5 border-t border-slate-900/[0.06] pt-2 dark:border-white/[0.08]">
                                        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-slate-600 dark:text-[#cbd5e1]">
                                            <input
                                                type="checkbox"
                                                checked={autoFocus}
                                                onChange={(e) => setAutoFocus(e.target.checked)}
                                                className="accent-indigo-600"
                                            />
                                            <span>{isZh ? "运行时自动进入影院大屏" : "Auto-enter Theater mode when Live"}</span>
                                        </label>
                                        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-slate-600 dark:text-[#cbd5e1]">
                                            <input
                                                type="checkbox"
                                                checked={showSubtitles}
                                                onChange={(e) => setShowSubtitles(e.target.checked)}
                                                className="accent-indigo-600"
                                            />
                                            <span>{isZh ? "显示底部实时字幕" : "Show live captions"}</span>
                                        </label>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Compact Theater Mode Toggle Icon */}
                        <button
                            type="button"
                            onClick={() => {
                                if (focusMode) {
                                    if (demoState !== "idle") stopDemoPlayback(true);
                                    else {
                                        setFocusMode(false);
                                        setChatDrawerOpen(false);
                                        setDockPromptsOpen(false);
                                    }
                                } else {
                                    setSidebarCollapsed(false);
                                    setFocusMode(true);
                                }
                            }}
                            aria-label={focusMode ? (isZh ? "退出大屏" : "Exit Theater") : isZh ? "影院大屏" : "Theater mode"}
                            title={focusMode ? (isZh ? "退出影院大屏 (Esc)" : "Exit Theater mode (Esc)") : isZh ? "影院大屏（隐藏背景并放大画面）" : "Theater mode (hide background & maximize stage)"}
                            className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg border transition ${
                                focusMode
                                    ? "border-indigo-400/40 bg-indigo-500/20 px-2.5 text-[11.5px] font-medium text-indigo-100 hover:bg-indigo-500/30"
                                    : "w-8 border-slate-900/10 bg-white text-slate-600 hover:border-indigo-500/35 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#cbd5e1] dark:hover:text-white"
                            }`}
                        >
                            {focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-4 w-4" />}
                            {focusMode && <span>{isZh ? "退出大屏" : "Exit"}</span>}
                        </button>

                        {connState === "connected" && (
                            <span
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] ${
                                    focusMode
                                        ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                                        : "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300"
                                }`}
                            >
                                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                                {formatClock(elapsedSec)}
                            </span>
                        )}

                        {connState === "idle" ? (
                            <button
                                type="button"
                                onClick={() => void startLiveSession()}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[12px] font-medium text-white shadow-xs transition hover:bg-indigo-500"
                            >
                                <Radio className="h-3.5 w-3.5" />
                                <span>{isZh ? "开始实时对话" : "Start Live"}</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() =>
                                    stopLiveSession(
                                        isZh
                                            ? `已结束本次实时对话（${model === GEMINI_LIVE_DUPLEX_1_MODEL ? "duplex-1" : "live-1"} · ${nowStamp()}）。`
                                            : `Session ended (${model === GEMINI_LIVE_DUPLEX_1_MODEL ? "duplex-1" : "live-1"} · ${nowStamp()}).`,
                                    )
                                }
                                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition ${
                                    focusMode
                                        ? "border-rose-400/40 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                                        : "border-rose-500/35 bg-rose-500/12 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                                }`}
                            >
                                <PhoneOff className="h-3.5 w-3.5" />
                                <span>
                                    {connState === "connecting"
                                        ? isZh
                                            ? "连接中…"
                                            : "Connecting…"
                                        : isZh
                                          ? "结束对话"
                                          : "Disconnect"}
                                </span>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Main Workspace — Clean 2-column split (zero redundant top chrome!) & Full-Viewport Cinema Theater in Focus Mode */}
            <main
                className={
                    focusMode
                        ? "relative mx-auto flex w-full max-w-[1920px] flex-1 flex-col justify-between gap-2 px-3 py-2 sm:px-5 lg:min-h-0"
                        : `mx-auto grid grid-cols-1 items-stretch gap-3.5 ${
                              sidebarCollapsed
                                  ? "max-w-[1680px] px-4 py-3 sm:px-5 lg:grid-cols-1"
                                  : webMode
                                    ? "max-w-[1680px] px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1.98fr)_minmax(340px,380px)]"
                                    : "max-w-[1520px] px-4 py-3 sm:px-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,420px)]"
                          }`
                }
            >
                {/* LEFT / CENTER STAGE */}
                <div
                    className={`flex select-none flex-col gap-2 ${
                        focusMode ? "min-h-0 flex-1 items-center justify-center" : "justify-center"
                    }`}
                >
                    {/* Visual Stage Container */}
                    <div
                        className={`relative overflow-hidden rounded-2xl ${
                            focusMode
                                ? "mx-auto w-full max-w-[calc((100vh-158px)*16/9)] border border-white/12 bg-[#141722] shadow-2xl shadow-black/60"
                                : sidebarCollapsed
                                  ? "linear-card mx-auto w-full max-w-[calc((100vh-156px)*16/9)]"
                                  : "linear-card"
                        }`}
                    >
                        <canvas ref={srcCanvasRef} width={STAGE_W} height={STAGE_H} className="hidden" />
                        <canvas ref={outboundCanvasRef} width={STAGE_W} height={STAGE_H} className="hidden" />
                        <audio ref={audioElRef} autoPlay playsInline className="hidden" />

                        <div
                            className={`relative ${
                                stageMode === "dashboard" || mediaActive !== null
                                    ? "bg-[#0b0d12]"
                                    : "bg-white dark:bg-[#0b0d12]"
                            }`}
                        >
                            <canvas
                                ref={displayCanvasRef}
                                width={STAGE_W}
                                height={STAGE_H}
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerCancel={handlePointerUp}
                                onPointerLeave={() => setHoveringMask(false)}
                                className={`${webMode ? "invisible" : ""} block aspect-video w-full touch-none select-none ${
                                    draggingMask
                                        ? "cursor-grabbing"
                                        : hoveringMask
                                          ? "cursor-grab"
                                          : stageMode === "sketch"
                                            ? "cursor-crosshair"
                                            : "cursor-default"
                                }`}
                            />

                            {(stageMode === "hotel" || stageMode === "poster") && (
                                <WebScene key={stageMode + sceneVersion} mode={stageMode} zh={isZh} source={srcCanvasRef}
                                    driver={webDriver} onError={onCaptureError} />
                            )}

                            {/* Clean Centered Action Overlay for Share Screen / Camera when not active */}
                            {needsMediaPrompt && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                                    <button
                                        type="button"
                                        onClick={stageMode === "screen" ? startScreenShare : startCamera}
                                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-[13.5px] font-medium text-white shadow-md transition hover:bg-indigo-500"
                                    >
                                        {stageMode === "screen" ? <Monitor className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                                        <span>
                                            {stageMode === "screen"
                                                ? isZh
                                                    ? "选择要共享的窗口 / 标签页"
                                                    : "Share Window or Browser Tab"
                                                : isZh
                                                  ? "授权并开启实时摄像头"
                                                  : "Enable Live Camera"}
                                        </span>
                                    </button>
                                    <p className="max-w-sm text-[12px] text-slate-600 dark:text-slate-300">
                                        {stageMode === "screen"
                                            ? isZh
                                                ? "开启后焦点自动留在 Studio，可把隐私遮罩框拖到敏感区域上"
                                                : "Focus stays right here in Studio — drag the privacy mask over any secret"
                                            : isZh
                                              ? "画面仅经由浏览器直连 Google，不会经过任何第三方中转"
                                              : "Camera video streams directly from your browser to Google"}
                                    </p>
                                </div>
                            )}

                            {/* Auto-Fading Single-Line Live Caption Overlay (skip floating overlay in webMode so bottom page controls stay 100% unobstructed!) */}
                            <AnimatePresence>
                                {showSubtitles && liveSubtitle && !webMode && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: 6 }}
                                        className="pointer-events-none absolute inset-x-3 bottom-2.5 rounded-xl border border-white/12 bg-black/72 px-3 py-1.5 backdrop-blur-md"
                                    >
                                        <div className="flex items-baseline gap-2 text-[12px] leading-snug text-white">
                                            <span
                                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                                    liveSubtitle.source === "user"
                                                        ? "bg-sky-500/25 text-sky-300"
                                                        : "bg-indigo-500/35 text-indigo-200"
                                                }`}
                                            >
                                                {liveSubtitle.source === "user" ? (isZh ? "你" : "YOU") : "GEMINI"}
                                            </span>
                                            <span className="line-clamp-2 text-slate-100">{liveSubtitle.text}</span>
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* Crisp Single-Row Stage Toolbar */}
                        <div
                            className={`flex flex-wrap items-center justify-between gap-1.5 border-t px-3 py-1.5 ${
                                focusMode
                                    ? "border-white/[0.08] bg-[#141722] text-slate-200"
                                    : "border-slate-900/[0.08] bg-slate-50/80 dark:border-white/[0.08] dark:bg-white/[0.02]"
                            }`}
                        >
                            <div className="flex flex-wrap items-center gap-1.5">
                                {stageMode === "sketch" && (
                                    <>
                                        <div className="flex items-center gap-0.5 rounded-lg border border-slate-900/10 bg-white p-0.5 dark:border-white/10 dark:bg-[#12141a]">
                                            {(
                                                [
                                                    { id: "pen" as const, zh: "钢笔", en: "Pen" },
                                                    { id: "soft" as const, zh: "柔光", en: "Soft" },
                                                    { id: "paint" as const, zh: "水彩", en: "Paint" },
                                                    { id: "smudge" as const, zh: "涂抹", en: "Smudge" },
                                                    { id: "bucket" as const, zh: "填色", en: "Fill" },
                                                    { id: "eraser" as const, zh: "橡皮", en: "Erase" },
                                                ] as const
                                            ).map((b) => (
                                                <button
                                                    key={b.id}
                                                    type="button"
                                                    onClick={() => setBrushTool(b.id)}
                                                    className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                                                        brushTool === b.id
                                                            ? "bg-indigo-600 text-white shadow-xs"
                                                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-[#cbd5e1] dark:hover:bg-white/[0.08] dark:hover:text-white"
                                                    }`}
                                                >
                                                    {isZh ? b.zh : b.en}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="flex items-center gap-1 rounded-lg border border-slate-900/10 bg-white px-2 py-1 dark:border-white/10 dark:bg-[#12141a]">
                                            {paletteColors.map((c) => (
                                                <button
                                                    key={c}
                                                    type="button"
                                                    onClick={() => setBrushColor(c)}
                                                    className={`h-4 w-4 rounded-full ring-1 ring-slate-900/20 transition dark:ring-white/25 ${
                                                        brushColor === c ? "scale-115 ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-[#12141a]" : ""
                                                    }`}
                                                    style={{ backgroundColor: c }}
                                                    aria-label={`Color ${c}`}
                                                />
                                            ))}
                                            <input
                                                type="color"
                                                value={brushColor}
                                                onChange={(e) => setBrushColor(e.target.value)}
                                                title={isZh ? "自定义任意颜色" : "Pick any color"}
                                                className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                                                aria-label="Custom color"
                                            />
                                            <input
                                                type="range"
                                                min={2}
                                                max={48}
                                                value={brushSize}
                                                onChange={(e) => setBrushSize(Number(e.target.value))}
                                                className="ml-1 w-12 accent-indigo-500"
                                                aria-label="Brush size"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (paintEngineRef.current?.hasAnyPixels()) {
                                                    paintEngineRef.current.undo(1);
                                                } else {
                                                    sketchAnimatorRef.current?.interrupt();
                                                    strokesRef.current = strokesRef.current.slice(0, -1);
                                                }
                                                syncSketchGroups();
                                                streamRef.current?.markActive();
                                            }}
                                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[11px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cbd5e1] dark:hover:text-white sm:min-h-0"
                                        >
                                            <Undo2 className="h-3 w-3" /> {isZh ? "撤销" : "Undo"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                sketchAnimatorRef.current?.interrupt();
                                                paintEngineRef.current?.clearAll(true);
                                                strokesRef.current = [];
                                                eraseEffectsRef.current = [];
                                                setSketchGroups([]);
                                                streamRef.current?.markActive();
                                            }}
                                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[11px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cbd5e1] dark:hover:text-white sm:min-h-0"
                                        >
                                            <Eraser className="h-3 w-3" /> {isZh ? "清空" : "Clear"}
                                        </button>
                                        {(
                                            [
                                                { k: "rocket" as const, zh: "火箭", en: "Rocket" },
                                                { k: "diagram" as const, zh: "架构图", en: "Diagram" },
                                                { k: "wireframe" as const, zh: "界面", en: "UI" },
                                            ] as const
                                        ).map((p) => (
                                            <button
                                                key={p.k}
                                                type="button"
                                                onClick={() => loadPresetIntoRaster(p.k)}
                                                className="min-h-[32px] rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[11px] text-slate-600 hover:border-indigo-500/35 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cbd5e1] dark:hover:text-white sm:min-h-0"
                                            >
                                                {isZh ? p.zh : p.en}
                                            </button>
                                        ))}
                                        {sketchGroups.length > 0 && (
                                            <div
                                                className={`flex flex-wrap items-center gap-1 border-l pl-1.5 ${
                                                    focusMode ? "border-white/15" : "border-slate-900/10 dark:border-white/10"
                                                }`}
                                            >
                                                {sketchGroups.slice(0, 5).map((grp) => (
                                                    <button
                                                        key={grp}
                                                        type="button"
                                                        onClick={() => executeStudioTool("erase", { mode: "layer", layer: grp })}
                                                        title={isZh ? `点击擦除「${grp}」图层` : `Click to erase "${grp}" layer`}
                                                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] transition ${
                                                            focusMode
                                                                ? "border-indigo-400/40 bg-indigo-500/20 text-indigo-100 hover:border-rose-400/60 hover:bg-rose-500/25 hover:text-rose-100"
                                                                : "border-indigo-500/25 bg-indigo-500/[0.08] text-indigo-700 hover:border-rose-500/40 hover:bg-rose-500/12 hover:text-rose-700 dark:text-indigo-300 dark:hover:text-rose-300"
                                                        }`}
                                                    >
                                                        <span>{grp}</span>
                                                        <X className="h-2.5 w-2.5" />
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </>
                                )}

                                {stageMode === "dashboard" && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setStatusHealthy((v) => !v);
                                                streamRef.current?.markActive();
                                            }}
                                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-900/10 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:border-indigo-500/35 dark:border-white/10 dark:bg-white/[0.05] dark:text-white"
                                        >
                                            <Zap className="h-3.5 w-3.5 text-amber-500" />
                                            {isZh ? "手动切换红/绿灯" : "Flip Status"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                toastRef.current = { count: toastRef.current.count + 1, until: performance.now() + 3200 };
                                                streamRef.current?.markActive();
                                            }}
                                            className="rounded-md border border-slate-900/10 bg-white px-2.5 py-1 text-[11.5px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cbd5e1]"
                                        >
                                            {isZh ? "弹出通知" : "Toast"}
                                        </button>
                                    </>
                                )}

                                {stageMode === "screen" && mediaActive === "screen" && (
                                    <button
                                        type="button"
                                        onClick={stopExternalMedia}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11.5px] text-rose-700 dark:text-rose-300"
                                    >
                                        <Monitor className="h-3.5 w-3.5" />
                                        {isZh ? "停止共享" : "Stop Sharing"}
                                    </button>
                                )}

                                {stageMode === "camera" && mediaActive === "camera" && (
                                    <button
                                        type="button"
                                        onClick={stopExternalMedia}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11.5px] text-rose-700 dark:text-rose-300"
                                    >
                                        <Camera className="h-3.5 w-3.5" />
                                        {isZh ? "关闭摄像头" : "Stop Camera"}
                                    </button>
                                )}

                                {annotationCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => executeStudioTool("clear_annotations", {})}
                                        className="inline-flex items-center gap-1 rounded-md border border-indigo-500/25 bg-indigo-500/10 px-2 py-1 text-[11px] text-indigo-700 dark:text-[#c7d2fe]"
                                    >
                                        <Trash2 className="h-3 w-3" />
                                        {isZh ? `清除标注 (${annotationCount})` : `Clear AI (${annotationCount})`}
                                    </button>
                                )}
                            </div>

                            {webMode && (
                                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                                    <div className="min-w-0 truncate text-[11.5px]">
                                        {showSubtitles && liveSubtitle ? (
                                            <span className="inline-flex max-w-full items-center gap-1.5">
                                                <span className="shrink-0 rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-indigo-600 dark:text-indigo-300">
                                                    {liveSubtitle.source === "user" ? (isZh ? "你" : "YOU") : "GEMINI"}
                                                </span>
                                                <span className={focusMode ? "truncate text-slate-200" : "truncate text-slate-700 dark:text-slate-200"}>
                                                    {liveSubtitle.text}
                                                </span>
                                            </span>
                                        ) : (
                                            <span className={focusMode ? "font-mono text-[10.5px] text-slate-400" : "font-mono text-[10.5px] text-slate-500 dark:text-slate-400"}>
                                                {telemetry.diffMs}ms · {isZh ? `跳帧 ${telemetry.skipPct}%` : `skip ${telemetry.skipPct}%`}
                                            </span>
                                        )}
                                    </div>
                                    <button
                                        className={`shrink-0 rounded-md border px-3 py-1 text-xs font-medium transition ${
                                            focusMode
                                                ? "border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]"
                                                : "border-slate-900/12 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-slate-200"
                                        }`}
                                        type="button"
                                        onClick={() => resetScene(v => v + 1)}
                                    >
                                        {isZh ? "重置示例" : "Reset example"}
                                    </button>
                                </div>
                            )}
                            <div className={webMode ? "hidden" : "flex items-center gap-1"}>
                                <button
                                    type="button"
                                    onClick={() => setMaskEnabled((v) => !v)}
                                    title={isZh ? "编码前物理涂黑敏感区域" : "Physically black out sensitive region before encoding"}
                                    className={`inline-flex min-h-[32px] items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-0 ${
                                        maskEnabled
                                            ? "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                            : "border-slate-900/10 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0]"
                                    }`}
                                >
                                    <Shield className="h-3 w-3" />
                                    {isZh ? "遮罩" : "Mask"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setOverlayGrid((v) => !v)}
                                    title={isZh ? "叠加 0..1000 辅助定位标尺" : "Overlay 0..1000 coordinate ruler"}
                                    className={`inline-flex min-h-[32px] items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-0 ${
                                        overlayGrid
                                            ? "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-[#c7d2fe]"
                                            : "border-slate-900/10 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0]"
                                    }`}
                                >
                                    <Grid3X3 className="h-3 w-3" />
                                    {isZh ? "标尺" : "Grid"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowRoiBox((v) => !v)}
                                    title={isZh ? "显示 OpenDive 变化检测局部框" : "Show OpenDive ROI diff box"}
                                    className={`inline-flex min-h-[32px] items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-0 ${
                                        showRoiBox
                                            ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                            : "border-slate-900/10 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0]"
                                    }`}
                                >
                                    {isZh ? "局部框" : "ROI"}
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Compact 3-Step Tip Strip (hidden in Focus Mode to maximize demo screen height!) */}
                    {!focusMode && (
                        <div className="rounded-xl border border-slate-900/[0.07] bg-white px-3.5 py-2.5 dark:border-white/[0.07] dark:bg-white/[0.02]">
                            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-900 dark:text-white">
                                <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                                <span>{isZh ? `「${exp.labelZh}」推荐玩法` : `Try in ${exp.labelEn}`}</span>
                            </div>
                            <div className="mt-1.5 grid grid-cols-1 gap-1.5 text-[11.5px] text-slate-600 dark:text-[#cbd5e1] sm:grid-cols-3">
                                {getLocalizedSteps(stageMode, locale).map((tip, idx) => (
                                    <div key={tip} className="flex items-start gap-1.5 rounded-lg bg-slate-50/90 px-2 py-1.5 dark:bg-white/[0.03]">
                                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 font-mono text-[10px] font-semibold text-indigo-700 dark:text-[#a5b4fc]">
                                            {idx + 1}
                                        </span>
                                        <span className="leading-snug">{tip}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* CINEMA BOTTOM COMMAND DOCK (only in Focus Mode — adapts seamlessly between Keyless Demo Playback & Live Gemini Control!) */}
                {focusMode && (
                    <div className="relative z-30 mx-auto w-full max-w-[1280px] shrink-0">
                        {demoState !== "idle" && connState === "idle" ? (
                            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-emerald-400/25 bg-[#121722]/95 px-3 py-2 shadow-2xl shadow-black/60 backdrop-blur-xl">
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                    <div className="group/demo relative shrink-0">
                                        <span className="inline-flex cursor-help items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-200">
                                            <span className={`h-2 w-2 rounded-full bg-emerald-400 ${demoState === "playing" ? "animate-pulse" : ""}`} />
                                            {isZh ? "免 Key 演示" : "Keyless Demo"}
                                        </span>
                                        {renderDemoHoverCard("top-left")}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 text-[12px] text-slate-100">
                                            <span className="truncate font-medium">
                                                {demoStepInfo
                                                    ? `${demoStepInfo.current}/${demoStepInfo.total} · ${demoStepInfo.label}`
                                                    : isZh
                                                      ? "正在演示真实网页操作…"
                                                      : "Replaying real web interaction…"}
                                            </span>
                                        </div>
                                        {demoStepInfo && demoStepInfo.total > 0 && (
                                            <div className="mt-1 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-white/10">
                                                <div
                                                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-indigo-400 transition-all duration-300"
                                                    style={{ width: `${Math.round((demoStepInfo.current / demoStepInfo.total) * 100)}%` }}
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                    {demoState === "playing" ? (
                                        <button
                                            type="button"
                                            onClick={() => stopDemoPlayback(false)}
                                            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 text-[11.5px] font-medium text-amber-200 transition hover:bg-amber-500/25"
                                        >
                                            <Square className="h-3 w-3 fill-current" />
                                            <span>{isZh ? "停止演示" : "Stop"}</span>
                                        </button>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => void startDemoPlayback(stageMode)}
                                                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.08] px-3 text-[11.5px] font-medium text-white transition hover:bg-white/[0.15]"
                                            >
                                                <RotateCcw className="h-3.5 w-3.5" />
                                                <span>{isZh ? "再看一遍" : "Replay"}</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => void startDemoPlayback(stageMode === "hotel" ? "poster" : "hotel")}
                                                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-indigo-400/35 bg-indigo-500/20 px-3 text-[11.5px] font-medium text-indigo-100 transition hover:bg-indigo-500/30"
                                            >
                                                <Play className="h-3 w-3 fill-current" />
                                                <span>
                                                    {stageMode === "hotel"
                                                        ? isZh
                                                            ? "看海报编辑器演示"
                                                            : "Try Poster Demo"
                                                        : isZh
                                                          ? "看酒店地图演示"
                                                          : "Try Hotel Demo"}
                                                </span>
                                            </button>
                                        </>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setKeyDraft(apiKey);
                                            setKeyModalOpen(true);
                                        }}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-[11.5px] font-medium text-white transition hover:bg-indigo-500"
                                    >
                                        <KeyRound className="h-3.5 w-3.5" />
                                        <span>{isZh ? "接入 Key 自由操控" : "Connect Key"}</span>
                                    </button>
                                </div>
                            </div>
                        ) : (
                        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/12 bg-[#141722]/95 px-2.5 py-2 shadow-2xl shadow-black/50 backdrop-blur-xl">
                            {/* Live status + audio/mic */}
                            <div className="flex items-center gap-1.5">
                                <span
                                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                        duplexPhase === "interrupted"
                                            ? "bg-amber-400"
                                            : duplexPhase === "speaking"
                                              ? "animate-pulse bg-indigo-400"
                                              : duplexPhase === "thinking"
                                                ? "animate-pulse bg-sky-400"
                                                : connState === "connected"
                                                  ? "bg-emerald-400"
                                                  : "bg-slate-500"
                                    }`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setSpeakerMuted((v) => !v)}
                                    title={speakerMuted ? (isZh ? "取消静音" : "Unmute") : isZh ? "静音 AI 语音" : "Mute"}
                                    className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                                        speakerMuted
                                            ? "border-white/10 bg-white/[0.04] text-slate-400"
                                            : "border-indigo-400/35 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30"
                                    }`}
                                >
                                    {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                    type="button"
                                    disabled={connState !== "connected"}
                                    onClick={() => void toggleLiveMic()}
                                    title={micActive ? (isZh ? "关闭麦克风" : "Mute mic") : isZh ? "开启麦克风说话" : "Enable mic"}
                                    className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-[11.5px] font-medium transition disabled:opacity-45 ${
                                        micActive
                                            ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                                            : "border-white/10 bg-white/[0.05] text-slate-200 hover:bg-white/[0.12]"
                                    }`}
                                >
                                    {micActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                                    <span className="hidden md:inline">{micActive ? (isZh ? "收音中" : "Mic On") : isZh ? "开麦" : "Mic"}</span>
                                </button>
                            </div>

                            {/* Quick-prompt selector popover (so users can launch complex multi-step tasks right from Cinema Mode!) */}
                            {!isDuplex && (
                                <div ref={dockPromptsRef} className="relative">
                                    <button
                                        type="button"
                                        disabled={connState !== "connected" || sendingTurn}
                                        onClick={() => setDockPromptsOpen((v) => !v)}
                                        className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11.5px] font-medium transition disabled:opacity-45 ${
                                            !hasUserPrompt && connState === "connected"
                                                ? "border-indigo-400/50 bg-indigo-500/25 text-indigo-100 hover:bg-indigo-500/35"
                                                : "border-white/12 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]"
                                        }`}
                                    >
                                        <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
                                        <span>{isZh ? "示例指令" : "Prompts"}</span>
                                        <ChevronDown className="h-3 w-3 opacity-75" />
                                    </button>
                                    {dockPromptsOpen && (
                                        <div className="absolute bottom-11 left-0 z-50 w-[min(540px,calc(100vw-2rem))] space-y-1.5 rounded-2xl border border-white/15 bg-[#161925] p-2.5 shadow-2xl shadow-black/70">
                                            <div className="px-1.5 text-[11px] font-medium text-slate-400">
                                                {isZh ? "点击立即发送给 Gemini Live 执行" : "Click to run immediately with Gemini Live"}
                                            </div>
                                            {quickTexts.map((qt, idx) => (
                                                <button
                                                    key={qt}
                                                    type="button"
                                                    disabled={connState !== "connected" || sendingTurn}
                                                    onClick={() => {
                                                        setDockPromptsOpen(false);
                                                        sendTextTurn(qt);
                                                    }}
                                                    className="flex w-full items-start gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-left text-[12px] leading-snug text-slate-100 transition hover:border-indigo-400/50 hover:bg-indigo-500/15"
                                                >
                                                    <span className="mt-0.5 shrink-0 rounded bg-indigo-500/25 px-1.5 py-0.5 font-mono text-[10px] text-indigo-200">
                                                        {idx === 0 ? (isZh ? "全流程" : "Full") : `#${idx + 1}`}
                                                    </span>
                                                    <span>{qt}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Inline Command Input (or Duplex voice hint) */}
                            {isDuplex ? (
                                <div className="flex-1 truncate px-2 text-[12px] text-slate-300">
                                    {isZh ? "🎙️ 全双工纯语音模式：直接对着麦克风说话，随时插嘴打断" : "🎙️ Full-Duplex voice mode: speak directly and interrupt anytime"}
                                </div>
                            ) : (
                                <div className="flex min-w-[200px] flex-1 items-center gap-1.5">
                                    <input
                                        type="text"
                                        disabled={connState !== "connected" || sendingTurn}
                                        value={textInput}
                                        onChange={(e) => setTextInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                                                e.preventDefault();
                                                sendTextTurn();
                                            }
                                        }}
                                        placeholder={
                                            connState === "connected"
                                                ? sendingTurn
                                                    ? isZh
                                                        ? "Gemini Live 正在操作页面…"
                                                        : "Gemini Live is operating the page…"
                                                    : isZh
                                                      ? "输入自然语言指令按回车（或点左侧「示例指令」一键体验）…"
                                                      : "Type a command & press Enter (or click Prompts)…"
                                                : isZh
                                                  ? "点击右上「开始实时对话」启动 Live 控制…"
                                                  : "Click Start Live above to connect…"
                                        }
                                        className="h-8 w-full rounded-xl border border-white/12 bg-black/40 px-3 text-[12.5px] text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none disabled:opacity-65"
                                    />
                                    <button
                                        type="button"
                                        disabled={connState !== "connected" || sendingTurn || !textInput.trim()}
                                        onClick={() => sendTextTurn()}
                                        className="inline-flex h-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 px-3 text-white transition hover:bg-indigo-500 disabled:opacity-40"
                                        aria-label="Send"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            )}

                            {/* Live Step Pill — opens the glass overlay chat drawer on click */}
                            {lastToolMsg && (
                                <button
                                    type="button"
                                    onClick={() => setChatDrawerOpen(true)}
                                    title={isZh ? "点击查看完整操作步骤与耗时明细" : "View full action log & timings"}
                                    className="hidden max-w-[260px] items-center gap-1.5 rounded-xl border border-indigo-400/25 bg-indigo-500/15 px-2.5 py-1 text-[11px] text-indigo-100 transition hover:bg-indigo-500/25 xl:inline-flex"
                                >
                                    <Wrench className="h-3 w-3 shrink-0 text-indigo-300" />
                                    <span className="truncate font-medium">{lastToolMsg.text}</span>
                                    {lastToolMsg.timingLabel && (
                                        <span className="shrink-0 font-mono text-[10px] text-indigo-300">
                                            {lastToolMsg.timingLabel}
                                        </span>
                                    )}
                                </button>
                            )}
                        </div>
                        )}
                    </div>
                )}

                {/* RIGHT COLUMN (Normal Mode) OR FLOATING GLASS SLIDE-OVER DRAWER (Focus Mode — never shrinks stage!) */}
                {((!focusMode && !sidebarCollapsed) || (focusMode && chatDrawerOpen)) && (
                <div
                    className={
                        focusMode
                            ? "fixed bottom-[68px] right-3 top-[52px] z-40 w-[min(390px,calc(100vw-1.5rem))] dark"
                            : "relative h-[540px] lg:h-auto lg:min-h-[560px]"
                    }
                >
                <div
                    className={`flex h-full flex-col overflow-hidden rounded-2xl ${
                        focusMode
                            ? "border border-white/15 bg-[#121521]/95 text-[#f4f6fb] shadow-2xl shadow-black/75 backdrop-blur-xl"
                            : "linear-card lg:absolute lg:inset-0"
                    }`}
                >
                    {/* Panel Header: Dynamic Live Status + Speaker & Mic Controls */}
                    <div className="border-b border-slate-900/[0.08] bg-slate-50/80 px-4 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                                <span
                                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                        duplexPhase === "interrupted"
                                            ? "bg-amber-400"
                                            : duplexPhase === "speaking"
                                              ? "animate-pulse bg-indigo-500"
                                              : duplexPhase === "thinking"
                                                ? "animate-pulse bg-sky-500"
                                                : connState === "connected"
                                                  ? "bg-emerald-500"
                                                  : "bg-slate-300 dark:bg-white/25"
                                    }`}
                                />
                                <div className="truncate text-[13px] font-semibold text-slate-950 dark:text-white">
                                    {connState === "idle"
                                        ? isZh
                                            ? "实时语音与对话区"
                                            : "Live Voice & Chat"
                                        : connState === "connecting"
                                          ? isZh
                                              ? "正在连接 Gemini Live…"
                                              : "Connecting to Gemini Live…"
                                          : duplexPhase === "interrupted"
                                            ? isZh
                                                ? "⚡ 已打断 AI，正在听你说"
                                                : "⚡ Interrupted — Listening"
                                            : duplexPhase === "speaking"
                                              ? isZh
                                                  ? "🔊 Gemini 正在语音回复…"
                                                  : "🔊 Gemini Speaking…"
                                              : duplexPhase === "thinking"
                                                ? isZh
                                                    ? "正在看画面并思考…"
                                                    : "Looking at canvas & thinking…"
                                                : isDuplex
                                                  ? isZh
                                                      ? "全双工就绪 · 直接对着麦克风说话"
                                                      : "Full-Duplex Ready — Speak Now"
                                                  : micActive
                                                    ? isZh
                                                        ? "已连通 · 正在收音（也可打字）"
                                                        : "Live · Mic On (or Type Below)"
                                                    : isZh
                                                      ? "已连通 · 可打字或点「开麦说话」"
                                                      : "Live · Type or Click Mic"}
                                </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setSpeakerMuted((v) => !v)}
                                    title={speakerMuted ? (isZh ? "取消静音" : "Unmute speaker") : isZh ? "静音 AI 语音" : "Mute speaker"}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                                        speakerMuted
                                            ? "border-slate-900/10 bg-white text-slate-400 dark:border-white/10 dark:bg-white/[0.03]"
                                            : "border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-[#c7d2fe]"
                                    }`}
                                >
                                    {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                                    <span className="hidden sm:inline">{speakerMuted ? (isZh ? "静音" : "Muted") : isZh ? "语音开" : "Audio"}</span>
                                </button>

                                <button
                                    type="button"
                                    disabled={connState !== "connected"}
                                    onClick={() => void toggleLiveMic()}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                                        micActive
                                            ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                            : "border-slate-900/10 bg-white text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cbd5e1]"
                                    }`}
                                >
                                    {micActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                                    <span>{micActive ? (isZh ? "收音中" : "Mic On") : isZh ? "开麦说话" : "Mic"}</span>
                                </button>
                                {focusMode ? (
                                    <button
                                        type="button"
                                        onClick={() => setChatDrawerOpen(false)}
                                        aria-label={isZh ? "关闭对话抽屉" : "Close chat drawer"}
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-900/10 bg-white text-slate-500 transition hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:text-white"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setSidebarCollapsed(true)}
                                        aria-label={isZh ? "收起对话栏" : "Collapse chat sidebar"}
                                        title={isZh ? "收起对话栏以放大演示屏" : "Fold sidebar to widen stage"}
                                        className="hidden h-7 w-7 items-center justify-center rounded-lg border border-slate-900/10 bg-white text-slate-500 transition hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:text-white lg:inline-flex"
                                    >
                                        <PanelRightClose className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Live Voice-First Banner + Compact Audio Level Bars */}
                        {connState === "connected" && (
                            <>
                                <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200">
                                    <Mic className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">
                                        {micActive
                                            ? isDuplex
                                                ? isZh
                                                    ? "直接对着麦克风说话（AI 说话时随时可插嘴打断）"
                                                    : "Speak into your mic — interrupt Gemini anytime"
                                                : isZh
                                                  ? "麦克风收音中：直接开口对话，也可随时在下方打字"
                                                  : "Mic live: speak naturally anytime, or type below"
                                            : isZh
                                              ? "麦克风已静音：点右上「开麦说话」语音互动，或下方打字"
                                              : "Mic muted: click Mic above to talk, or type below"}
                                    </span>
                                </div>
                                <div className="mt-1.5 grid grid-cols-2 gap-2">
                                    <div className="flex items-center gap-2 rounded-lg border border-slate-900/[0.06] bg-white px-2 py-1 dark:border-white/[0.06] dark:bg-[#0d0e12]">
                                        <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">YOU</span>
                                        <div className="flex h-2.5 flex-1 items-end gap-0.5">
                                            {Array.from({ length: 12 }).map((_, i) => (
                                                <div
                                                    key={i}
                                                    className={`flex-1 rounded-xs transition-all duration-75 ${
                                                        micActive && micLevel * 12 > i ? "bg-sky-500" : "bg-slate-200 dark:bg-white/10"
                                                    }`}
                                                    style={{ height: micActive && micLevel * 12 > i ? `${40 + ((i * 11) % 60)}%` : "25%" }}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 rounded-lg border border-slate-900/[0.06] bg-white px-2 py-1 dark:border-white/[0.06] dark:bg-[#0d0e12]">
                                        <span className="font-mono text-[10px] text-indigo-600 dark:text-[#a5b4fc]">AI</span>
                                        <div className="flex h-2.5 flex-1 items-end gap-0.5">
                                            {Array.from({ length: 12 }).map((_, i) => (
                                                <div
                                                    key={i}
                                                    className={`flex-1 rounded-xs transition-all duration-75 ${
                                                        aiLevel * 12 > i ? "bg-indigo-500" : "bg-slate-200 dark:bg-white/10"
                                                    }`}
                                                    style={{ height: aiLevel * 12 > i ? `${40 + ((i * 13) % 60)}%` : "25%" }}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>

                    {/* Middle Scrollable Persistent Conversation Feed (internal scroll only — ZERO page scroll!) */}
                    <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-4 py-3.5">
                        {messages.length === 0 ? (
                            <div className="flex h-full flex-col items-center justify-center text-center">
                                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-500/20 bg-indigo-500/10 text-indigo-600 dark:text-[#a5b4fc]">
                                    <MessageSquare className="h-5 w-5" />
                                </div>
                                <h3 className="mt-3 text-[14.5px] font-semibold text-slate-900 dark:text-white">
                                    {connState === "connected"
                                        ? isZh
                                            ? "已连接！直接开口说或下方提问"
                                            : "Connected! Speak or ask below"
                                        : isZh
                                          ? "语音转写、文字回复与画布操作都会显示在这里"
                                          : "Voice transcripts, replies & tool actions appear here"}
                                </h3>
                                <p className="mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-slate-500 dark:text-[#94a3b8]">
                                    {!apiKey
                                        ? isZh
                                            ? "填入你的 Gemini API Key（纯浏览器直连 Google，零中转），立即开启实时音视频流对话。"
                                            : "Enter your Gemini API key (direct browser-to-Google, zero relay) to start live voice & vision."
                                        : isZh
                                          ? "Key 已就绪！点击下方按钮开启麦克风 + 实时画布流，直接开口或打字对话。"
                                          : "Key ready! Start the live voice + canvas stream below."}
                                </p>
                                {connState === "idle" && (
                                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                                        <div className="group/demo relative">
                                            <button
                                                type="button"
                                                onClick={() => void startDemoPlayback(webMode ? stageMode : "hotel")}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2 text-[12.5px] font-medium text-emerald-700 transition hover:bg-emerald-500/20 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                                            >
                                                <Play className="h-3.5 w-3.5 fill-current" />
                                                <span>{isZh ? "免 Key 播放 Demo 演示" : "Play Keyless Demo"}</span>
                                            </button>
                                            {renderDemoHoverCard("top-left-compact")}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => (apiKey ? void startLiveSession() : setKeyModalOpen(true))}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-[12.5px] font-medium text-white shadow-xs transition hover:bg-indigo-500"
                                        >
                                            {apiKey ? <Radio className="h-3.5 w-3.5" /> : <KeyRound className="h-3.5 w-3.5" />}
                                            <span>
                                                {apiKey
                                                    ? isZh
                                                        ? "开始实时对话"
                                                        : "Start Live Session"
                                                    : isZh
                                                      ? "填入 Gemini Key"
                                                      : "Enter Gemini Key"}
                                            </span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {messages.map((m) => {
                                    if (m.role === "error") {
                                        return (
                                            <div
                                                key={m.id}
                                                className="rounded-xl border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-[12.5px] text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/12 dark:text-rose-200"
                                            >
                                                <div className="flex items-start gap-2">
                                                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                                                    <div className="flex-1">
                                                        <div className="font-medium leading-relaxed">{m.text}</div>
                                                        {m.isAuthError && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setKeyDraft(apiKey);
                                                                    setKeyModalOpen(true);
                                                                }}
                                                                className="mt-2 inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11.5px] font-medium text-white transition hover:bg-rose-500"
                                                            >
                                                                <KeyRound className="h-3 w-3" />
                                                                {isZh ? "重新填写 API Key" : "Update API Key"}
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    }
                                    if (m.role === "system") {
                                        return (
                                            <div key={m.id} className="rounded-lg border border-slate-900/[0.06] bg-slate-50 px-3 py-2 text-center text-[11.5px] text-slate-600 dark:border-white/[0.06] dark:bg-white/[0.03] dark:text-[#94a3b8]">
                                                {m.text}
                                            </div>
                                        );
                                    }
                                    if (m.role === "tool") {
                                        return (
                                            <div key={m.id} className="flex items-start gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] px-3 py-1.5 text-[12px] text-indigo-800 dark:border-[#818cf8]/25 dark:bg-[#5e6ad2]/12 dark:text-[#c7d2fe]">
                                                <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-2 font-mono text-[10px] opacity-80">
                                                        <span>{m.toolName}</span>
                                                        {m.timingLabel && (
                                                            <span className="inline-flex items-center gap-0.5 rounded bg-indigo-500/10 px-1.5 py-0.5 text-[9.5px]">
                                                                <Timer className="h-2.5 w-2.5" />
                                                                {m.timingLabel}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="truncate font-medium">{m.text}</div>
                                                </div>
                                            </div>
                                        );
                                    }
                                    const isUser = m.role === "user";
                                    return (
                                        <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
                                            <div className="mb-1 flex items-center gap-1.5 px-1 font-mono text-[10px] text-slate-400 dark:text-[#94a3b8]">
                                                <span>{isUser ? (isZh ? "你" : "You") : "Gemini"}</span>
                                                <span>·</span>
                                                <span>{m.time}</span>
                                                {m.hasAudio && (
                                                    <span className="inline-flex items-center gap-0.5 text-indigo-500 dark:text-[#a5b4fc]">
                                                        <Volume2 className="h-2.5 w-2.5" />
                                                        {isZh ? "语音" : "Voice"}
                                                    </span>
                                                )}
                                                {m.interrupted && (
                                                    <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                                                        ⚡ {isZh ? "已打断" : "Interrupted"}
                                                    </span>
                                                )}
                                            </div>
                                            <div
                                                className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
                                                    isUser
                                                        ? "bg-slate-900 text-white dark:bg-[#5e6ad2] dark:text-white"
                                                        : "border border-slate-900/[0.08] bg-white text-slate-800 dark:border-white/[0.08] dark:bg-[#14161d] dark:text-[#e6e8ec]"
                                                }`}
                                            >
                                                {m.text}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Bottom Anchored Composer / Voice Prompt Bar */}
                    <div className="border-t border-slate-900/[0.08] bg-slate-50/70 p-3 dark:border-white/[0.08] dark:bg-white/[0.02]">
                        {isDuplex ? (
                            <div className="space-y-2">
                                <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2 text-[12px] leading-relaxed text-slate-700 dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-100">
                                    {stageMode === "sketch" || webMode
                                        ? isZh
                                            ? "🎙️ 当前为 Duplex 1 预览模式（纯语音全双工）。注意：Google 云端 Duplex 1 异步工具调度偶发卡顿/空等（只说「正在处理」不落笔）；画画/操作网页推荐用 Live 1（同样支持语音边说边画与随时插嘴打断，且工具 100% 稳定秒响应）。"
                                            : "🎙️ Duplex 1 Preview (voice-only). Note: Google's Duplex 1 preview async tool orchestrator can stall on function calls; for reliable sub-second drawing & UI actions (with voice + barge-in too), use Live 1."
                                        : isZh
                                          ? "🎙️ 当前为 Duplex 1 纯语音全双工模式：直接对着麦克风说话（无需打字），AI 说话时可随时插嘴打断。"
                                          : "🎙️ Duplex 1 is voice-only full-duplex: speak directly into your mic & interrupt anytime."}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setModel(GEMINI_LIVE_1_MODEL);
                                        if (connState === "connected" || connState === "connecting") {
                                            void startLiveSession(apiKey, stageMode, GEMINI_LIVE_1_MODEL, transport);
                                        }
                                    }}
                                    className="w-full rounded-lg border border-indigo-500/25 bg-white py-1.5 text-[12px] font-medium text-indigo-700 transition hover:border-indigo-500/45 hover:bg-indigo-50 dark:border-indigo-400/30 dark:bg-white/[0.06] dark:text-indigo-200 dark:hover:bg-white/[0.1]"
                                >
                                    {connState === "connected" || connState === "connecting"
                                        ? isZh
                                            ? "一键切到 Live 1（同样支持语音+打断，画画/清空秒响应）"
                                            : "Switch to Live 1 (voice + barge-in + instant reliable tools)"
                                        : isZh
                                          ? "切回 Live 1（支持语音打断 + 打字 + 稳定工具调用）"
                                          : "Switch to Live 1 (voice barge-in + text + reliable tools)"}
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <div className="flex flex-wrap gap-1.5">
                                    {quickTexts.map((qt) => (
                                        <button
                                            key={qt}
                                            type="button"
                                            disabled={connState !== "connected" || sendingTurn}
                                            onClick={() => sendTextTurn(qt)}
                                            className="rounded-lg border border-slate-900/10 bg-white px-2.5 py-1 text-left text-[11px] text-slate-700 transition hover:border-indigo-500/35 hover:text-indigo-700 disabled:opacity-65 dark:border-white/12 dark:bg-[#141720] dark:text-[#cbd5e1] dark:hover:text-white"
                                        >
                                            {qt}
                                        </button>
                                    ))}
                                </div>

                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        disabled={connState !== "connected" || sendingTurn}
                                        value={textInput}
                                        onChange={(e) => setTextInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                                                e.preventDefault();
                                                sendTextTurn();
                                            }
                                        }}
                                        placeholder={
                                            connState === "connecting"
                                                ? isZh
                                                    ? "正在连接 Gemini Live…"
                                                    : "Connecting to Gemini Live…"
                                                : connState === "connected"
                                                  ? sendingTurn
                                                      ? isZh
                                                          ? "正在等待 Gemini 回复…"
                                                          : "Waiting for Gemini reply…"
                                                      : isZh
                                                        ? "输入问题按回车发送（也可直接开口说话）…"
                                                        : "Type & press Enter (or just speak aloud)…"
                                                  : isZh
                                                    ? "点击上方「开始实时对话」即可语音或打字…"
                                                    : "Click Start Live above to speak or type…"
                                        }
                                        className="w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-[12.5px] text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-70 dark:border-white/12 dark:bg-[#0b0c0f] dark:text-white dark:placeholder-[#94a3b8]"
                                    />
                                    <button
                                        type="button"
                                        disabled={connState !== "connected" || sendingTurn || !textInput.trim()}
                                        onClick={() => sendTextTurn()}
                                        className="inline-flex shrink-0 items-center justify-center rounded-xl bg-indigo-600 px-3.5 text-white transition hover:bg-indigo-500 disabled:opacity-45"
                                        aria-label="Send"
                                    >
                                        <Send className="h-4 w-4" />
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="mt-2 flex items-center justify-between pt-0.5 text-[11px] text-slate-500 dark:text-[#94a3b8]">
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() => setShowLogs((v) => !v)}
                                    className="inline-flex items-center gap-1 font-mono hover:text-slate-900 dark:hover:text-white"
                                >
                                    <Terminal className="h-3 w-3" />
                                    <span>{isZh ? `协议日志 (${logs.length})` : `Wire logs (${logs.length})`}</span>
                                    <span>{showLogs ? "▾" : "▸"}</span>
                                </button>
                                {messages.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMessages([]);
                                            setLiveSubtitle(null);
                                        }}
                                        className="hover:text-slate-900 dark:hover:text-white"
                                    >
                                        {isZh ? "清空对话" : "Clear chat"}
                                    </button>
                                )}
                            </div>
                            <span className="font-mono text-[10.5px]">{model} · {transport.toUpperCase()}</span>
                        </div>
                        {showLogs && (
                            <div className="mt-2 max-h-28 overflow-y-auto rounded-lg border border-slate-900/[0.08] bg-white p-2 font-mono text-[10.5px] leading-relaxed dark:border-white/[0.08] dark:bg-[#090a0d]">
                                {logs.length === 0 ? (
                                    <div className="text-slate-400 dark:text-[#94a3b8]">
                                        {isZh ? "暂无协议事件。" : "No events yet."}
                                    </div>
                                ) : (
                                    logs.map((item) => (
                                        <div key={item.id} className="flex items-start gap-1.5 py-0.5">
                                            <span className="shrink-0 text-slate-400">{item.time}</span>
                                            <span className="shrink-0 font-semibold text-indigo-600 dark:text-[#a5b4fc]">[{item.tag}]</span>
                                            <span className="break-all text-slate-700 dark:text-[#cbd5e1]">{item.text}</span>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}
                    </div>
                </div>
                </div>
                )}
            </main>

            {/* Linear-Style BYOK Gemini API Key Modal (supports Escape & backdrop dismissal!) */}
            <AnimatePresence>
                {keyModalOpen && (
                    <motion.div
                        role="dialog"
                        aria-modal="true"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.12 }}
                        className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 px-4 backdrop-blur-sm dark:bg-black/75"
                        onPointerDown={(e) => {
                            if (e.target === e.currentTarget) setKeyModalOpen(false);
                        }}
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.96, y: 8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96, y: 8 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-900/12 bg-white shadow-2xl dark:border-white/15 dark:bg-[#101116]"
                        >
                            <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-5 py-4 dark:border-white/[0.08]">
                                <div className="flex items-center gap-2">
                                    <KeyRound className="h-4 w-4 text-indigo-600 dark:text-[#818cf8]" />
                                    <h3 className="text-[14.5px] font-semibold text-slate-950 dark:text-white">
                                        {isZh ? "填入 Gemini API Key（零中转直连）" : "Enter Your Gemini API Key (BYOK)"}
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setKeyModalOpen(false)}
                                    aria-label="Close"
                                    className="rounded-md p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            <div className="space-y-4 p-5">
                                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3.5 py-2.5 text-[12px] leading-relaxed text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200">
                                    <div className="flex items-center gap-1.5 font-medium">
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                        <span>{isZh ? "纯浏览器直连 Google 官方 API" : "Direct Browser-to-Google Connection"}</span>
                                    </div>
                                    <p className="mt-1 opacity-85">
                                        {isZh
                                            ? "你的 Key 仅保留在当前浏览器内，直连 Google Live Interactions API（store: false + 临时 auth_token），绝不上传到任何第三方服务器。"
                                            : "Your key never leaves your browser and talks directly to Google's Live Interactions API (store: false, ephemeral auth_token)."}
                                    </p>
                                </div>

                                <div>
                                    <label className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-slate-700 dark:text-[#cbd5e1]">
                                        <span>GEMINI_API_KEY</span>
                                        <a
                                            href="https://aistudio.google.com/apikey"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-indigo-600 hover:underline dark:text-[#93a0ff]"
                                        >
                                            {isZh ? "去 Google AI Studio 获取 →" : "Get key in AI Studio →"}
                                        </a>
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showKeyPlain ? "text" : "password"}
                                            value={keyDraft}
                                            onChange={(e) => setKeyDraft(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") saveApiKey(true);
                                                else if (e.key === "Escape") {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    setKeyModalOpen(false);
                                                }
                                            }}
                                            placeholder="AIzaSy..."
                                            autoFocus
                                            className="w-full rounded-lg border border-slate-900/15 bg-slate-50 py-2 pl-3 pr-9 font-mono text-[13px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/15 dark:bg-[#090a0d] dark:text-white"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowKeyPlain((v) => !v)}
                                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                            aria-label="Toggle visibility"
                                        >
                                            {showKeyPlain ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    </div>
                                </div>

                                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-slate-600 dark:text-[#cbd5e1]">
                                    <input
                                        type="checkbox"
                                        checked={rememberKey}
                                        onChange={(e) => setRememberKey(e.target.checked)}
                                        className="accent-indigo-600"
                                    />
                                    <span>
                                        {isZh
                                            ? "记住在本机浏览器（localStorage，下次免填）"
                                            : "Remember in this browser (localStorage)"}
                                    </span>
                                </label>

                                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                    {apiKey && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setApiKey("");
                                                setKeyDraft("");
                                                setKeyInvalid(false);
                                                try { localStorage.removeItem(KEY_STORAGE); } catch {}
                                                setKeyModalOpen(false);
                                            }}
                                            className="mr-auto text-[12px] text-rose-600 hover:underline dark:text-rose-400"
                                        >
                                            {isZh ? "清除已存 Key" : "Clear saved key"}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        disabled={!keyDraft.trim()}
                                        onClick={() => saveApiKey(false)}
                                        className="rounded-lg border border-slate-900/10 px-3 py-1.5 text-[12.5px] text-slate-600 hover:text-slate-950 disabled:opacity-45 dark:border-white/10 dark:text-[#cbd5e1] dark:hover:text-white"
                                    >
                                        {isZh ? "仅保存" : "Save Only"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => saveApiKey(true)}
                                        disabled={!keyDraft.trim()}
                                        className="rounded-lg bg-indigo-600 px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-indigo-500 disabled:opacity-45"
                                    >
                                        {isZh ? "保存并立即开始体验" : "Save & Start Now"}
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
