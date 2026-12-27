import test from 'node:test'
import assert from 'node:assert/strict'
import { TVPerformance, resolutions, surfacePixels, type TVLayout } from '../src/cast/performance.ts'
import { readTVStats } from '../src/cast/stats.ts'
import { TVHistory } from '../src/cast/history.ts'
import type { Frame } from '../src/cast/protocol.ts'

const hd = { width: 1280, height: 720 }
const full = { width: 1920, height: 1080 }
const uhd = { width: 3840, height: 2160 }
function trial(settings: Partial<TVLayout> = {}) {
  const tv = new TVPerformance({ surface: hd, webgl: true, seats: 1, reflections: false, ...settings })
  let now = 100
  let packet = 0
  tv.frame(now)
  tv.frame((now += 1100)) // the first paint may include shader compilation
  function run(fps: number, seconds = 1) {
    const results: string[] = []
    for (let i = 0; i < fps * seconds; i++) {
      packet += 20
      while (packet >= fps) {
        tv.receive()
        packet -= fps
      }
      const action = tv.frame((now += 1000 / fps))
      if (action) results.push(action)
    }
    return results
  }
  return { tv, run, stall: (ms: number) => tv.frame((now += ms)) }
}

test('a TV measures the web surface and fits the true size between budget steps', () => {
  assert.deepEqual(surfacePixels(1280, 720, 3), uhd)
  assert.deepEqual(surfacePixels(1280, 720, 1.5), full)
  assert.deepEqual(surfacePixels(1280, 720, Number.NaN), hd)
  assert.deepEqual(resolutions({ width: 1366, height: 768 }).at(-1), { width: 1366, height: 768 })
  assert.deepEqual(resolutions(uhd, { width: 2048, height: 1024 }).at(-1), { width: 1820, height: 1024 })
  assert.deepEqual(resolutions({ width: 7680, height: 4320 }).at(-1), uhd)
  assert.deepEqual(resolutions({ width: 1080, height: 1920 }).at(-1), { width: 1080, height: 1920 })
  assert.deepEqual(resolutions({ width: 426, height: 240 }), [{ width: 426, height: 240 }])
  for (const surface of [hd, full, uhd, { width: 855, height: 481 }, { width: 2880, height: 1440 }]) {
    const sizes = resolutions(surface)
    sizes.forEach((r, i) => {
      assert.ok(r.width <= surface.width && r.height <= surface.height)
      if (i) assert.ok(r.width > sizes[i - 1].width)
    })
  }
})
test('30 Hz is healthy for WebGL and Light, independent of 20 race updates per second', () => {
  for (const webgl of [true, false]) {
    const { tv, run } = trial({ webgl })
    assert.deepEqual(run(30, 15), [])
    assert.deepEqual(tv.size, hd)
    assert.deepEqual(tv.stats, { fps: 30, updates: 20, view: webgl ? '3D' : 'Light' })
    run(60, 2)
    assert.equal(tv.stats?.fps, 60)
    assert.equal(tv.stats?.updates, 20)
  }
})
test('forced software 3D starts small even after a fast GPU, and still probes higher sizes', () => {
  const { tv, run } = trial({ surface: full, start: full, software: true, keep3D: true })
  assert.deepEqual(tv.size, { width: 640, height: 360 })
  assert.deepEqual(run(12, 3), [])
  assert.equal(tv.stats?.view, '3D')
  // Finish the partial slow sample, then sustain four three-second steps.
  assert.deepEqual(run(30, 13), ['resize', 'resize', 'resize', 'resize'])
  assert.deepEqual(tv.size, full)
})
test('a stable high-density display probes up to 4K, with effects only after native resolution', () => {
  const { tv, run } = trial({ surface: uhd, reflections: true })
  assert.deepEqual(tv.size, hd)
  assert.deepEqual(run(30, 2), [])
  run(30, 4)
  assert.deepEqual(tv.size, full)
  run(30, 9)
  assert.deepEqual(tv.size, uhd)
  assert.equal(tv.reflections, false)
  run(30, 3)
  assert.equal(tv.reflections, true)
  run(15)
  assert.equal(tv.reflections, false)
  assert.deepEqual(tv.size, uhd)
})
test('solo and split layouts have independent ceilings, warm-up periods and upgrade decisions', () => {
  for (const seats of [2, 3, 6]) {
    const { tv, run } = trial({ seats, surface: full, reflections: true })
    assert.equal(tv.size.height, 540)
    run(30, 3)
    assert.equal(tv.size.height, 540)
    run(30, 18)
    assert.deepEqual(tv.size, full)
    assert.equal(tv.reflections, false)
  }
})
test('a single stall is tolerated, sustained misses reduce size before dropping WebGL', () => {
  const { tv, run, stall } = trial()
  run(60, 1)
  stall(280)
  run(60, 2)
  assert.deepEqual(tv.size, hd)
  // Start on a fresh one-second window.
  const active = trial()
  assert.deepEqual(active.run(23), [])
  assert.deepEqual(active.run(23), ['resize'])
  assert.equal(active.tv.size.height, 540)
  assert.deepEqual(active.run(15), ['resize'])
  assert.equal(active.tv.size.height, 360)
  assert.deepEqual(active.run(15), ['fallback'])
})
test('Auto holds steady 24 fps 3D at 360p without confusing it with upgrade headroom', () => {
  const { tv, run } = trial()
  assert.deepEqual(run(24, 10), ['resize', 'resize'])
  assert.deepEqual(tv.proven, { width: 640, height: 360 })
  assert.deepEqual(tv.stats, { fps: 24, updates: 20, view: '3D' })
  assert.deepEqual(run(30, 5), ['resize'])
  assert.equal(tv.size.height, 540)
  assert.deepEqual(trial().run(19, 3), ['resize', 'resize', 'fallback'])
})

test('Auto distinguishes 24 fps on a 60 Hz panel from repeated hitches with the same average', () => {
  const start = { width: 640, height: 360 }
  for (const stable of [true, false]) {
    const { tv, stall } = trial({ start })
    const changes = []
    for (let i = 0; i < 72; i++) {
      const gap = stable ? (i % 2 ? 50 : 100 / 3) : (i % 3 ? 25 : 75)
      const action = stall(gap)
      if (action) changes.push(action)
    }
    assert.equal(tv.stats?.fps, 24)
    assert.deepEqual(changes, stable ? [] : ['fallback'])
    assert.deepEqual(tv.proven, stable ? start : undefined)
  }
})

test('Light recovers after a short overload and never drops below its minimum', () => {
  const { tv, run } = trial({ webgl: false })
  assert.deepEqual(run(12, 4), ['resize', 'resize'])
  assert.equal(tv.size.height, 360)
  run(30, 4)
  assert.equal(tv.size.height, 360)
  run(30, 4)
  assert.deepEqual(tv.size, hd)
  assert.deepEqual(tv.stats, { fps: 30, updates: 20, view: 'Light' })
})
test('a steady 28 Hz display recovers even when a startup hitch spoils one window', () => {
  for (const webgl of [true, false]) {
    const startup = trial({ webgl })
    startup.run(28, 2)
    assert.equal(startup.stall(1044), undefined)
    startup.run(28)
    startup.stall(650)
    assert.deepEqual(startup.run(28), [])
    assert.deepEqual(startup.tv.size, hd)
    // Force two genuine drops and wait at the device's measured ceiling.
    const { tv, run } = trial({ webgl })
    run(28)
    assert.deepEqual(run(12, 2), ['resize', 'resize'])
    assert.equal(tv.size.height, 360)
    run(28, 10)
    assert.deepEqual(tv.size, hd)
    assert.equal(tv.stats?.fps, 28)
  }
})
test('a bad upgrade is rolled back, backed off, then capped for this layout', () => {
  const { tv, run } = trial({ surface: full })
  run(30, 3)
  assert.equal(tv.size.height, 900)
  run(16)
  assert.deepEqual(tv.size, hd)
  assert.deepEqual(run(30, 23), [])
  run(30)
  assert.equal(tv.size.height, 900)
  run(23, 2)
  assert.deepEqual(run(30, 90), [])
  assert.deepEqual(tv.size, hd)
  // A smaller floor remains recoverable even after a higher level failed.
  run(15)
  run(30, 9)
  assert.deepEqual(tv.size, hd)
  const next = trial({ surface: full })
  next.run(30, 7)
  assert.deepEqual(next.tv.size, full)
})
test('a failed upgrade waits for healthy time even across a second resolution drop', () => {
  const { tv, run } = trial({ surface: uhd, webgl: false })
  run(30, 3)
  assert.equal(tv.size.height, 900)
  run(12, 2)
  assert.equal(tv.size.height, 540)
  run(27, 30)
  run(30, 5)
  assert.deepEqual(tv.size, hd)
  run(30, 18)
  assert.deepEqual(tv.size, { width: 1440, height: 810 })
  run(30)
  assert.equal(tv.size.height, 900)
})
const tvSurface = { width: 1918, height: 1078 }
test('an uneven 33 fps can recover from 540p without ignoring long stalls', () => {
  const { tv, run, stall } = trial({ surface: tvSurface, webgl: false })
  run(12)
  assert.equal(tv.size.height, 540)
  const uneven = (seconds: number) => {
    // Two 50ms gaps, 8 short frames and 23 two-refresh frames per second.
    for (let s = 0; s < seconds; s++)
      for (let i = 0; i < 33; i++)
        stall((1000 / 60) * (i === 8 || i === 25 ? 3 : (i % 4 === 0 && i < 32) || i === 2 ? 1 : 2))
  }
  uneven(5)
  assert.equal(tv.stats?.fps, 33)
  assert.deepEqual(tv.size, { width: 1281, height: 720 })
  for (let s = 0; s < 6; s++) {
    stall(105)
    for (let i = 0; i < 32; i++) stall(895 / 32)
  }
  assert.equal(tv.size.height, 720)
  uneven(6)
  assert.deepEqual(tv.size, tvSurface)
})
test('Light finds a sustainable step between 540p and 720p and remembers only proven sizes', () => {
  const { tv, run } = trial({ surface: tvSurface, webgl: false })
  run(12)
  run(33, 5)
  assert.equal(tv.proven?.height, 540)
  assert.equal(tv.size.height, 720)
  run(22, 2)
  run(33, 5)
  assert.deepEqual(tv.size, { width: 1121, height: 630 })
  assert.equal(tv.proven?.height, 540)
  run(33, 19)
  assert.equal(tv.size.height, 720)
  run(22, 2)
  run(33, 40)
  assert.equal(tv.size.height, 630)
  assert.deepEqual(tv.size, tv.proven)
  const again = trial({ surface: tvSurface, webgl: false, start: tv.proven })
  assert.deepEqual(again.tv.size, tv.size)
  again.run(30, 10)
  assert.deepEqual(again.tv.size, tvSurface)
  assert.deepEqual(trial({ start: uhd }).tv.size, hd)
})
test('Auto detects a very slow 3D start within a second and ignores one slow paint', () => {
  const { run } = trial()
  assert.deepEqual(run(12), ['resize', 'resize', 'fallback'])
  const start = trial()
  start.stall(380)
  assert.deepEqual(start.run(60, 2), [])
  assert.deepEqual(start.tv.size, hd)
})
test('3D keeps scaling without leaving WebGL, even with sustained slow frames', () => {
  const { tv, run } = trial({ surface: tvSurface, keep3D: true })
  assert.deepEqual(run(12, 12), ['resize', 'resize'])
  assert.equal(tv.size.height, 360)
  assert.equal(tv.stats?.view, '3D')
  assert.equal(tv.stats?.fps, 12)
  run(30, 20)
  assert.deepEqual(tv.size, tvSurface)
})
test('pausing keeps the readout without counting time away as load or upgrade headroom', () => {
  const { tv, run, stall } = trial({ surface: uhd })
  run(30, 2)
  const before = tv.stats
  tv.reset()
  assert.equal(tv.stats, before)
  stall(8000)
  stall(33)
  run(30, 2)
  assert.deepEqual(tv.size, hd)
  assert.equal(tv.stats?.updates, 20)
  run(30)
  assert.equal(tv.size.height, 900)
})
test('the diagnostics channel accepts old rates and ignores unrelated or impossible fields', () => {
  const old = { fps: 30, updates: 20, view: 'Light' }
  assert.deepEqual(readTVStats(old), old)
  assert.equal(readTVStats({ ...old, fps: -1 }), undefined)
  assert.equal(readTVStats({ ...old, updates: NaN }), undefined)
  assert.equal(readTVStats({ ...old, view: 'other' }), undefined)
  const picture = { ...hd, surfaceWidth: 1920, surfaceHeight: 1080, reason: 'slow' }
  assert.deepEqual(readTVStats({ ...old, picture: { ...picture, extra: 'ignored' }, junk: 1 }), {
    ...old,
    picture,
  })
  for (const invalid of [{ width: 1921 }, { height: 1.5 }, { surfaceWidth: Infinity }, { height: '720' }]) {
    assert.deepEqual(readTVStats({ ...old, picture: { ...picture, ...invalid } }), old)
  }
  assert.equal(readTVStats({ ...old, picture: { ...picture, reason: 'other' } })?.picture?.reason, undefined)
  assert.equal(readTVStats({ ...old, view: '3D', picture })?.picture?.reason, undefined)
  const last3D = { fps: 12, height: 360 }
  const status = { ...old, picture: { ...picture, last3D } }
  assert.deepEqual(readTVStats(status), status)
  for (const invalid of [{ fps: -3 }, { fps: 900 }, { height: 0 }, { height: 5000 }]) {
    const picture = { ...status.picture, last3D: { ...last3D, ...invalid } }
    assert.equal(readTVStats({ ...old, picture })?.picture?.last3D, undefined)
  }
  assert.equal(readTVStats({ ...status, view: '3D' })?.picture?.last3D, undefined)
})

test('TV start settings are scoped to circuit, race type, surface and driver count and expire after a day', () => {
  const log = new TVHistory()
  const race: Frame = {
    type: 'raceView',
    revision: 10,
    stage: 'running',
    mode: 'Race',
    track: 'hakone',
    time: 15,
    count: 0,
    laps: 2,
    units: 'km/h',
    cars: [],
  }
  const item = { surface: tvSurface, size: { width: 960, height: 540 }, view: 'Light' as const, measured: 1 }
  log.save(race, 1, item)
  assert.deepEqual(log.load(race, 1, tvSurface, 6000), item)
  assert.equal(log.load({ ...race, track: 'riviera' }, 1, tvSurface, 6000), undefined)
  assert.equal(log.load({ ...race, mode: 'Time trial' }, 1, tvSurface, 6000), undefined)
  assert.equal(log.load(race, 2, tvSurface, 6000), undefined)
  assert.equal(log.load(race, 1, full, 6000), undefined)
  assert.equal(log.load(race, 1, tvSurface, 0), undefined)
  assert.equal(log.load(race, 1, tvSurface, 86400001), undefined)
  log.save(race, 1, { ...item, size: uhd })
  assert.equal(log.load(race, 1, tvSurface, 6000), undefined)
})
