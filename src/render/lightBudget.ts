const limits = [360000, 230400, 147456]
const interval = 1 / 30

// Pace the picture only. The main loop still samples input, advances all
// simulation ticks and sends the TV and other drivers their normal updates.
export class LightBudget {
  private tier = 0
  private elapsed = 0
  private window = 0
  private frames = 0
  private stable = 0

  get sparse() {
    return this.tier === limits.length - 1
  }

  size(w: number, h: number) {
    // Deliberately ignore devicePixelRatio. The dashboard and controls are
    // separate DOM elements and retain their native resolution.
    const scale = Math.min(1, Math.sqrt(limits[this.tier] / (w * h)))
    return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) }
  }

  paint(dt: number) {
    // First frame and paused photos must draw immediately.
    if (dt <= 0) {
      this.elapsed = 0
      return true
    }
    this.elapsed += dt
    // Count even very slow frames, but limit the effect of a single stall.
    this.window += Math.min(dt, 0.1)
    if (this.elapsed < interval - 0.001) return false
    // Carry a partial frame over a missed refresh. Drop any backlog after
    // a longer stall so we never rush to paint a burst of catch-up frames.
    this.elapsed = this.elapsed >= 2 * interval - 0.001 ? 0 : Math.max(0, this.elapsed - interval)
    this.frames++
    if (this.window >= 1.5) {
      const rate = this.frames / this.window
      this.stable = rate >= 29 ? this.stable + 1 : 0
      if (rate < 25) this.tier = Math.min(limits.length - 1, this.tier + 1)
      else if (this.stable >= 6) {
        this.tier = Math.max(0, this.tier - 1)
        this.stable = 0
      }
      this.frames = this.window = 0
    }
    return true
  }
}
