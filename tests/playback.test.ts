import test from 'node:test'
import assert from 'node:assert/strict'
import { getTrack } from '../src/game/tracks.ts'
import { makeCar } from '../src/game/drive.ts'
import { RacePlayback } from '../src/cast/playback.ts'
import { TVPerformance } from '../src/cast/performance.ts'
import { publicCar, type Frame } from '../src/cast/protocol.ts'

const track = getTrack('riviera')
function at(time: number): Frame {
  return {
    type: 'raceView',
    revision: Math.round(time * 600),
    stage: 'running',
    mode: 'Race',
    time,
    count: -1,
    laps: 2,
    track: 'riviera',
    units: 'km/h',
    cars: [publicCar({ ...makeCar(0, 'Elena', 0, true), s: time * 50, speed: 50 })],
  }
}

test('steady 180 km/h motion through delayed, lost and bunched Cast updates at 30 and 60 Hz', () => {
  const delays = [35, 45, 70, 130, 41, 125, 170, 25, 25, 90, 45, 60]
  for (const hz of [30, 60]) {
    for (const rate of [12, 20]) {
      const view = new RacePlayback()
      const packets: { now: number; frame: Frame }[] = []
      let latest = 0
      for (let n = 0; n < 30 * rate; n++) {
        if (n % 19 === 5) continue
        latest = Math.max(latest, (1000 * n) / rate + delays[n % delays.length])
        packets.push({ now: latest, frame: at(n / rate) })
      }
      let previous = 0
      const errors: number[] = []
      for (let n = 0; n < hz * 29; n++) {
        const now = (n * 1000) / hz
        while (packets.length && packets[0].now <= now) {
          const packet = packets.shift()!
          view.push(packet.frame, packet.now)
        }
        if (!view.cars.length) continue
        view.draw(now, track)
        const s = view.cars[0].s
        if (n > hz * 2) {
          assert.ok(s > previous)
          errors.push(Math.abs(((s - previous) * hz) / 50 - 1))
          assert.ok(now - (s * 1000) / 50 < 155)
        }
        previous = s
      }
      errors.sort((a, b) => a - b)
      assert.ok(errors[Math.floor(0.95 * errors.length)] < 0.01)
    }
  }
})

test('brief gaps predict lateral motion, then freeze. Pause, restarts and finishes stay authoritative', () => {
  const view = new RacePlayback()
  const frame = at(10)
  frame.cars[0].yaw = 0.12
  view.push(frame, 100)
  view.draw(180, track)
  assert.ok(view.cars[0].x > 0.35)
  view.draw(490, track)
  const end = view.cars[0].s
  assert.ok(end <= 511 && end > 509)
  view.draw(680, track)
  assert.equal(view.cars[0].s, end)
  view.push({ ...frame, stage: 'paused' }, 700)
  view.draw(950, track)
  assert.equal(view.cars[0].s, 500)
  view.push(frame, 1200)
  const done = at(10.1)
  done.cars[0].finish = 10.099
  view.push(done, 1300)
  view.draw(1400, track)
  assert.equal(view.cars[0].s, 505)
  assert.equal(view.cars[0].finish, 10.099)
  view.push(at(0), 1450)
  assert.equal(view.cars[0].s, 0)
})

test('TV lowers resolution before switching renderer, recovers after a single stall and measures the feed', () => {
  const tv = new TVPerformance()
  let t = 100
  tv.frame(t, true)
  tv.frame((t += 1100), true)
  function run(fps: number, seconds: number) {
    for (let i = 0; i < fps * seconds; i++) {
      if (!(i % 3)) tv.receive()
      tv.frame((t += 1000 / fps), tv.level < 2)
    }
  }
  run(60, 2)
  assert.deepEqual(tv.stats, { fps: 60, updates: 20, view: '3D' })
  tv.frame((t += 280), true)
  run(60, 2)
  assert.equal(tv.level, 0)
  run(15, 1)
  assert.equal(tv.level, 1)
  run(15, 1)
  assert.equal(tv.level, 2)
  run(30, 3)
  assert.equal(tv.level, 2)
  assert.equal(tv.stats?.view, 'Light')
  run(20, 3)
  assert.equal(tv.level, 3)
})
