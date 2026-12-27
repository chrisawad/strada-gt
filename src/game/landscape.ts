// Some tablets are naturally landscape, so use the screen angle rather than
// assuming beta is always the steering axis. Ignore nearly flat phones, where
// a small wobble makes the direction of gravity in the screen plane unstable.
export function turnedToPortrait(beta: number, gamma: number, landscape: number) {
  const rad = Math.PI / 180
  const x = Math.sin(gamma * rad) * Math.cos(beta * rad)
  const y = Math.sin(beta * rad)
  const across = Math.abs(landscape % 180 ? y : x)
  const along = Math.abs(landscape % 180 ? x : y)
  return across >= 0.45 && along <= across * Math.tan(10 * rad)
}

export const screenAngle = () => window.screen.orientation?.angle ?? window.orientation ?? 0
type Lockable = ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> }

// Only engage after a landscape reading during a race. The same motion
// listener used for steering supplies the readings, including while locked.
export class Landscape {
  private surface: HTMLElement
  private wide = matchMedia('(orientation: landscape)')
  private api = window.screen.orientation as Lockable | undefined
  private held?: number
  private requested = false
  private timer = 0
  private upright = false
  constructor(surface: HTMLElement) {
    this.surface = surface
    this.api?.addEventListener('change', this.align)
    window.addEventListener('resize', this.align)
    document.addEventListener('fullscreenchange', this.fullscreen)
  }
  private lock() {
    if (!this.api?.lock || !this.api.unlock || this.requested) return
    this.requested = true
    try {
      void this.api.lock('landscape').catch(() => {
        this.requested = false
      })
    } catch {
      this.requested = false
    }
  }
  private fullscreen = () => {
    if (this.held !== undefined && document.fullscreenElement) this.lock()
  }
  // Some browsers can only lock in fullscreen, others cannot lock at all.
  // If the OS flips early, turn the playfield back and keep the original
  // steering axis until the player completes the turn or returns to level.
  private align = () => {
    if (this.held === undefined) return
    const actual = screenAngle()
    const turn = (this.held - actual + 360) % 360
    if (turn === 180) this.held = actual
    if (turn === 90 || turn === 270) {
      const direction = turn === 90 ? 'right' : 'left'
      if (this.surface.dataset.turn !== direction) this.surface.dataset.turn = direction
    } else if (this.surface.dataset.turn) delete this.surface.dataset.turn
  }
  sample(beta: number, gamma: number) {
    if (this.held === undefined) {
      if (!this.wide.matches || this.api?.type?.startsWith('portrait')) {
        this.upright = false
        return
      }
      if (turnedToPortrait(beta, gamma, screenAngle())) return
      this.held = screenAngle()
      this.lock()
    }
    this.align()
    this.upright = turnedToPortrait(beta, gamma, this.held)
    if (!this.upright) {
      clearTimeout(this.timer)
      this.timer = 0
    } else if (!this.timer) {
      this.timer = window.setTimeout(() => this.release(), 500)
    }
  }
  angle() {
    return this.held ?? screenAngle()
  }
  turning() {
    return this.upright
  }
  release() {
    clearTimeout(this.timer)
    this.timer = 0
    this.held = undefined
    delete this.surface.dataset.turn
    if (this.requested) {
      this.requested = false
      try {
        this.api?.unlock()
      } catch {
        // A hidden document may have lost the lock already.
      }
    }
  }
  dispose() {
    this.api?.removeEventListener('change', this.align)
    window.removeEventListener('resize', this.align)
    document.removeEventListener('fullscreenchange', this.fullscreen)
    this.release()
  }
}
