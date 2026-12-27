import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyPacket,
  retainSentDriver,
  isPacket,
  raceRules,
  snapshot,
  validRace,
  type Pedals,
  type RaceState,
} from '../src/online/rules.ts'
import { botInput, cloneCar, drive, neutral, nosCapacity, packInput, unpackInput } from '../src/game/drive.ts'
import { getTrack } from '../src/game/tracks.ts'

const settings = { track: 'riviera', laps: 1 } as const
const host = { type: 'create', name: 'Sam', paint: 0, assist: true, ...settings } as const
const rules = raceRules(settings, { load: () => null, save: () => {} })
const act = (s: RaceState, seat: number, command: 'start' | 'grid' | 'ready' | 'finish') =>
  rules.act(s, seat, { command, heat: s.heat })
const guest = { name: 'Sam', paint: 0, assist: false, token: 'must-never-leak' }
const start = () => {
  const s = rules.start(host, guest)
  assert.equal(act(s, 0, 'start'), true)
  assert.equal(act(s, 0, 'ready'), true)
  assert.equal(s.stage, 'loading')
  assert.equal(act(s, 1, 'ready'), true)
  return s
}

test('the host meters separate NOS tanks through overlapping packets, restoration and a rematch', () => {
  const race = start()
  const send = (from: number, count: number, nos: boolean): Pedals => ({
    type: 'pedals',
    heat: race.heat,
    seat: 1,
    from,
    inputs: Array(count).fill(packInput({ ...neutral(), throttle: 1, nos })),
  })
  const launch = send(0, 10, true)
  assert.ok(isPacket(launch) && applyPacket(race, 1, launch))
  assert.ok(!applyPacket(race, 1, launch))
  assert.ok(applyPacket(race, 1, send(5, 10, true)))
  assert.equal(race.cars[0].nos, nosCapacity)
  assert.equal(race.cars[1].nos, nosCapacity - 15)
  assert.ok(validRace(race))
  const restored = snapshot(race)
  assert.ok(applyPacket(restored, 1, send(15, 10, false)))
  assert.equal(restored.cars[1].nos, nosCapacity - 15)
  assert.ok(!restored.cars[1].boosting)
  for (let i = 25; i < nosCapacity + 25; i += 10)
    assert.ok(applyPacket(restored, 1, send(i, 10, true)))
  assert.equal(restored.cars[1].nos, 0)
  assert.ok(!restored.cars[1].boosting && validRace(restored))
  for (const nos of [-1, nosCapacity + 1, 0.5]) {
    const bad = snapshot(restored)
    bad.cars[1].nos = nos
    assert.ok(!validRace(bad))
  }
  assert.ok(act(restored, 0, 'grid'))
  assert.ok(restored.cars.every((c) => c.nos === nosCapacity && !c.boosting))
})

test('a finish snapshot crossing a packet in flight cannot strand the second driver', () => {
  const host = start()
  const client = snapshot(host)
  const input = packInput({ ...neutral(), throttle: 1 })
  const send = (from: number, count: number): Pedals => ({
    type: 'pedals',
    heat: host.heat,
    seat: 1,
    from,
    inputs: Array(count).fill(input),
  })
  for (const race of [host, client]) {
    race.cars[1].s = getTrack('riviera').length - 8
    race.cars[1].speed = 40
  }
  // The host takes a snapshot while the guest's first six inputs are
  // still on the way. Both endpoints then receive one another's messages.
  assert.ok(applyPacket(client, 1, send(0, 6)))
  host.cars[0].finish = 99
  assert.ok(act(host, 0, 'finish'))
  const update = snapshot(host)
  assert.ok(applyPacket(host, 1, send(0, 6)))
  const modern = snapshot(update)
  retainSentDriver(client, modern, 1)
  assert.equal(modern.cars[1].ticks, 6)
  assert.equal(modern.cars[0].finish, host.cars[0].finish)
  assert.notEqual(modern.cars[1], client.cars[1])
  assert.ok(applyPacket(modern, 1, send(6, 9)))
  // A cached guest replays ten ticks from the snapshot. Six have already
  // arrived. Only the last four are new, then the next packet crosses the line.
  assert.ok(applyPacket(update, 1, send(0, 10)))
  assert.ok(applyPacket(host, 1, send(0, 10)))
  assert.equal(host.cars[1].ticks, 10)
  assert.equal(applyPacket(host, 1, send(0, 10)), false)
  assert.equal(applyPacket(host, 1, send(11, 5)), false)
  assert.ok(applyPacket(host, 1, send(10, 5)))
  assert.ok(applyPacket(update, 1, send(10, 5)))
  assert.deepEqual(host.cars, update.cars)
  assert.deepEqual(host.cars, modern.cars)
  assert.ok(act(host, 1, 'finish'))
  assert.equal(host.stage, 'results')
})

test('a prediction cannot overwrite results, a changed grid, or the next race', () => {
  const local = start()
  const incoming = snapshot(local)
  local.cars[1].ticks = 45
  for (const change of [
    { stage: 'results' as const },
    { heat: local.heat + 1 },
    { startAt: local.startAt + 2 },
    { cars: [...incoming.cars, cloneCar(incoming.cars[1])] },
    { cars: [...incoming.cars].reverse() },
  ]) {
    const next = { ...snapshot(incoming), ...change }
    retainSentDriver(local, next, 1)
    assert.equal(next.cars[1].ticks, 0)
  }
})

test('private grid assigns unique display names and paints without leaking credentials', () => {
  const s = rules.start(host, guest)
  for (let i = 0; i < 4; i++) rules.enqueue(s, guest)
  assert.equal(new Set(s.drivers.map((p) => p.name)).size, 6)
  assert.equal(new Set(s.drivers.map((p) => p.paint)).size, 6)
  assert.equal(JSON.stringify(rules.project(s, 1)).includes('token'), false)
  assert.deepEqual(rules.players(s), { active: 6, queued: 0 })
  assert.equal(act(s, 1, 'start'), false)
  assert.equal(act(s, 0, 'start'), true)
  assert.throws(() => rules.enqueue(s, guest))
  rules.remove(s, 0)
  rules.promote(s, 2)
  assert.equal(s.cars[0].name, s.drivers[0].name)
  assert.equal(s.stage, 'grid')
  assert.ok(validRace(s))
})

test('host rejects invalid seats, fake finishes, stale rounds and running ahead of time', () => {
  const s = start()
  const p: Pedals = { type: 'pedals', seat: 1, heat: s.heat, from: 0, inputs: [packInput(neutral())] }
  for (const data of [
    null,
    { ...p, inputs: [NaN] },
    { ...p, inputs: new Array(50).fill(0) },
    { ...p, inputs: [] },
    { ...p, seat: -1 },
    { ...p, inputs: [true] },
  ])
    assert.equal(isPacket(data), false)
  assert.ok(isPacket(p))
  assert.equal(isPacket({ ...p, score: 1 }), false)
  assert.equal(applyPacket(s, 0, p, s.startAt + 100), false)
  assert.equal(applyPacket(s, 1, p, s.startAt - 1), false)
  assert.equal(applyPacket(s, 1, { ...p, inputs: new Array(20).fill(0) }, s.startAt), false)
  assert.equal(applyPacket(s, 1, p, s.startAt + 100), true)
  assert.equal(applyPacket(s, 1, p, s.startAt + 200), false)
  assert.equal(applyPacket(s, 1, { ...p, from: 1, heat: 2 }, s.startAt + 500), false)
  assert.equal(act(s, 1, 'finish'), false)
  assert.equal(act(s, 1, 'grid'), false)
  assert.equal(JSON.stringify(rules.project(s, 0)).includes('must-never-leak'), false)
  assert.equal(validRace({ ...s, cars: [{}, {}] }), false)
  assert.equal(validRace({ ...s, drivers: Array(10).fill(guest) }), false)
  assert.equal(validRace({ ...s, track: 'other' }), false)
  assert.equal(validRace({ ...s, ready: [null, false] }), false)
  rules.expire!(s)
  assert.equal(s.stage, 'results')
})

test('guest departures keep live drivers, input histories and the original race clock intact', () => {
  const s = rules.start(host, guest)
  rules.enqueue(s, { ...guest, name: 'Emi' })
  act(s, 0, 'start')
  for (let i = 0; i < 3; i++) act(s, i, 'ready')
  const input = packInput({ ...neutral(), throttle: 1 })
  const p: Pedals = { type: 'pedals', heat: s.heat, seat: 2, from: 0, inputs: [input, input] }
  assert.equal(applyPacket(s, 2, p, s.startAt + 100), true)
  const saved = snapshot(s)
  rules.remove(s, 1)
  assert.equal(s.stage, 'racing')
  assert.equal(s.startAt, saved.startAt)
  assert.deepEqual(s.cars[1], saved.cars[2])
  assert.equal(s.drivers[1].name, 'Emi')
  assert.ok(validRace(s))
  assert.equal(applyPacket(s, 1, { ...p, seat: 1, from: 2 }, s.startAt + 200), true)
  assert.equal(s.cars[1].ticks, 4)
})

test('two independent clients and the host agree on the finish and can race again', () => {
  const s = start()
  const track = getTrack(s.track)
  const clients = s.cars.map(cloneCar)
  const backup = snapshot(s)
  for (let tick = 0; tick < 9000; tick += 5) {
    for (let seat = 0; seat < 2; seat++) {
      const car = clients[seat]
      if (car.finish) continue
      const p: Pedals = { type: 'pedals', heat: s.heat, seat, from: car.ticks, inputs: [] }
      for (let i = 0; i < 5 && !car.finish; i++) {
        const bits = packInput(botInput(car, track, [car], seat ? 0.58 : 0.93, seat * -0.34))
        p.inputs.push(bits)
        drive(car, unpackInput(bits), track, 1, s.drivers[seat].assist)
      }
      assert.equal(applyPacket(s, seat, p, s.startAt + ((tick + 5) * 1000) / 60), true)
      if (car.finish) assert.equal(act(s, seat, 'finish'), true)
    }
    if (s.stage === 'results') break
  }
  assert.equal(s.stage, 'results')
  assert.ok(validRace(s))
  assert.deepEqual(s.cars, clients)
  assert.equal(backup.cars[0].ticks, 0)
  assert.equal(act(s, 0, 'grid'), true)
  assert.equal(s.stage, 'grid')
  assert.equal(s.heat, 1)
  assert.equal(s.cars[1].ticks, 0)
  assert.equal(act(s, 0, 'start'), true)
  rules.expire!(s)
  assert.equal(s.stage, 'grid')
})
