/** Frames use top-left origin, row-major RGBA8 and the host's monotonic clock. */
export interface Pixels {
  width: number
  height: number
  rgba: Uint8ClampedArray
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DiffOptions {
  /** 'auto' uses strided chromatic grid for >= 4096 px frames and exact scan for tiny frames. */
  mode?: "auto" | "grid" | "exact"
  /** Sample grid columns for grid mode (default 256). */
  gridCols?: number
  /** Sample grid rows for grid mode (default 144). */
  gridRows?: number
  /** Per-channel max(|dR|,|dG|,|dB|) threshold to ignore subpixel/compression jitter (default 12). */
  channelThreshold?: number
  /** Minimum changed grid cells required to emit a frame (default 6). */
  minChangedCells?: number
  /** Reject thin blinking-caret spikes (1 cell wide, <= 6 cells tall) (default true). */
  rejectCaret?: boolean
}

export interface Frame extends Pixels {
  readonly id: number
  readonly sourceId: string
  readonly capturedAt: number
  readonly epoch: number
  readonly signal: AbortSignal
  /** Bounding box of all changed pixels since the last delivery. */
  readonly changed: Rect
  /** Fraction of the frame area that changed (0..1). */
  readonly changedAreaRatio: number
  /** Whether the frame had a structural/salient change (e.g., keyframe, resize, or large area). */
  readonly salient: boolean
}

export interface StreamOptions {
  sourceId: string
  /** Hard output cap while active. The latest pending image is delivered on the trailing edge. */
  maxFps?: number
  /** Optional reduced cadence while idle; wakes immediately on markActive() or salient changes. */
  idleFps?: number
  /** How long markActive() keeps active cadence before relaxing to idleFps (ms, default 2000). */
  activeHoldMs?: number
  /** Changed-area ratio that bypasses idle throttling immediately (default 0.05). */
  salienceAreaRatio?: number
  /** Optional heartbeat interval while running to keep remote sessions alive (ms, default 0 = off). */
  heartbeatMs?: number
  /** Rectangles in normalized coordinates, conservatively rounded outwards. */
  masks?: readonly Rect[]
  /** Change-detection tuning. */
  diff?: DiffOptions
  /** Copy RGBA buffer on push (default true for mutation safety). Set false for zero-copy transfer when caller hands over a fresh buffer. */
  copyOnPush?: boolean
}

export interface SettleOptions {
  /** Only accept a changed frame captured strictly after this timestamp (same clock as push). */
  afterCapturedAt: number
  /** Maximum time to wait before returning undefined (ms, default 1500). */
  timeoutMs?: number
}

export interface CropResult {
  pixels: Pixels
  rect: Rect
  sourceWidth: number
  sourceHeight: number
}

export interface DiffResult {
  rect: Rect
  areaRatio: number
  structural: boolean
  commitBaseline: () => void
}

export interface FrameDiffer {
  readonly hasBaseline: boolean
  usesGrid(width: number, height: number): boolean
  compute(input: Pixels): DiffResult | undefined
  reset(): void
}

export const STREAM_DEFAULTS = {
  maxFps: 5,
  activeHoldMs: 2000,
  salienceAreaRatio: 0.05,
  gridCols: 256,
  gridRows: 144,
  channelThreshold: 12,
  minChangedCells: 6,
} as const
