export type TVSize = { width: number; height: number }
export type LightReason = 'unavailable' | 'failed' | 'lost' | 'slow'
export type TVPicture = TVSize & {
  surfaceWidth: number
  surfaceHeight: number
  reason?: LightReason
}
export type TVStats = { fps: number; updates: number; view: '3D' | 'Light'; picture?: TVPicture }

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
}

// Measure completed animation intervals. A 30 Hz receiver can be perfectly
// smooth at its ceiling, so test the next size instead of requiring 60 Hz.
// One controller lasts for one layout, even across pauses and packet gaps.
export class TVPerformance {
  private warmed = false
  private start = 0
  private frames = 0
  private updates = 0
  private stalls = 0
  private last = 0
  private slow = 0
  private stable = 0
  private healthy = 0
  private trial = 0
  private position: number
  private sizes: TVSize[]
  private top: number
  private failures = new Map<number, number>()
  private retry = new Map<number, number>()
  readonly layout: TVLayout
  stats?: TVStats

  constructor(layout: TVLayout) {
    this.layout = layout
    this.sizes = resolutions(layout.surface, layout.limit)
    // A second scene render for wet roads is the last optional upgrade.
    this.top = this.sizes.length - 1 + Number(layout.webgl && layout.seats === 1 && layout.reflections)
    this.position = Math.min(this.sizes.length - 1, layout.seats === 1 ? 2 : 1)
  }

  get size() {
    return this.sizes[Math.min(this.position, this.sizes.length - 1)]
  }

  get reflections() {
    return this.position === this.sizes.length
  }

  // Keep the last racing stats visible in the phone's pause menu. Never
  // base a quality decision on hidden, paused or loading frames.
  reset() {
    this.warmed = false
    this.start = this.last = this.frames = this.updates = this.stalls = this.slow = this.stable = 0
  }

  receive() {
    if (this.start) this.updates++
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
    if (now - this.last > 46) this.stalls++
    this.last = now
    const duration = now - this.start
    if (duration < 999) return
    const fps = Math.round((1000 * this.frames) / duration)
    const { webgl, seats } = this.layout
    this.stats = { fps, updates: Math.round((1000 * this.updates) / duration), view: webgl ? '3D' : 'Light' }
    const late = this.stalls / this.frames
    // An isolated pause can drag a whole window below 18 fps. Only cut
    // immediately if multiple frames arrived late in that window.
    const severe = fps < 18 && this.stalls >= 2
    this.frames = this.updates = this.stalls = 0
    this.start = now
    this.slow = fps < 27 || late > 0.16 ? this.slow + 1 : 0
    // A nominal 30 Hz display can deliver a very even 28 Hz. Let it probe
    // higher too. Sporadic late frames still break the upgrade streak.
    this.stable = fps >= 28 && late <= 0.06 ? this.stable + 1 : 0

    if (severe || this.slow >= 2) {
      this.slow = this.stable = 0
      if (!this.position) return webgl ? 'fallback' : undefined
      // Discard an expensive trial quickly. Back off that particular size
      // without preventing recovery through the less expensive sizes.
      if (this.trial > 0) {
        const misses = (this.failures.get(this.position) ?? 0) + 1
        this.failures.set(this.position, misses)
        if (misses >= 2) this.top = this.position - 1
      }
      this.retry.set(this.position, this.healthy + (this.trial > 0 ? 24 : 5))
      this.position--
      this.trial = 0
      return 'resize'
    }

    if (this.stable) this.healthy++
    if (this.trial > 0) this.trial--
    const retry = this.retry.get(this.position + 1) ?? 0
    const needed = seats === 1 ? 3 : seats === 2 ? 4 : 6
    if (this.position < this.top && this.healthy >= retry && this.stable >= needed) {
      this.position++
      this.stable = 0
      this.trial = 4
      return 'resize'
    }
  }
}
