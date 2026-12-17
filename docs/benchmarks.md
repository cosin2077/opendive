# Benchmark Summary

**English** | [简体中文](zh-CN/benchmarks.md)

We ran four browser configurations once per task across 12 tasks on 10 public domains. Seven offline suites tested individual capabilities.

**Scope.** The v2.1 label refers to the experiment configuration. It combined visual routing and local shortcuts and predates the 0.5.0 vision sidecar. This small sample cannot isolate the time or cost effect of streaming.

---

## 1. Public web tasks (12 tasks × 4 configurations = 48 trials)

- **Model**: `gemini-3.8-flash` (identical across all 4 paradigms)
- **Browser & Isolation**: Sandboxed Chromium `156.0.8078.149`, strict CDP `Storage.clearDataForOrigin({ storageTypes: 'all' })` on `about:blank` before every trial, and independent DOM/Canvas ground-truth verifiers.
- **Competitors**:
  - **Computer-Use (CUA)**: Pure vision — no DOM snapshot, fresh 1280×840 screenshot every turn, coordinate/keyboard tools only.
  - **Browser-Use**: Traditional DOM-first (`visionStream.mode = "off"`), manual `take_screenshot` fallback only.
  - **Freefall v0.2.0**: Invokes Freefall's real Python `freefall.instant.match` + `freefall.capture.gate.ChangeGate(threshold=1.5)`.
  - **OpenDive v2.1**: Real `@opendive/stream` hybrid visual stream + EN/ZH/ES 0-LLM instant lane + SafetyGate v2.1.

### Overall Results

| Scope | Paradigm | Pass Rate | Avg Latency | LLM Req | Total Tokens | Image Traffic | 0-LLM Instant |
|---|---|---:|---:|---:|---:|---:|---:|
| **All 12 Tasks (48 trials)** | **OpenDive v2.1** | **10/12 (83.3%)** | **33.82 s** | **65** | **598.1 K** | **1,436 KB** | **3/3** |
| | Browser-Use | 10/12 (83.3%) | 37.61 s | 87 | 826.9 K | 0 KB (+9 shots) | 0 |
| | Freefall v0.2.0 | 8/12 (66.7%) | 40.59 s | 73 | 612.8 K | 2,280 KB | 0 |
| | Computer-Use | 4/12 (33.3%) | 65.96 s | 58 | 440.0 K | 5,513 KB | 0 |
| **Solvable 10 Tasks (40 trials)** | **OpenDive v2.1** | **10/10 (100%)** | **22.54 s** | **48** | **465.7 K** | **1,128 KB** | **3/3** |
| | Browser-Use | 10/10 (100%) | 29.54 s | 63 | 621.5 K | 0 KB (+3 shots) | 0 |
| | Freefall v0.2.0 | 8/10 (80.0%) | 30.68 s | 49 | 402.7 K | 2,181 KB | 0 |
| | Computer-Use | 4/10 (40.0%) | 62.45 s | 48 | 374.4 K | 5,152 KB | 0 |

### Key Takeaways
- **vs Freefall v0.2.0**: **+16.7 pp pass rate** (`83.3%` vs `66.7%`), **-16.7% avg latency** (`-26.5%` on solvable subset), **-37.0% total image bandwidth** (**-95.8%** on DOM-rich Quadrant A sites: `46.9 KB` vs `1,108.7 KB`), and **3/3 bilingual 0-LLM instant wins** (`1.19 s` avg vs Freefall `10.86 s`, **9.1× faster**).
- **vs Browser-Use**: Ties top pass rate while cutting **LLM requests by 25.3%**, **tokens by 27.7%**, **latency by 10.1%–23.7%**, and manual screenshots by **88.9%**.
- **vs Computer-Use**: **2.5× higher pass rate**, **1.95×–2.77× faster**, and **74.0% less image traffic**.


---

## 2. Offline Head-to-Head vs Freefall v0.2.0 (Suites A–G)

| Suite | Focus | OpenDive v2.1 | Freefall v0.2.0 |
|---|---|---:|---:|
| **A** | 1280×720 Chromatic & Caret Change Detection | **100.0%** (`0.18 ms`) | 57.1% (`ChangeGate`) / 71.4% (`FrameGate`) |
| **B** | Adaptive Idle Pacing & Modal Alert Penetration | **0 caret waste · 0.11 ms wake · 0.77 ms modal** | 3 caret waste · 91.4 ms wake · 780.7 ms modal |
| **C** | Bilingual EN+CJK Element Grounding (20 cases) | **100.0%** (`35.8 μs`) | 60.0% (CJK 0%, `135.4 μs`) |
| **D** | Hybrid Visual Routing (12 task types) | **100.0%** (`-60.4%` image tokens) | Always-visual baseline |
| **E** | End-to-End Streaming Pipeline (25 tasks) | **25/25** (`-1,756 ms` click · `13 ms` replan) | 25/25 (`100 ms` poll replan) |
| **F** | Adversarial & Multilingual SafetyGate (31 cases) | **100.0%** (`8.1 μs`) | 93.5% (`62.6 μs`) |
| **G** | Instant Action Intelligence (40 cases) | **100.0%** | 65.0% |

