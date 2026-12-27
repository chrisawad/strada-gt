import test from 'node:test'
import assert from 'node:assert/strict'
import { getTrack } from '../src/game/tracks.ts'
import { behind } from '../src/game/mirror.ts'
import { turnedToPortrait } from '../src/game/landscape.ts'
import { screenTilt, normalizedTilt, tiltMeter, driftAngle, driftSpeed, TiltDrift } from '../src/game/tilt.ts'
import {
  cloneCar,
  drive,
  hornBit,
  isInput,
  makeCar,
  neutral,
  packInput,
  replayClock,
  unpackInput,
} from '../src/game/drive.ts'

const track = getTrack('riviera')
test('mirror follows the road across the finish line and ignores the car alongside', () => {
  const driver = makeCar(0, 'Jo', 0, true)
  const rival = makeCar(1, 'Ari', 1, true)
  driver.s = 4
  rival.s = track.length - 6
  const visible = (already = false) => behind(driver, [rival], track.length, already)
  assert.equal(visible(), false)
  driver.ticks = 10
  assert.equal(visible(), true)
  rival.s = driver.s
  assert.equal(visible(), false)
  rival.s = driver.s + 10
  assert.equal(visible(), false)
  rival.s = driver.s - 3
  rival.x = 7
  assert.equal(visible(), false)
  rival.s = driver.s - 80
  assert.equal(visible(), false)
  assert.equal(visible(true), true)
  rival.s = driver.s - 93
  assert.equal(visible(true), false)
  rival.s = driver.s - 12
  rival.finish = 76
  assert.equal(visible(), false)
  rival.finish = 0
  driver.finish = 73
  assert.equal(visible(), false)
})
test('tilt has a rest zone, proportional steering and consistent signs in four orientations', () => {
  const right = [
    [0, 18, 0],
    [18, 0, 90],
    [0, -18, 180],
    [-18, 0, 270],
    [-18, 0, -90],
  ] as const
  for (const [b, g, a] of right) {
    assert.ok(Math.abs(screenTilt(b, g, a) - 18) < 1e-6)
    assert.ok(Math.abs(screenTilt(-b, -g, a) + 18) < 1e-6)
  }
  assert.ok(Math.abs(screenTilt(90, 50, 0)) < 1e-6)
  assert.equal(normalizedTilt(1.99, 'Quick'), 0)
  assert.equal(normalizedTilt(-32, 'Gentle'), -1)
  assert.equal(normalizedTilt(19, 'Quick'), 1)
  assert.ok(normalizedTilt(13, 'Gentle') < normalizedTilt(13, 'Normal'))
  assert.equal(normalizedTilt(13, 'Quick'), -normalizedTilt(-13, 'Quick'))
})

test('only the last ten degrees toward portrait release landscape on phones and tablets', () => {
  for (const sign of [-1, 1]) {
    for (const angle of [90, -90, 270]) {
      assert.equal(turnedToPortrait(68 * sign, 66, angle), false)
      assert.equal(turnedToPortrait(79 * sign, -89, angle), false)
      assert.equal(turnedToPortrait(81 * sign, 89, angle), true)
      assert.equal(turnedToPortrait(49 * sign, 3, angle), true)
      assert.equal(turnedToPortrait(13 * sign, 0, angle), false)
    }
    for (const angle of [0, 180]) {
      assert.equal(turnedToPortrait(21, sign * 74, angle), false)
      assert.equal(turnedToPortrait(3, sign * 71, angle), true)
      assert.equal(turnedToPortrait(0, sign * 10, angle), false)
    }
  }
})
test('horn survives a packet round trip and never changes the racing line', () => {
  const a = makeCar(0, 'Jo', 0, true)
  const b = cloneCar(a)
  const base = { ...neutral(), throttle: 1, steer: 0.5 }
  const off = packInput(base),
    on = packInput({ ...base, horn: true })
  assert.equal(on ^ off, hornBit)
  assert.ok(isInput(on) && unpackInput(on).horn)
  assert.ok(!unpackInput(off).horn)
  for (let i = 0; i < 260; i++) {
    drive(a, unpackInput(on), track, 1, true)
    drive(b, unpackInput(off), track, 1, true)
  }
  assert.deepEqual(a, b)
})
test('legacy ghosts keep the recorded lap time and the new assist leaves more steering to the player', () => {
  const tape = Array(8500).fill(packInput({ ...neutral(), throttle: 1 }))
  const classic = replayClock(track, tape, true, 1)!(track.length)
  const assisted = replayClock(track, tape, true)!(track.length)
  const manual = replayClock(track, tape, false)!(track.length)
  assert.ok(Math.abs(classic - 85.28599) < 0.001)
  assert.ok(assisted > classic + 8)
  assert.ok(manual > assisted + 8)
})
test('drift rotates the car, countersteering catches it quickly and brake cuts auto throttle', () => {
  const road = Object.assign(makeCar(0, 'Jo', 0, true), { speed: 36, s: 12 })
  const slide = cloneCar(road),
    brake = cloneCar(road)
  const corner = { ...neutral(), steer: 1, throttle: 1 }
  for (let i = 0; i < 24; i++) {
    drive(road, corner, track, 1, true)
    drive(slide, { ...corner, handbrake: true }, track, 1, true)
    drive(brake, { ...corner, brake: 1 }, track, 1, true)
  }
  assert.ok(slide.yaw > road.yaw * 1.25 && slide.skid > 0.8 && slide.slip > 0.3)
  assert.ok(brake.speed < slide.speed && slide.speed < road.speed)
  const before = slide.yaw
  for (let i = 0; i < 5; i++) drive(slide, { ...corner, steer: -1 }, track, 1, true)
  assert.ok(slide.yaw < before && slide.steer < -0.4)
})

test('tilt drifting requires a sustained, deliberate turn at speed and releases on brake or countersteer', () => {
  for (const mode of ['Quick', 'Normal', 'Gentle'] as const) {
    for (const dir of [-1, 1]) {
      const drift = new TiltDrift()
      const angle = driftAngle(mode)
      const full = { Gentle: 32, Normal: 23, Quick: 15 }[mode]
      const tilt = (x: number, t: number, brake = false, v = 25) => drift.sample(dir * x, mode, v, brake, t)
      assert.equal(angle, { Gentle: 48, Normal: 40, Quick: 32 }[mode])
      assert.equal(normalizedTilt(dir * full, mode), dir)
      assert.ok(Math.abs(tiltMeter(dir * angle, mode, true) - dir * 0.875) < 1e-7)
      assert.equal(tilt(full, 0), false)
      // Sustaining the old trigger angle should now just steer.
      assert.equal(tilt(full + 8, 1), false)
      assert.equal(tilt(full + 8, 250), false)
      assert.equal(tilt(angle + 1, 300, false, driftSpeed - 0.1), false)
      assert.equal(tilt(angle + 1, 350), false)
      assert.equal(tilt(angle - 1, 410), false)
      assert.equal(tilt(angle, 430), false)
      assert.equal(tilt(angle, 589), false)
      assert.equal(tilt(angle, 590), true)
      assert.equal(tilt(angle - 4, 610), true)
      assert.equal(tilt(angle - 6, 630), false)
      assert.equal(tilt(angle + 1, 640), false)
      assert.equal(tilt(angle + 1, 800), true)
      assert.equal(tilt(angle + 1, 810, true), false)
      assert.equal(tilt(angle + 1, 1200), false)
      assert.equal(tilt(full, 1210), false)
      assert.equal(tilt(angle + 1, 1220), false)
      assert.equal(tilt(angle + 1, 1390), true)
      assert.equal(tilt(-angle - 1, 1420), false)
      assert.equal(tilt(-angle - 1, 1580), true)
      assert.equal(tilt(-angle - 1, 1620, false, 10), false)
      assert.equal(tilt(-angle - 1, 1920), false)
      drift.clear()
      assert.equal(tilt(-angle - 1, 2100), false)
      assert.equal(tilt(-angle - 1, 2270), true)
      assert.equal(tilt(0, 2310), false)
    }
  }
})
