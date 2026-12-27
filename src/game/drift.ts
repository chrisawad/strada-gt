import { step, type Car } from './drive.ts'
import { clamp } from './math.ts'

// The harbor challenge is personal. Score from the fixed-step slide, never
// from pointer events, frame rate or the cooldown animation.
export class DriftScore {
  private points = 0
  private direction = 0
  private timeLeft = 0
  private held = 0
  private multiplier = 1

  tick(car: Car, width: number) {
    this.timeLeft -= step
    const clean = car.hit <= 0 && Math.abs(car.x) <= width
    if (!clean || this.timeLeft <= 0) {
      this.direction = this.held = 0
      this.multiplier = 1
      this.timeLeft = 0
    }
    // Steering alone gives at most .06 radians of slip. A tap that never
    // breaks traction, or a wall impact, cannot count as a linked drift.
    const angle = Math.abs(car.slip)
    if (!clean || angle < 0.12 || car.speed < 11 || car.skid < 0.28 || car.s < 0) return
    const side = Math.sign(car.slip)
    if (side !== this.direction) {
      if (this.held > 0.32) this.multiplier = Math.min(5, this.multiplier + 1)
      this.held = 0
      this.direction = side
    }
    this.timeLeft = 2.4
    this.held += step
    this.points += step * car.speed * clamp((angle - 0.08) / 0.38) * 5 * this.multiplier
  }
  get reading() {
    return { points: Math.floor(this.points), multiplier: this.multiplier, active: this.timeLeft > 2 }
  }
}
