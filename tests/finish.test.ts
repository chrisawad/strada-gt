import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Cooldown,
  botInput,
  cloneCar,
  drive,
  grid,
  hz,
  makeCar,
  neutral,
  packInput,
  rankCars,
  step,
  stepPack,
  unpackInput,
} from '../src/game/drive.ts'
import { DriftScore } from '../src/game/drift.ts'
import { getTrack } from '../src/game/tracks.ts'
import { delta } from '../src/game/math.ts'

test('finished cars roll past the line without changing a result, lap, replay tick or active driver', () => {
  const track = getTrack('hakone')
  const pack = grid('Player', 0)
  const first = pack.at(-1)!
  Object.assign(first, { s: track.length + 0.1, speed: 52, laps: [98.28], finish: 98.28, ticks: 5897 })
  const official = pack.map(cloneCar)
  const view = new Cooldown()
  const tv = new Cooldown()
  let visible = view.advance(pack, track, 0)
  assert.notEqual(visible.at(-1)!, first)
  assert.equal(visible[0], pack[0])
  assert.equal(visible.at(-1)!.s, first.s)
  for (let i = 0; i < 8 * hz; i++) visible = view.advance(pack, track, step)
  assert.ok(visible.at(-1)!.s > first.s + 180)
  assert.ok(visible.at(-1)!.speed > 18 && visible.at(-1)!.speed < 34)
  assert.ok(Math.abs(visible.at(-1)!.x) < track.info.width)
  let alternate = tv.advance(pack, track, 0)
  for (let i = 0; i < 8 * 24; i++) alternate = tv.advance(pack, track, 1 / 24)
  assert.deepEqual(alternate, visible)
  assert.deepEqual(pack, official)
  const previous = visible.at(-1)!.s
  const next = view.advance([cloneCar(first), ...pack.slice(0, -1)], track, 0.05, true)
  assert.ok(next[0].s > previous && next[0].s < previous + 2)
  assert.ok(next[1].s > pack[0].s)
  assert.equal(pack[1].finish, 0)
})

test('the remaining field can finish while the winner continues on a cooldown lap', () => {
  const track = getTrack('harbor')
  const pack = grid('Winner', 0)
  const human = pack.at(-1)!
  for (const [i, car] of pack.entries()) {
    car.s = track.length - (pack.length - 1 - i) * 15
    car.speed = 30
    car.ticks = 5880
  }
  human.finish = 98
  human.laps = [98]
  const fixed = cloneCar(human)
  const view = new Cooldown()
  let visual = pack
  for (let i = 0; i < 6 * hz; i++) {
    if (!pack.every((c) => c.finish)) stepPack(pack, human, neutral(), track, 1, true, 'Sport')
    visual = view.advance(pack, track, step)
  }
  assert.deepEqual(human, fixed)
  assert.equal(pack.slice().sort(rankCars)[0], human)
  assert.ok(pack.every((c) => c.finish && c.laps.length === 1))
  assert.ok(visual.every((c, i) => c.s > pack[i].s + 10))
  for (let i = 0; i < visual.length; i++) {
    for (const other of visual.slice(i + 1)) {
      const car = visual[i]
      assert.ok(Math.abs(delta(car.s - other.s, track.length)) > 4 || Math.abs(car.x - other.x) > 1.9)
    }
  }
})

test('wet tires extend braking distance and the dry courses retain normal grip', () => {
  const distance = (id: 'riviera' | 'hakone' | 'harbor' | 'canyon' | 'alpine') => {
    const car = makeCar(0, 'Driver', 0, true)
    car.s = 0
    car.speed = 41
    for (let i = 0; i < 5 * hz && car.speed > 0; i++)
      drive(car, { ...neutral(), brake: 1 }, getTrack(id), 1, true)
    return car.s
  }
  const dry = distance('riviera')
  assert.ok(distance('hakone') > dry * 1.16)
  for (const c of ['harbor', 'riviera', 'canyon', 'alpine'] as const) assert.equal(getTrack(c).grip, 1)
})

test('two harbor turns can be linked on the road and replayed from steering inputs alone', () => {
  const track = getTrack('harbor')
  const driver = makeCar(0, 'Driver', 0, true)
  const ghost = cloneCar(driver)
  const live = new DriftScore()
  const replay = new DriftScore()
  const tape: number[] = []
  while (driver.s < 515 && driver.ticks < 25 * hz) {
    const s = driver.s
    const turn = s > 341 && s < 386 ? 1 : s > 435 && s < 489 ? -1 : 0
    const input = turn
      ? { ...neutral(), steer: turn, throttle: 1, handbrake: true }
      : botInput(driver, track, [driver], 0.41, 0)
    const sample = packInput(input)
    for (let i = 0; i < 2; i++) {
      tape.push(sample)
      drive(driver, unpackInput(sample), track, 1, true)
      live.tick(driver, track.info.width)
      assert.equal(driver.hit, 0)
      assert.ok(Math.abs(driver.x) < track.info.width)
    }
  }
  assert.ok(driver.s >= 515)
  assert.ok(live.reading.points > 500)
  assert.equal(live.reading.multiplier, 2)
  for (const sample of tape) {
    drive(ghost, unpackInput(sample), track, 1, true)
    replay.tick(ghost, track.info.width)
  }
  assert.deepEqual(replay.reading, live.reading)
  assert.deepEqual(ghost, driver)
})

test('harbor rewards clean linked slides, caps the chain, and excludes steering, bumps and grass', () => {
  const track = getTrack('harbor')
  const car = makeCar(0, 'Driver', 0, true)
  const score = new DriftScore()
  car.s = 0
  car.speed = 30
  for (let i = 0; i < 20; i++) {
    drive(car, { ...neutral(), throttle: 1, steer: 1 }, track, 1, true)
    score.tick(car, track.info.width)
  }
  assert.equal(score.reading.points, 0)
  for (let i = 0; i < 36; i++) {
    drive(car, { ...neutral(), throttle: 1, steer: 1, handbrake: true }, track, 1, true)
    score.tick(car, track.info.width)
  }
  assert.ok(score.reading.points > 0)
  const start = score.reading.points
  for (let j = 0; j < 6; j++) {
    car.slip = j % 2 ? 0.36 : -0.36
    for (let i = 0; i < 24; i++) score.tick(car, track.info.width)
  }
  assert.ok(score.reading.points > start)
  assert.equal(score.reading.multiplier, 5)
  const before = score.reading.points
  car.hit = 1
  score.tick(car, track.info.width)
  assert.equal(score.reading.multiplier, 1)
  car.hit = 0
  car.x = track.info.width + 0.1
  score.tick(car, track.info.width)
  assert.equal(before, score.reading.points)
  car.x = 0
  for (let i = 0; i < 24; i++) score.tick(car, track.info.width)
  car.slip = 0
  for (let i = 0; i < 3 * hz; i++) score.tick(car, track.info.width)
  car.slip = -0.36
  score.tick(car, track.info.width)
  assert.equal(score.reading.multiplier, 1)
})
