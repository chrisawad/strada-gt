import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyPacket,
  inputEnd,
  inputWindow,
  maxBatch,
  isPacket,
  raceRules,
  snapshot,
  validRace,
  type Pedals,
  type RaceState,
} from '../src/online/rules.ts'
import { botInput, cloneCar, neutral, nosCapacity, packInput, stepField, unpackInput } from '../src/game/drive.ts'
import { RacePrediction } from '../src/online/prediction.ts'
import { getTrack } from '../src/game/tracks.ts'

const settings = { track: 'riviera', laps: 1 } as const
const host = { type: 'create', name: 'Sam', paint: 0, assist: true, ...settings } as const
const rules = raceRules(settings, { load: () => null, save: () => {} })
const act = (s: RaceState, seat: number, command: 'start' | 'grid' | 'ready') =>
  rules.act(s, seat, { command, heat: s.heat })
const guest = { name: 'Sam', paint: 0, assist: false, token: 'must-never-leak' }
const start = (count = 2, track: 'riviera' | 'lapland' = 'riviera') => {
  const s = rules.start({ ...host, track }, guest)
  while (s.drivers.length < count) rules.enqueue(s, guest)
  assert.equal(act(s, 0, 'start'), true)
  assert.equal(act(s, 0, 'ready'), true)
  assert.equal(s.stage, 'loading')
  for (let seat = 1; seat < count; seat++) assert.equal(act(s, seat, 'ready'), true)
  assert.equal(s.stage, 'racing')
  return s
}

const gas = packInput({ ...neutral(), throttle: 1 })
const boost = packInput({ ...neutral(), throttle: 1, nos: true })
const brake = packInput({ ...neutral(), brake: 1 })
const packet = (s: RaceState, seat: number, from: number, n: number, bits = gas): Pedals => ({
  type: 'pedals', heat: s.heat, seat, from, inputs: Array(n).fill(bits),
})

test('a private grid fits four distinct drivers at an equal, wider start without leaking credentials', () => {
  const s = rules.start(host, guest)
  rules.enqueue(s, guest)
  rules.enqueue(s, guest)
  assert.equal(rules.maxPlayers, 4)
  assert.throws(() => rules.enqueue(s, guest), /full/)
  assert.equal(new Set(s.drivers.map((p) => p.name)).size, 4)
  assert.equal(new Set(s.drivers.map((p) => p.paint)).size, 4)
  assert.equal(new Set(s.cars.map((c) => c.s)).size, 1)
  for (const c of s.cars) {
    assert.ok(Math.abs(c.x) + 1.02 < getTrack('alpine').info.width)
    for (const other of s.cars) if (other !== c) assert.ok(Math.abs(c.x - other.x) >= 3.29)
  }
  assert.equal(JSON.stringify(rules.project(s, 1)).includes('token'), false)
  assert.deepEqual(rules.players(s), { active: 4, queued: 0 })
  assert.equal(act(s, 1, 'start'), false)
  assert.equal(act(s, 0, 'start'), true)
  assert.throws(() => rules.enqueue(s, guest))
  rules.remove(s, 0)
  rules.promote(s, 2)
  assert.equal(s.cars[0].name, s.drivers[0].name)
  assert.equal(s.stage, 'grid')
  assert.ok(validRace(s))
})

test('host meters separate NOS tanks through overlapping packets, restoration and a rematch', () => {
  const s = start()
  const launch = packet(s, 1, 0, 10, boost)
  assert.ok(isPacket(launch) && applyPacket(s, 1, launch))
  assert.ok(!applyPacket(s, 1, launch))
  assert.ok(applyPacket(s, 1, packet(s, 1, 5, 10, boost)))
  assert.equal(inputEnd(s, 1), 15)
  assert.equal(s.cars[1].ticks, 0)
  const restored = snapshot(s)
  assert.ok(applyPacket(restored, 0, packet(s, 0, 0, 15)))
  assert.equal(s.pending[1].length, 15)
  assert.equal(restored.cars[0].nos, nosCapacity)
  assert.equal(restored.cars[1].nos, nosCapacity - 15)
  for (let i = 15; i < nosCapacity + 25; i += 10) {
    assert.ok(applyPacket(restored, 1, packet(s, 1, i, 10, i === 15 ? gas : boost)))
    assert.ok(applyPacket(restored, 0, packet(s, 0, i, 10)))
    if (i === 15) assert.ok(!restored.cars[1].boosting)
  }
  assert.equal(restored.cars[1].nos, 0)
  assert.ok(!restored.cars[1].boosting && validRace(restored))
  for (const nos of [-1, nosCapacity + 1, 0.5]) {
    const bad = snapshot(restored)
    bad.cars[1].nos = nos
    assert.ok(!validRace(bad))
  }
  assert.ok(act(restored, 0, 'grid'))
  assert.ok(restored.cars.every((c) => c.nos === nosCapacity))
  assert.deepEqual(restored.pending, [[], []])
})

test('the same bumper hit reaches both drivers even with delayed and reordered deliveries', () => {
  const s = start()
  Object.assign(s.cars[0], { s: 41, x: 0, speed: 12 })
  Object.assign(s.cars[1], { s: 36.4, x: 0, speed: 42 })
  const peer = snapshot(s)
  const leader = packet(s, 0, 0, 6, brake)
  const chaser = packet(s, 1, 0, 6)
  assert.ok(applyPacket(s, 1, chaser) && applyPacket(s, 0, leader))
  assert.ok(applyPacket(peer, 0, leader) && applyPacket(peer, 1, chaser))
  assert.deepEqual(s, peer)
  const [a, b] = s.cars
  assert.ok(a.hit > 0 && b.hit > 0)
  assert.ok(a.speed > 20 && b.speed < 30)
  assert.ok(a.s - b.s >= 4.42 - 1e-8)
  assert.ok(a.s > 41 && b.s > 36.4)
  assert.ok(!applyPacket(s, 1, chaser))
  assert.deepEqual(s, peer)
})

test('side contact deflects both cars and a drafting car gets a slipstream', () => {
  const s = start()
  Object.assign(s.cars[0], { s: 2, x: -1.04, speed: 42, yaw: 0.14 })
  Object.assign(s.cars[1], { s: 2, x: 1.04, speed: 42, yaw: -0.14 })
  for (const i of [0, 1]) applyPacket(s, i, packet(s, i, 0, 3))
  const [a, b] = s.cars
  assert.ok(a.hit && b.hit)
  assert.ok(b.x - a.x >= 2.04 - 1e-6)
  assert.ok(a.yaw < 0.04 && b.yaw > -0.04)
  Object.assign(a, { s: 28, x: 0, yaw: 0 })
  Object.assign(b, { s: 19, x: 0, yaw: 0 })
  for (const i of [0, 1]) applyPacket(s, i, packet(s, i, 3, 10))
  assert.ok(b.drafting > 0 && a.drafting === 0)
})

test('a finish snapshot crossing a packet in flight replays only the unconfirmed controls', () => {
  const s = start()
  s.startAt = Date.now() - 95000
  for (const [i, car] of s.cars.entries())
    Object.assign(car, { s: getTrack(s.track).length - (i ? 6 : 0.2), speed: 36 })
  const predictor = new RacePrediction()
  const outbound: Pedals[] = []
  const send = (p: Pedals) => outbound.push(p)
  const predicted = predictor.update(snapshot(s), 1, 12, boost, 0, send)
  assert.equal(predicted[1].finish, 0)
  assert.equal(s.cars[1].ticks, 0)
  const head = packet(s, 0, 0, 6)
  assert.deepEqual(rules.act(s, 0, head), head)
  assert.equal(rules.act(s, 1, packet(s, 1, 0, 6, boost)), true)
  assert.ok(s.cars[0].finish)
  assert.equal(s.stage, 'racing')
  assert.ok(s.deadline < Date.now() + 36000)
  const update = snapshot(s)
  predictor.update(update, 1, 15, brake, 0, send)
  assert.equal(outbound[1].from, 6)
  assert.deepEqual(outbound[1].inputs, [...Array(6).fill(boost), ...Array(3).fill(brake)])
  assert.equal(rules.act(s, 1, outbound[0]), true)
  assert.equal(s.stage, 'results')
  assert.equal(rules.act(s, 1, outbound[1]), false)
  assert.ok(s.cars.every((c) => c.finish))
  assert.ok(s.cars[1].nos > nosCapacity - 13)
})

test('a rejected early packet recovers without replaying NOS or losing subsequent steering', () => {
  const s = start()
  const p = new RacePrediction()
  const steer = packInput({ ...neutral(), throttle: 1, steer: -0.7 })
  const reference = snapshot(s)
  const retryAt = inputWindow / 2
  for (let tick = 3; tick <= retryAt + 6; tick += 3) {
    const bits = tick === 3 ? boost : steer
    const leader = packet(s, 0, tick - 3, 3)
    assert.ok(applyPacket(s, 0, leader))
    assert.ok(applyPacket(reference, 0, leader))
    assert.ok(applyPacket(reference, 1, packet(reference, 1, tick - 3, 3, bits)))
    p.update(s, 1, tick, bits, 0, (out) => {
      // Only the very first packet arrives before the host's green light.
      applyPacket(s, 1, out, tick === 3 ? s.startAt - 1 : undefined)
    })
    if (tick <= retryAt) assert.equal(s.cars[0].ticks, 0)
  }
  assert.deepEqual(s, reference)
  assert.equal(s.cars[1].nos, nosCapacity - 3)
  assert.ok(s.cars[1].steer < 0)
})

test('the host coasts a stalled seat without replaying boost or waiting indefinitely', () => {
  const s = start()
  applyPacket(s, 1, packet(s, 1, 0, 3, boost))
  for (let i = 0; i < 120; i += maxBatch)
    assert.ok(applyPacket(s, 0, packet(s, 0, i, maxBatch)))
  const tick = s.cars[0].ticks
  assert.equal(tick, 120 - inputWindow)
  assert.equal(s.cars[1].ticks, tick)
  assert.equal(s.cars[1].nos, nosCapacity - 3)
  assert.equal(s.cars[1].boosting, false)
  assert.ok(!applyPacket(s, 1, packet(s, 1, 0, 20, boost)))
  assert.ok(applyPacket(s, 1, packet(s, 1, tick - 2, 5)))
  assert.equal(s.cars[1].ticks, tick + 3)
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
    { ...p, seat: 4 },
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
  assert.equal(rules.act(s, 1, { command: 'finish', heat: s.heat } as never), false)
  assert.equal(act(s, 1, 'grid'), false)
  assert.equal(JSON.stringify(rules.project(s, 0)).includes('must-never-leak'), false)
  assert.equal(validRace({ ...s, cars: [{}, {}] }), false)
  assert.equal(validRace({ ...s, drivers: Array(10).fill(guest) }), false)
  assert.equal(validRace({ ...s, track: 'other' }), false)
  assert.equal(validRace({ ...s, ready: [null, false] }), false)
  assert.equal(validRace({ ...s, pending: [[], [Infinity]] }), false)
  assert.equal(validRace({ ...s, pending: [[], Array(inputWindow + 1).fill(127)] }), false)
  assert.equal(validRace({ ...s, last: [] }), false)
  rules.expire!(s)
  assert.equal(s.stage, 'results')
})

test('the host periodically corrects a divergent client without resetting controls or timing', () => {
  const s = start(4)
  s.startAt = Date.now() - 30000
  let peer = snapshot(s)
  peer.cars[0].x -= 0.2
  let corrections = 0
  for (let tick = 0; tick < 320; tick += 10) {
    for (let seat = 0; seat < 4; seat++) {
      const event = rules.act(s, seat, packet(s, seat, tick, 10, seat ? gas : boost))
      assert.ok(event)
      if (event === true) {
        corrections++
        peer = rules.project(s, 2).race
        assert.ok(validRace(peer))
      } else assert.ok(applyPacket(peer, seat, event))
    }
  }
  assert.equal(corrections, 1)
  assert.equal(peer.cars[0].nos, nosCapacity - 320)
  assert.deepEqual(peer, s)
})

test('guest departures preserve pending controls and reindex the remaining drivers', () => {
  const s = rules.start(host, guest)
  rules.enqueue(s, { ...guest, name: 'Emi' })
  act(s, 0, 'start')
  for (let i = 0; i < 3; i++) act(s, i, 'ready')
  assert.ok(applyPacket(s, 2, packet(s, 2, 0, 2, boost)))
  const saved = snapshot(s)
  rules.remove(s, 1)
  assert.equal(s.stage, 'racing')
  assert.equal(s.startAt, saved.startAt)
  assert.deepEqual(s.cars[1], saved.cars[2])
  assert.equal(s.drivers[1].name, 'Emi')
  assert.ok(validRace(s))
  assert.ok(applyPacket(s, 1, packet(s, 1, 2, 2)))
  assert.ok(applyPacket(s, 0, packet(s, 0, 0, 4)))
  assert.equal(s.cars[1].ticks, 4)
  assert.equal(s.cars[1].nos, nosCapacity - 2)
})

for (const [count, circuit] of [
  [2, 'riviera'],
  [4, 'riviera'],
  [4, 'lapland'],
] as const) {
  test(`${count} clients and the host agree through the finish and rematch on ${circuit}`, () => {
    const s = start(count, circuit)
    s.startAt = Date.now() - 200000
    const track = getTrack(s.track)
    const field = s.cars.map(cloneCar)
    const clients = field.map(() => snapshot(s))
    for (let tick = 0; tick < 9000; tick += 5) {
      const packets = field.map((car, i) => packet(s, i, car.ticks, 0))
      for (let i = 0; i < 5; i++) {
        const controls = field.map((car, seat) => {
          const bits = packInput(botInput(car, track, field, seat ? 0.58 : 0.93, seat * -0.34))
          if (!car.finish) packets[seat].inputs.push(bits)
          return unpackInput(bits)
        })
        stepField(field, controls, track, 1, s.drivers.map((d) => d.assist))
      }
      // Interleave arrival order across devices without changing the order within a seat.
      if (tick % 2) packets.reverse()
      for (const p of packets) {
        if (!p.inputs.length) continue
        const result = rules.act(s, p.seat, p)
        assert.ok(result)
        for (let i = 0; i < clients.length; i++) {
          if (result === true) clients[i] = snapshot(s)
          else assert.ok(applyPacket(clients[i], result.seat, result))
        }
      }
      if (s.stage === 'results') break
    }
    assert.equal(s.stage, 'results')
    assert.ok(validRace(s))
    assert.deepEqual(s.cars, field)
    for (const client of clients) assert.deepEqual(client, s)
    assert.equal(act(s, 0, 'grid'), true)
    assert.equal(s.stage, 'grid')
    assert.equal(s.heat, 1)
    assert.ok(s.cars.every((car) => car.ticks === 0))
    assert.ok(s.pending.every((controls) => !controls.length))
    assert.equal(act(s, 0, 'start'), true)
    rules.expire!(s)
    assert.equal(s.stage, 'grid')
  })
}
