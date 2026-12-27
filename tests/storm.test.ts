import assert from 'node:assert/strict'
import test from 'node:test'
import { forkCount, stormAt } from '../src/game/storm.ts'

test('the storm stays quiet on the grid, flashes once and leaves time for sound to arrive', () => {
  for (const time of [-3, 0, 3, NaN, Infinity]) assert.equal(stormAt(time), undefined)
  const first = stormAt(3.6)!
  assert.equal(first.strike.sample, 'near')
  assert.equal(first.bolt, 1)
  assert.ok(first.cloud > 0.5)
  const start = 3.6 - first.age
  let prev = 0
  let fading = false
  for (let ms = 0; ms <= 1000; ms++) {
    const { bolt, cloud } = stormAt(start + ms / 1000)!
    if (bolt < prev) fading = true
    if (fading) assert.ok(bolt <= prev)
    if (ms === 400) assert.ok(!bolt && cloud > 0)
    prev = bolt
  }
  const arrival = start + first.strike.delay
  assert.equal(stormAt(arrival)?.bolt, 0)
  assert.equal(stormAt(arrival + 0.6), undefined)
  assert.deepEqual(stormAt(3.6), first)
})

test('slow displays and fast clients see the same strikes and hear one cue per event', () => {
  function play(hz: number) {
    const flashes = new Map<number, number>()
    const sounds = new Map<number, string>()
    let last = -Infinity
    for (let tick = 0; tick < hz * 900; tick++) {
      const t = tick / hz
      const s = stormAt(t)
      if (!s) continue
      const { id, strike, age, bolt, cloud } = s
      if (bolt && !flashes.has(id)) {
        assert.ok(t - last >= 8)
        assert.ok(0 < cloud && cloud <= 1)
        assert.ok(strike.fork >= 0 && strike.fork < forkCount)
        assert.ok(strike.delay > 0.6 && strike.delay < 3.2)
        assert.equal(strike.sample, strike.delay > 1.8 ? 'far' : 'near')
        flashes.set(id, strike.fork)
        last = t
      }
      if (age >= strike.delay) sounds.set(id, strike.sample)
    }
    assert.ok(flashes.size > 60)
    assert.equal(new Set(flashes.values()).size, forkCount)
    assert.equal(new Set(sounds.values()).size, 2)
    assert.deepEqual([...flashes.keys()], [...sounds.keys()])
    return { flashes, sounds }
  }
  assert.deepEqual(play(10), play(120))
})
