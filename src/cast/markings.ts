import { mod } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'
import { snowEdges } from './frost.ts'

type Row = { x: number; y: number; scale: number; s: number; curve: number }

export function paintEdges(
  ctx: CanvasRenderingContext2D,
  rows: Row[],
  w: number,
  halfWidth: number,
  track: Track,
  detail: 'far' | 'compact' | 'near',
  markers: HTMLCanvasElement[],
) {
  const circuit = track.info
  const desert = circuit.id === 'canyon',
    coast = circuit.id === 'riviera',
    wet = circuit.weather === 'Rain',
    port = circuit.id === 'harbor'
  // Draw the modelled road edges in a single path for each material.
  // Midpoints with subpixel screen-space error can share a straight segment.
  const smooth = [rows[0]]
  const tol = detail === 'compact' ? 0.85 : w < 960 ? 0.46 : 0.62
  for (let i = 1; i < rows.length - 1; i++) {
    const s = smooth[smooth.length - 1],
      m = rows[i],
      e = rows[i + 1]
    const dy = e.y - s.y
    const k = (m.y - s.y) / dy
    if (
      k < 0 ||
      k > 1 ||
      !Number.isFinite(k) ||
      Math.abs(m.x - s.x - (e.x - s.x) * k) +
        (halfWidth + 1) * Math.abs(m.scale - s.scale - (e.scale - s.scale) * k) >
        tol
    )
      smooth.push(m)
  }
  smooth.push(rows[rows.length - 1])
  const band = (x1: number, x2: number, col: string | CanvasGradient, z1 = 0, z2 = z1, period = 0) => {
    const path = period ? rows : smooth
    ctx.fillStyle = col
    ctx.beginPath()
    let i = 0
    const n = path.length - 1
    while (i < n) {
      if (period && mod(path[i + 1].s, period) >= period * 0.5) {
        i++
        continue
      }
      const first = i
      const a = path[i]
      ctx.moveTo(a.x + x1 * a.scale, a.y - z1 * a.scale)
      do {
        const p = path[++i]
        ctx.lineTo(p.x + x1 * p.scale, p.y - z1 * p.scale)
      } while (i < n && (!period || mod(path[i + 1].s, period) < period * 0.5))
      for (let j = i; j >= first; j--) {
        const p = path[j]
        ctx.lineTo(p.x + x2 * p.scale, p.y - z2 * p.scale)
      }
      ctx.closePath()
    }
    ctx.fill()
  }
  const edge = halfWidth + 1
  const metal = port ? '#544f76' : wet ? '#454858' : '#625b57'
  const shine = wet ? '#adbbcf' : coast ? '#ffe7c5' : '#dfdfdc'
  const curb = wet ? '#afbccd' : '#eee9de'
  // Fixed world stations line the outside of the bend. Draw the far set
  // before the nearer scenery, so they can disappear behind the next hill.
  for (const p of rows) {
    if (p.s % 16 || Math.abs(p.curve) < 0.006) continue
    const side = -Math.sign(p.curve)
    const size = 1.92 * p.scale
    const x = p.x + side * (edge + 0.49) * p.scale
    if (x < -size || x > w + size) continue
    ctx.fillStyle = metal
    ctx.fillRect(x - 0.055 * p.scale, p.y - 1.42 * p.scale, 0.11 * p.scale, 1.42 * p.scale)
    ctx.drawImage(markers[side < 0 ? 0 : 1], x - size / 2, p.y - 3.21 * p.scale, size, size)
  }
  if (track.snow) {
    snowEdges(ctx, rows, halfWidth, track.snow, detail === 'far')
    return smooth
  }
  for (const d of [-1, 1]) {
    const xf = d * halfWidth
    const rail = edge * d
    if (coast) band(xf - 0.11 * d, xf + d * (d > 0 ? 3.65 : 2.16), '#453e27')
    else band(xf - 0.11 * d, xf + d * 1.4, '#14142450')
    if (detail === 'far') {
      band(xf - 0.7 * d, xf, curb)
      band(rail, rail, metal, 0.43, 0.83)
      band(rail, rail, port ? (d < 0 ? '#11d9ec' : '#fb398b') : shine, 0.73, 0.83)
      continue
    }
    if (detail === 'near') {
      band(
        xf - 0.06 * d,
        xf + d * 0.85,
        wet ? '#39444daa' : port ? '#292036aa' : coast ? '#806c60' : '#837873b0',
      )
      band(xf - 0.9 * d, xf + 0.05 * d, '#11142292')
      band(xf - 0.94 * d, xf - 0.81 * d, curb)
    }
    band(xf - 0.68 * d, xf + 0.02 * d, curb)
    band(xf - 0.68 * d, xf + 0.02 * d, wet ? '#c72a28' : '#dc2b19', 0, 0, 4)
    if (detail === 'near') band(xf - 0.51 * d, xf, '#0e10222b')
    for (const p of rows) {
      if (p.s % (detail === 'compact' ? 8 : 4)) continue
      const t = p.scale,
        x = p.x + rail * t,
        y = p.y
      if (x < -4 || x > w + 4) continue
      ctx.fillStyle = metal
      ctx.fillRect(x - t * 0.07, y - 0.78 * t, 0.14 * t, 0.79 * t)
      if (t > 20) {
        ctx.fillStyle = shine
        ctx.fillRect(x - t * 0.07, y - 0.56 * t, 0.038 * t, 0.56 * t)
      }
      if (p.s % 8 === 0) {
        ctx.fillStyle = '#f44f18'
        ctx.fillRect(x - 0.06 * t, y - 0.93 * t, 0.12 * t, 0.09 * t)
      }
    }
    band(rail, rail, metal, 0.43, 0.83)
    if (detail === 'near') {
      band(rail, rail, '#10101d59', 0.52, 0.61)
      band(rail, rail, '#f0eee749', 0.61, 0.73)
    }
    band(rail, rail, port ? (d < 0 ? '#11d9ec' : '#fb398b') : shine, 0.73, 0.83)
  }
  if (desert) {
    band(-0.18, -0.05, '#ffcb3c')
    band(0.05, 0.18, '#ffcb3c')
  } else band(-0.07, 0.07, wet ? '#ffffffe0' : '#fff9f0c7', 0, 0, 12)
  return smooth
}
