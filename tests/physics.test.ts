import test from 'node:test'
import assert from 'node:assert/strict'
import { circuits, getTrack } from '../src/game/tracks.ts'
import { delta, TAU, formatClock } from '../src/game/math.ts'
import {
  botInput,
  cloneCar,
  contacts,
  difficulties,
  drive,
  grid,
  hz,
  isInput,
  makeCar,
  neutral,
  packInput,
  replayClock,
  stepPack,
  unpackInput,
} from '../src/game/drive.ts'

test('input packing is stable and rejects invalid controls', () => {
  for (let i = -127; i <= 127; i++) {
    const bits = packInput({ steer: i / 127, throttle: 0.53, brake: 0.2, handbrake: i > 0 })
    assert.ok(isInput(bits))
    assert.equal(packInput(unpackInput(bits)), bits)
  }
  for (const p of [null, true, undefined, -1, 255, 1.1, NaN, Infinity, 2 ** 27, '123']) assert.ok(!isInput(p))
  assert.equal(formatClock(59.99967), '01:00.000')
})

for (const circuit of circuits) {
  const t = getTrack(circuit.id)
  test(circuit.name + ' is closed, driveable and banked without discontinuities', () => {
    assert.deepEqual(t.sample(t.length), t.sample(0))
    const a = t.sample(-0.1),
      b = t.sample(0.1)
    assert.ok(Math.abs(delta(a.heading - b.heading, TAU)) < 0.01)
    for (let k = 0; k < t.frames.length; k++) {
      const f = t.frames[k],
        next = t.frames[(k + 1) % t.frames.length]
      const spacing = Math.hypot(f.x - next.x, f.y - next.y, f.z - next.z)
      assert.ok(spacing > 0.998 && spacing < 1.002)
      assert.ok(Math.abs(f.curve) < 0.03 && Math.abs(f.bank) < 0.1 && Math.abs(f.slope) < 0.15)
      assert.ok(Math.abs(delta(f.heading - next.heading, TAU)) < 0.04)
    }
  })
  test(circuit.name + ' rewards steering, with balanced rival tiers', () => {
    const idle = makeCar(0, 'test', 0, true)
    const quick = cloneCar(idle)
    const gas = { ...neutral(), throttle: 1 }
    for (let tick = 0; tick < 150 * hz; tick++) {
      drive(idle, gas, t, 1, true)
      drive(quick, botInput(quick, t, [quick], 1, 0), t, 1, true)
      if (idle.finish && quick.finish) break
    }
    let previous = idle.finish
    for (const difficulty of difficulties) {
      const cars = grid('test', 0)
      assert.equal(cars.length, 4)
      const human = cars.at(-1)!
      for (let tick = 0; tick < 150 * hz && !cars.slice(0, -1).every((c) => !!c.finish); tick++) {
        stepPack(cars, human, neutral(), t, 1, true, difficulty)
      }
      assert.equal(human.s, -33)
      const rivals = cars.slice(0, -1)
      assert.ok(rivals.every((c) => c.finish > 0))
      const first = Math.min(...rivals.map((c) => c.finish))
      assert.ok(first < previous)
      assert.ok(first > quick.finish * 0.98)
      previous = first
    }
  })
  test(circuit.name + ' replays a complete two lap race exactly', () => {
    const original = makeCar(0, 'Record', 0, true)
    const replay = cloneCar(original)
    const inputs: number[] = []
    while (!original.finish && inputs.length < 18000) {
      const p = packInput(botInput(original, t, [original], 0.84, 1))
      inputs.push(p)
      drive(original, unpackInput(p), t, 2, true)
    }
    inputs.forEach((p) => drive(replay, unpackInput(p), t, 2, true))
    assert.equal(original.laps.length, 2)
    assert.ok(original.finish > original.laps[0])
    assert.ok(original.finish <= original.ticks / hz)
    assert.deepEqual(replay, original)
    const ghostAt = replayClock(t, inputs.slice(0, Math.ceil(original.laps[0] * hz)), true)
    assert.ok(ghostAt)
    assert.equal(ghostAt(t.length), original.laps[0])
    assert.ok(ghostAt(t.length / 2) > 0 && ghostAt(t.length / 2) < original.laps[0])
    assert.equal(replayClock(t, [], true), null)
  })
}
test('braking, impacts and slipstream change speed predictably', () => {
  const t = getTrack('riviera'),
    c = makeCar(0, 'Red', 1, true)
  c.speed = 55
  const stopped = cloneCar(c)
  for (let i = 0; i < 180; i++) {
    drive(c, neutral(), t, 1, true)
    drive(stopped, { ...neutral(), brake: 1 }, t, 1, true)
  }
  assert.ok(stopped.speed < c.speed * 0.1)
  c.x = t.info.width + 0.85
  c.yaw = 0.4
  const before = c.speed
  drive(c, neutral(), t, 1, true)
  assert.ok(c.hit > 0 && c.speed < before && c.yaw < 0)
  const front = makeCar(0, 'B', 2, true),
    back = makeCar(1, 'A', 3, true)
  Object.assign(front, { s: 17, speed: 40 })
  Object.assign(back, { s: 0, speed: 50 })
  contacts([front, back], t)
  assert.ok(back.drafting > 0)
  front.s = 4
  contacts([front, back], t)
  assert.ok(back.speed < 50 && front.speed > 40)
})

test('bumper impacts transfer momentum without snapping either car into the other lane', () => {
  const t = getTrack('riviera')
  for (const [frontSpeed, rearSpeed] of [[32, 52], [0, 82], [34, 35]]) {
    for (const reverse of [true, false]) {
      const lead = Object.assign(makeCar(0, 'A', 1, true), { s: 14.43, speed: frontSpeed })
      const rear = Object.assign(makeCar(1, 'B', 2, true), { s: 10, speed: rearSpeed })
      const cars = reverse ? [rear, lead] : [lead, rear]
      for (let i = 0; i < 12; i++) {
        const before = cars.map(cloneCar)
        cars.forEach((c) => drive(c, neutral(), t, 1, true))
        const free = cars.map(cloneCar)
        contacts(cars, t, before)
        assert.ok(lead.s - rear.s >= 4.42 - 1e-8)
        cars.forEach((c, j) => {
          assert.equal(c.x, free[j].x)
          assert.equal(c.yaw, free[j].yaw)
          assert.ok(c.s >= before[j].s)
        })
        if (i === 0) {
          assert.ok(lead.speed > frontSpeed && rear.speed < rearSpeed)
          assert.ok(lead.speed + rear.speed <= free[0].speed + free[1].speed)
          assert.equal(!!lead.hit, rearSpeed - frontSpeed > 1.8)
        }
      }
    }
  }
})

test('sideswipes transfer lateral velocity without spinning the body or crossing a barrier', () => {
  const t = getTrack('canyon')
  const edge = t.info.width + 0.87
  for (const side of [1, -1]) {
    const a = Object.assign(makeCar(0, 'A', 1, true), { s: 45, x: side * edge, speed: 42 })
    const b = Object.assign(makeCar(1, 'B', 2, true), {
      s: 44, x: side * (edge - 1.97), speed: 46, yaw: side * 0.14,
    })
    const prev = [cloneCar(a), { ...b, x: b.x - side * 0.1 }]
    const heading = b.yaw + b.slip
    contacts([a, b], t, prev)
    assert.equal(Math.abs(a.x), edge)
    assert.ok(Math.abs(a.x - b.x) >= 2.04 - 1e-8)
    assert.ok(Math.abs(prev[1].x - b.x) < 0.05)
    assert.ok(Math.abs(heading - b.yaw - b.slip) < 1e-8)
    assert.ok(Math.abs(b.yaw) < 0.1 && a.hit && b.hit)
    assert.ok(a.speed < 42 && b.speed < 46)
  }
})

test('a bump across the lap seam counts only the distance travelled after impact', () => {
  const t = getTrack('riviera')
  const front = Object.assign(makeCar(0, 'A', 1, true), { s: 3.55, speed: 0 })
  const rear = Object.assign(makeCar(1, 'B', 2, true), { s: t.length - 0.9, speed: 82 })
  stepPack([front, rear], rear, neutral(), t, 1, true, 'Rookie')
  assert.equal(rear.finish, 0)
  assert.equal(rear.laps.length, 0)
  assert.ok(rear.s < t.length && rear.s > t.length - 0.9)
  assert.ok(front.speed > 30 && front.s > 3.55)
  for (let i = 0; i < 3; i++) stepPack([front, rear], rear, neutral(), t, 1, true, 'Rookie')
  assert.equal(rear.laps.length, 1)
  assert.ok(rear.finish > 1 / hz && rear.finish < 3 / hz)
})

test('an overtaking run stays continuous through the Red Canyon pack', () => {
  const t = getTrack('canyon')
  const cars = grid('You', 6)
  const player = cars.at(-1)!
  let hit = false
  for (let i = 0; i < 720; i++) {
    const before = cars.map((c) => c.x)
    stepPack(cars, player, botInput(player, t, [], 0.75, 1), t, 1, true, 'Pro')
    if (player.hit > 0) hit = true
    cars.forEach((c, index) => assert.ok(Math.abs(c.x - before[index]) < 0.22))
  }
  assert.ok(hit)
})
