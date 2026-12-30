import assert from 'node:assert/strict'
import test from 'node:test'
import { drive, makeCar, neutral } from '../src/game/drive.ts'
import { snowGrip, snowSpray } from '../src/game/frost.ts'
import { getTrack } from '../src/game/tracks.ts'
import { snowBudget } from '../src/render/snow.ts'

const track = getTrack('lapland')
const snow = track.snow!
const grip = (s: number, x: number) => snowGrip(snow(s), x, track.info.width)

test('Lapland grooves, powder and ice agree over the start line and every lap', () => {
  assert.equal(grip(0, 0), 0.78)
  assert.equal(grip(0, 4), 0.65)
  assert.equal(grip(0, 7.5), 0.55)
  assert.equal(grip(2360, 0), 0.45)
  assert.equal(grip(2360, 7), 0.45)
  assert.equal(Math.abs(track.near(2360).bank), 0)
  assert.equal(snow(950 + 2 * track.length).exposure, 1)
  assert.equal(snow(5).exposure, 0)
  for (let s = -50; s < track.length; s++) {
    const patch = snow(s)
    assert.deepEqual(snow(s + track.length), patch)
    assert.ok(Math.abs(patch.line) < 2.15)
    for (const x of [-7.6, -2, 0, 2, 7.6]) {
      assert.ok(grip(s, x) >= 0.45 && grip(s, x) <= 0.78)
      assert.ok(Math.abs(grip(s + 1, x) - grip(s, x)) < 0.025)
    }
  }
  for (const id of ['riviera', 'canyon', 'alpine', 'hakone', 'harbor'] as const)
    assert.equal(getTrack(id).snow, undefined)
})

test('a driver brakes earlier on packed snow, loose powder and the frozen lake', () => {
  const stop = (s: number, x: number) => {
    const car = Object.assign(makeCar(0, 'Test', 0, true), { s, x, speed: 20 })
    const brake = { ...neutral(), brake: 1 }
    for (let i = 0; i < 160 && car.speed; i++) drive(car, brake, track, 1, true)
    assert.equal(car.speed, 0)
    assert.equal(car.hit, 0)
    return car.s - s
  }
  const ruts = stop(0, 0)
  const packed = stop(0, 4)
  const powder = stop(0, 7.4)
  const ice = stop(2360, snow(2360).line)
  assert.ok(ruts < packed && packed < powder && powder < ice)
  assert.ok(ice > ruts * 1.45)
})

test('a hard turn starts a controllable snow slide without applying the handbrake', () => {
  const slide = (id: 'lapland' | 'riviera') => {
    const c = Object.assign(makeCar(0, 'Test', 0, true), { s: 0, speed: 33 })
    for (let i = 0; i < 25; i++) drive(c, { ...neutral(), steer: 1 }, getTrack(id), 1, false)
    assert.ok(!c.braking && !c.hit)
    return c
  }
  const car = slide('lapland')
  assert.ok(car.slip > slide('riviera').slip * 1.45)
  const peak = car.slip
  for (let i = 0; i < 20; i++) drive(car, neutral(), track, 1, false)
  assert.ok(car.slip < peak * 0.5)
})

test('spray follows each car from loose powder to polished ice', () => {
  const ruts = snowSpray(snow(0), 0)
  assert.ok(snowSpray(snow(0), 7) > ruts)
  assert.ok(snowSpray(snow(2360), 0) < 0.15 * ruts)
})

test('snow particles scale down per TV view and on constrained phones', () => {
  const high = snowBudget(1920 * 1080, false, false, false)
  const low = snowBudget(960 * 540, true, false, false)
  const tv = snowBudget(1280 * 720, false, true, false)
  const small = snowBudget(640 * 360, true, true, true)
  assert.ok(high.flakes > low.flakes && low.flakes > tv.flakes && tv.flakes > small.flakes)
  assert.ok(high.puffs > tv.puffs && tv.puffs > small.puffs)
  assert.ok(small.flakes > 0 && small.flakes * 4 < high.flakes)
})
