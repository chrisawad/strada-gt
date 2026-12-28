import test from 'node:test'
import assert from 'node:assert/strict'
import { getTrack } from '../src/game/tracks.ts'
import { makeCar, grid, neutral, stepPack } from '../src/game/drive.ts'
import { publicCar, validFrame, splitGrid, type Frame } from '../src/cast/protocol.ts'

test('TV layouts tile every pixel without overlap for one to six seats', () => {
  for (let n = 1; n <= 6; n++)
    for (const portrait of [true, false]) {
      const cells = splitGrid(n, portrait)
      assert.equal(cells.length, n)
      assert.ok(Math.abs(cells.reduce((sum, t) => sum + t.width * t.height, 0) - 1) < 1e-9)
      cells.forEach((a, i) => {
        assert.equal(a.id, i)
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= 1 && a.y + a.height <= 1)
        for (const b of cells.slice(i + 1)) {
          assert.ok(
            a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
          )
        }
      })
    }
})
test('receiver drops invalid or private fields and accepts a real race through the final lap', () => {
  const car = publicCar(makeCar(0, 'Ari', 0))
  const frame: Frame = {
    type: 'raceView',
    revision: 1,
    stage: 'running',
    mode: 'Race',
    time: 0,
    count: -1,
    laps: 1,
    track: 'riviera',
    units: 'km/h',
    cars: [car],
  }
  assert.equal(validFrame(frame), true)
  for (const extra of [
    { room: 'private' },
    { code: 'abc' },
    { inputs: [1] },
    { token: 'ticket' },
    { cars: [] },
    { cars: Array(7).fill(car) },
    { time: NaN },
    { count: 5 },
    { revision: 1.7 },
    { track: 'wrong' },
    { laps: 6 },
    { cars: [{ ...car, inputs: [] }] },
    { cars: [{ ...car, speed: Infinity }] },
    { cars: [{ ...car, name: '\u0000' }] },
  ])
    assert.equal(validFrame({ ...frame, ...extra }), false)
  const pack = grid('Jo', 0)
  assert.equal(pack.length, 4)
  const player = pack.at(-1)!
  const track = getTrack('riviera')
  for (let tick = 0; tick < 10000 && !player.finish; tick++) {
    stepPack(pack, player, { ...neutral(), throttle: 1 }, track, 1, true, 'Sport')
    if (tick % 4 === 0) assert.ok(validFrame({ ...frame, cars: pack.map(publicCar) }))
  }
  assert.ok(player.finish)
})
