import type { Car } from '../game/drive.ts'
import { clamp, mix } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'
import { toCar, type Frame } from './protocol.ts'

const moving = (frame: Frame) => frame.stage === 'running' || frame.stage === 'finished'
const leadLimit = 0.22

// A Cast message is a timestamped sample, not a draw command. Use race time
// for interpolation even when the route delivers several messages at once.
// Run the TV clock near the fastest recent path. A late message must never
// move it backwards, and a faster path is followed gradually, not in jumps.
export class RacePlayback {
  private samples: Frame[] = []
  private offset = 0
  private previous = 0
  private received = 0
  private delay = 0.05
  time = 0
  cars: Car[] = []

  push(frame: Frame, now: number) {
    const old = this.samples[this.samples.length - 1]
    const gap = old && frame.time - old.time
    if (
      !old ||
      !moving(old) ||
      !moving(frame) ||
      gap < 0 ||
      gap > 0.65 ||
      now - this.received > 750 ||
      frame.cars.length !== old.cars.length ||
      frame.cars.some((c, i) => c.paint !== old.cars[i].paint)
    ) {
      this.cars = frame.cars.map(toCar)
      this.time = frame.time
      this.previous = now
      this.received = now
      this.offset = frame.time - now * 0.001
      this.delay = 0.05
      this.samples = [frame]
      return
    }
    if (!gap) {
      this.samples[this.samples.length - 1] = frame
      return
    }
    const elapsed = (now - this.received) * 0.001
    this.received = now
    this.offset = Math.max(frame.time - now * 0.001, this.offset - elapsed * 0.005)
    this.delay = mix(this.delay, clamp(gap, 0.035, 0.095), 0.12)
    this.samples.push(frame)
    if (this.samples.length > 12) this.samples.shift()
  }

  draw(now: number, track: Track) {
    const samples = this.samples
    const newest = samples[samples.length - 1]
    if (!newest || !moving(newest)) return
    const dt = Math.max(0, (now - this.previous) * 0.001)
    if (!dt) return
    this.previous = now
    const target = now * 0.001 + this.offset - this.delay
    const expected = this.time + dt
    const correction = clamp((target - expected) * 1.8, -0.08, 0.12)
    this.time = Math.min(newest.time + leadLimit, expected + dt * correction)
    while (samples.length > 2 && samples[1].time <= this.time) samples.shift()
    const a = samples[0]
    const b = samples[1] || a
    const t = b === a ? 1 : clamp((this.time - a.time) / (b.time - a.time))
    const ahead = clamp(this.time - b.time, 0, leadLimit)
    const edge = track.info.width + 0.87
    for (let i = 0; i < this.cars.length; i++) {
      const from = a.cars[i],
        to = b.cars[i],
        c = this.cars[i]
      if (newest.cars[i].finish) {
        Object.assign(c, newest.cars[i])
        continue
      }
      let s = mix(from.s, to.s, t)
      let x = mix(from.x, to.x, t)
      if (ahead > 0) {
        // Match the road-relative motion of the phone through short gaps.
        // Predictions are visual only. Never invent a winner or coast forever.
        const travel = Math.max(0, to.speed + 0.5 * to.accel * ahead) * ahead
        const curve = track.near(to.s).curve
        s += (travel * Math.cos(to.yaw)) / (1 - curve * to.x)
        x = clamp(x + travel * Math.sin(to.yaw), -edge, edge)
      }
      c.s = Math.max(c.s, s)
      c.x = x
      c.speed = mix(from.speed, to.speed, t)
      c.steer = mix(from.steer, to.steer, t)
      c.accel = mix(from.accel, to.accel, t)
      c.roll = mix(from.roll, to.roll, t)
      c.yaw = mix(from.yaw, to.yaw, t)
      c.slip = mix(from.slip, to.slip, t)
      c.braking = t < 0.5 ? from.braking : to.braking
    }
  }
}
