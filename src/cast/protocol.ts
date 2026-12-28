import { makeCar, nosPercent, type Car } from '../game/drive.ts'
import { isCircuit, type CircuitId } from '../game/tracks.ts'
import { validName, validPaint, validLaps } from '../game/profile.ts'
import type { Tile } from '../render/world.ts'

export const namespace = 'urn:x-cast:com.chrisawad.stradagt.v1'
export type Stage = 'home' | 'grid' | 'loading' | 'countdown' | 'running' | 'paused' | 'finished' | 'results'
export type Mode = 'Race' | 'Time trial' | 'Multiplayer'
export type DisplayCar = ReturnType<typeof publicCar>
export type View = {
  track: CircuitId
  mode: Mode
  laps: number
  stage: Stage
  units: 'km/h' | 'mph'
  cars: DisplayCar[]
  count: number
  time: number
}
export type Frame = View & { type: 'raceView'; revision: number }

// Keep the original snapshot shape for TVs that were already running when
// the phone updated. New routes can carry a display-only gauge per car.
export type Tank = { percent: number; active: boolean }
export function publicTank(c: Car): Tank {
  return { percent: nosPercent(c.nos), active: c.boosting }
}
export function validTanks(value: unknown, count: number): value is Tank[] {
  return (
    Array.isArray(value) &&
    value.length === count &&
    value.every(
      (v) =>
        shape(v, ['percent', 'active']) &&
        Number.isInteger(v.percent) &&
        between(v.percent, 0, 100) &&
        typeof v.active === 'boolean' &&
        (!v.active || v.percent > 0),
    )
  )
}

// This whitelist is the entire TV feed. Room codes, tickets, invitations,
// settings, raw controls and motion data stay on the sending device.
const round = (n: number) => Math.round(n * 1000) / 1000
export function publicCar(car: Car) {
  return {
    name: car.name,
    paint: car.paint,
    s: round(car.s),
    x: round(car.x),
    speed: round(car.speed),
    yaw: round(car.yaw),
    steer: round(car.steer),
    slip: round(car.slip),
    roll: round(car.roll),
    accel: round(car.accel),
    braking: car.braking,
    finish: round(car.finish),
  }
}
export function toCar(v: DisplayCar): Car {
  return Object.assign(makeCar(0, v.name, v.paint, true), v)
}
const keys = Object.keys(publicCar(makeCar(0, 'Driver', 0)))
const fields = ['type', 'revision', 'track', 'mode', 'stage', 'units', 'laps', 'count', 'time', 'cars']
const stages: Stage[] = ['home', 'grid', 'loading', 'countdown', 'running', 'paused', 'finished', 'results']
const modes: Mode[] = ['Race', 'Time trial', 'Multiplayer']
function shape(value: unknown, fields: string[]) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((k) => Object.prototype.hasOwnProperty.call(value, k))
  )
}
const between = (n: number, a: number, b: number) => Number.isFinite(n) && a <= n && n <= b
function validCar(car: DisplayCar) {
  return (
    shape(car, keys) &&
    validName(car.name) &&
    validPaint(car.paint) &&
    typeof car.braking === 'boolean' &&
    between(car.s, -64, 20000) &&
    between(car.x, -12, 12) &&
    between(car.speed, 0, 90) &&
    between(car.accel, -100, 100) &&
    between(car.finish, 0, 86400) &&
    [car.roll, car.steer, car.slip, car.yaw].every((n) => between(n, -1.2, 1.2))
  )
}
export function validFrame(input: unknown): input is Frame {
  const v = input as Frame
  return (
    shape(v, fields) &&
    v.type === 'raceView' &&
    Number.isSafeInteger(v.revision) &&
    v.revision >= 0 &&
    isCircuit(v.track) &&
    validLaps(v.laps) &&
    stages.includes(v.stage) &&
    modes.includes(v.mode) &&
    (v.units === 'km/h' || v.units === 'mph') &&
    Number.isInteger(v.count) &&
    between(v.count, -1, 3) &&
    between(v.time, 0, 86400) &&
    Array.isArray(v.cars) &&
    v.cars.length > 0 &&
    // Receivers can still display a six-car field from an older installed sender.
    v.cars.length <= 6 &&
    v.cars.every(validCar)
  )
}

// A three-driver grid fills the screen, and an odd last row expands to fit.
export function splitGrid(count: number, portrait: boolean): Tile[] {
  const rows = count === 1 ? 1 : portrait ? (count <= 3 ? count : Math.ceil(count / 2)) : count <= 3 ? 1 : 2
  const columns = Math.ceil(count / rows)
  return Array.from({ length: count }, (_, id) => {
    const row = Math.floor(id / columns)
    const across = Math.min(columns, count - row * columns)
    return { id, x: (id % columns) / across, y: row / rows, width: 1 / across, height: 1 / rows }
  })
}
