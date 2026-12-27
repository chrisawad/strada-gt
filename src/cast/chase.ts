import type { Car } from '../game/drive.ts'
import { clamp, damp, delta, TAU } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'

const distance = 6.6
const lookAhead = 12
type Spring = { bearing: number; x: number; time: number; s: number }

// Match the 3D chase view in the horizontal plane. A separate spring per
// driver follows the car through a bend, even if the seat layout changes.
export class LightChase {
  private springs: Spring[] = []

  view(track: Track, car: Car, time: number, results = false) {
    const frame = track.sample(car.s, car.x)
    const { heading } = frame
    if (results) return { frame, heading, side: 0, back: distance, yaw: car.yaw + car.slip }
    const target = heading + (car.yaw + 0.42 * car.slip) * 0.26
    let spring = this.springs[car.paint]
    if (
      !spring ||
      time < spring.time ||
      time - spring.time > 0.3 ||
      Math.abs(spring.x - car.x) > 4.5 ||
      Math.abs(delta(car.s - spring.s, track.length)) > 24
    ) {
      spring = this.springs[car.paint] = { bearing: target, x: car.x, time, s: car.s }
    }
    const dt = time - spring.time
    spring.bearing += delta(target - spring.bearing, TAU) * (1 - Math.exp(-10 * dt))
    spring.x = damp(spring.x, car.x, 9, dt)
    spring.time = time
    spring.s = car.s

    // The camera sits behind the car along the spring bearing, but points
    // partway into the next corner. Project the car and road from that same
    // eye so lane changes and countersteering don't slide the car sideways.
    const follow = clamp(delta(spring.bearing - heading, TAU), -0.26, 0.26)
    const lateral = -distance * Math.sin(follow) + (spring.x - car.x) * 0.34
    const forward = distance * Math.cos(follow)
    const lead = delta(track.sample(car.s + 13).heading - heading, TAU)
    const steer = (car.yaw + 0.25 * car.slip) * 0.29 + lead * 0.27
    const aim = Math.atan2(lookAhead * Math.sin(steer) - lateral, lookAhead * Math.cos(steer) + forward)
    const side = -lateral * Math.cos(aim) - forward * Math.sin(aim)
    const back = forward * Math.cos(aim) - lateral * Math.sin(aim)
    const yaw = car.yaw + car.slip + Math.atan2(lateral, forward) + car.steer * 0.03 * clamp(car.speed / 12)
    return { frame, heading: heading + aim, side, back, yaw }
  }
}
