import test from 'node:test'
import assert from 'node:assert/strict'
import { driverSheet, fieldSheet, nearestView } from '../src/cast/angles.ts'
import { LightChase } from '../src/cast/chase.ts'
import { makeCar } from '../src/game/drive.ts'
import { delta, TAU } from '../src/game/math.ts'
import { getTrack, circuits } from '../src/game/tracks.ts'
import { rainBudget } from '../src/render/rain.ts'

test('Light follows every corner continuously across heading wraps and the finish line', () => {
  // Approximately 33 frames per second, including every circuit's sharpest bend.
  for (const { id } of circuits) {
    const track = getTrack(id)
    const chase = new LightChase()
    const car = { ...makeCar(0, 'Chris', 1), s: 0, x: 0, speed: 39 }
    let previous = chase.view(track, car, 0)
    let turns = 0
    for (let s = 1.2; s <= track.length + 20; s += 1.2) {
      car.s = s % track.length
      const view = chase.view(track, car, s / car.speed)
      assert.ok(Math.abs(delta(view.heading - previous.heading, TAU)) < 0.045, id)
      assert.ok(Math.abs(view.side / view.back - previous.side / previous.back) < 0.01, id)
      assert.ok(Math.abs(view.side / view.back) < 0.15, id)
      assert.ok(Math.abs(view.yaw - previous.yaw) < 0.015, id)
      if (Math.abs(view.frame.curve) > 0.01 && view.yaw * view.frame.curve > 0) turns++
      previous = view
    }
    assert.ok(turns > 40, id)
  }
})

test('Light steering cues survive a pause, opposite split-screen turns and a restart', () => {
  const track = getTrack('harbor')
  const chase = new LightChase()
  const solo = new LightChase()
  const a = { ...makeCar(0, 'A', 0), s: 185, steer: 0.5, speed: 32, slip: 0.025 }
  const b = { ...a, s: 1728, paint: 1, steer: -0.5, slip: -0.025 }
  for (let i = 0; i < 25; i++) {
    const time = i / 30
    const left = chase.view(track, b, time)
    const right = chase.view(track, a, time)
    assert.deepEqual(right, solo.view(track, a, time))
    assert.deepEqual(right, chase.view(track, a, time))
    assert.ok(left.yaw < 0 && right.yaw > 0)
    assert.ok(driverSheet.angles[nearestView(driverSheet.angles, right.yaw)] > 0)
    a.s++
    b.s++
  }
  assert.deepEqual(chase.view(track, a, 0), new LightChase().view(track, a, 0))
  assert.equal(chase.view(track, b, 0, true).side, 0)
})

test('Light uses more precise poses near centre and keeps extreme slides on the sheet', () => {
  for (const { angles, columns, rows, cellWidth, cellHeight } of [driverSheet, fieldSheet]) {
    assert.ok(Number.isInteger(rows))
    assert.ok(columns * cellWidth <= 2048)
    assert.ok(rows * cellHeight <= 2048)
    assert.equal(angles[nearestView(angles, 0)], 0)
    assert.equal(nearestView(angles, -1), 0)
    assert.equal(nearestView(angles, 1), angles.length - 1)
    for (const [i, yaw] of angles.entries()) {
      assert.equal(nearestView(angles, yaw), i)
      assert.equal(nearestView(angles, -yaw), angles.length - 1 - i)
    }
  }
  assert.ok(driverSheet.angles[nearestView(driverSheet.angles, 0.02)] > 0)
})

test('TV rain scales per view while keeping the handset and full-size budgets intact', () => {
  const sd = 640 * 360
  const full = 1920 * 1080
  assert.deepEqual(rainBudget(sd, false, false, false), { drops: 6600, spray: 104 })
  assert.deepEqual(rainBudget(sd, true, false, false), { drops: 2300, spray: 50 })
  assert.deepEqual(rainBudget(sd, false, true, false), { drops: 880, spray: 14 })
  assert.deepEqual(rainBudget(full * 4, false, true, false), { drops: 3600, spray: 64 })
  assert.deepEqual(rainBudget(full, true, true, true), { drops: 1150, spray: 50 })
  const small = rainBudget(sd / 6, true, true, true)
  assert.ok(small.drops > 0 && small.drops < 880)
  assert.ok(small.spray > 0 && small.spray < 14)
})
