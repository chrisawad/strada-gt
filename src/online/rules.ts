import type { GroupRules, GroupSave, GroupTypes } from '@chrisawad/multiplayer/group'
import {
  cloneCar,
  hornBit,
  hz,
  isInput,
  makeCar,
  maxDrivers,
  neutral,
  nosCapacity,
  packInput,
  paints,
  stepField,
  unpackInput,
  type Car,
} from '../game/drive.ts'
import { getTrack, isCircuit, type CircuitId } from '../game/tracks.ts'
import { roomVersion, validLaps, validName, validPaint } from '../game/profile.ts'

export { maxDrivers }
export const packetSize = 3
const checkpointTicks = 5 * hz
export const maxBatch = 20
// Slow or suspended devices must not stall the other drivers. Beyond this
// window the host coasts missing ticks, never reusing a stuck boost or brake.
export const inputWindow = 48
export const coast = packInput(neutral())
export const finishWindow = 35000
export const maxTime = 900000
export type Driver = { name: string; paint: number; assist: boolean }
export type RaceSettings = { track: CircuitId; laps: number }
export type Stage = 'grid' | 'loading' | 'racing' | 'results'
export type RaceState = RaceSettings & {
  stage: Stage
  heat: number
  drivers: Driver[]
  ready: boolean[]
  cars: Car[]
  pending: number[][]
  last: number[]
  startAt: number
  deadline: number
}
export type Pedals = { type: 'pedals'; heat: number; seat: number; from: number; inputs: number[] }
export type RaceAction = { command: 'start' | 'grid' | 'ready'; heat: number }
export interface RaceProtocol extends GroupTypes {
  player: Driver
  settings: RaceSettings
  state: RaceState
  action: RaceAction | Pedals
  view: { race: RaceState }
  stream: never
  event: Pedals
}

const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const int = (n: unknown, limit: number) =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= limit
const isPlayer = (d: unknown): d is Driver =>
  object(d) && validName(d.name) && validPaint(d.paint) && typeof d.assist === 'boolean'
const validSettings = (s: unknown) => object(s) && isCircuit(s.track) && validLaps(s.laps)
const gridState = (s: RaceSettings, heat = 0): RaceState => ({
  track: s.track,
  laps: s.laps,
  stage: 'grid',
  heat,
  drivers: [],
  ready: [],
  cars: [],
  pending: [],
  last: [],
  startAt: 0,
  deadline: 0,
})
function addSeat(state: RaceState, d: Driver) {
  const { drivers } = state
  if (drivers.length >= maxDrivers) throw new RangeError('This race is full.')
  const base = d.name.trim()
  let name = base,
    paint = d.paint
  for (let i = 2; drivers.some((p) => p.name === name); i++) name = base.slice(0, 13) + ' ' + i
  while (drivers.some((p) => p.paint === paint)) paint = (paint + 1) % paints.length
  drivers.push({ name, paint, assist: d.assist })
  state.ready.push(false)
  // Equally far from the timing line, with 1.26 m between adjacent cars.
  const car = makeCar(0, name, paint, true)
  car.x = [-1.65, 1.65, -4.95, 4.95][drivers.length - 1]
  state.cars.push(car)
  state.pending.push([])
  state.last.push(coast)
}
function regrid(state: RaceState, settings: RaceSettings = state): RaceState {
  const next = gridState(settings, state.heat + 1)
  for (const p of state.drivers) addSeat(next, p)
  return next
}
export function snapshot(s: RaceState): RaceState {
  return {
    track: s.track,
    laps: s.laps,
    stage: s.stage,
    heat: s.heat,
    drivers: s.drivers.map(({ name, paint, assist }) => ({ name, paint, assist })),
    ready: [...s.ready],
    cars: s.cars.map(cloneCar),
    pending: s.pending.map((queue) => [...queue]),
    last: [...s.last],
    startAt: s.startAt,
    deadline: s.deadline,
  }
}

const carFields = Object.keys(makeCar(0, '', 0)) as (keyof Car)[]
function validCar(c: unknown, p: Driver, laps: number) {
  if (!object(c) || c.name !== p.name || c.paint !== p.paint || typeof c.braking !== 'boolean') return false
  if (
    !Array.isArray(c.laps) ||
    c.laps.length > laps ||
    !c.laps.every((v) => Number.isFinite(v) && v > 0 && v < 1000)
  )
    return false
  return (
    carFields.every((k) =>
      k === 'braking' || k === 'boosting' || k === 'name' || k === 'laps' || Number.isFinite(c[k]),
    ) &&
    int(c.nos, nosCapacity) &&
    typeof c.boosting === 'boolean' &&
    (!c.boosting || (!!c.nos && !c.braking && !c.finish)) &&
    int(c.gear, 7) &&
    Number(c.gear) > 0 &&
    int(c.ticks, 60000) &&
    Math.abs(Number(c.x)) < 10 &&
    Math.abs(Number(c.s)) < 20000 &&
    Number(c.speed) >= 0 &&
    Number(c.speed) <= 90
  )
}
export function validRace(r: unknown): r is RaceState {
  if (
    !object(r) ||
    !validSettings(r) ||
    !int(r.heat, 1000000) ||
    !int(r.startAt, Number.MAX_SAFE_INTEGER) ||
    !int(r.deadline, Number.MAX_SAFE_INTEGER) ||
    !['grid', 'loading', 'racing', 'results'].includes(r.stage as string)
  )
    return false
  const { drivers, ready, cars, pending, last } = r
  return (
    Array.isArray(drivers) &&
    drivers.length <= maxDrivers &&
    drivers.every(isPlayer) &&
    Array.isArray(ready) &&
    ready.length === drivers.length &&
    ready.every((x) => typeof x === 'boolean') &&
    Array.isArray(cars) &&
    cars.length === drivers.length &&
    cars.every((c, i) => validCar(c, drivers[i], Number(r.laps))) &&
    new Set(cars.filter((c) => !c.finish).map((c) => c.ticks)).size <= 1 &&
    Array.isArray(pending) &&
    pending.length === drivers.length &&
    pending.every((q) => Array.isArray(q) && q.length <= inputWindow && q.every(isInput)) &&
    Array.isArray(last) &&
    last.length === drivers.length &&
    last.every(isInput) &&
    (r.stage === 'grid' || drivers.length >= 2)
  )
}
export function isPacket(p: unknown): p is Pedals {
  return (
    object(p) &&
    Object.keys(p).length === 5 &&
    p.type === 'pedals' &&
    int(p.heat, 1000000) &&
    int(p.seat, maxDrivers - 1) &&
    int(p.from, 60000) &&
    Array.isArray(p.inputs) &&
    p.inputs.length > 0 &&
    p.inputs.length <= maxBatch &&
    p.inputs.every(isInput)
  )
}

// The host echoes accepted inputs to *every* seat in one order, including
// the sender. Finish times and collisions come only from this shared field.
// A late packet can supply a new tail, never rewrite an earlier impact.
export function inputEnd(s: RaceState, seat: number) {
  return s.cars[seat].ticks + s.pending[seat].length
}

function advance(s: RaceState) {
  const track = getTrack(s.track)
  const assists = s.drivers.map((d) => d.assist)
  for (;;) {
    let longest = 0
    let waiting = false
    for (let i = 0; i < s.cars.length; i++) {
      if (s.cars[i].finish) continue
      const count = s.pending[i].length
      if (!count) waiting = true
      longest = Math.max(longest, count)
    }
    if (!longest || (waiting && longest <= inputWindow)) return
    const controls = s.pending.map((queue, i) => {
      const input = queue.shift() ?? coast
      s.last[i] = input
      return unpackInput(input)
    })
    stepField(s.cars, controls, track, s.laps, assists)
    s.cars.forEach((car, i) => {
      if (car.finish) s.pending[i].length = 0
    })
  }
}

export function applyPacket(race: RaceState, seat: number, packet: Pedals, hostTime?: number) {
  const car = race.cars[seat]
  if (
    !isPacket(packet) ||
    race.stage !== 'racing' ||
    packet.heat !== race.heat ||
    packet.seat !== seat ||
    !car ||
    car.finish
  )
    return false
  const from = inputEnd(race, seat)
  const end = packet.from + packet.inputs.length
  if (packet.from > from || end <= from) return false
  if (
    hostTime !== undefined &&
    (hostTime < race.startAt || end > Math.ceil(((hostTime - race.startAt) * hz) / 1000) + 10)
  )
    return false
  race.pending[seat].push(...packet.inputs.slice(from - packet.from))
  advance(race)
  return true
}

function updateFinish(s: RaceState) {
  if (s.cars.every((c) => c.finish)) {
    s.stage = 'results'
    s.deadline = 0
  } else if (s.cars.some((c) => c.finish)) {
    s.deadline = Math.min(s.deadline, Date.now() + finishWindow)
  }
}
export function raceRules(
  config: RaceSettings,
  storage: Pick<GroupRules<RaceProtocol>, 'load' | 'save'>,
): GroupRules<RaceProtocol> {
  return {
    namespace: 'chrisawad-strada-gt-race-' + roomVersion,
    maxPlayers: maxDrivers,
    maxViewers: 0,
    codeLength: 5,
    ...storage,
    validatePlayer: (p) => (isPlayer(p) ? '' : 'Choose a driver name and car color.'),
    validateSettings: (s) => (validSettings(s) ? '' : 'Choose a circuit and number of laps.'),
    queueKey: (s) => s.track + '-' + s.laps,
    empty: () => gridState(config),
    restore: (s: GroupSave<RaceProtocol>) => (validRace(s) ? snapshot(s) : null),
    players: (s) => ({ active: s.drivers.length, queued: 0 }),
    start: (host, guest) => {
      const state = gridState(host)
      addSeat(state, host)
      addSeat(state, guest)
      return state
    },
    enqueue: (s, guest) => {
      if (s.stage !== 'grid') throw new RangeError('This race has started. Join after the finish.')
      addSeat(s, guest)
    },
    remove: (s, seat) => {
      s.drivers.splice(seat, 1)
      // Driver indices follow the shared room's ordered seats. An opponent
      // leaving a running race never erases the remaining drivers' progress.
      if ((s.stage === 'racing' && seat !== 0) || s.stage === 'results') {
        s.cars.splice(seat, 1)
        s.ready.splice(seat, 1)
        s.pending.splice(seat, 1)
        s.last.splice(seat, 1)
        if (s.stage === 'racing') {
          advance(s)
          updateFinish(s)
        }
      } else Object.assign(s, regrid(s))
    },
    promote: (s, i) => {
      ;[s.drivers[0], s.drivers[i]] = [s.drivers[i], s.drivers[0]]
      ;[s.cars[0], s.cars[i]] = [s.cars[i], s.cars[0]]
      ;[s.pending[0], s.pending[i]] = [s.pending[i], s.pending[0]]
      ;[s.last[0], s.last[i]] = [s.last[i], s.last[0]]
      ;[s.ready[0], s.ready[i]] = [s.ready[i], s.ready[0]]
    },
    finished: (s) => s.stage === 'results',
    restart: (s, setup) => regrid(s, setup ?? s),
    act: (s, seat, a) => {
      if (!a || a.heat !== s.heat || !s.drivers[seat]) return false
      if ('type' in a) {
        const car = s.cars[seat]
        const previous = car.ticks
        const finished = s.cars.filter((c) => c.finish).length
        if (!applyPacket(s, seat, a, Date.now())) return false
        if (s.cars.filter((c) => c.finish).length !== finished) {
          updateFinish(s)
          return true
        }
        // Give every browser an identical checkpoint after five seconds of
        // racing to limit accumulated floating point drift. A short horn tap
        // needs its input event, so defer that checkpoint to the next interval.
        if (
          Math.floor(previous / checkpointTicks) !== Math.floor(car.ticks / checkpointTicks) &&
          !a.inputs.some((bits) => bits & hornBit)
        )
          return true
        return a
      }
      if (a.command === 'grid' && seat === 0 && s.stage !== 'grid') {
        Object.assign(s, regrid(s))
        return true
      }
      if (a.command === 'start' && seat === 0 && s.stage === 'grid' && s.drivers.length >= 2) {
        s.stage = 'loading'
        s.deadline = Date.now() + 65000
        return true
      }
      if (a.command === 'ready' && s.stage === 'loading' && !s.ready[seat]) {
        s.ready[seat] = true
        if (s.ready.every(Boolean)) {
          s.stage = 'racing'
          s.startAt = Date.now() + 3550
          s.deadline = s.startAt + maxTime
        }
        return true
      }
      return false
    },
    deadline: (s) => s.deadline || undefined,
    expire: (s) => {
      if (s.stage === 'loading') Object.assign(s, regrid(s))
      else if (s.stage === 'racing') {
        s.stage = 'results'
        s.deadline = 0
      }
    },
    project: (s) => ({ race: snapshot(s) }),
    validView: (v, viewer) =>
      validRace(v.race) && typeof viewer === 'number' && viewer < v.race.drivers.length,
    // The library's stream skips its sender. Ordered events also confirm
    // the originating driver's controls, so late inputs cannot diverge.
    validEvent: isPacket,
    isStream: (_): _ is never => false,
    stream: () => false,
  }
}
