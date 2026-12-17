import { createStream, overlayCoordinateGrid, type Frame, type Rect } from "@opendive/stream";
import {
    createLiveInteraction,
    createRollingCaptions,
    exchangeWebRtcOffer,
    GEMINI_LIVE_1_MODEL,
    GEMINI_LIVE_DUPLEX_1_MODEL,
    geminiLiveInteractions,
    type LiveInteractionEvent,
    type RollingCaptionRow,
} from "@opendive/stream/gemini";
import { createDive } from "@opendive/stream/session";
import { AnimatePresence, motion } from "framer-motion";
import {
    Activity,
    Camera,
    Check,
    CheckCircle2,
    ChevronDown,
    Eraser,
    Eye,
    EyeOff,
    Grid3X3,
    KeyRound,
    LayoutDashboard,
    MessageSquare,
    Mic,
    MicOff,
    Monitor,
    PenTool,
    PhoneOff,
    Radio,
    Send,
    Settings2,
    Shield,
    Sparkles,
    Terminal,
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
import { EXPERIENCES, getLocalizedSteps, STUDIO_TOOLS, type StageMode } from "./presets";
import {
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
    role: "user" | "model" | "tool" | "system";
    text: string;
    time: string;
    hasAudio?: boolean;
    toolName?: string;
}

interface WireLogItem {
    id: number;
    time: string;
    tag: string;
    tone: "info" | "ok" | "warn" | "tool" | "err";
    text: string;
}

const COLORS = ["#818cf8", "#38bdf8", "#34d399", "#f59e0b", "#fb7185", "#f8fafc"];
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

export function StudioApp({ locale, currentPath, searchIndex }: StudioAppProps) {
    const isZh = locale === "zh";

    // --- BYOK Key State ---
    const [apiKey, setApiKey] = useState("");
    const [rememberKey, setRememberKey] = useState(true);
    const [keyModalOpen, setKeyModalOpen] = useState(false);
    const [keyDraft, setKeyDraft] = useState("");
    const [showKeyPlain, setShowKeyPlain] = useState(false);

    // --- Model & Advanced Settings (Default to WebRTC on BOTH models for instant voice + vision full-duplex!) ---
    const [model, setModel] = useState<string>(GEMINI_LIVE_1_MODEL);
    const [transport, setTransport] = useState<"ws" | "webrtc">("webrtc");
    const [voice, setVoice] = useState("Puck");
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [speakerMuted, setSpeakerMuted] = useState(false);
    const [micActive, setMicActive] = useState(false);

    // --- Stage & OpenDive Perception State ---
    const [stageMode, setStageMode] = useState<StageMode>("sketch");
    const [brushColor, setBrushColor] = useState(COLORS[0]);
    const [brushSize, setBrushSize] = useState(5);
    const [maskEnabled, setMaskEnabled] = useState(false);
    const [maskRect, setMaskRect] = useState<Rect>(DEFAULT_MASK);
    const [overlayGrid, setOverlayGrid] = useState(false);
    const [showRoiBox, setShowRoiBox] = useState(false);
    const [showSubtitles, setShowSubtitles] = useState(true);
    const [statusHealthy, setStatusHealthy] = useState(false);
    const [mediaActive, setMediaActive] = useState<StageMode | null>(null);
    const [annotationCount, setAnnotationCount] = useState(0);

    // --- Live Connection, Conversation & Telemetry ---
    const [connState, setConnState] = useState<"idle" | "connecting" | "connected">("idle");
    const [duplexPhase, setDuplexPhase] = useState<"idle" | "listening" | "thinking" | "speaking" | "interrupted">("idle");
    const [elapsedSec, setElapsedSec] = useState(0);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [captions, setCaptions] = useState<RollingCaptionRow[]>([]);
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

    // --- Refs ---
    const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const outboundCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const chatScrollRef = useRef<HTMLDivElement | null>(null);
    const lastOutboundImgRef = useRef<ImageData | null>(null);
    const webrtcVideoPumpRef = useRef<number | null>(null);
    const transcriptSourcesRef = useRef<Map<string, "user" | "model">>(new Map());

    const strokesRef = useRef<Stroke[]>(makePresetSketch("rocket"));
    const highlightsRef = useRef<AiHighlight[]>([]);
    const notesRef = useRef<AiStickyNote[]>([]);
    const videoElRef = useRef<HTMLVideoElement | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);
    const toastRef = useRef({ count: 0, until: 0 });
    const maskRectRef = useRef<Rect>(DEFAULT_MASK);
    const maskEnabledRef = useRef(false);
    const overlayGridRef = useRef(false);
    const showRoiRef = useRef(false);
    const stageModeRef = useRef<StageMode>("sketch");
    const statusHealthyRef = useRef(false);
    const speakerMutedRef = useRef(false);
    const sendingTurnRef = useRef(false);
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
    const nextAudioAtRef = useRef(0);
    const meterRafRef = useRef<number | null>(null);
    const meterCtxRef = useRef<AudioContext | null>(null);
    const captionsReducerRef = useRef(createRollingCaptions({ maxRows: 3, silenceSplitMs: 900, maxWordsPerRow: 14 }));
    const activeModelMsgIdRef = useRef<string | null>(null);
    const activeUserMsgIdRef = useRef<string | null>(null);
    const turnUnlockTimerRef = useRef<number | null>(null);
    const logIdRef = useRef(1);

    // Sync refs
    useEffect(() => { maskRectRef.current = maskRect; }, [maskRect]);
    useEffect(() => { maskEnabledRef.current = maskEnabled; }, [maskEnabled]);
    useEffect(() => { overlayGridRef.current = overlayGrid; }, [overlayGrid]);
    useEffect(() => { showRoiRef.current = showRoiBox; }, [showRoiBox]);
    useEffect(() => { stageModeRef.current = stageMode; }, [stageMode]);
    useEffect(() => { statusHealthyRef.current = statusHealthy; }, [statusHealthy]);
    useEffect(() => {
        speakerMutedRef.current = speakerMuted;
        if (audioElRef.current) audioElRef.current.muted = speakerMuted;
    }, [speakerMuted]);

    // Auto-scroll ONLY inside the chat container (NEVER scroll the outer browser page!)
    useEffect(() => {
        const el = chatScrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [messages]);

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

    const appendSystemMessage = useCallback((text: string) => {
        setMessages((prev) => [
            ...prev,
            { id: `sys_${Date.now()}_${Math.random()}`, role: "system", text, time: nowStamp() },
        ]);
    }, []);

    const appendTranscriptDelta = useCallback((source: "user" | "model", delta: string) => {
        if (!delta) return;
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
    }, []);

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

    // Rebuild local OpenDive perceptual stream
    const rebuildPerceptionStream = useCallback(() => {
        streamRef.current?.close();
        const s = createStream({
            sourceId: "opendive-web-studio",
            maxFps: 10,
            diff: { mode: "grid", minChangedCells: 10 },
            masks: maskEnabledRef.current ? [maskRectRef.current] : [],
        });
        streamRef.current = s;
        void (async () => {
            for await (const frame of s.frames) {
                const outPixels = overlayGridRef.current ? overlayCoordinateGrid(frame) : frame;
                const imgData = new ImageData(new Uint8ClampedArray(outPixels.rgba), outPixels.width, outPixels.height);
                lastOutboundImgRef.current = imgData;

                const outCtx = outboundCanvasRef.current?.getContext("2d");
                if (outCtx) outCtx.putImageData(imgData, 0, 0);

                const dispCtx = displayCanvasRef.current?.getContext("2d");
                if (dispCtx) {
                    dispCtx.putImageData(imgData, 0, 0);
                    drawHudOverlays(dispCtx, {
                        locale,
                        maskEnabled: maskEnabledRef.current,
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
    }, [maskEnabled, maskRect, rebuildPerceptionStream]);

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
            drawSourceStage(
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
                    highlights: highlightsRef.current,
                    notes: notesRef.current,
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
    }, [overlayGrid, showRoiBox, stageMode, statusHealthy]);

    // --- Execute Live AI Tools on Stage ---
    const executeStudioTool = useCallback(
        (name: string, args: Record<string, unknown>): Record<string, unknown> => {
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
                    x: Math.max(0, Math.min(950, Number(args.x ?? 100))),
                    y: Math.max(0, Math.min(950, Number(args.y ?? 100))),
                    width: Math.max(40, Math.min(1000, Number(args.width ?? 220))),
                    height: Math.max(40, Math.min(1000, Number(args.height ?? 160))),
                    label: String(args.label || (isZh ? "重点区域" : "Focus")),
                    createdAt: Date.now(),
                };
                highlightsRef.current = [...highlightsRef.current.slice(-3), h];
                setAnnotationCount(highlightsRef.current.length + notesRef.current.length);
                streamRef.current?.markActive();
                const summary = isZh
                    ? `已在画布框出区域「${h.label}」(${Math.round(h.x)}, ${Math.round(h.y)})`
                    : `Highlighted "${h.label}" at (${Math.round(h.x)}, ${Math.round(h.y)})`;
                setMessages((prev) => [
                    ...prev,
                    { id: `tool_${Date.now()}_${Math.random()}`, role: "tool", toolName: name, text: summary, time: nowStamp() },
                ]);
                pushLog("TOOL", "tool", `${name}("${h.label}")`);
                return { ok: true, id: h.id };
            }
            if (name === "add_sticky_note") {
                const color = args.color === "emerald" || args.color === "amber" ? args.color : "indigo";
                const n: AiStickyNote = {
                    id: `note_${Date.now()}`,
                    x: Math.max(40, Math.min(760, Number(args.x ?? 520))),
                    y: Math.max(40, Math.min(820, Number(args.y ?? 260))),
                    text: String(args.text || "Note"),
                    color,
                };
                notesRef.current = [...notesRef.current.slice(-4), n];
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
                streamRef.current?.markActive();
                pushLog("TOOL", "tool", "clear_annotations()");
                return { ok: true };
            }
            return { error: `Unknown tool: ${name}` };
        },
        [isZh, pushLog],
    );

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
            // Keep focus on OpenDive Studio instead of stranding the user on the shared tab (Chrome 109+)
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
                try {
                    ctrl.setFocusBehavior?.("no-focus-change");
                } catch {}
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

    // --- Stop Microphone Capture (WS or WebRTC) ---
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
            if (wsFeedTimerRef.current !== null) {
                window.clearInterval(wsFeedTimerRef.current);
                wsFeedTimerRef.current = null;
            }
            if (webrtcVideoPumpRef.current !== null) {
                window.clearInterval(webrtcVideoPumpRef.current);
                webrtcVideoPumpRef.current = null;
            }
            transcriptSourcesRef.current.clear();
            if (turnUnlockTimerRef.current !== null) {
                window.clearTimeout(turnUnlockTimerRef.current);
                turnUnlockTimerRef.current = null;
            }
            if (meterRafRef.current !== null) {
                cancelAnimationFrame(meterRafRef.current);
                meterRafRef.current = null;
            }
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
            activeModelMsgIdRef.current = null;
            activeUserMsgIdRef.current = null;
            sendingTurnRef.current = false;
            if (audioElRef.current) audioElRef.current.srcObject = null;

            setConnState("idle");
            setDuplexPhase("idle");
            setSendingTurn(false);
            setMicLevel(0);
            setAiLevel(0);
            if (reason) {
                pushLog("SESSION", "info", reason);
                appendSystemMessage(reason);
            }
        },
        [appendSystemMessage, pushLog, stopWsMic],
    );

    useEffect(() => {
        return () => {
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

    // --- Toggle Live Microphone inside an active session ---
    const toggleLiveMic = useCallback(async () => {
        if (connState !== "connected") return;

        // WebRTC mode: toggle existing track mute/unmute
        if (pcRef.current) {
            if (!micStreamRef.current) {
                pushLog("MIC", "warn", isZh ? "当前会话未授权麦克风，请断开后重新授权开启" : "Reconnect to grant mic permission");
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

        // WebSocket mode (`gemini-live-1` / `duplex-1`): attach or detach live 16kHz PCM mic stream!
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
            pushLog("MIC", "warn", isZh ? "浏览器未授权麦克风（仍可打字提问）" : "Mic denied (you can still type)");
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

            // Unlock browser WebAudio inside the user click gesture!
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
            captionsReducerRef.current.clear();
            setCaptions([]);
            setConnState("connecting");

            const exp = EXPERIENCES[targetMode];
            const sysPrompt = isZh ? exp.systemInstructionZh : exp.systemInstructionEn;

            try {
                pushLog("API", "info", `POST /v1beta/interactions (${targetModel}, store=false)...`);
                const session = await createLiveInteraction({
                    apiKey: effectiveKey,
                    model: targetModel,
                    systemInstruction: sysPrompt,
                    tools: STUDIO_TOOLS,
                    thinkingLevel: "low",
                    speechConfig: [{ voice, language: isDuplex ? "en-US" : isZh ? "zh-CN" : "en-US" }],
                    mintAuthToken: true,
                });
                pushLog("TOKEN", "ok", `auth_token minted (${session.interactionId.slice(0, 14)}…)`);

                if (targetTransport === "webrtc") {
                    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
                    pcRef.current = pc;

                    let remoteAudioStream: MediaStream | null = null;
                    pc.ontrack = (ev) => {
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
                        // Toggle 1 invisible bottom-right pixel LSB so Chrome's captureStream()
                        // NEVER stalls on static drawings or static shared webpages!
                        webrtcTick = (webrtcTick + 1) & 1;
                        outCtx.fillStyle = webrtcTick ? "rgba(1,1,1,0.02)" : "rgba(254,254,254,0.02)";
                        outCtx.fillRect(STAGE_W - 2, STAGE_H - 2, 2, 2);
                    };

                    const decodeDcPayload = async (raw: unknown): Promise<LiveInteractionEvent | null> => {
                        let txt: string;
                        if (typeof raw === "string") txt = raw;
                        else if (raw instanceof Blob) txt = await raw.text();
                        else if (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw)) txt = new TextDecoder().decode(raw);
                        else return null;
                        return txt.trim() ? (JSON.parse(txt) as LiveInteractionEvent) : null;
                    };

                    const handleWebRtcWireMessage = async (ev: MessageEvent) => {
                        try {
                            const msg = await decodeDcPayload(ev.data);
                            if (!msg || typeof msg.event_type !== "string") return;

                            if (msg.event_type === "interaction.connected") {
                                repaintOutboundForWebRtc();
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
                                setCaptions(captionsReducerRef.current.handleEvent(msg));
                            } else if (msg.event_type === "output.transcript.delta") {
                                setCaptions(captionsReducerRef.current.handleEvent(msg));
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
                                setCaptions(captionsReducerRef.current.handleEvent(msg));
                            } else if (msg.event_type === "output.interrupted") {
                                activeModelMsgIdRef.current = null;
                                setDuplexPhase("interrupted");
                                pushLog("BARGE-IN", "warn", isZh ? "⚡ 检测到实时插嘴打断" : "⚡ Natural barge-in detected");
                                window.setTimeout(() => setDuplexPhase("listening"), 1200);
                            } else if (msg.event_type === "function_call" && msg.name) {
                                const result = executeStudioTool(msg.name, (msg.arguments || {}) as Record<string, unknown>);
                                const replyPayload = JSON.stringify({
                                    event_type: "function_result",
                                    call_id: msg.call_id ?? "",
                                    name: msg.name,
                                    is_error: Boolean(result.error),
                                    result,
                                });
                                if (dcRef.current?.readyState === "open") dcRef.current.send(replyPayload);
                            } else if (msg.event_type === "usage_update") {
                                pushLog("USAGE", "info", `tokens=${String(msg.total_tokens ?? "?")}`);
                            } else if (msg.event_type === "interaction.status_update" && msg.status === "idle") {
                                activeModelMsgIdRef.current = null;
                                sendingTurnRef.current = false;
                                setSendingTurn(false);
                                setDuplexPhase("listening");
                            } else if (msg.event_type === "error") {
                                sendingTurnRef.current = false;
                                setSendingTurn(false);
                                pushLog("ERROR", "err", msg.error?.message || "Live server error");
                            }
                        } catch (err) {
                            pushLog("DC-ERR", "err", err instanceof Error ? err.message : String(err));
                        }
                    };

                    // IMPORTANT: Google sends ALL server events on a server-initiated DataChannel via `pc.ondatachannel`!
                    pc.ondatachannel = (ev) => {
                        pushLog("DC", "ok", `server channel "${ev.channel.label}" attached`);
                        ev.channel.onmessage = (m) => {
                            void handleWebRtcWireMessage(m);
                        };
                    };

                    pc.onconnectionstatechange = () => {
                        if (pc.connectionState === "connected") {
                            // Force an immediate fresh frame + steady 2 FPS canvas heartbeat so WebRTC encoder NEVER starves on static scenes!
                            streamRef.current?.requestKeyframe();
                            repaintOutboundForWebRtc();
                            if (webrtcVideoPumpRef.current !== null) window.clearInterval(webrtcVideoPumpRef.current);
                            webrtcVideoPumpRef.current = window.setInterval(repaintOutboundForWebRtc, 500);

                            setConnState("connected");
                            setDuplexPhase("listening");
                            appendSystemMessage(
                                isDuplex
                                    ? isZh
                                        ? "🎙️ 全双工 WebRTC 已连通！麦克风与 1 FPS 实时画面已开启——请直接开口说话（英文最佳），AI 说话时你随时可以插嘴打断。"
                                        : "🎙️ Full-Duplex WebRTC live! Mic & video are streaming — just speak naturally and cut in anytime."
                                    : isZh
                                      ? `🎙️ 实时音视频流已连通（${exp.labelZh}）！麦克风已开启，请直接对着画面开口说话——也可以随时在下方打字或点快捷问题。`
                                      : `🎙️ Live voice & video connected (${exp.labelEn})! Just speak directly — or type below anytime.`,
                            );
                        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
                            stopLiveSession(isZh ? `WebRTC 连接已断开 (${pc.connectionState})` : `WebRTC ${pc.connectionState}`);
                        }
                    };

                    const dc = pc.createDataChannel("events");
                    dcRef.current = dc;
                    dc.onmessage = (m) => {
                        void handleWebRtcWireMessage(m);
                    };

                    // Attach privacy-masked 2 FPS canvas track (repainted continuously so static drawings/dashboards are seen on turn 1!)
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

                    // Request mic with AEC/NS/AGC for WebRTC
                    if (navigator.mediaDevices?.getUserMedia) {
                        try {
                            const mic = await navigator.mediaDevices.getUserMedia({
                                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                            });
                            micStreamRef.current = mic;
                            for (const t of mic.getAudioTracks()) pc.addTrack(t, mic);
                            setMicActive(true);
                            attachAudioMeters(mic, remoteAudioStream);
                        } catch {
                            pc.addTransceiver("audio", { direction: "recvonly" });
                            setMicActive(false);
                            pushLog("MIC", "warn", isZh ? "未获得麦克风权限，已降级为仅收听" : "Mic unavailable — receive-only audio");
                        }
                    } else {
                        pc.addTransceiver("audio", { direction: "recvonly" });
                    }

                    const offer = await pc.createOffer();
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

                    const { answerSdp } = await exchangeWebRtcOffer({
                        interactionId: session.interactionId,
                        authToken: session.authToken!,
                        offerSdp: pc.localDescription!.sdp,
                    });
                    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
                    pushLog("SDP", "info", isZh ? "WebRTC Answer 交换成功，等待 ICE 连通…" : "SDP answer set, connecting ICE…");
                } else {
                    // WebSocket mode via OpenDive `createDive` + `geminiLiveInteractions`
                    const dive = createDive({
                        sourceId: "opendive-studio-ws",
                        maxFps: 1,
                        masks: maskEnabledRef.current ? [maskRectRef.current] : [],
                        allowedTools: STUDIO_TOOLS.map((t) => t.name!).filter(Boolean),
                        provider: geminiLiveInteractions({
                            interactionId: session.interactionId,
                            model: targetModel,
                            authToken: session.authToken,
                            overlayGrid: overlayGridRef.current,
                            onAudioChunk: (b64) => playPcm24kBase64(b64),
                            onRawEvent: (msg) => {
                                if (msg.event_type?.startsWith("output.transcript.")) {
                                    setCaptions(captionsReducerRef.current.handleEvent(msg));
                                } else if (msg.event_type === "usage_update") {
                                    pushLog("USAGE", "info", `tokens=${String(msg.total_tokens ?? "?")}`);
                                } else if (msg.event_type === "error") {
                                    pushLog("ERROR", "err", msg.error?.message || "WS error");
                                }
                            },
                        }),
                        onEvent: (ev) => {
                            if (ev.type === "text") {
                                activeUserMsgIdRef.current = null;
                                setDuplexPhase("speaking");
                                appendTranscriptDelta("model", ev.text);
                            } else if (ev.type === "transcript") {
                                activeModelMsgIdRef.current = null;
                                appendTranscriptDelta("user", ev.text);
                            } else if (ev.type === "toolCall") {
                                const result = executeStudioTool(ev.call.name, ev.call.args);
                                ev.call.respond(result);
                            } else if (ev.type === "interrupted") {
                                activeModelMsgIdRef.current = null;
                                setDuplexPhase("interrupted");
                                pushLog("BARGE-IN", "warn", isZh ? "⚡ 实时打断" : "⚡ Interrupted");
                            } else if (ev.type === "turnComplete") {
                                activeModelMsgIdRef.current = null;
                                sendingTurnRef.current = false;
                                setSendingTurn(false);
                                setDuplexPhase("listening");
                                setAiLevel(0);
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
                    setConnState("connected");
                    setDuplexPhase("listening");
                    appendSystemMessage(
                        isDuplex
                            ? isZh
                                ? "已连通 Duplex 1（WebSocket 模式，自动静音保活中）。点击右侧「🎙️ 开启麦克风」即可直接说话。"
                                : "Connected to Duplex 1 (WebSocket with silence keepalive). Click the Mic button to speak."
                            : isZh
                              ? `已连通 Gemini Live 1（当前场景：${exp.labelZh}）！直接在下方打字、点快捷提问，或点「🎙️ 说话」即可实时互动（语音 + 文字同步回复）。`
                              : `Connected to Gemini Live 1 (${exp.labelEn})! Type below, click a quick prompt, or toggle the Mic to talk live.`,
                    );

                    const pushFrame = () => {
                        if (!diveRef.current || diveRef.current.state !== "running" || sendingTurnRef.current) return;
                        const srcCtx = srcCanvasRef.current?.getContext("2d", { willReadFrequently: true });
                        if (!srcCtx) return;
                        const img = srcCtx.getImageData(0, 0, STAGE_W, STAGE_H);
                        diveRef.current.stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, performance.now());
                    };
                    pushFrame();
                    wsFeedTimerRef.current = window.setInterval(pushFrame, 1400);
                }
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                pushLog("FAILED", "err", msg);
                appendSystemMessage(isZh ? `连接失败：${msg}` : `Connection failed: ${msg}`);
                stopLiveSession();
            }
        },
        [
            apiKey,
            appendSystemMessage,
            appendTranscriptDelta,
            attachAudioMeters,
            executeStudioTool,
            isZh,
            model,
            playPcm24kBase64,
            pushLog,
            stopLiveSession,
            transport,
            voice,
        ],
    );

    // --- Clean Scene Switcher (Guaranteed Complete State Reset!) ---
    const switchStageMode = useCallback(
        (nextMode: StageMode) => {
            if (nextMode === stageMode) return;
            // 1. Always stop old external camera / screen streams
            stopExternalMedia();
            // 2. Always clear old AI highlights, sticky notes & stale subtitles
            highlightsRef.current = [];
            notesRef.current = [];
            setAnnotationCount(0);
            captionsReducerRef.current.clear();
            setCaptions([]);
            // 3. Reset mode-specific canvas & sensible privacy mask default
            if (nextMode === "sketch") {
                strokesRef.current = makePresetSketch("rocket");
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

            setStageMode(nextMode);
            stageModeRef.current = nextMode;
            streamRef.current?.requestKeyframe();

            // 4. If currently connected, seamlessly reconnect so Gemini gets the new scene's systemInstruction & mask config!
            if (connState === "connected") {
                void startLiveSession(apiKey, nextMode, model, transport);
            }
        },
        [apiKey, connState, model, stageMode, startLiveSession, stopExternalMedia, transport],
    );

    // --- Switch Model cleanly (both default to WebRTC for instant voice + 2 FPS video) ---
    const handleSelectModel = (nextModel: string) => {
        if (connState !== "idle") return;
        setModel(nextModel);
        setTransport("webrtc");
    };

    // --- Send Text + Paired Masked Frame (gemini-live-1) ---
    const sendTextTurn = useCallback(
        (overrideText?: string) => {
            const msg = (overrideText ?? textInput).trim();
            if (!msg || connState !== "connected" || model === GEMINI_LIVE_DUPLEX_1_MODEL || sendingTurnRef.current) return;

            // Show user's typed message immediately in conversation feed
            activeModelMsgIdRef.current = null;
            activeUserMsgIdRef.current = null;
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
                    turnUnlockTimerRef.current = window.setTimeout(() => {
                        sendingTurnRef.current = false;
                        setSendingTurn(false);
                    }, 9000);
                } else if (dcRef.current && dcRef.current.readyState === "open") {
                    // Flush latest masked pixels onto outboundCanvas AND attach a compact 480x270 masked JPEG (<20 KB)
                    // directly inside `input.content` so WebRTC text turns see the exact crisp frame on Turn 1!
                    const outCanvas = outboundCanvasRef.current;
                    const outCtx = outCanvas?.getContext("2d");
                    if (outCtx && lastOutboundImgRef.current) outCtx.putImageData(lastOutboundImgRef.current, 0, 0);
                    const contentParts: Array<Record<string, unknown>> = [];
                    if (outCanvas) {
                        const thumb = document.createElement("canvas");
                        thumb.width = 480;
                        thumb.height = 270;
                        thumb.getContext("2d")?.drawImage(outCanvas, 0, 0, 480, 270);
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
                    turnUnlockTimerRef.current = window.setTimeout(() => {
                        sendingTurnRef.current = false;
                        setSendingTurn(false);
                    }, 9000);
                }
            } catch (err) {
                sendingTurnRef.current = false;
                setSendingTurn(false);
                pushLog("ERR", "err", err instanceof Error ? err.message : String(err));
            }
            if (!overrideText) setTextInput("");
        },
        [connState, model, pushLog, textInput],
    );

    // --- Pointer Drawing & Draggable Privacy Mask ---
    const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * STAGE_W,
            y: ((e.clientY - rect.top) / rect.height) * STAGE_H,
        };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const pt = getCanvasPoint(e);
        const nx = pt.x / STAGE_W;
        const ny = pt.y / STAGE_H;

        if (
            maskEnabled &&
            nx >= maskRect.x &&
            nx <= maskRect.x + maskRect.width &&
            ny >= maskRect.y &&
            ny <= maskRect.y + maskRect.height
        ) {
            dragRef.current = { kind: "mask", offsetX: nx - maskRect.x, offsetY: ny - maskRect.y };
            return;
        }

        if (stageMode === "sketch") {
            dragRef.current = { kind: "draw" };
            strokesRef.current = [...strokesRef.current, { color: brushColor, size: brushSize, points: [pt] }];
            streamRef.current?.markActive();
        }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!dragRef.current) return;
        const pt = getCanvasPoint(e);
        if (dragRef.current.kind === "mask") {
            const nx = Math.max(0, Math.min(1 - maskRect.width, pt.x / STAGE_W - dragRef.current.offsetX));
            const ny = Math.max(0, Math.min(1 - maskRect.height, pt.y / STAGE_H - dragRef.current.offsetY));
            setMaskRect({ ...maskRect, x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) });
            return;
        }
        const cur = strokesRef.current[strokesRef.current.length - 1];
        if (cur) cur.points.push(pt);
    };

    const handlePointerUp = () => {
        dragRef.current = null;
    };

    const saveApiKey = (andStart: boolean) => {
        const cleaned = keyDraft.trim();
        setApiKey(cleaned);
        try {
            if (rememberKey && cleaned) localStorage.setItem(KEY_STORAGE, cleaned);
            else localStorage.removeItem(KEY_STORAGE);
        } catch {}
        setKeyModalOpen(false);
        if (andStart && cleaned && connState === "idle") {
            void startLiveSession(cleaned);
        }
    };

    const isDuplex = model === GEMINI_LIVE_DUPLEX_1_MODEL;
    const exp = EXPERIENCES[stageMode];
    const quickTexts = isZh ? exp.quickTextsZh : exp.quickTextsEn;
    const needsMediaPrompt = (stageMode === "screen" && mediaActive !== "screen") || (stageMode === "camera" && mediaActive !== "camera");

    // Step indicator states
    const step1Done = Boolean(apiKey);
    const step3Done = connState === "connected";

    return (
        <div className="min-h-screen bg-[#fcfcfd] text-[#0f1115] dark:bg-[#08090a] dark:text-[#f7f8f8]">
            <Navbar locale={locale} currentPath={currentPath} searchIndex={searchIndex} />

            {/* Top Guided 3-Step Bar + Clean Mode Controls */}
            <div className="border-b border-slate-900/[0.08] bg-white/85 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0c0d10]/85">
                <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
                    {/* Left: Clear Human-Language Mode Picker */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-lg border border-slate-900/10 bg-slate-100/80 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
                            <button
                                type="button"
                                disabled={connState !== "idle"}
                                onClick={() => handleSelectModel(GEMINI_LIVE_1_MODEL)}
                                className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition disabled:opacity-60 ${
                                    !isDuplex
                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1c1e26] dark:text-white"
                                        : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                }`}
                            >
                                <span>{isZh ? "语音 + 打字（推荐）" : "Voice + Text (Live 1)"}</span>
                                <span className="ml-1.5 hidden font-mono text-[10px] text-emerald-600 dark:text-emerald-400 sm:inline">
                                    live-1
                                </span>
                            </button>
                            <button
                                type="button"
                                disabled={connState !== "idle"}
                                onClick={() => handleSelectModel(GEMINI_LIVE_DUPLEX_1_MODEL)}
                                className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition disabled:opacity-60 ${
                                    isDuplex
                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1c1e26] dark:text-white"
                                        : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                }`}
                            >
                                <span>{isZh ? "全双工抢话（纯语音）" : "Full-Duplex Barge-In"}</span>
                                <span className="ml-1.5 hidden font-mono text-[10px] text-indigo-600 dark:text-[#a5b4fc] sm:inline">
                                    duplex-1
                                </span>
                            </button>
                        </div>

                        {/* Collapsible Advanced Settings (Voice & Transport) */}
                        <div className="relative">
                            <button
                                type="button"
                                onClick={() => setAdvancedOpen((v) => !v)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-[12px] text-slate-600 transition hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:hover:text-white"
                            >
                                <Settings2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">{isZh ? "音色/传输" : "Settings"}</span>
                                <ChevronDown className="h-3 w-3" />
                            </button>
                            {advancedOpen && (
                                <div className="absolute left-0 top-10 z-40 w-64 space-y-3 rounded-xl border border-slate-900/12 bg-white p-3.5 shadow-xl dark:border-white/15 dark:bg-[#12141a]">
                                    <div>
                                        <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#8a8f98]">
                                            {isZh ? "AI 语音音色" : "Gemini Voice"}
                                        </label>
                                        <select
                                            disabled={connState !== "idle"}
                                            value={voice}
                                            onChange={(e) => setVoice(e.target.value)}
                                            className="w-full rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1.5 font-mono text-[12px] text-slate-800 dark:border-white/10 dark:bg-[#090a0d] dark:text-white"
                                        >
                                            {["Puck", "Aoede", "Charon", "Kore", "Fenrir"].map((v) => (
                                                <option key={v} value={v}>{v}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#8a8f98]">
                                            {isZh ? "底层传输通道（已自动匹配最优）" : "Transport (Auto-Matched)"}
                                        </label>
                                        <select
                                            disabled={connState !== "idle"}
                                            value={transport}
                                            onChange={(e) => setTransport(e.target.value as "ws" | "webrtc")}
                                            className="w-full rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1.5 font-mono text-[12px] text-slate-800 dark:border-white/10 dark:bg-[#090a0d] dark:text-white"
                                        >
                                            <option value="ws">WebSocket (Text + Voice + 1 FPS)</option>
                                            <option value="webrtc">WebRTC (Native Full-Duplex Audio)</option>
                                        </select>
                                    </div>
                                    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-slate-600 dark:text-[#9ea4b0]">
                                        <input
                                            type="checkbox"
                                            checked={showSubtitles}
                                            onChange={(e) => setShowSubtitles(e.target.checked)}
                                            className="accent-indigo-600"
                                        />
                                        <span>{isZh ? "画布底部显示 3 行悬浮字幕" : "Show 3-row video captions"}</span>
                                    </label>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right: Key Pill + Session Timer + Big Clear Start/Stop CTA */}
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setKeyDraft(apiKey);
                                setKeyModalOpen(true);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition ${
                                apiKey
                                    ? "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                                    : "border-amber-500/40 bg-amber-500/[0.1] text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300"
                            }`}
                        >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>
                                {apiKey
                                    ? isZh
                                        ? "① Key 已就绪"
                                        : "① Key Ready"
                                    : isZh
                                      ? "① 填入 Gemini Key"
                                      : "① Set Gemini Key"}
                            </span>
                        </button>

                        {connState === "connected" && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-1.5 font-mono text-[11.5px] text-emerald-700 dark:text-emerald-300">
                                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                                {formatClock(elapsedSec)}
                            </span>
                        )}

                        {connState === "idle" ? (
                            <button
                                type="button"
                                onClick={() => void startLiveSession()}
                                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-1.5 text-[12.5px] font-medium text-white shadow-xs transition hover:bg-indigo-500"
                            >
                                <Radio className="h-3.5 w-3.5" />
                                <span>{isZh ? "开始实时对话" : "Start Live Session"}</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => stopLiveSession(isZh ? "已结束本次实时对话。" : "Session ended.")}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/12 px-3.5 py-1.5 text-[12.5px] font-medium text-rose-700 transition hover:bg-rose-500/20 dark:text-rose-300"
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

            {/* Crystal-Clear 3-Step Onboarding Strip (visible until connected so user ALWAYS knows what to do next) */}
            {connState !== "connected" && (
                <div className="border-b border-slate-900/[0.06] bg-indigo-500/[0.035] dark:border-white/[0.06] dark:bg-[#5e6ad2]/[0.07]">
                    <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-2 text-[12.5px] sm:px-6">
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                            <span className={`inline-flex items-center gap-1.5 ${step1Done ? "text-emerald-700 dark:text-emerald-400" : "font-medium text-slate-900 dark:text-white"}`}>
                                <span className={`flex h-4.5 w-4.5 items-center justify-center rounded-full text-[10.5px] font-semibold ${step1Done ? "bg-emerald-500 text-white" : "bg-indigo-600 text-white"}`}>
                                    {step1Done ? <Check className="h-3 w-3" /> : "1"}
                                </span>
                                {isZh ? "填入你的 Gemini API Key（浏览器直连 Google）" : "Paste your Gemini API key (direct browser-to-Google)"}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-[#cfd3da]">
                                <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-slate-900/10 text-[10.5px] font-semibold dark:bg-white/15">2</span>
                                {isZh ? "选一个左侧演示场景（画板 / 隐私遮罩 / 屏幕 / 摄像头）" : "Pick a visual stage below"}
                            </span>
                            <span className={`inline-flex items-center gap-1.5 ${step3Done ? "text-emerald-600" : "text-slate-700 dark:text-[#cfd3da]"}`}>
                                <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-slate-900/10 text-[10.5px] font-semibold dark:bg-white/15">3</span>
                                {isZh ? "点右上角「开始实时对话」，直接说话或打字，右侧看文字 + 听语音回复" : "Click Start Live Session — speak or type, hear voice & read replies on the right"}
                            </span>
                        </div>
                        {!apiKey && (
                            <button
                                type="button"
                                onClick={() => setKeyModalOpen(true)}
                                className="font-medium text-indigo-600 hover:underline dark:text-[#a5b4fc]"
                            >
                                {isZh ? "立即填入 Key →" : "Enter Key Now →"}
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* Main Split Workspace: Left Visual Stage (60%) | Right Live Conversation & Voice Panel (40%) */}
            <main className="mx-auto grid max-w-[1400px] grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(380px,1fr)]">
                {/* LEFT COLUMN: Interactive Visual Stage */}
                <div className="flex flex-col gap-3.5">
                    {/* 4 Scene Switcher Tabs (each cleanly resets stage state!) */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {(
                            [
                                { id: "sketch" as StageMode, icon: PenTool },
                                { id: "dashboard" as StageMode, icon: LayoutDashboard },
                                { id: "screen" as StageMode, icon: Monitor },
                                { id: "camera" as StageMode, icon: Camera },
                            ] as const
                        ).map(({ id, icon: Icon }) => {
                            const cfg = EXPERIENCES[id];
                            const active = stageMode === id;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => switchStageMode(id)}
                                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12.5px] font-medium transition ${
                                        active
                                            ? "border-indigo-500/35 bg-indigo-500/[0.09] text-indigo-700 shadow-2xs dark:border-[#818cf8]/40 dark:bg-[#5e6ad2]/20 dark:text-white"
                                            : "border-slate-900/10 bg-white text-slate-600 hover:border-slate-900/20 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:hover:text-white"
                                    }`}
                                >
                                    <Icon className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">{isZh ? cfg.labelZh : cfg.labelEn}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Plain-Language Scene Description + Clean Non-Overlapping Telemetry Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-900/[0.07] bg-white px-3.5 py-2.5 text-[12.5px] text-slate-600 dark:border-white/[0.07] dark:bg-white/[0.02] dark:text-[#a1a7b3]">
                        <span>{isZh ? exp.shortDescZh : exp.shortDescEn}</span>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px]">
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-white/[0.06] dark:text-[#9ea4b0]">
                                <Activity className="h-3 w-3 text-emerald-500" />
                                {telemetry.diffMs}ms
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-white/[0.06] dark:text-[#9ea4b0]">
                                skip {telemetry.skipPct}%
                            </span>
                            {Number(telemetry.roiSavePct) > 0 && (
                                <span className="rounded-md bg-emerald-500/12 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                                    ROI -{telemetry.roiSavePct}%
                                </span>
                            )}
                            {maskEnabled && (
                                <span className="rounded-md bg-amber-500/12 px-2 py-0.5 text-amber-800 dark:text-amber-300">
                                    {isZh ? "可拖动黄色遮罩" : "Drag mask"}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Visual Stage Container */}
                    <div className="linear-card relative overflow-hidden rounded-2xl">
                        <canvas ref={srcCanvasRef} width={STAGE_W} height={STAGE_H} className="hidden" />
                        <canvas ref={outboundCanvasRef} width={STAGE_W} height={STAGE_H} className="hidden" />
                        <audio ref={audioElRef} autoPlay playsInline className="hidden" />

                        <div className="relative bg-[#0b0d12]">
                            <canvas
                                ref={displayCanvasRef}
                                width={STAGE_W}
                                height={STAGE_H}
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerCancel={handlePointerUp}
                                className={`block aspect-video w-full touch-none select-none ${
                                    stageMode === "sketch" ? "cursor-crosshair" : maskEnabled ? "cursor-move" : "cursor-default"
                                }`}
                            />

                            {/* Big Centered Action Overlay for Share Screen / Camera when not started */}
                            {needsMediaPrompt && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/30 p-6 text-center backdrop-blur-[2px]">
                                    <button
                                        type="button"
                                        onClick={stageMode === "screen" ? startScreenShare : startCamera}
                                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-[14px] font-medium text-white shadow-lg transition hover:bg-indigo-500"
                                    >
                                        {stageMode === "screen" ? <Monitor className="h-4.5 w-4.5" /> : <Camera className="h-4.5 w-4.5" />}
                                        <span>
                                            {stageMode === "screen"
                                                ? isZh
                                                    ? "点击选择要共享的窗口 / 标签页"
                                                    : "Choose Window or Browser Tab to Share"
                                                : isZh
                                                  ? "点击授权并开启实时摄像头"
                                                  : "Enable Live Camera Feed"}
                                        </span>
                                    </button>
                                    <p className="max-w-sm rounded-lg bg-black/60 px-3 py-1.5 text-[12px] text-slate-200">
                                        {stageMode === "screen"
                                            ? isZh
                                                ? "开启后，你可以直接拖动画面上的黄色遮罩框盖住密码或密钥"
                                                : "Drag the amber mask box over any sensitive region before pixels leave your browser"
                                            : isZh
                                              ? "画面仅经由你的浏览器直发 Google，不会上传到任何中转服务器"
                                              : "Video goes directly from your browser to Google — zero third-party relay"}
                                    </p>
                                </div>
                            )}

                            {/* Optional 3-Row Rolling Captions over Bottom of Video */}
                            <AnimatePresence>
                                {showSubtitles && captions.length > 0 && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: 8 }}
                                        className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border border-white/12 bg-black/75 px-3.5 py-2 backdrop-blur-md"
                                    >
                                        <div className="space-y-1">
                                            {captions.map((row) => (
                                                <div key={row.id} className="flex items-baseline gap-2 text-[12.5px] leading-snug text-white">
                                                    <span
                                                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                                            row.source === "user"
                                                                ? "bg-sky-500/25 text-sky-300"
                                                                : "bg-indigo-500/30 text-indigo-200"
                                                        }`}
                                                    >
                                                        {row.source === "user" ? (isZh ? "你" : "YOU") : "GEMINI"}
                                                    </span>
                                                    <span className="text-slate-100">{row.text}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* Contextual Stage Toolbar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] bg-slate-50/80 px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
                            <div className="flex flex-wrap items-center gap-1.5">
                                {stageMode === "sketch" && (
                                    <>
                                        <div className="flex items-center gap-1 rounded-lg border border-slate-900/10 bg-white px-2 py-1 dark:border-white/10 dark:bg-[#12141a]">
                                            {COLORS.map((c) => (
                                                <button
                                                    key={c}
                                                    type="button"
                                                    onClick={() => setBrushColor(c)}
                                                    className={`h-4 w-4 rounded-full transition ${
                                                        brushColor === c ? "scale-115 ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-[#12141a]" : ""
                                                    }`}
                                                    style={{ backgroundColor: c }}
                                                    aria-label={`Color ${c}`}
                                                />
                                            ))}
                                            <input
                                                type="range"
                                                min={2}
                                                max={12}
                                                value={brushSize}
                                                onChange={(e) => setBrushSize(Number(e.target.value))}
                                                className="ml-1.5 w-12 accent-indigo-500"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                strokesRef.current = strokesRef.current.slice(0, -1);
                                                streamRef.current?.markActive();
                                            }}
                                            className="inline-flex items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[11.5px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ea4b0] dark:hover:text-white"
                                        >
                                            <Undo2 className="h-3 w-3" /> {isZh ? "撤销" : "Undo"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                strokesRef.current = [];
                                                streamRef.current?.markActive();
                                            }}
                                            className="inline-flex items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[11.5px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ea4b0] dark:hover:text-white"
                                        >
                                            <Eraser className="h-3 w-3" /> {isZh ? "清空" : "Clear"}
                                        </button>
                                        {(
                                            [
                                                { k: "rocket" as const, zh: "火箭", en: "Rocket" },
                                                { k: "diagram" as const, zh: "架构图", en: "Diagram" },
                                                { k: "wireframe" as const, zh: "界面草图", en: "UI" },
                                            ] as const
                                        ).map((p) => (
                                            <button
                                                key={p.k}
                                                type="button"
                                                onClick={() => {
                                                    strokesRef.current = makePresetSketch(p.k);
                                                    streamRef.current?.markActive();
                                                }}
                                                className="rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[11px] text-slate-600 hover:border-indigo-500/35 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ea4b0] dark:hover:text-white"
                                            >
                                                {isZh ? p.zh : p.en}
                                            </button>
                                        ))}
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
                                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-900/10 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-700 hover:border-indigo-500/35 dark:border-white/10 dark:bg-white/[0.05] dark:text-white"
                                        >
                                            <Zap className="h-3.5 w-3.5 text-amber-500" />
                                            {isZh ? "手动切换红/绿灯" : "Flip Red/Green"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                toastRef.current = { count: toastRef.current.count + 1, until: performance.now() + 3200 };
                                                streamRef.current?.markActive();
                                            }}
                                            className="rounded-md border border-slate-900/10 bg-white px-2.5 py-1 text-[12px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cfd3da]"
                                        >
                                            {isZh ? "弹出通知" : "Toast"}
                                        </button>
                                    </>
                                )}

                                {stageMode === "screen" && mediaActive === "screen" && (
                                    <button
                                        type="button"
                                        onClick={stopExternalMedia}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[12px] text-rose-700 dark:text-rose-300"
                                    >
                                        <Monitor className="h-3.5 w-3.5" />
                                        {isZh ? "停止共享" : "Stop Sharing"}
                                    </button>
                                )}

                                {stageMode === "camera" && mediaActive === "camera" && (
                                    <button
                                        type="button"
                                        onClick={stopExternalMedia}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[12px] text-rose-700 dark:text-rose-300"
                                    >
                                        <Camera className="h-3.5 w-3.5" />
                                        {isZh ? "关闭摄像头" : "Stop Camera"}
                                    </button>
                                )}

                                {annotationCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => executeStudioTool("clear_annotations", {})}
                                        className="inline-flex items-center gap-1 rounded-md border border-indigo-500/25 bg-indigo-500/10 px-2 py-1 text-[11.5px] text-indigo-700 dark:text-[#c7d2fe]"
                                    >
                                        <Trash2 className="h-3 w-3" />
                                        {isZh ? `清除 AI 标注 (${annotationCount})` : `Clear AI (${annotationCount})`}
                                    </button>
                                )}
                            </div>

                            {/* Right: Privacy Mask / Grid / ROI Toggles */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setMaskEnabled((v) => !v)}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition ${
                                        maskEnabled
                                            ? "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                            : "border-slate-900/10 bg-white text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#8a8f98]"
                                    }`}
                                >
                                    <Shield className="h-3 w-3" />
                                    {isZh ? "隐私遮罩" : "Mask"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setOverlayGrid((v) => !v)}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition ${
                                        overlayGrid
                                            ? "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-[#c7d2fe]"
                                            : "border-slate-900/10 bg-white text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#8a8f98]"
                                    }`}
                                >
                                    <Grid3X3 className="h-3 w-3" />
                                    {isZh ? "标尺" : "Grid"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowRoiBox((v) => !v)}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition ${
                                        showRoiBox
                                            ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                            : "border-slate-900/10 bg-white text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#8a8f98]"
                                    }`}
                                >
                                    ROI
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Step-by-Step Mini Guide for Current Scene */}
                    <div className="rounded-xl border border-slate-900/[0.07] bg-white px-4 py-3 dark:border-white/[0.07] dark:bg-white/[0.02]">
                        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-900 dark:text-white">
                            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                            <span>{isZh ? `当前场景「${exp.labelZh}」推荐玩法` : `Try in ${exp.labelEn}`}</span>
                        </div>
                        <div className="mt-2 grid grid-cols-1 gap-2 text-[12px] text-slate-600 dark:text-[#9ea4b0] sm:grid-cols-3">
                            {getLocalizedSteps(stageMode, locale).map((tip, idx) => (
                                <div key={tip} className="flex items-start gap-2 rounded-lg bg-slate-50/80 p-2 dark:bg-white/[0.025]">
                                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 font-mono text-[10px] font-semibold text-indigo-700 dark:text-[#a5b4fc]">
                                        {idx + 1}
                                    </span>
                                    <span className="leading-snug">{tip}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* RIGHT COLUMN: Persistent Live Conversation, Voice Status & Input Panel */}
                <div className="linear-card flex h-[640px] flex-col overflow-hidden rounded-2xl lg:h-[680px]">
                    {/* Panel Header: Unmistakable Live Status + Mic & Speaker Controls */}
                    <div className="border-b border-slate-900/[0.08] bg-slate-50/80 px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.02]">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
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
                                                  : "bg-slate-300 dark:bg-white/20"
                                    }`}
                                />
                                <div>
                                    <div className="text-[13px] font-semibold text-slate-950 dark:text-white">
                                        {connState === "idle"
                                            ? isZh
                                                ? "实时对话与语音回应区"
                                                : "Live Conversation & Voice"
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
                                                        ? "正在看左侧画面并思考…"
                                                        : "Looking at stage & thinking…"
                                                    : isDuplex
                                                      ? isZh
                                                          ? "全双工就绪 · 直接对着麦克风说话"
                                                          : "Full-Duplex Ready — Speak Now"
                                                      : isZh
                                                        ? "已连通 · 可直接打字或点「开麦说话」"
                                                        : "Connected — Type or Click Mic"}
                                    </div>
                                </div>
                            </div>

                            {/* Speaker & Mic Controls */}
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setSpeakerMuted((v) => !v)}
                                    title={speakerMuted ? (isZh ? "取消静音" : "Unmute speaker") : isZh ? "静音 AI 语音" : "Mute speaker"}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11.5px] font-medium transition ${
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
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition disabled:opacity-45 ${
                                        micActive
                                            ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                            : "border-slate-900/10 bg-white text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cfd3da]"
                                    }`}
                                >
                                    {micActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                                    <span>{micActive ? (isZh ? "收音中" : "Mic On") : isZh ? "开麦说话" : "Mic"}</span>
                                </button>
                            </div>
                        </div>

                        {/* Live Voice-First Banner + Compact Audio Level Bars */}
                        {connState === "connected" && (
                            <>
                                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1.5 text-[11.5px] font-medium text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200">
                                    <Mic className="h-3.5 w-3.5 shrink-0" />
                                    <span>
                                        {micActive
                                            ? isDuplex
                                                ? isZh
                                                    ? "直接对着麦克风说话（AI 说话时随时可插嘴打断）"
                                                    : "Just speak into your mic — interrupt Gemini anytime"
                                                : isZh
                                                  ? "麦克风收音中：直接开口对话，也可随时在下方打字"
                                                  : "Mic live: speak naturally anytime, or type below"
                                            : isZh
                                              ? "麦克风已静音：点右上「开麦说话」语音互动，或下方打字"
                                              : "Mic muted: click Mic above to talk, or type below"}
                                    </span>
                                </div>
                                <div className="mt-2 grid grid-cols-2 gap-2">
                                <div className="flex items-center gap-2 rounded-lg border border-slate-900/[0.06] bg-white px-2.5 py-1.5 dark:border-white/[0.06] dark:bg-[#0d0e12]">
                                    <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">YOU</span>
                                    <div className="flex h-3 flex-1 items-end gap-0.5">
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
                                <div className="flex items-center gap-2 rounded-lg border border-slate-900/[0.06] bg-white px-2.5 py-1.5 dark:border-white/[0.06] dark:bg-[#0d0e12]">
                                    <span className="font-mono text-[10px] text-indigo-600 dark:text-[#a5b4fc]">AI</span>
                                    <div className="flex h-3 flex-1 items-end gap-0.5">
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

                    {/* Middle Scrollable Persistent Conversation Feed (internal scroll only — never scrolls outer page!) */}
                    <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-4 py-4">
                        {messages.length === 0 ? (
                            <div className="flex h-full flex-col items-center justify-center text-center">
                                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-500/20 bg-indigo-500/10 text-indigo-600 dark:text-[#a5b4fc]">
                                    <MessageSquare className="h-5 w-5" />
                                </div>
                                <h3 className="mt-3 text-[14.5px] font-semibold text-slate-900 dark:text-white">
                                    {connState === "connected"
                                        ? isZh
                                            ? "已连接！随时发问或开口说话"
                                            : "Connected! Ask or speak now"
                                        : isZh
                                          ? "AI 的文字、语音与画布操作会显示在这里"
                                          : "Replies, voice transcripts & tool actions appear here"}
                                </h3>
                                <p className="mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-slate-500 dark:text-[#8a8f98]">
                                    {connState === "connected"
                                        ? isDuplex
                                            ? isZh
                                                ? "当前为 Duplex 1 纯语音全双工模式，请直接对着麦克风说话（英文效果最佳）。"
                                                : "Duplex 1 is live — speak naturally into your microphone."
                                            : isZh
                                              ? "直接点击下方任意快捷问题，或输入你想问的；AI 会看着左侧实时画面用语音 + 文字回答你。"
                                              : "Click any quick prompt below, type a message, or turn on the mic."
                                        : !apiKey
                                          ? isZh
                                              ? "第一步：点击下方按钮填入你的 Gemini API Key（纯浏览器直连 Google，不会经过任何中转服务器）。"
                                              : "Step 1: Enter your Gemini API key (direct browser-to-Google connection)."
                                          : isZh
                                            ? "Key 已准备好！点击下方按钮立即连通左侧画面并开始对话。"
                                            : "Key ready! Click below to connect the live stream."}
                                </p>
                                {connState === "idle" && (
                                    <button
                                        type="button"
                                        onClick={() => (apiKey ? void startLiveSession() : setKeyModalOpen(true))}
                                        className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-[13px] font-medium text-white shadow-xs transition hover:bg-indigo-500"
                                    >
                                        {apiKey ? <Radio className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
                                        <span>
                                            {apiKey
                                                ? isZh
                                                    ? "开始实时对话"
                                                    : "Start Live Session"
                                                : isZh
                                                  ? "填入 Gemini API Key 并开始"
                                                  : "Enter Gemini Key & Start"}
                                        </span>
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {messages.map((m) => {
                                    if (m.role === "system") {
                                        return (
                                            <div key={m.id} className="rounded-lg border border-slate-900/[0.06] bg-slate-50 px-3 py-2 text-center text-[11.5px] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.025] dark:text-[#8a8f98]">
                                                {m.text}
                                            </div>
                                        );
                                    }
                                    if (m.role === "tool") {
                                        return (
                                            <div key={m.id} className="flex items-start gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] px-3 py-2 text-[12px] text-indigo-800 dark:border-[#818cf8]/25 dark:bg-[#5e6ad2]/12 dark:text-[#c7d2fe]">
                                                <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                                <div>
                                                    <div className="font-mono text-[10px] opacity-75">{m.toolName}</div>
                                                    <div className="font-medium">{m.text}</div>
                                                </div>
                                            </div>
                                        );
                                    }
                                    const isUser = m.role === "user";
                                    return (
                                        <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
                                            <div className="mb-1 flex items-center gap-1.5 px-1 font-mono text-[10px] text-slate-400 dark:text-[#6b717c]">
                                                <span>{isUser ? (isZh ? "你" : "You") : "Gemini"}</span>
                                                <span>·</span>
                                                <span>{m.time}</span>
                                                {m.hasAudio && (
                                                    <span className="inline-flex items-center gap-0.5 text-indigo-500 dark:text-[#a5b4fc]">
                                                        <Volume2 className="h-2.5 w-2.5" />
                                                        {isZh ? "语音" : "Voice"}
                                                    </span>
                                                )}
                                            </div>
                                            <div
                                                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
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
                    <div className="border-t border-slate-900/[0.08] bg-slate-50/70 p-3.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
                        {isDuplex ? (
                            <div className="space-y-2.5">
                                <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] px-3 py-2.5 text-[12px] text-slate-700 dark:border-[#818cf8]/25 dark:bg-[#5e6ad2]/12 dark:text-[#c7d2fe]">
                                    <span>
                                        {isZh
                                            ? "🎙️ 当前为 Duplex 1 纯语音全双工模式：直接对着麦克风说话（无需打字），AI 说话时可随时插嘴打断。"
                                            : "🎙️ Duplex 1 is voice-only full-duplex: speak directly into your mic & interrupt anytime."}
                                    </span>
                                </div>
                                {connState === "idle" && (
                                    <button
                                        type="button"
                                        onClick={() => handleSelectModel(GEMINI_LIVE_1_MODEL)}
                                        className="w-full rounded-lg border border-slate-900/10 bg-white py-1.5 text-[12px] font-medium text-slate-700 transition hover:border-indigo-500/35 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cfd3da]"
                                    >
                                        {isZh ? "想打字聊天或说中文？一键切回「语音 + 打字 (live-1)」" : "Want to type? Switch to Voice + Text (live-1)"}
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {/* 1-Click Quick Prompts (so user never has to wonder what to ask!) */}
                                <div className="flex flex-wrap gap-1.5">
                                    {quickTexts.map((qt) => (
                                        <button
                                            key={qt}
                                            type="button"
                                            disabled={connState !== "connected" || sendingTurn}
                                            onClick={() => sendTextTurn(qt)}
                                            className="rounded-lg border border-slate-900/10 bg-white px-2.5 py-1 text-left text-[11px] text-slate-600 transition hover:border-indigo-500/35 hover:text-indigo-700 disabled:opacity-45 dark:border-white/10 dark:bg-[#12141a] dark:text-[#a1a7b3] dark:hover:text-white"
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
                                            if (e.key === "Enter" && !e.shiftKey) {
                                                e.preventDefault();
                                                sendTextTurn();
                                            }
                                        }}
                                        placeholder={
                                            connState === "connected"
                                                ? sendingTurn
                                                    ? isZh
                                                        ? "正在等待 Gemini 回复…"
                                                        : "Waiting for Gemini reply…"
                                                    : isZh
                                                      ? "输入问题按回车发送（自动附带左侧实时画面）…"
                                                      : "Type a message and press Enter (sends with live frame)…"
                                                : isZh
                                                  ? "请先点击「开始实时对话」连接 Gemini…"
                                                  : "Click Start Live Session above to chat…"
                                        }
                                        className="w-full rounded-xl border border-slate-900/12 bg-white px-3.5 py-2 text-[13px] text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-55 dark:border-white/10 dark:bg-[#0b0c0f] dark:text-white dark:placeholder-[#5f6570]"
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

                        {/* Subtle Collapsible Developer Wire Log Footer */}
                        <div className="mt-2.5 flex items-center justify-between pt-1 text-[11px] text-slate-400 dark:text-[#6b717c]">
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() => setShowLogs((v) => !v)}
                                    className="inline-flex items-center gap-1 font-mono hover:text-slate-700 dark:hover:text-white"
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
                                            captionsReducerRef.current.clear();
                                            setCaptions([]);
                                        }}
                                        className="hover:text-slate-700 dark:hover:text-white"
                                    >
                                        {isZh ? "清空对话" : "Clear chat"}
                                    </button>
                                )}
                            </div>
                            <span className="font-mono">{model} · {transport.toUpperCase()}</span>
                        </div>
                        {showLogs && (
                            <div className="mt-2 max-h-28 overflow-y-auto rounded-lg border border-slate-900/[0.08] bg-white p-2 font-mono text-[10.5px] leading-relaxed dark:border-white/[0.08] dark:bg-[#090a0d]">
                                {logs.length === 0 ? (
                                    <div className="text-slate-400">No events yet.</div>
                                ) : (
                                    logs.map((item) => (
                                        <div key={item.id} className="flex items-start gap-1.5 py-0.5">
                                            <span className="shrink-0 text-slate-400">{item.time}</span>
                                            <span className="shrink-0 font-semibold text-indigo-600 dark:text-[#a5b4fc]">[{item.tag}]</span>
                                            <span className="break-all text-slate-700 dark:text-[#cfd3da]">{item.text}</span>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </main>

            {/* Linear-Style BYOK Gemini API Key Modal */}
            <AnimatePresence>
                {keyModalOpen && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 px-4 backdrop-blur-sm dark:bg-black/75"
                        onClick={() => setKeyModalOpen(false)}
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.96, y: 8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96, y: 8 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            onClick={(e) => e.stopPropagation()}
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
                                    <label className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-slate-700 dark:text-[#cfd3da]">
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

                                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-slate-600 dark:text-[#9ea4b0]">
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
                                                try { localStorage.removeItem(KEY_STORAGE); } catch {}
                                                setKeyModalOpen(false);
                                            }}
                                            className="mr-auto text-[12px] text-rose-600 hover:underline dark:text-rose-400"
                                        >
                                            {isZh ? "清除 Key" : "Clear"}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => saveApiKey(false)}
                                        className="rounded-lg border border-slate-900/10 px-3 py-1.5 text-[12.5px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:text-[#9ea4b0] dark:hover:text-white"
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
