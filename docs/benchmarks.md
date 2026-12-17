# Benchmark Summary

**English** | [简体中文](zh-CN/benchmarks.md)

OpenDive is evaluated across three complementary layers:
1. **Persistent Live & Full-Duplex Video Streaming** (`bench/live/run.mjs`) — measuring real Gemini Live 1 & Duplex 1 latency, token efficiency, and read-only demonstration learning vs. stateless per-turn screenshot REST.
2. **Public Web Hybrid Routing Baseline** (`bench/public/compare.mjs`) — 48 trials across 12 tasks on 10 public domains comparing OpenDive Hybrid, Browser-Use, Freefall v0.2.0, and pure Computer-Use on the same REST model.
3. **Offline Algorithmic Suites A–G** (`bench/vs-freefall/run.mjs`) — isolated pixel differ, adaptive idle pacing, bilingual grounding, hybrid router, streaming pipeline, and SafetyGate benchmarks.

---

## 1. Persistent Live & Full-Duplex Streaming (`bench/live/`)

Real Gemini API measurements (no mocks, `bench/live/results.json`):

### Suite A: 4-Turn Continuous Visual Perception
*Alert + Privacy Mask ON → Healthy Flip + Deploy #42 → Unmasked Secret Key → Real Chart.js Canvas Legend*

| Configuration | Avg Turn Latency | Median Turn | Total Tokens (4 turns) | Per-Turn Token Curve |
|---|---:|---:|---:|---|
| **OpenDive Persistent Live (`gemini-live-1` · `minimal`)** | **0.95 s** | **0.94 s** | **5,618 (-56.1%)** | `1,537 → 1,144 → 1,563 → 1,374` (flat) |
| Per-Turn REST (`gemini-2.5-flash` · 0 thinking) | 1.05 s | 1.01 s | 11,552 | `1,166 → 2,319 → 3,460 → 4,607` ($O(N^2)$) |
| Per-Turn REST (`gemini-3.8-flash`) | 4.48 s | 4.37 s | 12,784 | `1,238 → 2,444 → 3,945 → 5,157` ($O(N^2)$) |
| Cold Live Anti-Pattern (reconnect + wait audio idle) | 7.94 s | 7.67 s | 5,890 | Reconnect tax `5.83 s` + audio synthesis wait |

### Suite B: Real Public Website Multi-Step Execution
*5-step TodoMVC (`demo.playwright.dev/todomvc/`) + 12px Canvas Legend (`chartjs.org`)*

| Approach | TodoMVC (5 steps) | 12px Canvas Legend | Cumulative Tokens (2 tasks) |
|---|---:|---:|---:|
| **OpenDive Persistent Live (`gemini-live-1` · `minimal`)** | **4.23 s** (`178 ms/step`) ✓ | **9.23 s** ✓ | **3,704 (-84.8%)** |
| **SDK `createLiveSession` (`@opendive/stream/live`)** | **1.52 s** (`49 ms/step`, **10.6×**) ✓ | *1 FPS pacing under tuning* | — |
| Per-Turn REST (`gemini-2.5-flash` · 0 thinking) | 5.75 s (`858 ms/step`) ✓ | 2.98 s ✓ | 22,734 |
| Per-Turn REST (`gemini-3.8-flash`) | 16.21 s (`2,946 ms/step`) ✓ | 7.62 s ✓ | 24,437 |

### Suite C: Full-Duplex Voice+Video & Read-Only Demo Learning
- **`gemini-live-duplex-1`** (16 kHz spoken audio + continuous video): Turn 1 TTFA **`242 ms`** (TTFT `642 ms`), Turn 2 TTFA **`22 ms`** (TTFT `462 ms`), `2/2` accurate visual-change detection.
- **`learnFromDemonstration`** (`@opendive/stream/live`): Extracted **4/4 ordered workflow steps** from a real Playwright TodoMVC recording in **`5.58 s`**, strictly read-only with zero browser side effects.

Reproduce locally:
```bash
pnpm run bench:live
```

---

## 2. Public Web Hybrid Routing Baseline (12 Tasks × 4 Paradigms = 48 Trials)

Pre-0.5.0 REST baseline showing OpenDive's DOM-first + ROI vision hybrid routing and 0-LLM instant lane without changing the primary model (`gemini-3.8-flash`):

| Scope | Paradigm | Pass Rate | Avg Latency | LLM Req | Total Tokens | Image Traffic | 0-LLM Instant |
|---|---|---:|---:|---:|---:|---:|---:|
| **All 12 Tasks (48 trials)** | **OpenDive Hybrid** | **10/12 (83.3%)** | **33.82 s** | **65** | **598.1 K** | **1,436 KB** | **3/3** |
| | Browser-Use | 10/12 (83.3%) | 37.61 s | 87 | 826.9 K | 0 KB (+9 shots) | 0 |
| | Freefall v0.2.0 | 8/12 (66.7%) | 40.59 s | 73 | 612.8 K | 2,280 KB | 0 |
| | Computer-Use | 4/12 (33.3%) | 65.96 s | 58 | 440.0 K | 5,513 KB | 0 |
| **Solvable 10 Tasks (40 trials)** | **OpenDive Hybrid** | **10/10 (100%)** | **22.54 s** | **48** | **465.7 K** | **1,128 KB** | **3/3** |
| | Browser-Use | 10/10 (100%) | 29.54 s | 63 | 621.5 K | 0 KB (+3 shots) | 0 |
| | Freefall v0.2.0 | 8/10 (80.0%) | 30.68 s | 49 | 402.7 K | 2,181 KB | 0 |
| | Computer-Use | 4/10 (40.0%) | 62.45 s | 48 | 374.4 K | 5,152 KB | 0 |

---

## 3. Offline Head-to-Head vs Freefall v0.2.0 (Suites A–G)

| Suite | Focus | OpenDive | Freefall v0.2.0 |
|---|---|---:|---:|
| **A** | 1280×720 Chromatic & Caret Change Detection | **100.0%** (`0.18 ms`) | 57.1% (`ChangeGate`) / 71.4% (`FrameGate`) |
| **B** | Adaptive Idle Pacing & Modal Alert Penetration | **0 caret waste · 0.11 ms wake · 0.77 ms modal** | 3 caret waste · 91.4 ms wake · 780.7 ms modal |
| **C** | Bilingual EN+CJK Element Grounding (20 cases) | **100.0%** (`35.8 μs`) | 60.0% (CJK 0%, `135.4 μs`) |
| **D** | Hybrid Visual Routing (12 task types) | **100.0%** (`-60.4%` image tokens) | Always-visual baseline |
| **E** | End-to-End Streaming Pipeline (25 tasks) | **25/25** (`-1,756 ms` click · `13 ms` replan) | 25/25 (`100 ms` poll replan) |
| **F** | Adversarial & Multilingual SafetyGate (31 cases) | **100.0%** (`8.1 μs`) | 93.5% (`62.6 μs`) |
| **G** | Instant Action Intelligence (40 cases) | **100.0%** | 65.0% |
