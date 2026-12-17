# OpenDive

[English](README.md) | **简体中文**

**让 AI Agent 看见屏幕上正在发生的事。**

OpenDive 是一个开源 TypeScript SDK。把它接到已有的 Agent 上，就能跟踪屏幕变化、看懂图表、找到画布上的目标。你可以保留原来的主模型，继续用文字提问，语音按需开启。

[在线体验](https://opendive.baserun.link/zh/studio/) · [接入指南](https://opendive.baserun.link/zh/docs/getting-started/) · [MCP](docs/zh-CN/mcp-guide.md) · [评测](docs/zh-CN/benchmarks.md) · [llms.txt](llms.txt)

## 一张截图能看到现在，连续画面能看到变化

假设你切换了看板的时间范围，想问「刚才哪条曲线涨了？」一张新截图能告诉你当前的数值。要回答变化，Agent 还得看到切换前的画面。

宿主可以按需提供一帧，也可以在用户授权后持续提供画面。OpenDive 在本地检测变化，按需把画面交给视觉模型。在 Live 会话中，视觉模型能直接调用宿主允许的工具。

- **图表**　比较筛选前后的走势，或定位画在图里的图例。
- **地图**　找到缩放后出现的标记，返回它在视口里的位置。
- **设计工具**　边画边问「这两个框对齐了吗？」可以直接打字。

## 先试一下

- **免 Key 一键看实操演示**：打开 [Live Studio](https://opendive.baserun.link/zh/studio/)，直接点击右上 **「▶ Demo 演示」**，无需填写任何密钥，即可在影院大屏中观看 AI 光标在真实可交互的 **酒店地图** 与 **海报编辑器** 网页上完成 12–15 步完整业务操作（随时可接管页面手动点击）；也可在[首页](https://opendive.baserun.link/zh/)直接体验本地零延迟图表差分。
- **接入自己的 Gemini Key 自由操控**：在 [Live Studio](https://opendive.baserun.link/zh/studio/) 点击右上设置齿轮填入你的 Gemini API Key（纯浏览器直连 Google，零中转），即可用自然语言或语音实时指挥 AI 操作酒店地图、海报编辑器、画板、仪表盘，或共享你自己的屏幕。

### 本地检测变化

使用 Node.js 22 或更新版本。安装后将下面的代码保存为 `demo.mjs`，运行 `node demo.mjs`。它模拟三个并排的像素，把中间一个从白色改成红色，无需联网调用模型。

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

输出 `{ x: 1, y: 0, width: 1, height: 1 }`，即中间那个像素。这里检测的是画面差异。要理解变化的含义，可以接入视觉模型。

### 手动开启 Live

普通浏览时，Agent 继续使用网页结构、无障碍树或按需截图。用户点 Live 后，Gemini Live 1 持续接收画面，直接请求调用你提供的工具。用户点停止后，原来的 Agent 继续工作。不要让两个模型同时操作同一个页面。

安装 `@opendive/stream`（`0.6.0+`）后即可直接引入 `@opendive/stream/live` 与 `@opendive/stream/browser`。宿主负责提供用户密钥、字符串标签页 ID、经授权的视频轨、物理隐私遮罩和工具权限回调。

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
live.send('翻到下一页，读出标题。', { withNextFrame: true })
```

在同一会话中继续用 `live.send(text)` 提问。每秒最多传一帧，可能漏掉短暂变化。同一条文字指令内，相同工具和参数只执行一次。示例中的 `host.approveAndAdvance` 负责核对页面、权限和取消信号，并返回结果对象。停止、换页或出错时调用 `live.close()`，并由宿主释放视频轨。普通 Live 不会保存录屏。

[完整启停示例](examples/05-manual-live.mjs) · [仅供宿主调用的演示学习接口](src/runtime/demonstration.ts)

### 让编程 Agent 操作浏览器

[通过 MCP 接入](docs/zh-CN/mcp-guide.md)可以打开网页、检查元素、等待画面变化、定位目标和执行操作。浏览器后端需要 `playwright-core` 和 Chromium。MCP 的五个工具和上面的视觉会话可以分别使用。

## 画面会发到哪里？

- 本地差分无需密钥。宿主负责获取授权、提供画面、设置遮罩和决定是否执行操作。
- 使用 Gemini Live 时，问题和选定画面会发给 Google，可能产生费用。分享前用 `masks` 指定要遮挡的区域。请勿在公开前端内置开发者密钥。
- 文字看图选 `gemini-live-1`，无需麦克风。`gemini-live-duplex-1` 用于语音和视频，不支持单独发送文字问题。单张图片也可使用 [OpenAI 兼容视觉模型](docs/zh-CN/llm-configuration.md)。

## 公开网页任务表现

在 12 项公开网页任务中，OpenDive 混合模式和 DOM 优先模式都通过了 **10 项**。前者共调用模型 65 次，后者 87 次，前者总 Token 用量低 27.7%。

这组实验同时启用了视觉路由和本地快捷操作，早于 0.5.0 独立视觉会话。数据无法单独衡量持续视频的收益。[评测方法与限制](docs/zh-CN/benchmarks.md)

## 开发与文档

从源码运行需要 Node.js 22+ 和 pnpm。在仓库根目录执行 `pnpm install`，再选择以下命令。

| 命令 | 用途 |
| --- | --- |
| `pnpm check` | 构建、单元测试和本地示例 |
| `pnpm studio` | 启动本地工作台，默认地址为 `http://127.0.0.1:4173` |
| `pnpm example:diff` / `pnpm example:hybrid` | 本地检测变化，或结合网页结构选择观察方式 |
| `pnpm example:gemini` / `pnpm example:duplex` | 使用自己的密钥调用模型，可能产生费用 |

[架构与模块](docs/zh-CN/architecture.md) · [模型配置](docs/zh-CN/llm-configuration.md) · [参与贡献](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [版本记录](CHANGELOG.md) · [MIT 许可](LICENSE)
