import { MeshBuilder, type XYZ } from './art.ts'
import { clamp, mix, TAU } from '../game/math.ts'

// Local +Z is the tail, wheelbase 2.72 m. Cross sections interpolate width,
// centre deck height, fender crown and shoulder at successive body stations.
const stations = [
  [-2.33, 0.73, 0.483, 0.52, 0.42],
  [-2.23, 0.882, 0.53, 0.593, 0.47],
  [-2.02, 0.961, 0.588, 0.716, 0.553],
  [-1.65, 1.003, 0.656, 0.813, 0.646],
  [-1.35, 1.005, 0.685, 0.838, 0.686],
  [-0.95, 0.96, 0.723, 0.795, 0.678],
  [-0.15, 0.943, 0.781, 0.757, 0.689],
  [0.51, 0.96, 0.79, 0.795, 0.729],
  [0.93, 1.012, 0.805, 0.892, 0.793],
  [1.39, 1.058, 0.838, 0.956, 0.826],
  [1.79, 1.04, 0.861, 0.942, 0.801],
  [2.06, 0.994, 0.893, 0.91, 0.771],
  [2.235, 0.94, 0.917, 0.886, 0.752],
]
function profile(z: number, k: number) {
  let i = 1
  while (i < stations.length - 1 && z > stations[i][0]) i++
  const a = stations[Math.max(0, i - 2)][k],
    b = stations[i - 1][k],
    c = stations[i][k],
    d = stations[Math.min(stations.length - 1, i + 1)][k]
  const t = clamp((z - stations[i - 1][0]) / (stations[i][0] - stations[i - 1][0]))
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}
const tailZ = (x: number, y: number) =>
  2.242 -
  0.154 * Math.pow(Math.abs(x), 3) -
  0.135 * (y - 0.72) ** 2 -
  0.078 * Math.exp(-((y - 0.56) ** 2) / 0.015) * (0.28 + Math.abs(x)) +
  0.016 * Math.exp(-((y - 0.861) ** 2) / 0.0033)
const center = (z: number) => profile(z, 2)
const width = (z: number) => profile(z, 1)
const hood = (z: number, x: number) => {
  const u = Math.abs(x) / width(z)
  const crown = profile(z, 3)
  return mix(center(z), crown, Math.exp(-((u - 0.793) ** 2) / 0.043)) - 0.036 * Math.pow(u, 9)
}
function rear(u: number, v: number, lift = 0): XYZ {
  return [u, v, tailZ(u, v) + lift]
}

const white = 0xffffff,
  dark = 0x16171a,
  black = 0x08090c
const paint = 0,
  trim = 1,
  glass = 2,
  diffuser = 3,
  chrome = 4,
  led = 5,
  lamp = 6,
  headlight = 7,
  tire = 8,
  grille = 9,
  carbon = 10
const ring = (u: number) => [Math.cos(u * TAU), Math.sin(u * TAU)]

export function bodyGeometry(detail: boolean, distant = false) {
  const m = new MeshBuilder()
  // Preserve the shell, arches and canopy. Subdivide the smaller panels
  // less finely for TV opponents and the 360p player model.
  const steps = (n: number) => distant && n > 2 ? Math.ceil(n * 0.55) : n
  const panel: MeshBuilder['panel'] = (cols, rows, ...args) => m.panel(steps(cols), steps(rows), ...args)
  const lat = detail ? 19 : distant ? 5 : 9,
    lon = detail ? 87 : distant ? 24 : 36
  const zAt = (v: number) => mix(-2.33, 2.235, v)
  const sidePoint = (z: number, s: number, k: number) => {
    const w = width(z)
    const top = hood(z, w * 0.94)
    const y = profile(z, 4)
    const arch = Math.min(Math.abs(z + 1.355), Math.abs(z - 1.365))
    const low = arch < 0.401 ? 0.36 + Math.sqrt(Math.max(0, 0.401 ** 2 - arch ** 2)) : 0.146
    const xs = [0.94, 0.974, 0.998, 1.008, 1.006, 0.978, 0.942, 0.956, 0.968]
    const ys = [
      top,
      mix(top, y, 0.19),
      mix(top, y, 0.54),
      y,
      mix(y, low, 0.24),
      mix(y, low, 0.45),
      mix(y, low, 0.78),
      mix(y, low, 0.92),
      low,
    ]
    // The lip runs around the tyre rather than through it.
    const x = w * xs[k] * s + (arch < 0.41 ? s * 0.026 * Math.sin((Math.PI * k) / 8) : 0)
    const zz = z + clamp((z - 1.75) / 0.485) * (tailZ(x, ys[k]) - 2.235)
    return [x, ys[k], zz] as XYZ
  }
  for (const s of [-1, 1]) {
    m.panel(
      lat,
      lon,
      (u, v) => {
        const z = zAt(v)
        const x = width(z) * 0.94 * u * s
        return [x, hood(z, x), z - Math.max(0, (z - 1.75) / 0.485) * 0.154 * Math.abs(x) ** 3]
      },
      white,
      paint,
    )
    m.panel(8, lon, (u, v) => sidePoint(zAt(v), s, Math.round(u * 8)), white, paint)
    m.panel(
      3,
      lon,
      (u, v) => {
        const [x, y, z] = sidePoint(zAt(v), s, 8)
        return [x * (1 - u * 0.194), y - 0.02 * u, z]
      },
      black,
      trim,
    )
    m.box([s * 0.922, 0.131, 0], [0.108, 0.077, 2.04], dark, carbon)
    m.box([s * 0.828, 0.26, 0], [0.093, 0.16, 3.98], dark, trim)
    for (const z of [-1.355, 1.365]) {
      m.panel(
        detail ? 28 : 14,
        1,
        (u, v) => {
          const angle = mix(-0.29, Math.PI + 0.29, u)
          const a = z + Math.cos(angle) * (0.401 + v * 0.026)
          const h = 0.36 + Math.sin(angle) * (0.401 + v * 0.026)
          return [s * (width(a) * 1.015 - 0.008 * v), h, a]
        },
        white,
        paint,
      )
    }
    // Hood outlets, side intake and inset door cuts.
    m.panel(
      3,
      5,
      (u, v) => {
        const x = (0.265 + u * 0.135 + v * 0.052) * s,
          z = -1.85 + v * 0.57
        return [x, hood(z, x) + 0.009, z]
      },
      dark,
      grille,
    )
    m.quad(
      [0.967 * s, 0.197, 0.4],
      [0.993 * s, 0.635, 0.546],
      [1.027 * s, 0.688, 0.913],
      [1.013 * s, 0.199, 0.926],
      black,
      grille,
    )
    m.quad(
      [0.965 * s, 0.202, 0.375],
      [0.991 * s, 0.632, 0.52],
      [1.006 * s, 0.637, 0.56],
      [0.99 * s, 0.185, 0.47],
      white,
      paint,
    )
    m.box([s * 0.966, 0.677, 0.357], [0.016, 0.026, 0.142], dark, trim)
    // Narrow panel gaps follow the door skin between the wheel arches.
    if (detail) {
      for (const z of [-0.872, 0.377]) {
        m.panel(
          1,
          5,
          (u, v) => {
            const t = Math.round(v * 5) + 3
            const at = sidePoint(z + v * 0.112 + 0.006 * u, s, t)
            return [at[0] + s * 0.002, at[1], at[2]]
          },
          dark,
          trim,
        )
      }
    }
    // Projecting side mirrors with a curved painted shell and glass insert.
    m.quad(
      [s * 0.801, 0.772, -0.728],
      [s * 0.887, 0.742, -0.626],
      [s * 1.054, 0.859, -0.59],
      [s * 1.041, 0.886, -0.755],
      dark,
      carbon,
    )
    panel(
      detail ? 16 : 8,
      7,
      (u, v) => {
        const b = v * Math.PI,
          a = u * TAU
        return [
          s * (1.043 + Math.sin(b) * Math.cos(a) * 0.129),
          0.905 + 0.067 * Math.cos(b),
          -0.676 + Math.sin(b) * Math.sin(a) * 0.101,
        ]
      },
      white,
      paint,
    )
    panel(
      12,
      2,
      (u, v) => {
        const [a, b] = ring(u)
        return [s * (1.05 + 0.101 * a * v), 0.91 + 0.042 * b * v, -0.587]
      },
      0x777e85,
      glass,
    )
  }
  m.box([0, 0.175, 0], [1.72, 0.138, 4.31], black, trim)
  m.box([0, 0.51, 1.8], [1.84, 0.54, 0.53], black, trim)

  // Curved greenhouse. All glass, roof, pillars and louvres share the same
  // parametric surface, which avoids gaps between the rear glass and pillars.
  function canopy(z: number, u: number, lift = 0): XYZ {
    const base = hood(z, 0.4) - 0.009
    const rise =
      z < -0.27
        ? 0.562 * Math.sin(clamp((z + 1.254) / 0.984) * Math.PI * 0.5)
        : z < 0.37
          ? 0.537 + 0.026 * Math.cos((z + 0.27) * 3.27)
          : 0.524 * Math.pow(1 - clamp((z - 0.37) / 1.552) ** 1.54, 1.45)
    const wide = 0.805 - 0.089 * clamp(rise / 0.52) - 0.052 * clamp(z - 0.63)
    const x = wide * u
    const y = base + rise * (0.987 - 0.092 * u * u - 0.77 * Math.pow(u, 8)) + lift
    return [x, y, z]
  }
  m.panel(lat * 2, detail ? 49 : 20, (u, v) => canopy(mix(-1.252, 1.921, v), u * 2 - 1), white, paint)
  for (const s of [-1, 1]) {
    panel(
      9,
      24,
      (u, v) => {
        const z = mix(-1.112 + 0.078 * u, 0.97 - 0.317 * u, v)
        const [x, y] = canopy(z, s * (1 - 0.159 * u))
        return [x + 0.012 * s, mix(0.758 + 0.063 * v, y + 0.016, clamp(u * 4)), z]
      },
      0x243444,
      glass,
    )
    panel(
      3,
      12,
      (u, v) => {
        const z = mix(-1.238, 1.65, v)
        const [x, y] = canopy(z, s)
        return [mix(x, s * width(z) * 0.88, u), mix(y, hood(z, width(z) * 0.88), u), z]
      },
      white,
      paint,
    )
    panel(2, 12, (u, v) => canopy(mix(-1.16, -0.252, v), s * (0.79 + 0.07 * u), 0.009), white, paint)
  }
  panel(lat * 2, 12, (u, v) => canopy(mix(-1.16, -0.273, v), (u * 2 - 1) * 0.795, 0.007), 0x26405a, glass)
  panel(
    lat * 2,
    17,
    (u, v) => canopy(mix(0.401, 1.776, v), (u * 2 - 1) * (0.796 - v * 0.089), 0.009),
    0x1d2834,
    glass,
  )
  for (let i = 0; i < 6; i++) {
    const z = 1.16 + i * 0.115
    panel(lat, 2, (u, v) => canopy(z + 0.071 * v, (u * 2 - 1) * 0.695, 0.026 + v * 0.012), 0x151820, carbon)
  }
  // Front splitter, intakes and a pair of swept DRL strips.
  panel(
    24,
    4,
    (u, v) => {
      const x = (u * 2 - 1) * 0.74
      return [x, 0.14 + v * (hood(-2.33, x) - 0.14), -2.329 + 0.065 * x * x]
    },
    white,
    paint,
  )
  panel(
    32,
    5,
    (u, v) => {
      const x = u * 2 - 1
      return [x * 0.93, 0.099 + v * 0.061, -2.392 + 0.212 * x ** 4 + 0.023 * v]
    },
    dark,
    carbon,
  )
  panel(
    32,
    4,
    (u, v) => {
      const x = u * 2 - 1
      return [x * 0.93, 0.158, -2.392 + 0.212 * x ** 4 + 0.027 + 0.25 * v]
    },
    dark,
    carbon,
  )
  panel(
    22,
    6,
    (u, v) => {
      const x = u * 2 - 1
      return [x * (0.499 - 0.091 * v), 0.156 + 0.211 * v + 0.032 * x * x, -2.344 + 0.008 * x * x]
    },
    black,
    grille,
  )
  for (const s of [-1, 1]) {
    panel(
      9,
      5,
      (u, v) => {
        const x = 0.521 + 0.243 * u - 0.062 * v
        return [s * x, 0.158 + 0.239 * v + 0.024 * u, -2.349 + 0.052 * u]
      },
      black,
      grille,
    )
    panel(
      12,
      3,
      (u, v) => {
        return [s * (0.506 + u * 0.274 - 0.069 * v), 0.157 + v * 0.236, -2.358 + 0.051 * u]
      },
      0x171717,
      grille,
    )
    panel(
      5,
      6,
      (u, v) => {
        const z = -2.294 + 0.399 * v
        const x = (0.486 + 0.208 * u + 0.134 * v) * s
        return [x, hood(z, x) + 0.013, z]
      },
      black,
      glass,
    )
    panel(
      5,
      3,
      (u, v) => {
        const z = -2.279 + 0.034 * v + 0.094 * u ** 2
        const x = (0.492 + 0.22 * u) * s
        return [x, hood(z, x) + 0.032, z]
      },
      white,
      headlight,
    )
  }
  // Rounded rear deck, inset full-width lamp housing and sculpted diffuser.
  panel(
    lat * 3,
    detail ? 24 : 13,
    (u, v) => {
      const x = (u * 2 - 1) * (0.916 + 0.038 * Math.sin(v * Math.PI))
      const y = mix(0.156, hood(2.235, x), v)
      return rear(x, y)
    },
    white,
    paint,
  )
  panel(
    lat * 3,
    4,
    (u, v) => {
      const x = (u * 2 - 1) * 0.954
      return rear(x, 0.704 + 0.151 * v - 0.018 * x * x, 0.012)
    },
    black,
    trim,
  )
  panel(
    lat * 3,
    4,
    (u, v) => {
      const x = (u * 2 - 1) * 0.941
      const y = 0.855 + 0.025 * v - 0.018 * x * x
      return rear(x, y, 0.018 - 0.014 * v * v)
    },
    white,
    paint,
  )
  for (const s of [-1, 1]) {
    panel(
      lat,
      5,
      (u, v) => {
        const x = s * mix(0.252 - 0.057 * v, 0.908 + 0.025 * v, u)
        return rear(x, 0.72 + 0.082 * v + 0.009 * u ** 3 - 0.019 * Math.sin(u * 3.14), 0.023)
      },
      0x680004,
      lamp,
    )
    panel(
      lat,
      3,
      (u, v) => {
        const x = s * mix(0.255 - 0.045 * v, 0.907 - 0.016 * v, u)
        const y = 0.751 + 0.016 * v - 0.014 * Math.sin(3.14159 * u) + 0.036 * Math.max(0, u - 0.89) * 9
        return rear(x, y, 0.036)
      },
      0xff2415,
      led,
    )
    panel(
      12,
      9,
      (u, v) => {
        const x = s * (0.458 + 0.408 * u + 0.042 * (1 - v) + 0.011 * Math.sin(Math.PI * u))
        return rear(x, 0.354 + 0.081 * u + (0.294 - 0.083 * u) * v, 0.016)
      },
      0x0c1015,
      grille,
    )
    panel(
      lat,
      3,
      (u, v) => {
        const x = s * (0.493 + 0.404 * u)
        return rear(x, 0.36 + 0.075 * u - 0.07 * v, 0.026 + 0.031 * v)
      },
      white,
      paint,
    )
  }
  panel(
    lat * 3,
    4,
    (u, v) => {
      const x = (u * 2 - 1) * 0.954
      const y = mix(0.095, 0.364 + 0.074 * Math.cos(x * 3.5), v)
      return rear(x, y, 0.042)
    },
    dark,
    diffuser,
  )
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.257
    m.box([x, 0.192, tailZ(x, 0.2) + 0.036], [0.023, 0.203, 0.179], dark, carbon, 0, 0.13)
  }
  // Plate recess and metal edge.
  m.box([0, 0.559, 2.234], [0.604, 0.19, 0.056], 0x22252c, trim)
  m.box([0, 0.557, 2.266], [0.568, 0.16, 0.018], black, trim)
  m.box([0, 0.654, 2.267], [0.439, 0.009, 0.014], 0x7e8792, chrome)
  for (const s of [-1, 1]) {
    const tail = tailZ(0.408, 0.323)
    panel(
      detail ? 24 : 12,
      3,
      (u, v) => {
        const [a, b] = ring(u)
        const r = 0.102 + 0.009 * Math.sin(v * Math.PI)
        return [s * 0.406 + r * a, 0.307 + 0.096 * b, tail + 0.135 * v]
      },
      0xa8a196,
      chrome,
    )
    panel(
      detail ? 36 : 18,
      6,
      (u, v) => {
        const [a, b] = ring(u)
        const r = 0.093 + 0.009 * Math.cos(v * Math.PI)
        return [s * 0.406 + r * a, 0.307 + 0.942 * r * b, tail + 0.135 + 0.01 * Math.sin(v * Math.PI)]
      },
      0xdbe0e4,
      chrome,
    )
    panel(
      detail ? 24 : 12,
      1,
      (u, v) => {
        const [a, b] = ring(u)
        return [s * 0.406 + 0.084 * a, 0.307 + 0.079 * b, tail + 0.08 + 0.055 * v]
      },
      0x343335,
      diffuser,
    )
    panel(
      detail ? 24 : 12,
      1,
      (u, v) => {
        const [a, b] = ring(u)
        return [s * 0.406 + 0.086 * a * v, 0.307 + 0.082 * b * v, tail + 0.084]
      },
      black,
      trim,
    )

    // Swept wing uprights with a carbon fibre endplate.
    m.box([s * 0.51, 1.053, 1.938], [0.04, 0.356, 0.171], dark, carbon, 0, -0.26)
    m.box([s * 0.51, 0.902, 1.91], [0.09, 0.047, 0.278], dark, trim)
    m.quad(
      [s * 0.997, 1.18, 1.828],
      [s * 0.997, 1.169, 2.086],
      [s * 0.997, 1.299, 2.163],
      [s * 0.997, 1.288, 1.864],
      dark,
      carbon,
    )
  }
  panel(
    lat * 2,
    12,
    (u, v) => {
      const x = (u * 2 - 1) * 0.999
      const [a, b] = ring(v)
      return [x, 1.206 + 0.036 * x * x + 0.026 * b + 0.024 * a, 1.986 + 0.143 * a - 0.044 * x * x]
    },
    0x242326,
    carbon,
  )
  if (distant) {
    // The low-detail wheels are rotationally symmetric. Bake them into the
    // body so each rival needs one opaque draw instead of five.
    for (const side of [-1, 1])
      for (const z of [-1.355, 1.365]) {
        const strip = (a: number, b: number, x: number, x2: number, color: number, kind: number) => {
          m.panel(
            12,
            1,
            (u, v) => {
              const [c, s] = ring(u)
              const r = mix(a, b, v)
              return [side * ((z > 0 ? 0.907 : 0.856) + mix(x, x2, v)), 0.354 + c * r, z + s * r]
            },
            color,
            kind,
          )
        }
        strip(0.35, 0.35, -0.14, 0.125, 0x111214, tire)
        strip(0.35, 0.266, 0.125, 0.155, 0x17181b, tire)
        strip(0.266, 0.239, 0.155, 0.155, 0x9da2a8, chrome)
        strip(0.239, 0, 0.155, 0.146, 0x30343b, trim)
      }
  }
  return m.build()
}

export function wheelGeometry(detailed: boolean) {
  const m = new MeshBuilder()
  const segments = detailed ? 40 : 22
  const strip = (a: number, b: number, x: number, x2: number, color: number, kind: number) => {
    m.panel(
      segments,
      1,
      (u, v) => {
        const [c, s] = ring(u)
        const r = mix(a, b, v)
        return [mix(x, x2, v), c * r, s * r]
      },
      color,
      kind,
    )
  }
  strip(0.35, 0.35, -0.14, 0.125, 0x111214, tire)
  strip(0.35, 0.331, 0.125, 0.15, 0x242426, tire)
  strip(0.331, 0.266, 0.15, 0.156, 0x121316, tire)
  strip(0.266, 0.258, 0.156, 0.158, 0xb1bac5, chrome)
  strip(0.258, 0.245, 0.158, 0.139, 0x41434b, chrome)
  strip(0.245, 0.245, 0.139, 0.057, 0x35353b, trim)
  strip(0, 0.242, 0.06, 0.06, 0x0a0c10, trim)
  strip(0.061, 0.188, 0.073, 0.073, 0x777b82, chrome)
  strip(0.183, 0.19, 0.074, 0.074, 0xaba89d, chrome)
  strip(0, 0.073, 0.16, 0.154, 0x53565b, chrome)
  strip(0, 0.041, 0.17, 0.17, 0x090a0f, trim)
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5
    m.box([0.165, 0.053 * Math.cos(a), 0.053 * Math.sin(a)], [0.017, 0.012, 0.012], 0x838589, chrome)
  }
  for (let i = 0; i < 10; i++) {
    const a = (i * TAU) / 10
    const p = (r: number, t: number, edge = 0): XYZ => [
      0.153 + Math.sin(r * 10) * 0.014 + edge,
      r * Math.cos(t + a),
      r * Math.sin(t + a),
    ]
    m.quad(p(0.063, -0.14), p(0.253, 0.062), p(0.253, 0.147), p(0.063, 0.19), 0x424853, chrome)
    m.quad(
      p(0.063, -0.14),
      p(0.253, 0.062),
      p(0.253, 0.037, -0.006),
      p(0.063, -0.17, -0.009),
      0xb1b3b6,
      chrome,
    )
    m.quad(p(0.063, 0.19), p(0.253, 0.147), p(0.253, 0.168, -0.032), p(0.063, 0.25, -0.028), 0x1f2229, trim)
    if (detailed)
      for (let j = 0; j < 3; j++) {
        const t = j * 0.15 + 0.024,
          r = 0.169 - j * 0.018
        const k = (q: number, b: number): XYZ => [0.075, q * Math.cos(a + b), q * Math.sin(a + b)]
        m.quad(k(r, t), k(r + 0.008, t), k(r + 0.008, t + 0.046), k(r, t + 0.046), black, trim)
      }
  }
  return m.build()
}
