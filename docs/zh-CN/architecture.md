# OpenDive 架构设计文档（`@opendive/stream`）

[English](../architecture.md) | **简体中文**

OpenDive 采用 **严格分层的零运行时依赖 TypeScript SDK 架构**，模块间保持单向无环依赖图（DAG），通过薄子路径入口实现按需 Tree-shaking，并提供清晰的宿主扩展点。

---

## 1. 七层无环依赖图（DAG）

依赖严格自上而下流动，底层永远不反向引用上层，彻底杜绝循环依赖：

```text
Layer 7 · runtime/         实时会话生命周期 (createDive)、顺序推理循环、浏览器音视频采集
             │
Layer 6 · providers/       可插拔多模态驱动 VisionDriver (Gemini REST / OpenAI 兼容) & Gemini Live
             │
Layer 5 · orchestration/   流式命令解析器 + 编排器 (并发门控、推测式早停、流中异变重规划)
             │
Layer 4 · instant/         中/英/西 0-LLM 瞬时动作匹配器（滚动、快捷键、AX 元素点击）
             │
Layer 3 · safety/          SafetyGate v2.1 安全门控（反混淆归一化、双平台命令拦截、11 语风险词）
             │
Layer 2 · perception/      跨模态视觉路由 (decideObservation) & 双语元素定位 (matchElement)
             │
Layer 1 · core/            RGBA 像素原语（遮罩/裁剪）、256×144 RGB 色度差分器、有界视觉流
```

---

## 2. 目录职责映射

```text
src/
├── core/
│   ├── types.ts           # Pixels, Rect, Frame, DiffOptions, FrameDiffer, StreamOptions
│   ├── pixels.ts          # validatePixels, validateMasks, applyMasks, copyMasked, cropPixels
│   ├── diff.ts            # createFrameDiffer（256×144 RGB 色度网格差分 + 精确像素差分）
│   └── stream.ts          # createStream（单槽位背压、自适应 idleFps、因果 waitForSettle）
├── perception/
│   ├── types.ts           # UIElement, ElementMatch, ObservationMode, ObservationInput/Decision
│   ├── grounding.ts       # matchElement（EN+CJK 分词、序数消歧、角色加权、负样本拒绝）
│   └── router.ts          # decideObservation（dom-only / dom+crop / dom+full / visual-priority）
├── safety/
│   ├── normalize.ts       # Shell 反混淆、NFKC、隐形字符剔除、西里尔/希腊同形字折叠
│   ├── rules.ts           # POSIX/Windows 破坏性命令拦截、11 语风险地板、对话框安全取消豁免
│   └── gate.ts            # createSafetyGate, elementLabel, hitTestElement
├── instant/
│   └── matcher.ts         # matchInstantAction（中/英/西翻页/重复滚动、浏览器快捷键、AX 点击）
├── orchestration/
│   ├── types.ts           # ActionCommand, SafetyVerdict, DeciderAdapter, ActionExecutor, PlannerAdapter
│   ├── parser.ts          # parseCommandLine（行协议流式解析）
│   └── orchestrator.ts    # createOrchestrator（瞬时直达 + 并发门控 + 推测式早停）
├── providers/
│   ├── types.ts           # LlmConfig, VisionRequest/Response, VisionDriver, VisionClient
│   ├── config.ts          # parseDotEnv, resolveLlmConfig, describeLlmConfig, redactSecret
│   ├── gemini-rest.ts     # geminiRestDriver（x-goog-api-key 请求头，绝不拼入 URL）
│   ├── openai-compat.ts   # openaiCompatibleDriver（OpenAI / OpenRouter / Qwen-VL / Ollama / vLLM）
│   ├── client.ts          # createVisionClient（驱动注册表、超时控制、异常日志自动密钥脱敏）
│   └── gemini-live.ts     # geminiLive, buildGeminiLiveConfig, pcm16, videoPacket
├── runtime/
│   ├── realtime.ts        # observe, bindAudio
│   ├── session.ts         # createDive（文字优先会话、工具白名单去重、中断与 replace 重建）
│   └── browser.ts         # attachVideo, jpeg, attachAudioTrack
├── pcm-worklet.ts         # 独立 AudioWorklet 处理器（供 addModule 加载）
└── *.ts                   # 薄子路径导出入口（配合 sideEffects: false 实现 Tree-shaking）
```

---

## 3. 核心扩展接口（依赖倒置）

宿主集成新模型、浏览器或桌面执行器时，无需 fork 或修改 SDK 源码：

| 扩展接口 | 所属子路径 | 扩展方式 |
|---|---|---|
| `VisionDriver` | `@opendive/stream/llm` | 通过 `createVisionClient(config, { driver })` 注入自定义模型驱动（如 Anthropic、Bedrock、本地 MLX） |
| `Provider` / `Connection` | `@opendive/stream/session` | 实现 `connect(emit, signal)` 即可接入任意实时双向多模态流（Gemini Live / OpenAI Realtime / Qwen Live） |
| `FrameDiffer` | `@opendive/stream` | 在浏览器扩展、MCP 服务或 Worker 中单独使用 `createFrameDiffer({ diff, masks })` 做高性能差分 |
| `PlannerAdapter` / `DeciderAdapter` / `ActionExecutor` | `@opendive/stream/orchestrator` | 绑定任意流式规划模型、轻量校验器与浏览器/OS 执行器（Playwright / Chrome MV3 / 桌面端） |
