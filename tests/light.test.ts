import test from 'node:test'
import assert from 'node:assert/strict'
import { LightBudget } from '../src/render/lightBudget.ts'

function sample(budget: LightBudget, fps: number, seconds: number) {
  let drawn = 0
  for (let i = 0; i < fps * seconds; i++) if (budget.paint(1 / fps)) drawn++
  return drawn
}

test('Very Low caps the picture at 30 fps across common refresh rates and draws paused photos immediately', () => {
  for (const rate of [20, 30, 36, 45, 50, 60, 72, 90, 120, 144]) {
    const budget = new LightBudget()
    assert.equal(budget.paint(0), true)
    assert.equal(sample(budget, rate, 6), Math.min(30, rate) * 6, rate + ' Hz')
    assert.equal(budget.paint(1 / 120), false)
    assert.equal(budget.paint(0), true)
  }
})

test('Very Low bounds the road surface without stretching or upscaling small screens', () => {
  const budget = new LightBudget()
  for (const [width, height] of [[1280, 800], [1024, 600], [800, 1280], [3840, 2160], [568, 320]]) {
    const size = budget.size(width, height)
    assert.ok(size.width * size.height <= 360000)
    assert.ok(Math.abs(size.width / size.height - width / height) < 0.01)
    assert.ok(size.width <= width && size.height <= height)
  }
  assert.deepEqual(budget.size(568, 320), { width: 568, height: 320 })
})

test('an occasional missed refresh does not cost the next frame on a 60 Hz tablet', () => {
  const budget = new LightBudget()
  for (let i = 0; i < 90; i++) {
    assert.equal(budget.paint(1 / 60), false)
    assert.equal(budget.paint(1 / 30), true)
    assert.equal(budget.paint(1 / 60), true)
  }
  assert.equal(budget.sparse, false)
})

test('Very Low adapts to sustained load, ignores isolated stalls and restores detail gradually', () => {
  for (const fps of [5, 20, 24]) {
    const budget = new LightBudget()
    const pixels = () => {
      const { width, height } = budget.size(1280, 800)
      return width * height
    }
    const initial = pixels()
    sample(budget, 60, 1)
    budget.paint(0.25)
    sample(budget, 60, 2)
    assert.equal(pixels(), initial)
    sample(budget, fps, fps === 5 ? 3 : 1.7)
    const medium = pixels()
    assert.ok(medium > 147456 && medium <= 230400, fps + ' fps')
    assert.equal(budget.sparse, false)
    sample(budget, fps, 8)
    const smallest = pixels()
    assert.ok(smallest <= 147456 && smallest > 145000)
    assert.equal(budget.sparse, true)
    sample(budget, 60, 6)
    assert.equal(pixels(), smallest)
    sample(budget, 60, 6)
    assert.equal(pixels(), medium)
    assert.equal(budget.sparse, false)
    sample(budget, 60, 10)
    assert.equal(pixels(), initial)
  }
})
