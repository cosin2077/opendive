import type { Pixels, Rect } from "../core/types.js"
import type { UIElement } from "../perception/types.js"
import type { GroundRequest, GroundResult } from "../providers/grounder.js"

export interface BrowserSurface {
  url: string
  title: string
  width: number
  height: number
  hasCanvas: boolean
  canvasRects?: Rect[]
  domCoverage: number
  domSignature: string
  elements: UIElement[]
}

/**
 * Dependency-inverted browser/desktop execution backend for OpenDive MCP.
 * Implementations can use Playwright/CDP, Chrome Extension APIs, or OS desktop automation.
 */
export interface BrowserBackend {
  navigate(url: string): Promise<{ url: string; title: string }>
  surface(): Promise<BrowserSurface>
  captureRgba(): Promise<Pixels>
  encodeImage(pixels: Pixels): Promise<{ base64: string; mimeType: string }>
  click(x: number, y: number): Promise<void>
  type(text: string): Promise<void>
  press(keys: string[]): Promise<void>
  scroll(dx: number, dy: number): Promise<void>
  close?(): Promise<void>
}

export interface GrounderLike {
  ground(req: GroundRequest): Promise<GroundResult>
}

export type McpContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }

export interface McpToolResult {
  content: McpContentBlock[]
  isError?: boolean
}

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: "2.0"
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export interface OpenDiveMcpOptions {
  backend: BrowserBackend
  grounder?: GrounderLike
  masks?: readonly Rect[]
  platform?: "macos" | "windows" | "linux"
  serverName?: string
  serverVersion?: string
}
