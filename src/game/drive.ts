import { clamp, damp, delta, mix } from './math.ts'
import type { Track } from './tracks.ts'

export const hz = 60
export const step = 1 / hz
export type Controls = { steer: number; throttle: number; brake: number; handbrake: boolean; horn?: boolean }
export const neutral = (): Controls => ({ steer: 0, throttle: 0, brake: 0, handbrake: false })
export const hornBit = 1 << 25
export const handling = 2
const assistance = 0.42

export const paints = ['#075fff', '#ff3824', '#ffd220', '#f3f3ee', '#1bc79a', '#a275fd', '#fa6011', '#28d9fc']
export const paintNames = ['Cobalt', 'Rosso', 'Solar', 'Pearl', 'Jade', 'Iris', 'Ember', 'Glacier']
export const difficulties = ['Rookie', 'Sport', 'Pro'] as const
export type Difficulty = (typeof difficulties)[number]
export const views = ['Chase', 'Close', 'Hood'] as const
export type CameraMode = (typeof views)[number]

export function makeCar(grid: number, name: string, paint: number, solo = false) {
  return {
    name,
    paint,
    s: solo ? -5 : -6 - 7 * grid,
    x: solo ? 0 : grid % 2 === 0 ? 2.35 : -2.35,
    speed: 0,
    yaw: 0,
    steer: 0,
    slip: 0,
    accel: 0,
    roll: 0,
    gear: 1,
    rpm: 1050,
    shift: 0,
    hit: 0,
    skid: 0,
    drafting: 0,
    braking: false,
    ticks: 0,
    finish: 0,
    laps: [] as number[],
  }
}
export type Car = ReturnType<typeof makeCar>
export const cloneCar = (c: Car): Car => ({ ...c, laps: [...c.laps] })
export const topGearSpeeds = [0, 20, 31, 43, 55, 66, 77, 87]

// Four bytes per sample. Quantize before local integration so a host can
// replay steering, pedal and handbrake inputs to compute the same race time.
export function packInput(u: Controls) {
  return (
    Math.round(clamp(u.steer, -1, 1) * 127) +
    127 +
    Math.round(clamp(u.throttle) * 255) * 256 +
    Math.round(clamp(u.brake) * 255) * 65536 +
    (u.handbrake ? 16777216 : 0) +
    (u.horn ? hornBit : 0)
  )
}
export function unpackInput(bits: number): Controls {
  return {
    steer: ((bits & 255) - 127) / 127,
    throttle: ((bits >> 8) & 255) / 255,
    brake: ((bits >> 16) & 255) / 255,
    handbrake: (bits & 16777216) !== 0,
    horn: (bits & hornBit) !== 0,
  }
}
export const isInput = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 2 ** 26 && (n & 255) < 255

// The car lives in the road's moving reference frame. s is distance along
// the centreline, x is signed offset to the right, yaw is relative heading.
// A grip limit and a speed-dependent steering ratio permit understeer.
// The restoring torque helps a short button press settle back into line.
export function drive(
  c: Car,
  u: Controls,
  track: Track,
  totalLaps: number,
  assist: boolean,
  model = handling,
) {
  if (c.finish) return
  const f = track.near(c.s)
  const width = track.info.width
  const onDirt = Math.abs(c.x) > width - 0.15
  const v = c.speed
  // Only recordings made before the handling update use the old steering.
  const classic = model === 1
  const response = Math.abs(u.steer) < 0.05 ? 16 : c.steer * u.steer < 0 ? 20 : 10.6
  c.steer = damp(c.steer, u.steer, classic ? (Math.abs(u.steer) < 0.1 ? 11 : 7.7) : response, step)
  c.hit = Math.max(0, c.hit - step * 2.6)
  c.shift = Math.max(0, c.shift - step)
  c.braking = u.brake > 0.16 || u.handbrake
  if (c.shift === 0) {
    if (c.gear < 7 && v > topGearSpeeds[c.gear] * 0.965) {
      c.gear++
      c.shift = 0.145
    } else if (c.gear > 1 && v < topGearSpeeds[c.gear - 1] * 0.79) {
      c.gear--
      c.shift = 0.11
    }
  }
  const revs = v / topGearSpeeds[c.gear]
  c.rpm = damp(c.rpm, clamp(revs * 8420 + u.throttle * 560, 1050 + u.throttle * 2100, 8680), 18, step)
  const oversteer = u.handbrake && v > 10
  const sliding = !classic && oversteer && Math.abs(c.steer) > 0.08 && u.brake < 0.1
  // Trail the throttle in a slide. The service brake always cuts the throttle.
  const gas = sliding ? u.throttle * 0.42 : c.braking || (!classic && u.brake > 0.04) ? 0 : u.throttle
  const force = (c.shift > 0 ? 0.16 : 1) * gas * (10.65 - 0.075 * v) * (1 - 0.19 * Math.pow(revs - 0.74, 2))
  const drag = 0.57 + 0.00081 * v * v + (1 - gas) * 0.88 + (onDirt ? v * 0.296 + 1.6 : 0)
  const accel =
    force -
    drag -
    9.81 * f.slope -
    (classic ? 17.8 : 19.5) * u.brake -
    (u.handbrake ? 7 : 0) +
    c.drafting * gas * (1.4 + v * 0.025)
  c.speed = v === 0 && gas === 0 ? 0 : clamp(v + accel * step, 0, 86)
  c.accel = damp(c.accel, accel, 7, step)

  const grip = (onDirt ? 15.5 : 23.5) + Math.min(5, v * v * 0.0011)
  const bend = f.curve / (1 - f.curve * c.x)
  const centrifugal = bend * v * v + f.bank * 9.81
  const steerPower = clamp(v / 15) * Math.min(grip, 10 + 0.31 * v)
  const input = c.steer * steerPower * (sliding ? 1.18 : 1)
  const follow = classic ? (assist ? 0.74 : 0.47) : assist ? assistance : 0
  const cornering = clamp(input + follow * centrifugal, -grip, grip)
  const sideAccel = cornering - centrifugal - (onDirt ? Math.sign(c.x) * 0.52 : 0)
  // Lifting the handbrake restores normal damping. Countersteering catches
  // the tail more quickly than simply letting go of the steering button.
  const returning = classic ? (assist ? 2.9 : 2.1) : sliding ? 1.95 : c.yaw * u.steer < 0 ? 4.8 : 2.9
  c.yaw = clamp(c.yaw + (sideAccel / Math.max(8, v) - returning * c.yaw) * step, -0.47, 0.47)
  c.slip = damp(c.slip, oversteer ? c.steer * 0.44 : (input / grip) * 0.051, oversteer ? 5.4 : 6.8, step)
  c.roll = damp(c.roll, cornering / grip, 6, step)
  c.skid = damp(
    c.skid,
    clamp(
      (Math.abs(input + follow * centrifugal) / grip - 0.91) * 2 + (oversteer ? 0.95 : 0) + u.brake * 0.32,
    ) * clamp(v / 12),
    10,
    step,
  )
  const before = c.s
  c.s += (step * c.speed * Math.cos(c.yaw)) / (1 - f.curve * c.x)
  c.x += step * c.speed * Math.sin(c.yaw)
  const edge = width + 0.87
  if (Math.abs(c.x) > edge) {
    const side = Math.sign(c.x)
    c.x = side * edge
    const impact = Math.abs(v * Math.sin(c.yaw))
    if (c.hit <= 0) {
      c.speed *= clamp(0.82 - impact * 0.022, 0.52, 0.88)
      c.hit = clamp(0.22 + impact * 0.095, 0.22, 1)
    }
    c.yaw = -side * clamp(0.075 + impact * 0.007, 0.07, 0.23)
    c.slip *= 0.3
  }
  const line = (c.laps.length + 1) * track.length
  if (c.s >= line) {
    const end = (c.ticks + clamp((line - before) / (c.s - before))) * step
    c.laps.push(end)
    if (c.laps.length === totalLaps) c.finish = end
  }
  c.ticks++
}

// Interpolate the times at which the recorded car crossed the current
// distance. A live difference keeps the ghost useful even when it is behind.
export function replayClock(track: Track, tape: number[], assist: boolean, model = handling) {
  const car = makeCar(0, 'Best lap', 0, true)
  const positions = new Float64Array(tape.length + 1)
  positions[0] = car.s
  for (let i = 0; i < tape.length; i++) {
    drive(car, unpackInput(tape[i]), track, 1, assist, model)
    positions[i + 1] = car.s
  }
  if (!car.finish) return null
  return (distance: number) => {
    if (distance >= track.length) return car.finish
    let lo = 0,
      hi = tape.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1
      if (positions[mid] < distance) lo = mid
      else hi = mid
    }
    return (lo + clamp((distance - positions[lo]) / Math.max(1e-10, positions[hi] - positions[lo]))) * step
  }
}

export function rankCars(a: Car, b: Car) {
  if (a.finish && b.finish) return a.finish - b.finish
  if (a.finish || b.finish) return a.finish ? -1 : 1
  return b.s - a.s
}

export function aheadLimit(track: Track, s: number, grip: number, vmax: number) {
  let target = vmax
  let distance = 0
  let curve = 0
  for (let i = 0; i < 225; i += 8) {
    const k = track.near(s + i).curve
    const cap = Math.sqrt(grip / Math.max(0.0002, Math.abs(k)) + Math.max(0, i - 16) * 29)
    if (cap < target) {
      target = cap
      distance = i
      curve = k
    }
  }
  return { speed: target, distance, curve }
}

export function botInput(c: Car, track: Track, cars: Car[], skill: number, lane: number): Controls {
  const v = c.speed
  const f = track.near(c.s)
  const future = track.near(c.s + v * 0.27)
  const look = aheadLimit(track, c.s + 6, 10.5 + skill * 28, 47 + skill * 33)
  let target = look.speed
  let goal = lane + Math.sin(c.s * 0.014 + 2 * lane) * 0.75 + clamp(future.curve * 180, -1.75, 1.75)
  for (const other of cars) {
    if (other === c || other.finish) continue
    const gap = delta(other.s - c.s, track.length)
    if (gap > 0 && gap < 34 && Math.abs(other.x - c.x) < 2.8) {
      const side = other.x > 2 ? -1 : other.x < -2 ? 1 : other.x < c.x ? 1 : -1
      goal = mix(goal, other.x + side * 3.4, clamp((34 - gap) / 19))
      if (gap < 9 && Math.abs(other.x - c.x) < 2.1) target = Math.min(target, other.speed - 0.7)
    }
    if (Math.abs(gap) < 5 && Math.abs(other.x - goal) < 2.3) goal = other.x + (other.x < c.x ? 2.6 : -2.6)
  }
  goal = clamp(goal, -track.info.width + 1.2, track.info.width - 1.2)
  const curve = mix(f.curve, future.curve, 0.6)
  const steer = clamp(
    (goal - c.x) * 0.22 -
      c.yaw * Math.max(6, v * 0.31) +
      ((1 - assistance) * curve * v * v) / (10 + 0.31 * v),
    -1,
    1,
  )
  return {
    steer,
    throttle: clamp((target - v) * 0.4 + 0.31) * clamp(0.68 + 0.32 * skill + 0.16 * clamp(v / 60)),
    brake: clamp((v - target) * 0.22),
    handbrake: false,
  }
}

export function contacts(cars: Car[], track: Track) {
  for (const c of cars) {
    const drafting =
      c.speed > 22 &&
      cars.some((o) => {
        const lead = delta(o.s - c.s, track.length)
        return !o.finish && lead > 4.5 && lead < 34 && Math.abs(o.x - c.x) < 1.65
      })
    c.drafting = damp(c.drafting, drafting ? 1 : 0, drafting ? 2.8 : 1.45, step)
  }
  for (let i = 0; i < cars.length; i++)
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i],
        b = cars[j]
      // A car that never launched becomes non-contact when the field laps it.
      if (a.finish || b.finish || (a.speed === 0 && a.s < 0) || (b.speed === 0 && b.s < 0)) continue
      const gap = delta(a.s - b.s, track.length)
      const dx = a.x - b.x
      if (Math.abs(gap) >= 4.42 || Math.abs(dx) >= 2.04) continue
      const front = gap > 0 ? a : b,
        rear = gap > 0 ? b : a
      const closing = rear.speed - front.speed
      const side = dx >= 0 ? 1 : -1
      if (Math.abs(gap) > 3.65 && closing > 0 && Math.abs(dx) < 1.8) {
        const change = Math.min(closing * 0.64, 18)
        rear.speed -= change
        front.speed = Math.min(84, front.speed + change * 0.77)
        rear.yaw += (rear.x >= front.x ? 1 : -1) * 0.05
        if (closing > 2.5) rear.hit = front.hit = Math.min(0.85, 0.26 + closing * 0.045)
      } else {
        const overlap = 2.04 - Math.abs(dx)
        const edge = track.info.width + 0.87
        a.x = clamp(a.x + side * overlap * 0.5, -edge, edge)
        b.x = clamp(b.x - side * overlap * 0.5, -edge, edge)
        if ((a.yaw - b.yaw) * side < 0) {
          const bump = clamp(Math.abs(a.yaw - b.yaw), 0.025, 0.16)
          a.yaw += side * bump * 0.79
          b.yaw -= side * bump * 0.79
          if (bump > 0.09) a.hit = b.hit = 0.42
        }
      }
    }
}

export function grid(name: string, paint: number) {
  const others = paints.map((_, i) => i).filter((i) => i !== paint)
  const cars = ['Sofia', 'Lucas', 'Mika', 'Alex', 'Nico'].map((n, i) => makeCar(i, n, others[i]))
  return [...cars, makeCar(5, name, paint)]
}
export function stepPack(
  cars: Car[],
  player: Car,
  u: Controls,
  track: Track,
  laps: number,
  assist: boolean,
  difficulty: Difficulty,
) {
  const base = [0.018, 0.39, 0.85][difficulties.indexOf(difficulty)]
  const inputs = cars.map((c, i) =>
    c === player
      ? u
      : botInput(
          c,
          track,
          cars,
          base + [0.11, 0.022, 0.08, -0.03, 0.05][i],
          [1.35, -1.6, 2.3, -2.15, 0.1][i],
        ),
  )
  cars.forEach((c, i) => drive(c, inputs[i], track, laps, c === player ? assist : true))
  contacts(cars, track)
}
