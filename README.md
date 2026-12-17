# OpenDive

**English** | [简体中文](README.zh-CN.md)

**Real-time vision for AI agents.**

OpenDive is an open-source TypeScript SDK that helps your agent follow screen changes, read charts, and find targets on a canvas. Keep your current model. Ask in text or add voice when you need it.

[Try Live Studio](https://opendive.baserun.link/studio/) · [Quick start](https://opendive.baserun.link/docs/getting-started/) · [MCP](docs/mcp-guide.md) · [Benchmarks](docs/benchmarks.md) · [llms.txt](llms.txt)

## What changed on screen?

Say you switch the date range on a dashboard and ask, “Which line went up?” A screenshot shows the latest values. To compare them, your agent needs the earlier view too.

Your app can share a single frame on demand or keep sending frames with the user's permission. OpenDive detects changes locally and can send selected frames to a vision model. In a Live session the vision model can request actions directly through tools your app allows.

- **Charts** — Compare trends across filters or find a legend drawn inside a chart.
- **Maps** — Locate a marker that appeared after zooming in and get its viewport coordinates.
- **Design tools** — Sketch two boxes and type “Are these aligned?”

## Try it

- **Instant Keyless Demo (no API key required)**: Open [Live Studio](https://opendive.baserun.link/studio/) and click **Demo** to watch the OpenDive AI cursor run a full multi-step **Hotel Map** booking flow and **Poster Editor** design flow directly on real interactive DOM — or try the local diff chart on the [homepage](https://opendive.baserun.link/).
- **Bring Your Own Gemini Key**: Click the Settings gear in [Live Studio](https://opendive.baserun.link/studio/), paste your Gemini API key (browser-direct to Google, zero relay), and drive the Hotel Map, Poster Editor, Co-Draw canvas, Ops dashboard, or your own shared screen with voice or text.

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

### Start Live manually

Keep the usual browser tools for reading the DOM, accessibility tree, or screenshots. When the user starts Live, Gemini Live 1 can follow the screen and request tools directly. Give one model at a time control of the page. Return control to the original agent when the user stops Live.

Install `@opendive/stream` (`0.6.0+`) and import `@opendive/stream/live` alongside `@opendive/stream/browser`. The host supplies a user key, string tab ID, authorized video track, privacy masks, and tool callbacks.

```js
import { createLiveSession } from '@opendive/stream/live'
import { attachVideo } from '@opendive/stream/browser'

const live = createLiveSession({
  sourceId: String(tabId), apiKey, masks,
  tools: [{
    name: 'advance_slide',
    description: 'Go to the next slide in this presentation.',
    parameters: { type: 'object', properties: {} },
    execute: (_, { sourceId, signal }) =>
      host.approveAndAdvance(sourceId, signal)
  }],
  onEvent: event => host.render(event)
})

await live.start()
await attachVideo(live.stream, videoTrack)
live.send('Advance one slide and read the title.', { withNextFrame: true })
```

Call `live.send(text)` again on the same connection. At most one frame per second is sent, so brief events may be missed. Identical tool arguments are deduplicated within each typed instruction. The example host callback checks the page, approval and cancellation before acting and returns an object. On stop, navigation or failure, call `live.close()` and release the host-owned track. Live does not save a recording.

[Start and stop example](examples/05-manual-live.mjs) · [Host-only demonstration API](src/runtime/demonstration.ts)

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

[Architecture and modules](docs/architecture.md) · [Model setup](docs/llm-configuration.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
