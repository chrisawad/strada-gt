export type TVStats = { fps: number; updates: number; view: '3D' | 'Light' }

// Measure whole animation frames, including GPU and compositor delays.
// Give a newly created scene time to load. Drop resolution before changing
// renderer, and never oscillate between renderers during the same race.
export class TVPerformance {
  private warmed = false
  private start = 0
  private frames = 0
  private updates = 0
  private stalls = 0
  private last = 0
  private slow = 0
  level = 0
  stats?: TVStats

  reset() {
    this.warmed = false
    this.start = this.last = this.frames = this.updates = this.stalls = this.slow = 0
  }

  receive() {
    if (this.start) this.updates++
  }

  frame(now: number, webgl: boolean) {
    // Shader compilation and the first texture upload happen on the first
    // draw. Neither measures the cost of the next frame.
    if (!this.warmed) {
      this.warmed = true
      return false
    }
    if (!this.start) {
      this.start = this.last = now
      return false
    }
    this.frames++
    if (now - this.last > 46) this.stalls++
    this.last = now
    const duration = now - this.start
    // A full second keeps regular 20 Hz snapshots from being rounded up
    // just because one extra packet landed at the edge of a short window.
    if (duration < 999) return false
    const fps = Math.round((1000 * this.frames) / duration)
    this.stats = { fps, updates: Math.round((1000 * this.updates) / duration), view: webgl ? '3D' : 'Light' }
    const slow = fps < 26 || this.stalls > 0.18 * this.frames
    this.slow = slow ? this.slow + 1 : 0
    this.frames = this.updates = this.stalls = 0
    this.start = now
    if (this.level >= 3) return false
    if (fps < 18 || this.slow >= 2 || (this.level === 0 && webgl && fps < 38)) {
      this.level = webgl ? this.level + 1 : 3
      this.slow = 0
      return true
    }
    return false
  }
}
