import { clamp, delta, mix, mod, TAU } from './math.ts'
import { winterRoad } from './frost.ts'

// Distance along Hakone Rain in metres, shared by both renderers.
export const bridges = [
  [32, 156],
  [2450, 2600],
] as const

export const circuits = [
  {
    id: 'riviera',
    name: 'Riviera Coast',
    location: 'Italy',
    country: 'it',
    weather: 'Sunset',
    description: 'Fast sweepers and sea cliffs',
    width: 7.1,
    level: 1,
    knots: [
      [0, 0, 6],
      [0, 145, 6],
      [37, 285, 11],
      [122, 368, 15],
      [245, 390, 16],
      [380, 355, 12],
      [490, 372, 8],
      [594, 454, 4],
      [691, 478, 0],
      [775, 434, -3],
      [803, 347, -5],
      [777, 237, -4],
      [795, 93, 1],
      [758, -15, 7],
      [664, -81, 13],
      [555, -80, 17],
      [437, -22, 20],
      [346, -29, 20],
      [299, -103, 16],
      [282, -190, 12],
      [215, -255, 9],
      [109, -260, 5],
      [28, -207, 4],
      [0, -125, 5],
    ],
  },
  {
    id: 'canyon',
    name: 'Red Canyon',
    location: 'USA',
    country: 'us',
    weather: 'Afternoon',
    description: 'Long straights and sandstone arches',
    width: 6.9,
    level: 2,
    knots: [
      [0, 0, 0],
      [0, 180, -5],
      [-13, 320, -13],
      [40, 430, -16],
      [157, 463, -18],
      [322, 416, -15],
      [430, 444, -9],
      [542, 568, 1],
      [643, 594, 5],
      [700, 529, 10],
      [693, 435, 12],
      [594, 273, 14],
      [599, 180, 10],
      [700, 107, 4],
      [820, 107, -3],
      [901, 59, -5],
      [942, -33, -6],
      [928, -167, -3],
      [852, -250, 3],
      [733, -248, 7],
      [566, -134, 9],
      [441, -103, 8],
      [329, -149, 5],
      [218, -264, 0],
      [99, -275, 0],
      [20, -222, 2],
      [0, -128, 2],
    ],
  },
  {
    id: 'alpine',
    name: 'Alpine Pass',
    location: 'Switzerland',
    country: 'ch',
    weather: 'Morning',
    description: 'Steep climbs and tight hairpins',
    width: 6.4,
    level: 3,
    knots: [
      [0, 0, 0],
      [0, 150, 2],
      [46, 252, 7],
      [194, 327, 17],
      [244, 426, 20],
      [339, 485, 24],
      [509, 518, 29],
      [588, 595, 36],
      [669, 611, 39],
      [727, 557, 43],
      [706, 475, 44],
      [617, 420, 41],
      [548, 316, 32],
      [448, 274, 27],
      [316, 256, 23],
      [254, 194, 18],
      [276, 116, 12],
      [381, 80, 6],
      [580, 106, -3],
      [719, 64, -10],
      [798, -23, -15],
      [792, -126, -17],
      [693, -201, -17],
      [591, -185, -14],
      [501, -105, -9],
      [411, -108, -6],
      [279, -242, -3],
      [165, -294, 0],
      [67, -271, 0],
      [2, -192, 1],
      [0, -100, 0],
    ],
  },
  {
    id: 'hakone',
    name: 'Hakone Rain',
    location: 'Japan',
    country: 'jp',
    weather: 'Rain',
    description: 'Wet mountain bends and red arch bridges',
    width: 6.8,
    level: 4,
    knots: [
      [0, 0, 4],
      [0, 175, 4],
      [-44, 298, 7],
      [-33, 408, 14],
      [43, 459, 19],
      [148, 424, 25],
      [234, 443, 31],
      [316, 549, 37],
      [418, 588, 42],
      [498, 553, 44],
      [544, 435, 42],
      [648, 399, 36],
      [791, 438, 28],
      [874, 390, 22],
      [885, 300, 17],
      [812, 222, 12],
      [674, 186, 9],
      [537, 210, 7],
      [401, 199, 6],
      [331, 127, 6],
      [363, 45, 5],
      [481, -2, 5],
      [633, -49, 5],
      [706, -122, 7],
      [689, -216, 11],
      [588, -259, 17],
      [452, -220, 18],
      [332, -231, 16],
      [216, -298, 12],
      [99, -287, 8],
      [20, -219, 5],
      [0, -114, 4],
    ],
  },
  {
    id: 'harbor',
    name: 'Harbor Drift',
    location: 'Singapore',
    country: 'sg',
    weather: 'Night',
    description: 'Wide hairpins and linked drift zones',
    width: 8.4,
    level: 5,
    knots: [
      [0, 0, 1],
      [0, 120, 1],
      [24, 204, 1],
      [91, 232, 1],
      [160, 201, 1],
      [201, 107, 1],
      [251, 72, 1],
      [315, 85, 1],
      [345, 152, 1],
      [319, 245, 1.5],
      [332, 329, 2.8],
      [399, 375, 4],
      [491, 359, 4],
      [555, 281, 3],
      [653, 251, 1.5],
      [719, 199, 1],
      [721, 117, 1],
      [656, 70, 1],
      [551, 77, 1],
      [484, 42, 1],
      [485, -29, 1],
      [565, -72, 1],
      [628, -133, 1],
      [615, -212, 1],
      [543, -245, 1],
      [430, -201, 1],
      [352, -124, 2],
      [260, -137, 3],
      [175, -231, 2],
      [87, -250, 1],
      [18, -206, 1],
      [0, -127, 1],
    ],
  },
  {
    id: 'lapland',
    name: 'Lapland Frost',
    location: 'Finland',
    country: 'fi',
    weather: 'Snow',
    description: 'Snowy switchbacks and a frozen lake',
    width: 7.85,
    level: 6,
    knots: [
      [0, 0, 3],
      [0, 72, 3],
      [8, 136, 3],
      [35, 222, 6],
      [143, 287, 10],
      [175, 359, 14],
      [158, 437, 19],
      [201, 523, 25],
      [310, 564, 33],
      [424, 535, 39],
      [459, 454, 43],
      [423, 386, 46],
      [363, 341, 48],
      [339, 271, 44],
      [378, 213, 40],
      [461, 216, 34],
      [563, 311, 29],
      [624, 349, 26],
      [709, 333, 22],
      [743, 275, 18],
      [700, 207, 14],
      [608, 159, 10],
      [589, 77, 6],
      [668, -9, 2],
      [762, -85, 0],
      [783, -196, 0],
      [724, -286, 0],
      [596, -314, 0],
      [442, -261, 0],
      [341, -280, 0],
      [199, -351, 0],
      [80, -373, 1],
      [11, -283, 3],
      [0, -230, 3],
      [0, -161, 3],
    ],
  },
] as const

export type Circuit = (typeof circuits)[number]
export type CircuitId = Circuit['id']
export const isCircuit = (id: unknown): id is CircuitId => circuits.some((c) => c.id === id)

// World +X is right, -Z is down the grid. Knot coordinates are east, north, altitude in metres.
// Resample the closed Hermite spline once by arc length. Physics, road meshes, clocks,
// driver AI and both maps then agree about what any distance around the lap means.
type Point = { x: number; y: number; z: number }
export type Frame = Point & { heading: number; slope: number; curve: number; bank: number }
function spline(points: Circuit['knots']) {
  const knots = points.map(([x, north, y]) => ({ x, y, z: -north }))
  const len = knots.length
  const at = (i: number) => knots[mod(i, len)]
  const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  const samples: Point[] = [knots[0]]
  const distances = [0]
  for (let i = 0; i < len; i++) {
    const a = at(i - 1),
      b = at(i),
      c = at(i + 1),
      d = at(i + 2)
    const segment = dist(b, c)
    const m1 = segment / (dist(a, b) + segment)
    const m2 = segment / (dist(c, d) + segment)
    for (let j = 1; j <= 192; j++) {
      const t = j / 192
      const hermite = (k: keyof Point) =>
        mix(b[k], c[k], t * t * (3 - 2 * t)) +
        t * (1 - t) * ((1 - t) * (c[k] - a[k]) * m1 - t * (d[k] - b[k]) * m2)
      const p = { x: hermite('x'), y: hermite('y'), z: hermite('z') }
      distances.push(distances[distances.length - 1] + dist(samples[samples.length - 1], p))
      samples.push(p)
    }
  }
  const length = distances[distances.length - 1]
  const count = Math.round(length)
  const frames: Frame[] = []
  for (let i = 0, j = 0; i < count; i++) {
    const s = (i * length) / count
    while (distances[j + 1] < s) j++
    const t = (s - distances[j]) / (distances[j + 1] - distances[j])
    const a = samples[j],
      b = samples[j + 1]
    frames.push({
      x: mix(a.x, b.x, t),
      y: mix(a.y, b.y, t),
      z: mix(a.z, b.z, t),
      heading: 0,
      slope: 0,
      curve: 0,
      bank: 0,
    })
  }
  const frame = (i: number) => frames[mod(i, count)]
  frames.forEach((f, i) => {
    const a = frame(i - 2),
      b = frame(i + 2)
    f.heading = Math.atan2(b.x - a.x, a.z - b.z)
    f.slope = (b.y - a.y) / 4
  })
  frames.forEach((f, i) => {
    f.curve = delta(frame(i + 6).heading - frame(i - 6).heading, TAU) / 12
    f.bank = -clamp(delta(frame(i + 18).heading - frame(i - 18).heading, TAU) * 0.18, -0.092, 0.092)
  })
  return { frames, length }
}

export function buildTrack(info: Circuit) {
  const { frames, length } = spline(info.knots)
  const n = frames.length
  function near(s: number) {
    return frames[mod(Math.round((s * n) / length), n)]
  }
  function sample(s: number, lateral = 0): Frame {
    // Divide first so a full lap maps exactly to the first frame.
    const i = mod((s / length) * n, n)
    const a = frames[Math.floor(i)],
      b = frames[(Math.floor(i) + 1) % n],
      t = i - Math.floor(i)
    const heading = a.heading + delta(b.heading - a.heading, TAU) * t
    const bank = mix(a.bank, b.bank, t)
    return {
      x: mix(a.x, b.x, t) + Math.cos(heading) * lateral,
      y: mix(a.y, b.y, t) + bank * lateral,
      z: mix(a.z, b.z, t) + Math.sin(heading) * lateral,
      bank,
      heading,
      slope: mix(a.slope, b.slope, t),
      curve: mix(a.curve, b.curve, t),
    }
  }
  const xs = frames.map((f) => f.x),
    zs = frames.map((f) => f.z)
  const west = Math.min(...xs),
    east = Math.max(...xs),
    north = Math.min(...zs),
    south = Math.max(...zs)
  const scale = 96 / Math.max(east - west, (south - north) * 1.4)
  function point(s: number) {
    const f = near(s)
    return { x: 50 + (f.x - (east + west) / 2) * scale, y: 36 + (f.z - (north + south) / 2) * scale }
  }
  let path = ''
  for (let i = 0; i < 200; i++) {
    const p = point((i * length) / 200)
    path += (i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2)
  }
  const snow = info.id === 'lapland' ? winterRoad(frames, length) : undefined
  const grip = snow ? 0.65 : info.id === 'hakone' ? 0.81 : 1
  return {
    info,
    snow,
    grip,
    length,
    frames,
    near,
    sample,
    point,
    path: path + 'Z',
    bounds: { west, east, north, south },
  }
}

export type Track = ReturnType<typeof buildTrack>
const cache = new Map<CircuitId, Track>()
export function getTrack(id: CircuitId) {
  if (!cache.has(id)) cache.set(id, buildTrack(circuits.find((c) => c.id === id)!))
  return cache.get(id)!
}
