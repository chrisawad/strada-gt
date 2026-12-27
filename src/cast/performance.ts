export type TVSize = { width: number; height: number }
export const tvGraphics = ['Auto', '3D', 'Light'] as const
export type TVGraphics = (typeof tvGraphics)[number]
export const readGraphics = (value: unknown): TVGraphics =>
  value === '3D' || value === 'Light' ? value : 'Auto'
export type LightReason = 'unavailable' | 'failed' | 'lost' | 'slow' | 'remembered' | 'software'
export type TVPicture = TVSize & {
  surfaceWidth: number
  surfaceHeight: number
  reason?: LightReason
  last3D?: { fps: number; height: number }
}
export type TVStats = {
  fps: number
  updates: number
  view: '3D' | 'Light'
  picture?: TVPicture
  measuring?: boolean
}

// The Cast graphics surface can be smaller than the panel or its video
// decoder. CSS pixels alone also undercount a high-density receiver.
export function surfacePixels(width: number, height: number, density: number): TVSize {
  const ratio = Number.isFinite(density) && density > 0 ? density : 1
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

// Fit the whole canvas, including all seats, into both GPU limits and pixel
// budgets. Keep the exact aspect ratio on non-widescreen and rotated displays.
export function resolutions(surface: TVSize, limit = surface): TVSize[] {
  const { width, height } = surface
  const max = Math.min(1, limit.width / width, limit.height / height, 4096 / Math.max(width, height))
  const sizes: TVSize[] = []
  for (const lines of [360, 540, 720, 900, 1080, 1440, 1800, 2160]) {
    const scale = Math.min(max, (lines * 4) / (3 * Math.sqrt(width * height)))
    sizes.push({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    })
    if (scale === max) break
  }
  return sizes
}

export type TVLayout = {
  surface: TVSize
  limit?: TVSize
  seats: number
  webgl: boolean
  reflections: boolean
  keep3D?: boolean
  software?: boolean
  start?: TVSize
}

type Level = {
  size: TVSize
  retry: number
  failures: number
  intermediate?: boolean
  reflections?: boolean
}

const level = (size: TVSize): Level => ({ size, retry: 0, failures: 0 })
const midpoint = (lower: TVSize, upper: TVSize): TVSize => ({
  width: Math.round((lower.width + upper.width) / 2),
  height: Math.round((lower.height + upper.height) / 2),
})

// Measure completed animation intervals. A 30 Hz receiver can be perfectly
// smooth at its ceiling, so test the next size instead of requiring 60 Hz.
// One controller lasts for one layout, even across pauses and packet gaps.
export class TVPerformance {
  private warmed = false
  private starting = true
  private start = 0
  private frames = 0
  private updates = 0
  private stalls = 0
  private overrun = 0
  private hitch = 0
  private last = 0
  private slow = 0
  private stable = 0
  private holding = 0
  private healthy = 0
  private trial = 0
  private position: number
  private levels: Level[]
  readonly layout: TVLayout
  stats?: TVStats
  proven?: TVSize

  constructor(layout: TVLayout) {
    this.layout = layout
    this.levels = resolutions(layout.surface, layout.limit).map(level)
    this.position = Math.min(this.levels.length - 1, layout.seats === 1 ? 2 : 1)
    if (layout.software) this.position = 0
    else if (layout.start) this.restore(layout.start)
    // A second scene render for wet roads is the last optional upgrade.
    if (layout.webgl && layout.seats === 1 && layout.reflections)
      this.levels.push({ ...level(this.levels[this.levels.length - 1].size), reflections: true })
  }

  // A stored measurement may come from an older build or GPU. Never
  // allocate an arbitrary size from storage or bypass the current limits.
  private restore(start: TVSize) {
    const matches = (size: TVSize) => start.width === size.width && start.height === size.height
    for (const [i, { size }] of this.levels.entries()) {
      if (matches(size)) {
        this.position = i
        return
      }
      if (!i || this.layout.webgl) continue
      const between = midpoint(this.levels[i - 1].size, size)
      if (matches(between)) {
        this.levels.splice(i, 0, { ...level(between), intermediate: true })
        this.position = i
        return
      }
    }
  }

  get size() {
    return this.levels[this.position].size
  }

  get reflections() {
    return !!this.levels[this.position].reflections
  }

  // Keep the last racing stats visible in the phone's pause menu. Never
  // base a quality decision on hidden, paused or loading frames.
  reset() {
    this.warmed = false
    this.start = this.last = this.frames = this.updates = this.stalls = this.overrun = this.hitch = 0
    this.slow = this.stable = this.holding = 0
  }

  receive() {
    if (this.start) this.updates++
  }

  private stepDown() {
    const current = this.levels[this.position]
    const lower = this.levels[--this.position]
    const failed = this.trial > 0
    this.trial = 0
    current.retry = this.healthy + (failed ? 24 : 5)
    if (!failed) return
    if (++current.failures >= 2) {
      this.levels.length = this.position + 1
      return
    }
    // 540p to 720p adds 78% more pixels. If that proves too costly in
    // Light, try a smaller increase while the original size cools down.
    // Insert at most one step per gap and keep the original retry deadline.
    if (this.layout.webgl || lower.intermediate || current.intermediate) return
    if (current.size.height < lower.size.height * 1.15) return
    const size = midpoint(lower.size, current.size)
    this.levels.splice(this.position + 1, 0, { ...level(size), intermediate: true, retry: this.healthy + 5 })
  }

  frame(now: number): 'resize' | 'fallback' | undefined {
    if (!this.warmed) {
      this.warmed = true
      return
    }
    if (!this.start) {
      this.start = this.last = now
      return
    }
    this.frames++
    const gap = now - this.last
    if (gap > 46) this.stalls++
    this.overrun += Math.max(0, gap - 36)
    this.hitch += Math.max(0, gap - 51)
    this.last = now
    const duration = now - this.start
    const { webgl, seats } = this.layout
    // During the first few paints, catch a consistently overwhelmed 3D
    // renderer before the countdown ends. A single compile hitch cannot
    // trigger this. Once settled, always use full windows for decisions.
    const quick =
      webgl &&
      this.starting &&
      (this.position > 0 || this.frames * 1000 < duration * 18) &&
      duration >= 280 &&
      this.frames >= 4 &&
      this.stalls >= 0.8 * this.frames &&
      this.frames * 1000 <= duration * 20
    if (duration < 999 && !quick) return
    if (!quick || !this.position) this.starting = false
    const fps = Math.round((1000 * this.frames) / duration)
    this.stats = { fps, updates: Math.round((1000 * this.updates) / duration), view: webgl ? '3D' : 'Light' }
    const late = this.stalls / this.frames
    // Measure how much time was actually lost over a 28 Hz frame budget.
    // A couple of three-refresh frames at 60 Hz can coexist with 33 fps.
    // A lengthy hitch or persistent judder should still block an upgrade.
    const smooth = fps >= 28 && this.overrun / duration <= 0.05
    // At the smallest 3D size, a steady 24 fps is playable even when a
    // 60 Hz display alternates between two and three refreshes. Don't let
    // the same average hide repeated long freezes or justify an upgrade.
    const hold3D = webgl && this.position === 0 && fps >= 24 && this.hitch / duration <= 0.03
    // An isolated pause can drag a whole window below 18 fps. Only cut
    // immediately if multiple frames arrived late in that window.
    const severe = fps < 18 && this.stalls >= 2
    this.frames = this.updates = this.stalls = this.overrun = this.hitch = 0
    this.start = now
    this.slow = !hold3D && (fps < 27 || late > 0.16) ? this.slow + 1 : 0
    this.stable = smooth ? this.stable + 1 : 0
    this.holding = hold3D ? this.holding + 1 : 0

    if (quick || severe || this.slow >= 2) {
      this.slow = this.stable = this.holding = 0
      if (!this.position) return webgl && !this.layout.keep3D ? 'fallback' : undefined
      this.stepDown()
      return 'resize'
    }

    if (this.stable) this.healthy++
    if (this.trial > 0) this.trial--
    const next = this.levels[this.position + 1]
    const needed = seats === 1 ? 3 : seats === 2 ? 4 : 6
    if (this.stable >= needed || this.holding >= needed) this.proven = this.size
    if (next && this.healthy >= next.retry && this.stable >= needed) {
      this.position++
      this.stable = this.holding = 0
      this.trial = 4
      return 'resize'
    }
  }
}
