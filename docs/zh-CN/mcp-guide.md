# OpenDive MCP 接入指南（Claude Code · Codex · Antigravity · Cursor · Hermes）

[English](../mcp-guide.md) | **简体中文**

`opendive-mcp` 将 OpenDive 混合视觉感知引擎封装为标准 **MCP（Model Context Protocol）** stdio 服务，让主流 Coding Agent 在调试前端、操控 `<canvas>` / 图表 / 地图、验收 UI 变更时，**不再用海量整屏截图撑爆编程上下文**。

---

## 提供的 5 个 MCP 工具

| 工具 | 功能 | 相对传统 Playwright / CUA MCP 的优势 |
|---|---|---|
| `opendive_navigate` | 打开目标网址并重置视觉差分基线 | 每次切页视觉状态干净隔离 |
| `opendive_observe` | 混合观察页面（DOM/AX 表 + 按需视觉帧） | 普通 DOM 页 **0 截图**（保护主上下文）；遇 `<canvas>` / 像素静默变化 / 停滞时自动附带隐私遮罩 ROI 或 `0..1000` 坐标网格图 |
| `opendive_act` | 执行中/英/西瞬时指令、元素点击、输入、按键与滚动 | 内置 **0-LLM 瞬时快车道**（`点击教程`、`向下滚动一页`）与 **SafetyGate v2.1**（拦截破坏性命令，支付/删除/发送需显式 `confirmed=true`） |
| `opendive_wait_visual` | 用 `256×144` 三通道 RGB 色度差分等待画面真正变化 | 捕获等亮度红→绿变色、过滤闪烁光标，彻底替代盲目 `sleep` |
| `opendive_ground` | 三级级联定位（`AX 0-LLM` → `Canvas/ROI 坐标网格` → `局部放大二次精修`） | 攻克 12px 级纯画布小目标（如 Chart.js 图例），可选直接点击 |

---

## 快速配置

### 1. 构建一次（或安装独立包 `@opendive/stream`）

```sh
pnpm install && pnpm run build
```

### 2. 接入 Claude Code

```sh
claude mcp add opendive -- node /你的路径/opendive/mcp/stdio.mjs
```

### 3. 接入 Codex / Cursor / Antigravity / Hermes（`mcp.json`）

```json
{
  "mcpServers": {
    "opendive": {
      "command": "node",
      "args": ["/你的路径/opendive/mcp/stdio.mjs"],
      "env": {
        "GEMINI_API_KEY": "可选：用于纯画布视觉精确定位",
        "GEMINI_MODEL": "gemini-2.5-flash"
      }
    }
  }
}
```

> **提示**：`GEMINI_API_KEY`（或 `OPENAI_API_KEY`）为**可选项**。不配密钥时，`opendive_navigate` / `opendive_observe` / `opendive_act` / `opendive_wait_visual` 及 AX 层 `opendive_ground` 全部可在本地零成本运行；配置后即可解锁 `<canvas>` 局部网格+放大精修定位。
