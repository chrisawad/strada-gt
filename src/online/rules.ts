import type { GroupRules, GroupSave, GroupTypes } from '@chrisawad/multiplayer/group'
import {
  cloneCar,
  drive,
  handling,
  hz,
  isInput,
  makeCar,
  nosCapacity,
  paints,
  unpackInput,
  type Car,
} from '../game/drive.ts'
import { getTrack, isCircuit, type CircuitId } from '../game/tracks.ts'
import { validLaps, validName, validPaint } from '../game/profile.ts'

export const maxDrivers = 6
export const packetSize = 5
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
  startAt: number
  deadline: number
}
export type Pedals = { type: 'pedals'; heat: number; seat: number; from: number; inputs: number[] }
export type RaceAction = { command: 'start' | 'grid' | 'ready' | 'finish'; heat: number }
export interface RaceProtocol extends GroupTypes {
  player: Driver
  settings: RaceSettings
  state: RaceState
  action: RaceAction
  view: { race: RaceState }
  stream: Pedals
  event: never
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
  startAt: 0,
  deadline: 0,
})
function addSeat(state: RaceState, d: Driver) {
  const { drivers } = state
  const base = d.name.trim()
  let name = base,
    paint = d.paint
  for (let i = 2; drivers.some((p) => p.name === name); i++) name = base.slice(0, 13) + ' ' + i
  while (drivers.some((p) => p.paint === paint)) paint = (paint + 1) % paints.length
  drivers.push({ name, paint, assist: d.assist })
  state.ready.push(false)
  // Identical start distance. Online cars pass through each other so two
  // machines never experience different collisions because of network delay.
  const car = makeCar(0, name, paint, true)
  car.x = [-1.11, 1.11, -3.33, 3.33, -5.55, 5.55][drivers.length - 1]
  state.cars.push(car)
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
  const { drivers, ready, cars } = r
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
    p.inputs.length <= packetSize * 4 &&
    p.inputs.every(isInput)
  )
}

// A finish announcement can cross a driver's outbound controls on the
// ordered connection. The host hasn't seen those inputs yet, so its copy
// of that driver predates ours. Keep only the sender's own prediction.
// A reconnect, probe, changed grid or final result always uses host state.
export function retainSentDriver(local: RaceState, incoming: RaceState, seat: number) {
  const sent = local.cars[seat]
  const copy = incoming.cars[seat]
  if (
    local.stage === 'racing' &&
    incoming.stage === 'racing' &&
    local.heat === incoming.heat &&
    local.startAt === incoming.startAt &&
    local.cars.length === incoming.cars.length &&
    sent &&
    copy &&
    !copy.finish &&
    sent.paint === copy.paint &&
    sent.name === copy.name &&
    sent.ticks > copy.ticks
  )
    incoming.cars[seat] = cloneCar(sent)
}

// Clients send only controls, never positions or times. The transport binds
// the sender to a seat. The host replays exactly the same fixed-step model.
export function applyPacket(race: RaceState, seat: number, packet: Pedals, hostTime?: number) {
  const c = race.cars[seat]
  if (
    race.stage !== 'racing' ||
    packet.heat !== race.heat ||
    packet.seat !== seat ||
    !c ||
    c.finish ||
    !int(packet.from, 60000) ||
    packet.from > c.ticks ||
    packet.from + packet.inputs.length <= c.ticks
  )
    return false
  if (
    hostTime !== undefined &&
    (hostTime < race.startAt ||
      packet.from + packet.inputs.length > Math.ceil(((hostTime - race.startAt) * hz) / 1000) + 10)
  )
    return false
  const track = getTrack(race.track)
  // Older clients can restart a batch at the tick in a host snapshot.
  // Never rewrite accepted controls or drop the new tail of that batch.
  for (let i = c.ticks - packet.from; i < packet.inputs.length; i++)
    drive(c, unpackInput(packet.inputs[i]), track, race.laps, race.drivers[seat].assist)
  return true
}
export function raceRules(
  config: RaceSettings,
  storage: Pick<GroupRules<RaceProtocol>, 'load' | 'save'>,
): GroupRules<RaceProtocol> {
  return {
    namespace: 'chrisawad-strada-gt-race-' + handling,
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
        if (s.cars.every((car) => car.finish)) {
          s.stage = 'results'
          s.deadline = 0
        }
      } else Object.assign(s, regrid(s))
    },
    promote: (s, i) => {
      ;[s.drivers[0], s.drivers[i]] = [s.drivers[i], s.drivers[0]]
      ;[s.cars[0], s.cars[i]] = [s.cars[i], s.cars[0]]
      ;[s.ready[0], s.ready[i]] = [s.ready[i], s.ready[0]]
    },
    finished: (s) => s.stage === 'results',
    restart: (s, setup) => regrid(s, setup ?? s),
    act: (s, seat, a) => {
      if (!a || a.heat !== s.heat || !s.drivers[seat]) return false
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
      if (a.command === 'finish' && s.stage === 'racing' && s.cars[seat].finish > 0) {
        if (s.cars.every((c) => c.finish > 0)) {
          s.stage = 'results'
          s.deadline = 0
        } else s.deadline = Math.min(s.deadline, Date.now() + finishWindow)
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
    validEvent: (_): _ is never => false,
    isStream: isPacket,
    stream: (s, seat, p) => typeof seat === 'number' && applyPacket(s, seat, p, Date.now()),
  }
}
