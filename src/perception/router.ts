/**
 * Cross-modal visual-necessity router (dom-only vs dom+crop vs dom+full vs visual-priority)
 * using task intent, DOM coverage, stall signals, and pixel-vs-DOM discrepancy.
 */
import type { ObservationDecision, ObservationInput } from "./types.js"

const CANVAS_INTERIOR_RE =
  /\b(draw\s+(?:a|an|the)|sketch|paint|drag\s+(?:from|on|across)|pan\s+(?:the\s+)?map|zoom\s+(?:in|out|into|map)|river|bridge|landmark|on\s+the\s+(?:canvas|map)|inside\s+the\s+canvas|center\s+(?:area\s+)?of\s+the\s+canvas|curve|trend|legend|click\s+(?:directly\s+)?on\s+(?:australia|france|brazil|japan|india|china|africa|europe|country\s+on\s+the\s+map))\b|(?:画一个|绘制|拖拽|在画布上|在地图上|点击地图上的|曲线|趋势图)/i

const VISUAL_INTENT_RE =
  /\b(red|green|blue|yellow|orange|purple|pink|black|white|gray|grey|color|colour|icon|image|photo|picture|graph|plot|ellipse|circle|rectangle|square|triangle|arrow|badge|dot|logo|avatar|left of|right of|above|below|next to|top[- ]?right|top[- ]?left|bottom[- ]?right|bottom[- ]?left|visual|screenshot|highlight|highlighted|look at|looks like)\b|(?:红色?|绿色?|蓝色?|黄色?|橙色?|紫色?|颜色|图标|图片|图表|地图|画布|椭圆|圆形?|矩形|方块|告警|徽章|红点|左边|右边|左侧|右侧|上方|下方|左上|右上|左下|右下|旁边|视觉|截图)/i

const HEX_COLOR_RE = /#[0-9a-f]{3,6}\b/i

/**
 * Decide whether the current agent step needs OpenDive visual input (and full frame vs ROI crop),
 * or whether structured DOM/AX alone is optimal (0 image tokens, lowest latency).
 */
export function decideObservation(input: ObservationInput): ObservationDecision {
  const {
    instruction,
    domCoverage = 1.0,
    hasCanvas = false,
    pixelDiffRatio = 0,
    domChanged = true,
    cropBelowAreaRatio = 0.25,
    allowCrop = true,
    stalled = false,
  } = input

  // 0. Escalation-on-stall: if the previous action/snapshot stalled without expected progress, attach vision to recover
  if (stalled) {
    return { mode: "dom+full", reason: "stall-escalation" }
  }

  // 1. Low DOM coverage always requires visual priority
  if (domCoverage < 0.5) {
    return { mode: "visual-priority", reason: hasCanvas ? "canvas-surface" : "low-dom-coverage" }
  }

  // 2. Canvas surface: escalate to visual-priority when operating INSIDE the canvas/map or when DOM coverage is moderate.
  if (hasCanvas) {
    if (input.domCoverage === undefined || domCoverage < 0.85 || CANVAS_INTERIOR_RE.test(instruction)) {
      return { mode: "visual-priority", reason: "canvas-interior" }
    }
  }

  // 3. Cross-modal discrepancy: pixels changed noticeably while DOM/AX stayed static
  const crossModalDiscrepancy = pixelDiffRatio >= 0.0005 && domChanged === false
  if (crossModalDiscrepancy) {
    if (allowCrop && pixelDiffRatio < cropBelowAreaRatio) {
      return { mode: "dom+crop", reason: "cross-modal-localized-diff" }
    }
    return { mode: "dom+full", reason: "cross-modal-wide-diff" }
  }

  // 4. Explicit chromatic, spatial, graphical, or icon-based user intent.
  if (CANVAS_INTERIOR_RE.test(instruction)) {
    return { mode: "visual-priority", reason: "canvas-interior-intent" }
  }
  if (VISUAL_INTENT_RE.test(instruction)) {
    const hexSpecifiedControlsOnly =
      domCoverage >= 0.92 && HEX_COLOR_RE.test(instruction) && !CANVAS_INTERIOR_RE.test(instruction)
    if (!hexSpecifiedControlsOnly) {
      if (allowCrop && pixelDiffRatio > 0 && pixelDiffRatio < cropBelowAreaRatio && !domChanged) {
        return { mode: "dom+crop", reason: "visual-intent-localized-diff" }
      }
      return { mode: "dom+full", reason: "visual-intent" }
    }
  }

  // 5. High DOM coverage + structured task -> skip visual payload completely
  return { mode: "dom-only", reason: "structured-dom-sufficient" }
}
