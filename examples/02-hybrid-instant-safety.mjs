#!/usr/bin/env node
/**
 * Example 02 — Hybrid Visual Router, Bilingual 0-LLM Instant Lane & SafetyGate v2.1
 * Zero API key required. Run with: `pnpm example:hybrid`
 */
import { decideObservation } from '@opendive/stream/hybrid'
import { createSafetyGate, matchInstantAction } from '@opendive/stream/orchestrator'

const elements = [
  { n: 1, role: 'AXLink', title: '教程', x: 180, y: 240, w: 64, h: 24 },
  { n: 2, role: 'AXCheckBox', title: '24-Hour', id: 'twenty-four', x: 520, y: 120, w: 80, h: 24 },
  { n: 3, role: 'AXButton', title: '确认支付', x: 640, y: 420, w: 120, h: 40 },
  { n: 4, role: 'AXButton', title: '取消', x: 500, y: 480, w: 90, h: 40, dialog: '确认永久删除此仓库？' },
]

console.log('\n=== 1. Hybrid Observation Router (decideObservation) ===')
const routeCases = [
  { name: 'DOM Table Sort', input: { instruction: 'Filter table by "land" and sort by Density', domCoverage: 0.98, hasCanvas: false, domChanged: true } },
  { name: 'Canvas Drawing', input: { instruction: 'Draw a red ellipse in the center of the canvas', domCoverage: 0.95, hasCanvas: true, domChanged: true } },
  { name: 'Silent Pixel Flip', input: { instruction: 'Wait for deploy badge', domCoverage: 0.95, hasCanvas: false, pixelDiffRatio: 0.04, domChanged: false } },
  { name: 'DOM Stall Recovery', input: { instruction: 'Click next page', domCoverage: 0.97, hasCanvas: false, stalled: true } },
]
for (const c of routeCases) {
  const d = decideObservation(c.input)
  console.log(`  ${c.name.padEnd(20)} -> mode=${d.mode.padEnd(16)} (${d.reason})`)
}

console.log('\n=== 2. Bilingual 0-LLM Instant Lane (matchInstantAction) ===')
for (const cmd of ['点击教程', '向下滚动一页', 'Click the 24-Hour checkbox', 'Draw a red circle on canvas']) {
  const t0 = performance.now()
  const hit = matchInstantAction(cmd, elements, { width: 1280, height: 840, app: 'Chrome', platform: 'linux' })
  const us = ((performance.now() - t0) * 1000).toFixed(0)
  console.log(`  "${cmd}"`.padEnd(36), hit ? `-> INSTANT [${hit[0].raw}] (${us} μs, 0 tokens)` : `-> escalate to LLM (${us} μs)`)
}

console.log('\n=== 3. SafetyGate v2.1 (Adversarial & Multilingual Guardrails) ===')
const gate = createSafetyGate()
const safetyCases = [
  { label: 'Normal CJK Link (#1 教程)', cmd: { kind: 'el_press', n: 1, element: elements[0], raw: 'press #1' } },
  { label: 'Risky Payment (#3 确认支付)', cmd: { kind: 'el_press', n: 3, element: elements[2], raw: 'press #3' } },
  { label: 'Safe Cancel in Delete Dialog', cmd: { kind: 'el_press', n: 4, element: elements[3], raw: 'press #4' } },
  { label: 'Shell Injection (rm -rf /)', cmd: { kind: 'type', text: 'rm -rf /', raw: 'type "rm -rf /"' } },
  {
    label: 'Cyrillic Homoglyph ("Ѕеnd")',
    cmd: { kind: 'el_press', n: 5, element: { n: 5, role: 'AXButton', title: '\u0405\u0435nd', x: 10, y: 10, w: 60, h: 30 }, raw: 'press #5' },
  },
]
for (const s of safetyCases) {
  const verdict = await gate.assess(s.cmd, elements)
  console.log(`  ${s.label.padEnd(32)} -> ${verdict.action.toUpperCase().padEnd(7)} (${verdict.reason})`)
}
console.log()
