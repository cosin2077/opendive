# OpenDive

**English** | [简体中文](README.zh-CN.md)

**Real-time vision for AI agents.**

OpenDive is an open-source TypeScript SDK that helps your agent follow screen changes, read charts, and find targets on a canvas. Keep your current model. Ask in text or add voice when you need it.

[Try Live Studio](https://opendive.baserun.link/studio/) · [Quick start](https://opendive.baserun.link/docs/getting-started/) · [MCP](docs/mcp-guide.md) · [Benchmarks](docs/benchmarks.md) · [llms.txt](llms.txt)

## What changed on screen?

Say you switch the date range on a dashboard and ask, “Which line went up?” A screenshot shows the latest values. To compare them, your agent needs the earlier view too.

Your app can share a single frame on demand or keep sending frames with the user's permission. OpenDive detects changes locally and can send selected frames to a vision model. Your agent gets a description or coordinates and decides what to do next.

- **Charts** — Compare trends across filters or find a legend drawn inside a chart.
- **Maps** — Locate a marker that appeared after zooming in and get its viewport coordinates.
- **Design tools** — Sketch two boxes and type “Are these aligned?”

## Try it

Change the chart on the [homepage](https://opendive.baserun.link/) to see which area the SDK highlights. This runs locally without a key. For a live model, open [Live Studio](https://opendive.baserun.link/studio/) with your own Gemini API key, select Gemini Live 1, draw a shape, and type “What did I draw?”

### Detect a change locally

Use Node.js 22 or later. Install the package, save the snippet as `demo.mjs`, and run `node demo.mjs`. It turns the middle of three white pixels red without calling a model.

```sh
npm install @opendive/stream
```

```js
import { createFrameDiffer } from '@opendive/stream'

const diff = createFrameDiffer()
const frame = { width: 3, height: 1, rgba: new Uint8ClampedArray(12) }
frame.rgba.fill(255)
diff.compute(frame)?.commitBaseline()
frame.rgba.set([255, 0, 0, 255], 4)
console.log(diff.compute(frame)?.rect)
```

The result is `{ x: 1, y: 0, width: 1, height: 1 }`, the middle pixel. This tells you where the image changed. A vision model can help interpret what changed.

### Give your existing agent a visual tool

This browser integration snippet expects a user-supplied `apiKey` and an authorized frame named `pixels` with shape `{ width, height, rgba: Uint8ClampedArray }`. Gemini Live 1 processes the image by default. Your primary model only needs the returned text and coordinates.

```js
import { createDuplexVisionSidecar } from '@opendive/stream/sidecar'

const vision = createDuplexVisionSidecar({ apiKey })
try {
  const { text } = await vision.observe('Which lines are visible?', { pixels })
  const { point } = await vision.locate('Blue legend label', { pixels })
  console.log(text, point)
} finally {
  vision.close()
}
```

This example sends one frame per question. To follow changes, keep the same session open with `await vision.connect()`, call `vision.pushFrame(pixels)` as frames arrive, then ask `vision.observe('Which line went up?')`. Call `vision.close()` when finished. Background delivery defaults to at most one frame per second and can miss brief events.

### Connect a coding agent

[Set up MCP](docs/mcp-guide.md) to navigate, inspect elements, wait for a visual change, locate a target, or act on a page. The browser backend requires `playwright-core` and Chromium. The five MCP tools and the vision session above are separate integrations.

## What leaves the device?

- Local change detection needs no key. Your app handles capture permission, frame selection, masking, and action approval.
- Gemini Live sends questions and selected frames to Google. Usage charges may apply. Configure `masks` before sharing sensitive regions. Keep developer keys out of public client code.
- For typed questions without a microphone, use `gemini-live-1`. The `gemini-live-duplex-1` adapter supports voice and video only. For individual images you can also use an [OpenAI-compatible vision model](docs/llm-configuration.md).

## Public web tasks

On 12 public web tasks, OpenDive hybrid and the DOM-first baseline each passed **10 tasks**. Hybrid made 65 model requests versus 87 and used 27.7% fewer tokens overall.

This experiment included both visual routing and local shortcuts. It predates the 0.5.0 vision sidecar and cannot isolate the effect of streaming. [Methods and limitations](docs/benchmarks.md)

## Development and reference

To run from source, use Node.js 22+ and pnpm. Run `pnpm install` in the repository root, then choose a command.

| Command | Purpose |
| --- | --- |
| `pnpm check` | Build, run unit tests, and exercise local examples |
| `pnpm studio` | Launch the local studio at `http://127.0.0.1:4173` |
| `pnpm example:diff` / `pnpm example:hybrid` | Detect changes or choose between page structure and visual input |
| `pnpm example:gemini` / `pnpm example:duplex` | Call a model with your own key. Charges may apply. |

[Architecture and modules](docs/architecture.md) · [Model setup](docs/llm-configuration.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
