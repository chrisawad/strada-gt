import assert from 'node:assert/strict'
import test from 'node:test'
import { shiftLights, speedReading } from '../src/ui/speedometer.ts'

test('the needle follows road speed across both calibrated scales, without rounding to the digits', () => {
  for (const units of ['km/h', 'mph'] as const) {
    const end = units === 'km/h' ? 320 : 200
    const factor = units === 'km/h' ? 3.6 : 2.236936
    assert.deepEqual(speedReading(0, units), { value: 0, angle: -122 })
    assert.deepEqual(speedReading(end / factor / 2, units), { value: end / 2, angle: 0 })
    assert.deepEqual(speedReading(end / factor, units), { value: end, angle: 122 })
    const a = speedReading(40, units)
    const b = speedReading(40.01, units)
    assert.equal(a.value, units === 'km/h' ? 144 : 89)
    assert.equal(a.value, b.value)
    assert.ok(a.angle < b.angle)
    assert.ok(speedReading(86, units).angle < 122)
    assert.equal(speedReading(100, units).angle, 122)
  }
})

test('the rev lights build to the shift point and drop as the next gear engages', () => {
  assert.equal(shiftLights(1050), 0)
  assert.equal(shiftLights(3150), 0)
  assert.equal(shiftLights(3500), 1)
  assert.equal(shiftLights(6300), 5)
  assert.equal(shiftLights(8099), 9)
  assert.equal(shiftLights(8100), 10)
  assert.equal(shiftLights(8680), 10)
  assert.equal(shiftLights(5840), 4)
})
