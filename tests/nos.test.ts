import test from 'node:test'
import assert from 'node:assert/strict'
import {
  botInput,
  cloneCar,
  Cooldown,
  drive,
  grid,
  handling,
  hz,
  isInput,
  makeCar,
  neutral,
  nosCapacity,
  nosPercent,
  packInput,
  replayClock,
  step,
  stepPack,
  unpackInput,
} from '../src/game/drive.ts'
import { getTrack } from '../src/game/tracks.ts'
import { getGhost, saveResult, type Profile } from '../src/game/profile.ts'
import { publicTank, validTanks } from '../src/cast/protocol.ts'

const track = getTrack('riviera')
const gas = { ...neutral(), throttle: 1 }
const boost = { ...neutral(), nos: true }

test('a NOS burst accelerates in both throttle modes and coasts naturally on release', () => {
  const regular = { ...makeCar(0, 'A', 0, true), gear: 3, speed: 32 }
  const manual = cloneCar(regular)
  const auto = cloneCar(regular)
  for (let i = 0; i < hz; i++) {
    drive(regular, gas, track, 2, true)
    drive(manual, boost, track, 2, true)
    drive(auto, { ...gas, nos: true }, track, 2, true)
    assert.ok(auto.boosting)
  }
  assert.deepEqual(manual, auto)
  assert.ok(auto.speed - regular.speed > 6 && auto.s > regular.s)
  const speed = manual.speed
  drive(manual, neutral(), track, 2, true)
  assert.ok(!manual.boosting && manual.speed < speed && manual.speed > speed - 0.2)
  assert.equal(manual.nos, nosCapacity - hz)
  assert.equal(nosPercent(manual.nos), 88)
})

test('split bursts cost exactly eight seconds per race, never refill and cannot overdraw', () => {
  const c = makeCar(0, 'A', 0)
  const run = (n: number, input = boost) => {
    for (let i = 0; i < n; i++) {
      drive(c, input, track, 3, true)
      assert.ok(c.speed <= 86)
    }
  }
  assert.equal(c.nos, 8 * hz)
  run(1)
  run(hz, { ...gas, nos: false })
  assert.equal(c.nos, nosCapacity - 1)
  run(hz - 1)
  for (const input of [{ ...boost, brake: 1 }, { ...boost, handbrake: true, steer: 1 }]) {
    run(hz, input)
    assert.equal(c.boosting, false)
    assert.equal(c.nos, nosCapacity - hz)
  }
  c.s = track.length - 0.01
  c.speed = 38
  run(1)
  assert.equal(c.laps.length, 1)
  assert.equal(c.nos, nosCapacity - hz - 1)
  run(c.nos - 1)
  assert.equal(nosPercent(c.nos), 1)
  run(1)
  assert.equal(c.nos, 0)
  assert.equal(c.boosting, false)
  const empty = cloneCar(c)
  run(hz)
  for (let i = 0; i < hz; i++) drive(empty, neutral(), track, 3, true)
  assert.deepEqual(c, empty)
  assert.equal(makeCar(0, 'A', 0).nos, nosCapacity)
})

test('only the driving player spends NOS in a pack, with no injection after the flag', () => {
  const cars = grid('Player', 0)
  const c = cars.at(-1)!
  for (let i = 0; i < hz; i++) stepPack(cars, c, boost, track, 1, true, 'Sport')
  assert.ok(c.boosting && c.speed > 12)
  assert.ok(cars.slice(0, -1).every((other) => other.nos === nosCapacity && !other.boosting))
  c.s = track.length - 0.01
  stepPack(cars, c, boost, track, 1, true, 'Sport')
  assert.ok(c.finish && !c.boosting)
  const end = cloneCar(c)
  stepPack(cars, c, boost, track, 1, true, 'Sport')
  const copy = new Cooldown().advance([c], track, step)[0]
  assert.deepEqual(c, end)
  assert.ok(!copy.boosting && copy.nos === end.nos)
})

test('boost and horn are independent inputs, and saved laps replay exactly across handling versions', () => {
  const old = packInput({ ...gas, horn: true })
  const on = packInput({ ...gas, horn: true, nos: true })
  assert.ok(isInput(on) && unpackInput(on).nos && unpackInput(on).horn)
  assert.equal(packInput(unpackInput(on)), on)
  assert.ok(!unpackInput(old).nos)
  const records = new Map<string, string>()
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
  }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  try {
    const key = 'strada-gt:v1:ghost:riviera'
    const tape: number[] = []
    const c = makeCar(0, 'A', 0, true)
    for (let i = 0; i < 15000 && !c.finish; i++) {
      const bits = packInput({ ...botInput(c, track, [c], 0.72, 0), nos: i < 105 || (i >= 650 && i < 748) })
      tape.push(bits)
      drive(c, unpackInput(bits), track, 1, true)
    }
    // The driver brakes partway through the second requested burst.
    const used = tape.map(unpackInput).filter((u) => u.nos && u.brake <= 0.04).length
    assert.ok(c.finish && used > 105 && used < 203)
    assert.equal(c.nos, nosCapacity - used)
    const p = { track: 'riviera', mode: 'Time trial', assist: true } as Profile
    assert.ok(saveResult(p, c, 1, tape).saved)
    const ghost = getGhost('riviera')!
    assert.equal(ghost.model, handling)
    assert.equal(replayClock(track, ghost.tape, ghost.assist, ghost.model)!(track.length), c.finish)
    for (const model of [undefined, 2]) {
      const legacy = Array(8500).fill(old)
      storage.setItem(key, JSON.stringify({ tape: legacy, assist: true, model }))
      const recorded = getGhost('riviera')!
      assert.equal(recorded.model, model ?? 1)
      const reference = replayClock(track, recorded.tape, true, recorded.model)!(track.length)
      assert.equal(replayClock(track, Array(8500).fill(on), true, recorded.model)!(track.length), reference)
    }
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('TV accepts only a bounded display gauge per car', () => {
  const car = makeCar(0, 'A', 0)
  const full = publicTank(car)
  drive(car, boost, track, 1, true)
  assert.deepEqual(full, { percent: 100, active: false })
  assert.ok(publicTank(car).active)
  assert.ok(validTanks([full, publicTank(car)], 2))
  assert.ok(!validTanks([full], 2))
  for (const item of [null, {}, { ...full, inputs: [] }, { ...full, active: 1 }, { percent: 0, active: true }])
    assert.ok(!validTanks([item], 1))
  for (const percent of [101, -1, 0.5, NaN])
    assert.ok(!validTanks([{ ...full, percent }], 1))
})
