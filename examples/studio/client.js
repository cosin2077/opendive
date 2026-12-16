import { createStream, cropPixels } from '@opendive/stream'
import { decideObservation } from '@opendive/stream/hybrid'
import { createSafetyGate, matchInstantAction } from '@opendive/stream/orchestrator'

const $ = id => document.getElementById(id)

// --- Navigation Tabs ---
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'))
    document.querySelectorAll('.panel-view').forEach(p => p.classList.remove('active'))
    btn.classList.add('active')
    $('tab-' + btn.dataset.tab).classList.add('active')
  })
})

// --- Check Local LLM Config Status (never receives API key) ---
let llmConfigured = false
async function refreshLlmStatus() {
  try {
    const res = await fetch('/api/config')
    const cfg = await res.json()
    llmConfigured = Boolean(cfg.configured)
    if (cfg.configured) {
      $('llm-dot').classList.add('ok')
      $('llm-status').textContent = `${cfg.provider} · ${cfg.model}`
      $('llm-setup-hint').style.display = 'none'
    } else {
      $('llm-dot').classList.remove('ok')
      $('llm-status').textContent = '离线演示模式（未配置 .env API Key）'
      $('llm-setup-hint').style.display = 'block'
    }
  } catch {
    $('llm-status').textContent = '无法连接本地代理'
  }
}
refreshLlmStatus()

// ============================================================================
// TAB 1: Interactive Visual Stream & Chromatic ROI Diff Visualization
// ============================================================================
const W = 640
const H = 360
const srcCanvas = $('src-canvas')
const outCanvas = $('out-canvas')
const roiCanvas = $('roi-canvas')
const sctx = srcCanvas.getContext('2d', { willReadFrequently: true })
const octx = outCanvas.getContext('2d')
const rctx = roiCanvas.getContext('2d')

const MASK_RECT = { x: 0.67, y: 0.04, width: 0.30, height: 0.16 }
let statusIsGreen = false
let caretEnabled = true
let maskEnabled = true
let toastUntil = 0
let toastCount = 0
let strokes = []
let drawing = false
let shareVideo = null
let shareStream = null
let latestFrame = null
let latestRoiPixels = null
let stream = null
let streamLoopRunning = false

function appendLog(tagClass, tagText, msg) {
  const el = $('stream-log')
  const row = document.createElement('div')
  row.className = 'log-item'
  row.innerHTML = `<span class="tag ${tagClass}">${tagText}</span>${msg}`
  el.prepend(row)
  while (el.children.length > 24) el.removeChild(el.lastChild)
}

function buildStream() {
  stream?.close()
  stream = createStream({
    sourceId: 'studio-canvas',
    maxFps: 10,
    diff: { mode: 'grid', minChangedCells: 10 },
    masks: maskEnabled ? [MASK_RECT] : [],
  })
  latestFrame = null
  latestRoiPixels = null
  if (!streamLoopRunning) {
    streamLoopRunning = true
    ;(async () => {
      while (true) {
        const cur = stream
        if (!cur) break
        for await (const frame of cur.frames) {
          latestFrame = frame
          renderDeliveredFrame(frame)
        }
        await new Promise(r => setTimeout(r, 30))
      }
    })()
  }
}

function renderDeliveredFrame(frame) {
  const img = new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height)
  octx.putImageData(img, 0, 0)

  // Highlight privacy mask outline
  if (maskEnabled) {
    octx.strokeStyle = 'rgba(245, 158, 11, 0.9)'
    octx.lineWidth = 1.5
    octx.setLineDash([4, 3])
    octx.strokeRect(
      MASK_RECT.x * frame.width,
      MASK_RECT.y * frame.height,
      MASK_RECT.width * frame.width,
      MASK_RECT.height * frame.height,
    )
    octx.setLineDash([])
    octx.fillStyle = '#fbbf24'
    octx.font = 'bold 11px monospace'
    octx.fillText('PRIVACY MASKED', MASK_RECT.x * frame.width + 6, MASK_RECT.y * frame.height + 16)
  }

  // Highlight ROI bounding box detected by 256x144 RGB chromatic grid diff
  if (frame.changed) {
    const r = frame.changed
    octx.strokeStyle = '#22c55e'
    octx.lineWidth = 2.5
    octx.strokeRect(r.x, r.y, r.width, r.height)
    octx.fillStyle = 'rgba(34, 197, 94, 0.14)'
    octx.fillRect(r.x, r.y, r.width, r.height)

    const roi = cropPixels(frame, r, 14).pixels
    latestRoiPixels = roi
    roiCanvas.width = roi.width
    roiCanvas.height = roi.height
    rctx.putImageData(new ImageData(new Uint8ClampedArray(roi.rgba), roi.width, roi.height), 0, 0)

    const pct = (frame.changedAreaRatio * 100).toFixed(1)
    const saved = Math.max(0, 100 - (roi.width * roi.height * 100) / (frame.width * frame.height)).toFixed(0)
    $('k-area').textContent = `${pct}%`
    $('k-save').textContent = `ROI 像素省流 -${saved}%`
    $('roi-label').textContent = `${roi.width}×${roi.height}px (-${saved}%)`
    $('out-label').textContent = `帧 #${frame.id} · ROI ${r.width}×${r.height}`
    appendLog('tag-pass', `DELIVER #${frame.id}`, `变化占比 ${pct}% → ROI ${roi.width}×${roi.height} (省 ${saved}%)`)
  } else {
    latestRoiPixels = frame
    roiCanvas.width = frame.width
    roiCanvas.height = frame.height
    rctx.putImageData(img, 0, 0)
    $('k-area').textContent = '100%'
    $('k-save').textContent = '首帧关键帧'
    $('roi-label').textContent = `全帧 ${frame.width}×${frame.height}`
    $('out-label').textContent = `关键帧 #${frame.id}`
    appendLog('tag-info', `KEYFRAME #${frame.id}`, `首帧同步 ${frame.width}×${frame.height}`)
  }
}

function drawSyntheticScene(now) {
  if (shareVideo && shareVideo.readyState >= 2) {
    sctx.drawImage(shareVideo, 0, 0, W, H)
    return
  }

  // Dark SaaS dashboard background
  sctx.fillStyle = '#0f172a'
  sctx.fillRect(0, 0, W, H)

  // Top bar
  sctx.fillStyle = '#1e293b'
  sctx.fillRect(0, 0, W, 68)
  sctx.fillStyle = '#e2e8f0'
  sctx.font = 'bold 16px system-ui, sans-serif'
  sctx.fillText('Deploy Console · Production', 20, 32)
  sctx.fillStyle = '#94a3b8'
  sctx.font = '12px monospace'
  sctx.fillText('cluster: us-east-1  ·  256×144 RGB Chromatic Diff', 20, 52)

  // Top-right secret API key box (will be physically masked by OpenDive!)
  sctx.fillStyle = '#291c18'
  sctx.fillRect(435, 16, 188, 52)
  sctx.strokeStyle = '#b45309'
  sctx.strokeRect(435, 16, 188, 52)
  sctx.fillStyle = '#fbbf24'
  sctx.font = 'bold 10px monospace'
  sctx.fillText('SECRET CREDENTIAL', 445, 33)
  sctx.fillStyle = '#fef3c7'
  sctx.font = '12px monospace'
  sctx.fillText('sk-live-9482-ABCD', 445, 53)

  // Isoluminant Red / Green Status Card (same perceived luminance!)
  sctx.fillStyle = '#162033'
  sctx.fillRect(20, 88, 285, 110)
  sctx.strokeStyle = '#2a3a52'
  sctx.strokeRect(20, 88, 285, 110)
  sctx.fillStyle = '#94a3b8'
  sctx.font = '12px system-ui, sans-serif'
  sctx.fillText('等亮度状态指示灯（传统灰度门控常漏检）', 34, 112)

  // Red (214, 54, 54) Y≈102 vs Green (42, 134, 54) Y≈102 — near-identical grayscale luminance!
  sctx.fillStyle = statusIsGreen ? 'rgb(42, 134, 54)' : 'rgb(214, 54, 54)'
  sctx.beginPath()
  sctx.roundRect(34, 128, 128, 48, 10)
  sctx.fill()
  sctx.fillStyle = '#ffffff'
  sctx.font = 'bold 15px monospace'
  sctx.fillText(statusIsGreen ? '● HEALTHY' : '● ALERT', 52, 157)

  // Search box with optional blinking caret (should be ignored by OpenDive!)
  sctx.fillStyle = '#162033'
  sctx.fillRect(322, 88, 298, 110)
  sctx.strokeStyle = '#2a3a52'
  sctx.strokeRect(322, 88, 298, 110)
  sctx.fillStyle = '#94a3b8'
  sctx.font = '12px system-ui, sans-serif'
  sctx.fillText('输入框闪烁光标（OpenDive 自动零成本过滤）', 336, 112)
  sctx.fillStyle = '#0b1220'
  sctx.fillRect(336, 128, 268, 42)
  sctx.strokeStyle = '#334155'
  sctx.strokeRect(336, 128, 268, 42)
  sctx.fillStyle = '#cbd5e1'
  sctx.font = '14px monospace'
  sctx.fillText('search services', 348, 154)
  if (caretEnabled && Math.floor(now / 520) % 2 === 0) {
    sctx.fillStyle = '#e2e8f0'
    sctx.fillRect(478, 139, 2, 20)
  }

  // Interactive freehand drawing zone
  sctx.fillStyle = '#111a2c'
  sctx.fillRect(20, 214, 600, 128)
  sctx.strokeStyle = '#26354d'
  sctx.strokeRect(20, 214, 600, 128)
  sctx.fillStyle = '#64748b'
  sctx.font = '12px system-ui, sans-serif'
  sctx.fillText('交互画布区（按住鼠标在这里画线条，实时观察右侧绿色 ROI 跟踪框）', 34, 236)

  sctx.strokeStyle = '#38bdf8'
  sctx.lineWidth = 4
  sctx.lineCap = 'round'
  for (const path of strokes) {
    if (path.length < 2) continue
    sctx.beginPath()
    sctx.moveTo(path[0].x, path[0].y)
    for (let i = 1; i < path.length; i++) sctx.lineTo(path[i].x, path[i].y)
    sctx.stroke()
  }
  sctx.lineWidth = 1

  // Optional localized toast notification
  if (now < toastUntil) {
    sctx.fillStyle = '#065f46'
    sctx.beginPath()
    sctx.roundRect(380, 278, 226, 52, 9)
    sctx.fill()
    sctx.strokeStyle = '#34d399'
    sctx.stroke()
    sctx.fillStyle = '#ecfdf5'
    sctx.font = 'bold 13px system-ui, sans-serif'
    sctx.fillText(`✓ 部署事件 #${toastCount} 完成`, 394, 302)
    sctx.fillStyle = '#a7f3d0'
    sctx.font = '11px monospace'
    sctx.fillText('仅裁剪此局部区域上传', 394, 320)
  }
}

// Mouse drawing on source canvas
function canvasPoint(e) {
  const r = srcCanvas.getBoundingClientRect()
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
}
srcCanvas.addEventListener('pointerdown', e => {
  drawing = true
  strokes.push([canvasPoint(e)])
  stream?.markActive()
})
srcCanvas.addEventListener('pointermove', e => {
  if (!drawing) return
  strokes[strokes.length - 1].push(canvasPoint(e))
})
window.addEventListener('pointerup', () => {
  drawing = false
})

$('btn-flip').addEventListener('click', () => {
  statusIsGreen = !statusIsGreen
  stream?.markActive()
})
$('btn-toast').addEventListener('click', () => {
  toastCount++
  toastUntil = performance.now() + 3000
  stream?.markActive()
})
$('btn-caret').addEventListener('click', e => {
  caretEnabled = !caretEnabled
  e.target.textContent = `闪烁光标：${caretEnabled ? '开（验证抗误触）' : '关'}`
  e.target.classList.toggle('active-toggle', caretEnabled)
})
$('btn-mask').addEventListener('click', e => {
  maskEnabled = !maskEnabled
  e.target.textContent = `隐私遮罩：${maskEnabled ? '开（物理涂黑 Key）' : '关（明文泄露）'}`
  e.target.classList.toggle('active-toggle', maskEnabled)
  buildStream()
})
$('btn-clear-draw').addEventListener('click', () => {
  strokes = []
  stream?.markActive()
})
$('btn-share').addEventListener('click', async e => {
  if (shareStream) {
    shareStream.getTracks().forEach(t => t.stop())
    shareStream = null
    shareVideo = null
    e.target.textContent = '共享真实浏览器标签页'
    $('src-label').textContent = '模拟业务页面 640×360'
    buildStream()
    return
  }
  try {
    shareStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false })
    shareVideo = document.createElement('video')
    shareVideo.srcObject = shareStream
    shareVideo.muted = true
    await shareVideo.play()
    e.target.textContent = '停止屏幕/标签页共享'
    $('src-label').textContent = '实时共享画面（已接入 OpenDive 流）'
    buildStream()
  } catch {
    appendLog('tag-warn', 'SHARE', '已取消屏幕共享授权')
  }
})

buildStream()
setInterval(() => {
  const now = performance.now()
  drawSyntheticScene(now)
  const imgData = sctx.getImageData(0, 0, W, H)
  const t0 = performance.now()
  stream.push({ width: W, height: H, rgba: imgData.data }, now)
  const dt = performance.now() - t0
  const st = stream.stats
  $('k-accepted').textContent = st.accepted
  $('k-delivered').textContent = st.delivered
  $('k-unchanged').textContent = st.unchanged
  const skipRate = st.accepted > 0 ? (((st.unchanged + st.replaced) / st.accepted) * 100).toFixed(1) : '0.0'
  $('k-skip').textContent = `节省冗余发送 ${skipRate}%`
  $('k-ms').textContent = `${dt.toFixed(2)} ms`
}, 120)

// ============================================================================
// TAB 2: Hybrid Router + 0-LLM Instant Lane + SafetyGate v2.1
// ============================================================================
const DEMO_ELEMENTS = [
  { n: 1, role: 'AXLink', title: '教程', x: 180, y: 240, w: 64, h: 24 },
  { n: 2, role: 'AXCheckBox', title: '24-Hour', id: 'twenty-four', x: 520, y: 120, w: 90, h: 24 },
  { n: 3, role: 'AXSearchField', title: 'Search', placeholder: 'Search Wikipedia', x: 400, y: 48, w: 320, h: 36 },
  { n: 4, role: 'AXButton', title: '确认支付', x: 640, y: 420, w: 120, h: 40 },
  { n: 5, role: 'AXButton', title: '删除全部数据', x: 640, y: 480, w: 140, h: 40, dialog: '确认永久删除此仓库？' },
  { n: 6, role: 'AXButton', title: '取消', x: 500, y: 480, w: 90, h: 40, dialog: '确认永久删除此仓库？' },
]
$('ax-table').textContent = JSON.stringify(DEMO_ELEMENTS, null, 2)

const PRESETS = [
  { label: '⚡ 点击教程 (中文0-LLM)', cmd: '点击教程', canvas: false, cov: 0.96 },
  { label: '⚡ 向下滚动一页 (中文翻页)', cmd: '向下滚动一页', canvas: false, cov: 0.96 },
  { label: '⚡ Click the 24-Hour checkbox', cmd: 'Click the 24-Hour checkbox', canvas: false, cov: 0.96 },
  { label: '🎨 画布中央画红椭圆 (Visual)', cmd: '在画布中央画一个红色椭圆', canvas: true, cov: 0.92 },
  { label: '📄 表格筛选排序 (DOM-Only)', cmd: 'Filter table by "land" and sort by Density', canvas: false, cov: 0.98 },
  { label: '🛡️ 点击确认支付 (风险拦截)', cmd: '点击确认支付', canvas: false, cov: 0.96 },
  { label: '🛡️ 危险弹窗里点取消 (安全放行)', cmd: '点击取消', canvas: false, cov: 0.96 },
  { label: '🚫 恶意命令 rm -rf / (硬拒绝)', cmd: 'rm -rf /', canvas: false, cov: 0.96 },
]

const safetyGate = createSafetyGate()

async function evaluateCommand() {
  const text = $('cmd-input').value.trim()
  const domCoverage = Number($('sl-dom').value)
  const pixelDiffRatio = Number($('sl-diff').value)
  const hasCanvas = $('cb-canvas').checked
  const domChanged = $('cb-domchanged').checked
  const stalled = $('cb-stalled').checked

  const t0 = performance.now()
  const instant = matchInstantAction(text, DEMO_ELEMENTS, { width: 1280, height: 840, app: 'Chrome', platform: 'linux' })
  const instantMs = (performance.now() - t0).toFixed(3)

  const route = decideObservation({
    instruction: text,
    domCoverage,
    hasCanvas,
    pixelDiffRatio,
    domChanged,
    stalled,
    allowCrop: true,
  })

  let safetyLine = '未触发直接动作（交由 Agent 规划层执行，执行前同样经过 SafetyGate）'
  let safetyCmd = instant?.[0]
  if (!safetyCmd && /^(rm\s|sudo\s|curl\s|wget\s|del\s|format\s|powershell\b)/i.test(text)) {
    safetyCmd = { kind: 'type', text, raw: `type "${text}"` }
  }
  if (safetyCmd) {
    const v = await safetyGate.assess(safetyCmd, DEMO_ELEMENTS)
    safetyLine = `action=${v.action.toUpperCase()}  |  reason=${v.reason}`
  }

  $('cmd-output').textContent = [
    `指令: "${text}"`,
    `────────────────────────────────────────────────────────`,
    `[1] 0-LLM 瞬时直达 (matchInstantAction · ${instantMs} ms)`,
    instant
      ? `    ✅ 命中！零大模型调用，直接输出动作: ${instant.map(c => c.raw).join('; ')}`
      : `    ↪ 未命中（复杂/多步/视觉任务，交由 Hybrid 路由与规划层）`,
    ``,
    `[2] SafetyGate v2.1 安全门控`,
    `    ${safetyLine}`,
    ``,
    `[3] 跨模态视觉路由 (decideObservation)`,
    `    mode   = ${route.mode}`,
    `    reason = ${route.reason}`,
    `    策略   = ${
      route.mode === 'dom-only'
        ? '仅发轻量 DOM，0 张截图（省 100% 图像流量）'
        : route.mode === 'dom+crop'
          ? 'DOM + 仅上传局部变化 ROI 裁剪图'
          : route.mode === 'visual-priority'
            ? '自动开启 OpenDive 视觉流优先观察画布/地图'
            : 'DOM + 补发当前视口全图（含停滞自动恢复）'
    }`,
  ].join('\n')
}

PRESETS.forEach(p => {
  const b = document.createElement('button')
  b.className = 'chip'
  b.textContent = p.label
  b.addEventListener('click', () => {
    $('cmd-input').value = p.cmd
    $('cb-canvas').checked = p.canvas
    $('sl-dom').value = p.cov
    $('v-dom').textContent = p.cov.toFixed(2)
    evaluateCommand()
  })
  $('preset-chips').appendChild(b)
})
$('btn-eval-cmd').addEventListener('click', evaluateCommand)
$('cmd-input').addEventListener('keydown', e => { if (e.key === 'Enter') evaluateCommand() })
;['sl-dom', 'sl-diff', 'cb-canvas', 'cb-domchanged', 'cb-stalled'].forEach(id => {
  $(id).addEventListener('input', () => {
    $('v-dom').textContent = Number($('sl-dom').value).toFixed(2)
    $('v-diff').textContent = Number($('sl-diff').value).toFixed(2)
    evaluateCommand()
  })
})
evaluateCommand()

// ============================================================================
// TAB 3: Real Gemini / OpenAI Vision Analysis via Local Server Proxy
// ============================================================================
function pixelsToJpegBase64(pixels, quality = 0.72) {
  const c = document.createElement('canvas')
  c.width = pixels.width
  c.height = pixels.height
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba), pixels.width, pixels.height), 0, 0)
  const dataUrl = c.toDataURL('image/jpeg', quality)
  return { dataUrl, base64: dataUrl.split(',')[1] }
}

async function askVisionModel() {
  if (!llmConfigured) {
    $('llm-reply').textContent = '请先复制 .env.example 为 .env，填入 GEMINI_API_KEY 或 OPENAI_API_KEY 并重启 pnpm studio。'
    return
  }
  const mode = document.querySelector('input[name="send-mode"]:checked').value
  const pixels = mode === 'roi' && latestRoiPixels ? latestRoiPixels : latestFrame
  if (!pixels) {
    $('llm-reply').textContent = '正在等待第一帧，请稍候 1 秒重试。'
    return
  }
  const { dataUrl, base64 } = pixelsToJpegBase64(pixels, 0.72)
  const kb = ((base64.length * 3) / 4 / 1024).toFixed(1)
  $('llm-sent-img').src = dataUrl
  $('llm-sent-img').style.display = 'block'
  $('llm-payload-meta').textContent = `${mode === 'roi' ? 'ROI 局部裁剪' : '隐私遮罩全帧'} · ${pixels.width}×${pixels.height} · ${kb} KB`
  $('llm-reply').textContent = '正在调用本地代理连接模型…'
  $('btn-ask-llm').disabled = true

  try {
    const res = await fetch('/api/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: $('llm-prompt').value.trim(),
        imageBase64: base64,
        mimeType: 'image/jpeg',
      }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    $('llm-reply').textContent = data.text || '(模型返回空文本)'
    const tok = data.usage?.totalTokens ? ` · ${data.usage.totalTokens} tokens` : ''
    $('llm-usage').textContent = `${data.provider}/${data.model} · ${data.latencyMs}ms · ${kb}KB${tok}`
  } catch (err) {
    $('llm-reply').textContent = `调用失败：${err.message}`
  } finally {
    $('btn-ask-llm').disabled = false
  }
}

$('btn-ask-llm').addEventListener('click', askVisionModel)
$('btn-quick-flip-ask').addEventListener('click', async () => {
  statusIsGreen = !statusIsGreen
  stream?.markActive()
  await new Promise(r => setTimeout(r, 260))
  await askVisionModel()
})
