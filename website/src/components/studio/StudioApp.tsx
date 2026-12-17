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
    CheckCircle2,
    Eraser,
    Eye,
    EyeOff,
    Grid3X3,
    KeyRound,
    LayoutDashboard,
    Mic,
    MicOff,
    Monitor,
    PenTool,
    PhoneOff,
    Radio,
    Send,
    Shield,
    Sparkles,
    Terminal,
    Trash2,
    Undo2,
    Volume2,
    Wrench,
    X,
    Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale, SearchIndexItem } from "../../lib/docs";
import { Navbar } from "../Navbar";
import { EXPERIENCES, getLocalizedPromptList, STUDIO_TOOLS, type StageMode } from "./presets";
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

    // --- Live Model & Transport Config ---
    const [model, setModel] = useState<string>(GEMINI_LIVE_DUPLEX_1_MODEL);
    const [transport, setTransport] = useState<"webrtc" | "ws">("webrtc");
    const [voice, setVoice] = useState("Puck");
    const [micEnabled, setMicEnabled] = useState(true);
    const [micMuted, setMicMuted] = useState(false);

    // --- Stage & OpenDive Perception State ---
    const [stageMode, setStageMode] = useState<StageMode>("sketch");
    const [brushColor, setBrushColor] = useState(COLORS[0]);
    const [brushSize, setBrushSize] = useState(5);
    const [maskEnabled, setMaskEnabled] = useState(true);
    const [maskRect, setMaskRect] = useState<Rect>(DEFAULT_MASK);
    const [overlayGrid, setOverlayGrid] = useState(false);
    const [showRoiBox, setShowRoiBox] = useState(true);
    const [statusHealthy, setStatusHealthy] = useState(false);
    const [mediaActive, setMediaActive] = useState<StageMode | null>(null);
    const [annotationCount, setAnnotationCount] = useState(0);

    // --- Live Connection & Duplex Telemetry ---
    const [connState, setConnState] = useState<"idle" | "connecting" | "connected">("idle");
    const [duplexPhase, setDuplexPhase] = useState<"idle" | "listening" | "speaking" | "interrupted">("idle");
    const [elapsedSec, setElapsedSec] = useState(0);
    const [captions, setCaptions] = useState<RollingCaptionRow[]>([]);
    const [logs, setLogs] = useState<WireLogItem[]>([]);
    const [showLogs, setShowLogs] = useState(true);
    const [textInput, setTextInput] = useState("");
    const [micLevel, setMicLevel] = useState(0);
    const [aiLevel, setAiLevel] = useState(0);
    const [telemetry, setTelemetry] = useState({
        accepted: 0,
        delivered: 0,
        skipPct: "0.0",
        diffMs: "0.0",
        roiSavePct: "0",
    });

    // --- Mutable Refs for Animation & Media Pipelines ---
    const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const outboundCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const audioElRef = useRef<HTMLAudioElement | null>(null);

    const strokesRef = useRef<Stroke[]>(makePresetSketch("rocket"));
    const highlightsRef = useRef<AiHighlight[]>([]);
    const notesRef = useRef<AiStickyNote[]>([]);
    const videoElRef = useRef<HTMLVideoElement | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);
    const toastRef = useRef({ count: 0, until: 0 });
    const latestFrameRef = useRef<Frame | null>(null);
    const maskRectRef = useRef<Rect>(DEFAULT_MASK);
    const maskEnabledRef = useRef(true);
    const overlayGridRef = useRef(false);
    const showRoiRef = useRef(true);
    const stageModeRef = useRef<StageMode>("sketch");
    const statusHealthyRef = useRef(false);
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
    const canvasTrackRef = useRef<MediaStreamTrack | null>(null);
    const diveRef = useRef<ReturnType<typeof createDive> | null>(null);
    const wsFeedTimerRef = useRef<number | null>(null);
    const audioCtxRef = useRef<AudioContext | null>(null);
    const nextAudioAtRef = useRef(0);
    const meterRafRef = useRef<number | null>(null);
    const meterCtxRef = useRef<AudioContext | null>(null);
    const captionsReducerRef = useRef(createRollingCaptions({ maxRows: 3, silenceSplitMs: 900, maxWordsPerRow: 14 }));
    const logIdRef = useRef(1);

    // Keep refs synced
    useEffect(() => {
        maskRectRef.current = maskRect;
    }, [maskRect]);
    useEffect(() => {
        maskEnabledRef.current = maskEnabled;
    }, [maskEnabled]);
    useEffect(() => {
        overlayGridRef.current = overlayGrid;
    }, [overlayGrid]);
    useEffect(() => {
        showRoiRef.current = showRoiBox;
    }, [showRoiBox]);
    useEffect(() => {
        stageModeRef.current = stageMode;
    }, [stageMode]);
    useEffect(() => {
        statusHealthyRef.current = statusHealthy;
    }, [statusHealthy]);

    // Load saved BYOK key from localStorage (never sent anywhere except Google API)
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
        const entry: WireLogItem = { id: logIdRef.current++, time: nowStamp(), tag, tone, text };
        setLogs((prev) => [entry, ...prev].slice(0, 40));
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

    // Rebuild local OpenDive perceptual stream whenever mask toggle/position settles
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
                latestFrameRef.current = frame;
                const outPixels = overlayGridRef.current ? overlayCoordinateGrid(frame) : frame;
                const imgData = new ImageData(new Uint8ClampedArray(outPixels.rgba), outPixels.width, outPixels.height);

                // 1. Outbound masked canvas (feeds WebRTC captureStream(1) — zero HUD text, purely masked pixels + optional grid)
                const outCtx = outboundCanvasRef.current?.getContext("2d");
                if (outCtx) outCtx.putImageData(imgData, 0, 0);

                // 2. Visible display canvas (masked pixels + subtle mask outline & green ROI box)
                const dispCtx = displayCanvasRef.current?.getContext("2d");
                if (dispCtx) {
                    dispCtx.putImageData(imgData, 0, 0);
                    drawHudOverlays(dispCtx, {
                        maskEnabled: maskEnabledRef.current,
                        maskRect: maskRectRef.current,
                        showRoi: showRoiRef.current,
                        lastChanged: frame.changed,
                    });
                }

                const roiSavePct = frame.changed
                    ? Math.max(0, 100 - frame.changedAreaRatio * 100).toFixed(0)
                    : "0";
                setTelemetry((prev) => ({ ...prev, roiSavePct }));
            }
        })();
    }, []);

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
    }, []);

    // Refresh grid overlay immediately when toggled
    useEffect(() => {
        streamRef.current?.requestKeyframe();
    }, [overlayGrid, showRoiBox, stageMode, statusHealthy]);

    // --- Client-Side Interactive Tool Execution (Gemini calls these live!) ---
    const executeStudioTool = useCallback(
        (name: string, args: Record<string, unknown>): Record<string, unknown> => {
            if (name === "set_status_alert") {
                const healthy = args.state === "healthy";
                setStatusHealthy(healthy);
                statusHealthyRef.current = healthy;
                streamRef.current?.markActive();
                pushLog("TOOL", "tool", `set_status_alert → ${healthy ? "HEALTHY (green)" : "ALERT (red)"}`);
                return { ok: true, state: healthy ? "healthy" : "alert" };
            }
            if (name === "highlight_region") {
                const h: AiHighlight = {
                    id: `hl_${Date.now()}`,
                    x: Math.max(0, Math.min(950, Number(args.x ?? 100))),
                    y: Math.max(0, Math.min(950, Number(args.y ?? 100))),
                    width: Math.max(40, Math.min(1000, Number(args.width ?? 220))),
                    height: Math.max(40, Math.min(1000, Number(args.height ?? 160))),
                    label: String(args.label || "Focus"),
                    createdAt: Date.now(),
                };
                highlightsRef.current = [...highlightsRef.current.slice(-3), h];
                setAnnotationCount(highlightsRef.current.length + notesRef.current.length);
                streamRef.current?.markActive();
                pushLog("TOOL", "tool", `highlight_region("${h.label}" @ ${h.x},${h.y})`);
                return { ok: true, id: h.id };
            }
            if (name === "add_sticky_note") {
                const color =
                    args.color === "emerald" || args.color === "amber" ? args.color : "indigo";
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
                pushLog("TOOL", "tool", `add_sticky_note("${n.text}")`);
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
        [pushLog],
    );

    // --- 24 kHz WebAudio PCM Playback (for WebSocket mode) ---
    const playPcm24kBase64 = useCallback((b64: string) => {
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
            const rms = Math.min(1, Math.sqrt(sumSq / Math.max(1, samples)) * 3.2);
            setAiLevel(rms);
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
    }, []);

    // --- Stop External Media (Screen Share / Camera) ---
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
            const ms = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false });
            const v = document.createElement("video");
            v.srcObject = ms;
            v.muted = true;
            v.playsInline = true;
            await v.play();
            ms.getVideoTracks()[0]?.addEventListener("ended", () => stopExternalMedia());
            mediaStreamRef.current = ms;
            videoElRef.current = v;
            setMediaActive("screen");
            setStageMode("screen");
            pushLog("MEDIA", "ok", isZh ? "已接入实时屏幕共享画面" : "Live screen share connected");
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
            setStageMode("camera");
            pushLog("MEDIA", "ok", isZh ? "已接入实时摄像头画面" : "Live camera connected");
        } catch {
            pushLog("MEDIA", "warn", isZh ? "摄像头授权未通过" : "Camera permission denied");
        }
    }, [isZh, pushLog, stopExternalMedia]);

    // --- Stop Live Gemini Session ---
    const stopLiveSession = useCallback(
        (reason?: string) => {
            if (wsFeedTimerRef.current !== null) {
                window.clearInterval(wsFeedTimerRef.current);
                wsFeedTimerRef.current = null;
            }
            if (meterRafRef.current !== null) {
                cancelAnimationFrame(meterRafRef.current);
                meterRafRef.current = null;
            }
            try {
                if (dcRef.current && dcRef.current.readyState === "open") {
                    dcRef.current.send(JSON.stringify({ event_type: "interaction.complete" }));
                }
            } catch {}
            try {
                dcRef.current?.close();
            } catch {}
            try {
                pcRef.current?.close();
            } catch {}
            micStreamRef.current?.getTracks().forEach((t) => t.stop());
            canvasTrackRef.current?.stop();
            diveRef.current?.close();
            void meterCtxRef.current?.close().catch(() => {});

            pcRef.current = null;
            dcRef.current = null;
            micStreamRef.current = null;
            canvasTrackRef.current = null;
            diveRef.current = null;
            meterCtxRef.current = null;
            if (audioElRef.current) audioElRef.current.srcObject = null;

            setConnState("idle");
            setDuplexPhase("idle");
            setMicLevel(0);
            setAiLevel(0);
            setMicMuted(false);
            if (reason) pushLog("SESSION", "info", reason);
        },
        [pushLog],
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

    // --- Start Live Session (Direct Browser BYOK -> Google Live Interactions API) ---
    const startLiveSession = useCallback(async () => {
        if (!apiKey.trim()) {
            setKeyModalOpen(true);
            return;
        }
        stopLiveSession();
        captionsReducerRef.current.clear();
        setCaptions([]);
        setConnState("connecting");

        const exp = EXPERIENCES[stageMode];
        const isDuplex = model === GEMINI_LIVE_DUPLEX_1_MODEL;
        const sysPrompt = isZh ? exp.systemInstructionZh : exp.systemInstructionEn;

        try {
            pushLog("API", "info", `POST /v1beta/interactions (${model}, store=false)...`);
            const session = await createLiveInteraction({
                apiKey: apiKey.trim(),
                model,
                systemInstruction: sysPrompt,
                tools: STUDIO_TOOLS,
                thinkingLevel: "low",
                speechConfig: [{ voice, language: isDuplex ? "en-US" : isZh ? "zh-CN" : "en-US" }],
                mintAuthToken: true,
            });
            pushLog("TOKEN", "ok", `Ephemeral auth_token minted (${session.interactionId.slice(0, 14)}…)`);

            if (transport === "webrtc") {
                const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
                pcRef.current = pc;

                let remoteAudioStream: MediaStream | null = null;
                pc.ontrack = (ev) => {
                    if (ev.track.kind === "audio") {
                        remoteAudioStream = ev.streams[0] || new MediaStream([ev.track]);
                        if (audioElRef.current) audioElRef.current.srcObject = remoteAudioStream;
                        attachAudioMeters(micStreamRef.current, remoteAudioStream);
                        pushLog("AUDIO", "ok", isZh ? "已接通 Gemini 原生语音输出轨" : "Gemini native voice track live");
                    }
                };

                pc.onconnectionstatechange = () => {
                    if (pc.connectionState === "connected") {
                        setConnState("connected");
                        setDuplexPhase("listening");
                        pushLog("WEBRTC", "ok", isZh ? "全双工音视频流已连通！直接说话或画画即可" : "Full-duplex WebRTC live! Speak or draw now");
                    } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
                        stopLiveSession(`WebRTC ${pc.connectionState}`);
                    }
                };

                // DataChannel "events" MUST be created before createOffer()
                const dc = pc.createDataChannel("events");
                dcRef.current = dc;
                dc.onmessage = (ev) => {
                    try {
                        const raw = typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data);
                        const msg = JSON.parse(raw) as LiveInteractionEvent;
                        if (msg.event_type?.startsWith("output.transcript.")) {
                            setCaptions(captionsReducerRef.current.handleEvent(msg));
                        } else if (msg.event_type === "output.interrupted") {
                            setDuplexPhase("interrupted");
                            pushLog("BARGE-IN", "warn", isZh ? "⚡ 检测到自然语音打断！" : "⚡ Natural barge-in detected!");
                            window.setTimeout(() => setDuplexPhase("listening"), 1200);
                        } else if (msg.event_type === "function_call" && msg.name) {
                            const result = executeStudioTool(msg.name, (msg.arguments || {}) as Record<string, unknown>);
                            dc.send(
                                JSON.stringify({
                                    event_type: "function_result",
                                    call_id: msg.call_id ?? "",
                                    name: msg.name,
                                    is_error: Boolean(result.error),
                                    result,
                                }),
                            );
                        } else if (msg.event_type === "usage_update") {
                            pushLog("USAGE", "info", `tokens=${String(msg.total_tokens ?? "?")}`);
                        } else if (msg.event_type === "error") {
                            pushLog("ERROR", "err", msg.error?.message || "Live server error");
                        }
                    } catch {}
                };

                // Attach privacy-masked 1 FPS canvas track (secrets physically zeroed!)
                streamRef.current?.requestKeyframe();
                const outCanvas = outboundCanvasRef.current;
                if (outCanvas) {
                    const canvasStream = outCanvas.captureStream(1);
                    const vTrack = canvasStream.getVideoTracks()[0];
                    if (vTrack) {
                        canvasTrackRef.current = vTrack;
                        pc.addTrack(vTrack, canvasStream);
                    }
                }

                // Attach microphone with hardware AEC/NS/AGC
                if (micEnabled && navigator.mediaDevices?.getUserMedia) {
                    try {
                        const mic = await navigator.mediaDevices.getUserMedia({
                            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                        });
                        micStreamRef.current = mic;
                        for (const t of mic.getAudioTracks()) pc.addTrack(t, mic);
                        attachAudioMeters(mic, remoteAudioStream);
                        pushLog("MIC", "ok", isZh ? "麦克风已连接（回声消除开启）" : "Microphone live (AEC/NS enabled)");
                    } catch {
                        pc.addTransceiver("audio", { direction: "recvonly" });
                        pushLog("MIC", "warn", isZh ? "麦克风未授权，已降级为仅收听语音" : "Mic denied — receive-only audio");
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
                pushLog("SDP", "info", isZh ? "WebRTC Answer 交换成功，等待 ICE 连通…" : "WebRTC SDP answer set, connecting ICE…");
            } else {
                // WebSocket transport via OpenDive `createDive` + `geminiLiveInteractions`
                const dive = createDive({
                    sourceId: "opendive-studio-ws",
                    maxFps: 1,
                    masks: maskEnabledRef.current ? [maskRectRef.current] : [],
                    provider: geminiLiveInteractions({
                        interactionId: session.interactionId,
                        model,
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
                        if (ev.type === "toolCall") {
                            const result = executeStudioTool(ev.call.name, ev.call.args);
                            ev.call.respond(result);
                        } else if (ev.type === "interrupted") {
                            setDuplexPhase("interrupted");
                            pushLog("BARGE-IN", "warn", isZh ? "⚡ 实时打断" : "⚡ Interrupted");
                        } else if (ev.type === "turnComplete") {
                            setDuplexPhase("listening");
                            setAiLevel(0);
                        } else if (ev.type === "error") {
                            pushLog("ERROR", "err", String(ev.error));
                        }
                    },
                });
                diveRef.current = dive;
                await dive.start();
                setConnState("connected");
                setDuplexPhase("listening");
                pushLog(
                    "WS",
                    "ok",
                    isDuplex
                        ? isZh
                            ? "Duplex 1 WebSocket 已连通（200ms 自动静音保活中）"
                            : "Duplex 1 WebSocket live (200ms silence keepalive active)"
                        : isZh
                          ? "Gemini Live 1 WebSocket 已连通（可发文本 + 1 FPS 画面）"
                          : "Gemini Live 1 WebSocket live (text + 1 FPS vision ready)",
                );

                const pushFrame = () => {
                    if (!diveRef.current || diveRef.current.state !== "running") return;
                    const srcCtx = srcCanvasRef.current?.getContext("2d", { willReadFrequently: true });
                    if (!srcCtx) return;
                    const img = srcCtx.getImageData(0, 0, STAGE_W, STAGE_H);
                    diveRef.current.stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, performance.now());
                };
                pushFrame();
                wsFeedTimerRef.current = window.setInterval(pushFrame, 1100);
            }
        } catch (err) {
            pushLog("FAILED", "err", err instanceof Error ? err.message : String(err));
            stopLiveSession();
        }
    }, [
        apiKey,
        attachAudioMeters,
        executeStudioTool,
        isZh,
        micEnabled,
        model,
        playPcm24kBase64,
        pushLog,
        stageMode,
        stopLiveSession,
        transport,
        voice,
    ]);

    // --- Send Paired Text + Frame (gemini-live-1) ---
    const sendTextTurn = useCallback(
        (overrideText?: string) => {
            const msg = (overrideText ?? textInput).trim();
            if (!msg || connState !== "connected" || model === GEMINI_LIVE_DUPLEX_1_MODEL) return;
            if (diveRef.current) {
                diveRef.current.send(msg, { withNextFrame: true });
                const srcCtx = srcCanvasRef.current?.getContext("2d", { willReadFrequently: true });
                if (srcCtx) {
                    const img = srcCtx.getImageData(0, 0, STAGE_W, STAGE_H);
                    diveRef.current.stream.push({ width: STAGE_W, height: STAGE_H, rgba: img.data }, performance.now());
                }
                pushLog("SEND", "info", `Paired frame + "${msg.slice(0, 42)}"`);
            } else if (dcRef.current && dcRef.current.readyState === "open") {
                dcRef.current.send(JSON.stringify({ event_type: "input", content: [{ type: "text", text: msg }] }));
                pushLog("SEND", "info", `DataChannel text: "${msg.slice(0, 42)}"`);
            }
            if (!overrideText) setTextInput("");
        },
        [connState, model, pushLog, textInput],
    );

    // --- Pointer Drawing & Draggable Privacy Mask on Stage Canvas ---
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

        // Check if dragging the privacy mask rectangle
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

        // Otherwise draw freehand ink stroke
        dragRef.current = { kind: "draw" };
        strokesRef.current = [...strokesRef.current, { color: brushColor, size: brushSize, points: [pt] }];
        streamRef.current?.markActive();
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

    const toggleMuteMic = () => {
        const next = !micMuted;
        setMicMuted(next);
        micStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = !next;
        });
    };

    const saveApiKey = () => {
        const cleaned = keyDraft.trim();
        setApiKey(cleaned);
        try {
            if (rememberKey && cleaned) localStorage.setItem(KEY_STORAGE, cleaned);
            else localStorage.removeItem(KEY_STORAGE);
        } catch {}
        setKeyModalOpen(false);
    };

    const isDuplex = model === GEMINI_LIVE_DUPLEX_1_MODEL;
    const exp = EXPERIENCES[stageMode];
    const quickTexts = isZh ? exp.quickTextsZh : exp.quickTextsEn;

    return (
        <div className="min-h-screen bg-[#fcfcfd] text-[#0f1115] dark:bg-[#08090a] dark:text-[#f7f8f8]">
            <Navbar locale={locale} currentPath={currentPath} searchIndex={searchIndex} />

            {/* Compact Linear Studio Control Bar */}
            <div className="border-b border-slate-900/[0.08] bg-white/80 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0c0d10]/85">
                <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Model Segmented Control */}
                        <div className="inline-flex rounded-lg border border-slate-900/10 bg-slate-100/80 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
                            <button
                                type="button"
                                disabled={connState !== "idle"}
                                onClick={() => setModel(GEMINI_LIVE_DUPLEX_1_MODEL)}
                                className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition disabled:opacity-60 ${
                                    isDuplex
                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1c1e26] dark:text-white"
                                        : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                }`}
                            >
                                <span className="font-mono">duplex-1</span>
                                <span className="ml-1.5 hidden text-[10.5px] text-indigo-600 dark:text-[#a5b4fc] sm:inline">
                                    {isZh ? "全双工" : "Full-Duplex"}
                                </span>
                            </button>
                            <button
                                type="button"
                                disabled={connState !== "idle"}
                                onClick={() => setModel(GEMINI_LIVE_1_MODEL)}
                                className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition disabled:opacity-60 ${
                                    !isDuplex
                                        ? "bg-white text-slate-950 shadow-2xs dark:bg-[#1c1e26] dark:text-white"
                                        : "text-slate-600 hover:text-slate-950 dark:text-[#8a8f98] dark:hover:text-white"
                                }`}
                            >
                                <span className="font-mono">live-1</span>
                                <span className="ml-1.5 hidden text-[10.5px] text-emerald-600 dark:text-emerald-400 sm:inline">
                                    GA · {isZh ? "中/英+文本" : "70+ Lang"}
                                </span>
                            </button>
                        </div>

                        {/* Transport */}
                        <select
                            disabled={connState !== "idle"}
                            value={transport}
                            onChange={(e) => setTransport(e.target.value as "webrtc" | "ws")}
                            className="rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-slate-700 focus:outline-none disabled:opacity-60 dark:border-white/10 dark:bg-[#12141a] dark:text-[#cfd3da]"
                        >
                            <option value="webrtc">WebRTC (Audio + Video)</option>
                            <option value="ws">WebSocket (No-Mic / Keepalive)</option>
                        </select>

                        {/* Voice */}
                        <select
                            disabled={connState !== "idle"}
                            value={voice}
                            onChange={(e) => setVoice(e.target.value)}
                            className="rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-slate-700 focus:outline-none disabled:opacity-60 dark:border-white/10 dark:bg-[#12141a] dark:text-[#cfd3da]"
                        >
                            {["Puck", "Aoede", "Charon", "Kore", "Fenrir"].map((v) => (
                                <option key={v} value={v}>
                                    Voice: {v}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* BYOK Key Pill */}
                        <button
                            type="button"
                            onClick={() => {
                                setKeyDraft(apiKey);
                                setKeyModalOpen(true);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition ${
                                apiKey
                                    ? "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                                    : "border-amber-500/35 bg-amber-500/[0.09] text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/12 dark:text-amber-300"
                            }`}
                        >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>
                                {apiKey
                                    ? isZh
                                        ? "Gemini Key 已就绪"
                                        : "Gemini Key Ready"
                                    : isZh
                                      ? "填入 Gemini API Key"
                                      : "Set Gemini API Key"}
                            </span>
                        </button>

                        {/* Live Session Timer */}
                        {connState === "connected" && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/25 bg-indigo-500/[0.08] px-2.5 py-1.5 font-mono text-[11.5px] text-indigo-700 dark:text-[#c7d2fe]">
                                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                                {formatClock(elapsedSec)}
                            </span>
                        )}

                        {/* Start / Disconnect CTA */}
                        {connState === "idle" ? (
                            <button
                                type="button"
                                onClick={startLiveSession}
                                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-1.5 text-[12.5px] font-medium text-white shadow-xs transition hover:bg-slate-800 dark:bg-[#f7f8f8] dark:text-[#08090a] dark:hover:bg-white"
                            >
                                <Radio className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-600" />
                                <span>{isZh ? "启动全双工实时流" : "Start Live Stream"}</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => stopLiveSession(isZh ? "已手动断开会话" : "Session ended by user")}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/12 px-3.5 py-1.5 text-[12.5px] font-medium text-rose-700 transition hover:bg-rose-500/20 dark:text-rose-300"
                            >
                                <PhoneOff className="h-3.5 w-3.5" />
                                <span>{connState === "connecting" ? (isZh ? "连接中…" : "Connecting…") : isZh ? "断开会话" : "Disconnect"}</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Main Split-Stage Workspace */}
            <main className="mx-auto grid max-w-[1400px] grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]">
                {/* LEFT COLUMN: Interactive Visual Stage + OpenDive Perception HUD */}
                <div className="flex flex-col gap-4">
                    {/* Experience Selector Pills */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                                        onClick={() => setStageMode(id)}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition ${
                                            active
                                                ? "border-indigo-500/30 bg-indigo-500/[0.09] text-indigo-700 dark:border-[#818cf8]/35 dark:bg-[#5e6ad2]/20 dark:text-white"
                                                : "border-slate-900/10 bg-white text-slate-600 hover:border-slate-900/20 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:hover:text-white"
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        <span>{isZh ? cfg.labelZh : cfg.labelEn}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <span className="font-mono text-[11px] text-slate-500 dark:text-[#7b818c]">
                            {isZh ? "拖动黄色虚线框可自由移动隐私遮罩" : "Drag amber box to move Privacy Mask"}
                        </span>
                    </div>

                    {/* Visual Stage Container */}
                    <div className="linear-card relative overflow-hidden rounded-2xl">
                        {/* Hidden source & outbound masked canvases */}
                        <canvas ref={srcCanvasRef} width={STAGE_W} height={STAGE_H} className="hidden" />
                        <canvas ref={outboundCanvasRef} width={STAGE_W} height={STAGE_H} className="hidden" />
                        <audio ref={audioElRef} autoPlay playsInline className="hidden" />

                        {/* Interactive Visible Masked Canvas */}
                        <div className="relative bg-[#0b0d12]">
                            <canvas
                                ref={displayCanvasRef}
                                width={STAGE_W}
                                height={STAGE_H}
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerCancel={handlePointerUp}
                                className="block aspect-video w-full touch-none select-none cursor-crosshair"
                            />

                            {/* Top-left Live OpenDive Telemetry Pill */}
                            <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-black/65 px-2 py-1 font-mono text-[10.5px] text-slate-200 backdrop-blur-md">
                                    <Activity className="h-3 w-3 text-emerald-400" />
                                    diff {telemetry.diffMs}ms
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/65 px-2 py-1 font-mono text-[10.5px] text-slate-200 backdrop-blur-md">
                                    skip {telemetry.skipPct}%
                                </span>
                                {Number(telemetry.roiSavePct) > 0 && (
                                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-950/75 px-2 py-1 font-mono text-[10.5px] text-emerald-300 backdrop-blur-md">
                                        ROI -{telemetry.roiSavePct}%
                                    </span>
                                )}
                            </div>

                            {/* Floating 3-Row Rolling Captions Docked Over Bottom of Stage */}
                            <AnimatePresence>
                                {captions.length > 0 && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: 8 }}
                                        className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border border-white/12 bg-black/75 px-3.5 py-2.5 backdrop-blur-md"
                                    >
                                        <div className="space-y-1">
                                            {captions.map((row) => (
                                                <div key={row.id} className="flex items-baseline gap-2 text-[13px] leading-snug text-white">
                                                    <span
                                                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                                            row.source === "user"
                                                                ? "bg-sky-500/25 text-sky-300"
                                                                : "bg-indigo-500/30 text-indigo-200"
                                                        }`}
                                                    >
                                                        {row.source === "user" ? "YOU" : "GEMINI"}
                                                    </span>
                                                    <span className="text-slate-100">{row.text}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* Contextual Stage Action Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] bg-slate-50/80 px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
                            {/* Left: Mode-specific interactive tools */}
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
                                                className="ml-1.5 w-14 accent-indigo-500"
                                                title="Brush size"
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
                                        <div className="hidden h-4 w-px bg-slate-900/10 dark:bg-white/10 sm:block" />
                                        {(["rocket", "diagram", "wireframe"] as const).map((preset) => (
                                            <button
                                                key={preset}
                                                type="button"
                                                onClick={() => {
                                                    strokesRef.current = makePresetSketch(preset);
                                                    streamRef.current?.markActive();
                                                }}
                                                className="rounded-md border border-slate-900/10 bg-white px-2 py-1 font-mono text-[11px] text-slate-600 hover:border-indigo-500/35 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ea4b0] dark:hover:text-white"
                                            >
                                                {preset}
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
                                            {isZh ? "切换等亮度红/绿灯" : "Flip Red/Green Status"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                toastRef.current = {
                                                    count: toastRef.current.count + 1,
                                                    until: performance.now() + 3200,
                                                };
                                                streamRef.current?.markActive();
                                            }}
                                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-900/10 bg-white px-2.5 py-1 text-[12px] text-slate-700 hover:border-indigo-500/35 dark:border-white/10 dark:bg-white/[0.05] dark:text-[#cfd3da]"
                                        >
                                            {isZh ? "弹出局部 Toast" : "Trigger Toast"}
                                        </button>
                                    </>
                                )}

                                {stageMode === "screen" && (
                                    <button
                                        type="button"
                                        onClick={mediaActive === "screen" ? stopExternalMedia : startScreenShare}
                                        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1 text-[12px] font-medium text-white hover:bg-indigo-500"
                                    >
                                        <Monitor className="h-3.5 w-3.5" />
                                        {mediaActive === "screen"
                                            ? isZh
                                                ? "停止屏幕共享"
                                                : "Stop Sharing"
                                            : isZh
                                              ? "选择标签页 / 窗口共享"
                                              : "Share Screen / Tab"}
                                    </button>
                                )}

                                {stageMode === "camera" && (
                                    <button
                                        type="button"
                                        onClick={mediaActive === "camera" ? stopExternalMedia : startCamera}
                                        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1 text-[12px] font-medium text-white hover:bg-indigo-500"
                                    >
                                        <Camera className="h-3.5 w-3.5" />
                                        {mediaActive === "camera"
                                            ? isZh
                                                ? "关闭摄像头"
                                                : "Stop Camera"
                                            : isZh
                                              ? "开启实时摄像头"
                                              : "Enable Camera"}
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

                            {/* Right: OpenDive Privacy & Perception Toggles */}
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
                                    {isZh ? "隐私遮罩" : "Privacy Mask"}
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
                                    0..1000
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

                    {/* Mode Subtitle Banner */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-900/[0.07] bg-white px-4 py-2.5 text-[12.5px] text-slate-600 dark:border-white/[0.07] dark:bg-white/[0.02] dark:text-[#8a8f98]">
                        <span>{isZh ? exp.subtitleZh : exp.subtitleEn}</span>
                        <span className="font-mono text-[11px] text-slate-400 dark:text-[#6b717c]">
                            frames: {telemetry.delivered}/{telemetry.accepted}
                        </span>
                    </div>
                </div>

                {/* RIGHT COLUMN: Full-Duplex Co-Pilot & Telemetry Rail */}
                <div className="flex flex-col gap-4">
                    {/* 1. Live Audio & Duplex Presence Card */}
                    <div className="linear-card rounded-2xl p-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span
                                    className={`h-2.5 w-2.5 rounded-full ${
                                        duplexPhase === "interrupted"
                                            ? "bg-amber-400"
                                            : duplexPhase === "speaking"
                                              ? "animate-pulse bg-indigo-500"
                                              : connState === "connected"
                                                ? "bg-emerald-500"
                                                : "bg-slate-300 dark:bg-white/20"
                                    }`}
                                />
                                <span className="text-[13px] font-semibold text-slate-900 dark:text-white">
                                    {connState === "idle"
                                        ? isZh
                                            ? "待连接 · 本地感知流运行中"
                                            : "Standby · Local Perception Active"
                                        : connState === "connecting"
                                          ? isZh
                                              ? "正在握手 Live Interactions…"
                                              : "Handshaking Live Interactions…"
                                          : duplexPhase === "interrupted"
                                            ? isZh
                                                ? "⚡ 实时语音打断（Barge-In）"
                                                : "⚡ Barge-In Interrupted"
                                            : duplexPhase === "speaking"
                                              ? isZh
                                                  ? "Gemini 正在说话（随时可打断）"
                                                  : "Gemini Speaking (Cut in anytime)"
                                              : isZh
                                                ? "正在持续聆听 & 1 FPS 观察…"
                                                : "Listening & Watching @ 1 FPS…"}
                                </span>
                            </div>

                            {connState === "connected" && transport === "webrtc" ? (
                                <button
                                    type="button"
                                    onClick={toggleMuteMic}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-medium ${
                                        micMuted
                                            ? "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300"
                                            : "border-slate-900/10 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#cfd3da]"
                                    }`}
                                >
                                    {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                                    <span>{micMuted ? (isZh ? "已静音" : "Muted") : isZh ? "麦克风开" : "Mic On"}</span>
                                </button>
                            ) : (
                                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-[#8a8f98]">
                                    <input
                                        type="checkbox"
                                        disabled={connState !== "idle"}
                                        checked={micEnabled}
                                        onChange={(e) => setMicEnabled(e.target.checked)}
                                        className="accent-indigo-600"
                                    />
                                    <span>{isZh ? "启用麦克风" : "Mic"}</span>
                                </label>
                            )}
                        </div>

                        {/* Dual Audio Level Bars (User Mic + Gemini Voice) */}
                        <div className="mt-3.5 grid grid-cols-2 gap-3">
                            <div className="rounded-xl border border-slate-900/[0.07] bg-slate-50/70 p-2.5 dark:border-white/[0.07] dark:bg-white/[0.02]">
                                <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-500 dark:text-[#7b818c]">
                                    <span className="inline-flex items-center gap-1">
                                        <Mic className="h-3 w-3 text-sky-500" /> YOU
                                    </span>
                                    <span>{micMuted ? "MUTED" : `${Math.round(micLevel * 100)}%`}</span>
                                </div>
                                <div className="mt-2 flex h-5 items-end gap-1">
                                    {Array.from({ length: 12 }).map((_, i) => {
                                        const active = !micMuted && micLevel * 12 > i;
                                        return (
                                            <div
                                                key={i}
                                                className={`flex-1 rounded-sm transition-all duration-75 ${
                                                    active ? "bg-sky-500" : "bg-slate-200 dark:bg-white/10"
                                                }`}
                                                style={{ height: `${active ? 35 + ((i * 7) % 65) : 22}%` }}
                                            />
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="rounded-xl border border-slate-900/[0.07] bg-slate-50/70 p-2.5 dark:border-white/[0.07] dark:bg-white/[0.02]">
                                <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-500 dark:text-[#7b818c]">
                                    <span className="inline-flex items-center gap-1">
                                        <Volume2 className="h-3 w-3 text-indigo-500" /> GEMINI
                                    </span>
                                    <span>{Math.round(aiLevel * 100)}%</span>
                                </div>
                                <div className="mt-2 flex h-5 items-end gap-1">
                                    {Array.from({ length: 12 }).map((_, i) => {
                                        const active = aiLevel * 12 > i;
                                        return (
                                            <div
                                                key={i}
                                                className={`flex-1 rounded-sm transition-all duration-75 ${
                                                    active ? "bg-indigo-500" : "bg-slate-200 dark:bg-white/10"
                                                }`}
                                                style={{ height: `${active ? 40 + ((i * 11) % 60) : 22}%` }}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        {/* Registered Live Client Tools Badge */}
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-900/[0.06] pt-2.5 dark:border-white/[0.06]">
                            <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-slate-400 dark:text-[#6b717c]">
                                <Wrench className="h-3 w-3" /> {isZh ? "已挂载实时工具:" : "Live tools:"}
                            </span>
                            {STUDIO_TOOLS.map((t) => (
                                <span
                                    key={t.name}
                                    className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-white/[0.05] dark:text-[#9ea4b0]"
                                >
                                    {t.name}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* 2. "Try This Live" Interactive Experience Guide */}
                    <div className="linear-card rounded-2xl p-4">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-900 dark:text-white">
                            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                            <span>{isZh ? "这样玩最震撼（推荐体验）" : "Best Ways to Feel Full-Duplex"}</span>
                        </div>
                        <ul className="mt-2.5 space-y-2 text-[12.5px] leading-relaxed text-slate-600 dark:text-[#9ea4b0]">
                            {getLocalizedPromptList(stageMode, locale).map((tip, idx) => (
                                <li key={tip} className="flex items-start gap-2">
                                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-500/12 font-mono text-[10px] font-semibold text-indigo-700 dark:text-[#a5b4fc]">
                                        {idx + 1}
                                    </span>
                                    <span>{tip}</span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* 3. Text Turn Composer (for gemini-live-1; explains Duplex 1 voice-first design) */}
                    <div className="linear-card rounded-2xl p-4">
                        <div className="flex items-center justify-between">
                            <span className="text-[12.5px] font-semibold text-slate-900 dark:text-white">
                                {isZh ? "文本 + 实时画面提问" : "Text + Paired Frame Turn"}
                            </span>
                            <span className="font-mono text-[10.5px] text-slate-400 dark:text-[#6b717c]">
                                {isDuplex ? "Voice-Only (Duplex 1)" : "gemini-live-1 GA"}
                            </span>
                        </div>

                        {isDuplex ? (
                            <p className="mt-2 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.05] px-3 py-2.5 text-[12px] leading-relaxed text-slate-600 dark:border-[#818cf8]/20 dark:bg-[#5e6ad2]/10 dark:text-[#c7d2fe]">
                                {isZh
                                    ? "gemini-live-duplex-1 是原生全双工语音+视频模型（直接开口说话、支持随时打断，不接受离散文本输入）。如需打字或中文免麦测试，请在顶部切换至 live-1。"
                                    : "gemini-live-duplex-1 is a native voice+video full-duplex model (speak naturally & interrupt anytime; discrete text turns are disabled). Switch to live-1 in the top bar for typing or no-mic testing."}
                            </p>
                        ) : (
                            <>
                                <div className="mt-2.5 flex gap-2">
                                    <input
                                        type="text"
                                        disabled={connState !== "connected"}
                                        value={textInput}
                                        onChange={(e) => setTextInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") sendTextTurn();
                                        }}
                                        placeholder={
                                            connState === "connected"
                                                ? isZh
                                                    ? "输入问题，原子附带当前遮罩帧…"
                                                    : "Ask about the live frame…"
                                                : isZh
                                                  ? "先点击顶部启动 live-1 会话…"
                                                  : "Start a live-1 session above…"
                                        }
                                        className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-55 dark:border-white/10 dark:bg-[#0b0c0f] dark:text-white dark:placeholder-[#5f6570]"
                                    />
                                    <button
                                        type="button"
                                        disabled={connState !== "connected" || !textInput.trim()}
                                        onClick={() => sendTextTurn()}
                                        className="inline-flex shrink-0 items-center justify-center rounded-lg bg-indigo-600 px-3 text-white transition hover:bg-indigo-500 disabled:opacity-45"
                                        aria-label="Send"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {quickTexts.map((qt) => (
                                        <button
                                            key={qt}
                                            type="button"
                                            disabled={connState !== "connected"}
                                            onClick={() => sendTextTurn(qt)}
                                            className="rounded-md border border-slate-900/10 bg-slate-50 px-2 py-1 text-left text-[11px] text-slate-600 transition hover:border-indigo-500/35 hover:text-indigo-700 disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:hover:text-white"
                                        >
                                            {qt}
                                        </button>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>

                    {/* 4. Wire Events & Tool Calls Console */}
                    <div className="linear-card overflow-hidden rounded-2xl">
                        <button
                            type="button"
                            onClick={() => setShowLogs((v) => !v)}
                            className="flex w-full items-center justify-between border-b border-slate-900/[0.07] bg-slate-50/70 px-4 py-2.5 text-[12px] font-medium text-slate-700 dark:border-white/[0.07] dark:bg-white/[0.02] dark:text-[#cfd3da]"
                        >
                            <span className="inline-flex items-center gap-1.5 font-mono">
                                <Terminal className="h-3.5 w-3.5 text-indigo-500" />
                                {isZh ? "协议事件 & 工具调用日志" : "Wire Events & Tool Calls"}
                            </span>
                            <span className="font-mono text-[10.5px] text-slate-400">
                                {logs.length} {showLogs ? "▾" : "▸"}
                            </span>
                        </button>
                        {showLogs && (
                            <div className="max-h-44 overflow-y-auto bg-[#f8f9fc] p-3 font-mono text-[11px] leading-relaxed dark:bg-[#090a0d]">
                                {logs.length === 0 ? (
                                    <div className="text-slate-400 dark:text-[#5f6570]">
                                        {isZh
                                            ? "等待连接…（无需 Key 也可先在左侧体验隐私遮罩与 RGB 差分）"
                                            : "Waiting for session… (try Privacy Mask & RGB Diff on the stage even without a key)"}
                                    </div>
                                ) : (
                                    logs.map((item) => (
                                        <div key={item.id} className="flex items-start gap-2 py-0.5">
                                            <span className="shrink-0 text-slate-400 dark:text-[#5f6570]">{item.time}</span>
                                            <span
                                                className={`shrink-0 rounded px-1 font-semibold ${
                                                    item.tone === "ok"
                                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                                        : item.tone === "tool"
                                                          ? "bg-indigo-500/15 text-indigo-700 dark:text-[#a5b4fc]"
                                                          : item.tone === "warn"
                                                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                                            : item.tone === "err"
                                                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                                              : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                                }`}
                                            >
                                                {item.tag}
                                            </span>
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
                                        {isZh ? "配置你的 Gemini API Key（BYOK）" : "Bring Your Own Gemini API Key"}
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
                                        <span>{isZh ? "零中转直连 · 隐私安全" : "Zero-Relay Direct Connection"}</span>
                                    </div>
                                    <p className="mt-1 opacity-85">
                                        {isZh
                                            ? "你的 Key 仅保留在当前浏览器内，直接请求 Google 官方 Live Interactions API（store: false，单会话临时 auth_token），绝不经过任何 OpenDive 服务器。"
                                            : "Your key stays strictly in your browser and talks directly to Google's Live Interactions API (store: false, ephemeral auth_token). It never touches any OpenDive server."}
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
                                            {isZh ? "获取免费 Key →" : "Get key in AI Studio →"}
                                        </a>
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showKeyPlain ? "text" : "password"}
                                            value={keyDraft}
                                            onChange={(e) => setKeyDraft(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") saveApiKey();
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

                                <div className="flex items-center justify-end gap-2 pt-1">
                                    {apiKey && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setApiKey("");
                                                setKeyDraft("");
                                                try {
                                                    localStorage.removeItem(KEY_STORAGE);
                                                } catch {}
                                                setKeyModalOpen(false);
                                            }}
                                            className="mr-auto text-[12px] text-rose-600 hover:underline dark:text-rose-400"
                                        >
                                            {isZh ? "清除已存 Key" : "Clear saved key"}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setKeyModalOpen(false)}
                                        className="rounded-lg border border-slate-900/10 px-3.5 py-1.5 text-[12.5px] text-slate-600 hover:text-slate-950 dark:border-white/10 dark:text-[#9ea4b0] dark:hover:text-white"
                                    >
                                        {isZh ? "取消" : "Cancel"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={saveApiKey}
                                        className="rounded-lg bg-slate-900 px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-slate-800 dark:bg-[#f7f8f8] dark:text-[#08090a] dark:hover:bg-white"
                                    >
                                        {isZh ? "保存 Key" : "Save Key"}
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
