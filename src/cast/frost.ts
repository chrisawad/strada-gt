import { mod, TAU } from '../game/math.ts'
import { snowGust, type SnowSection } from '../game/frost.ts'
import { hz, type Car } from '../game/drive.ts'
import { paintedCanvas } from '../render/paintedCanvas.ts'

type Row = { x: number; y: number; scale: number; s: number }
export function snowEdges(
  ctx: CanvasRenderingContext2D,
  rows: Row[],
  width: number,
  snow: (s: number) => SnowSection,
  far: boolean,
) {
  // Reuse each row's surface sample across both banks and all tire grooves.
  const sections = rows.map((p) => snow(p.s))
  const heights = rows.map((p, i) => (1 - 0.73 * sections[i].lake) * (1 + 0.12 * Math.sin(p.s * 0.14)))
  const band = (a: number, b: number, paint: string, offset: 'line' | 'bank' | 'lane', lo = 0, hi = 0) => {
    ctx.fillStyle = paint
    ctx.beginPath()
    for (let j = 0; j < rows.length * 2; j++) {
      const first = j < rows.length
      const i = first ? j : rows.length * 2 - 1 - j
      const p = rows[i]
      const section = sections[i]
      const height = offset === 'bank' ? heights[i] : 1
      const x = p.x + ((offset === 'line' ? section.line : 0) + (first ? a : b)) * p.scale
      const y = p.y - (first ? lo : hi) * p.scale * height
      if (j === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.fill()
  }
  // Blue ice fades in over the same stations as the grip reduction.
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i]
    const amount = sections[i].ice
    if (amount <= 0.01) continue
    ctx.globalAlpha = 0.76 * amount
    ctx.fillStyle = '#245987'
    ctx.beginPath()
    ctx.moveTo(a.x - width * a.scale, a.y)
    ctx.lineTo(a.x + width * a.scale, a.y)
    ctx.lineTo(b.x + width * b.scale, b.y + 0.52)
    ctx.lineTo(b.x - width * b.scale, b.y + 0.52)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  band(-1.62, 1.62, '#142d521c', 'line')
  for (const side of [-1, 1]) {
    const edge = side * width
    const center = side * 0.87
    band(center - 0.39, center + 0.39, '#1a2d583a', 'line')
    if (!far) band(center - 0.23, center + 0.23, '#15234132', 'line')
    band(edge - side * 1.6, edge + side * 0.63, '#e2eeff54', 'lane')
    band(edge - side * 0.63, edge + side * 1.12, '#b0c5df', 'lane')
    band(edge + side * 0.52, edge + side * 1.4, '#94abd0', 'bank', 0, 0.95)
    band(edge + side * 0.83, edge + side * 1.08, '#abbeda', 'bank', 0.53, 0.78)
    band(edge + side * 0.54, edge + side * 0.83, '#60799e', 'bank', 0, 0.47)
    band(edge + side * 1.4, edge + side * 2.8, '#d8ecff', 'bank', 0.95, 0.69)
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i]
      if (p.s % 12 !== 0) continue
      const x = p.x + side * (width + 1.18) * p.scale
      const wide = Math.max(1.2, 0.117 * p.scale)
      ctx.fillStyle = '#e9323f'
      ctx.fillRect(x, p.y - 1.98 * p.scale, wide, (1.38 + 0.56 * sections[i].lake) * p.scale)
      ctx.fillStyle = '#fffbe3'
      ctx.fillRect(x, p.y - 1.63 * p.scale, wide, 0.28 * p.scale)
    }
  }
}

// A few depth layers project drifting flakes relative to the moving car.
// One path per layer, shared by the TV and low-power driving view.
export function flurries(
  ctx: CanvasRenderingContext2D,
  car: Car,
  zone: SnowSection,
  w: number,
  h: number,
  horizon: number,
  clock: number,
  sparse: boolean,
) {
  const gust = snowGust(car.s, car.ticks ? car.ticks / hz : clock, zone)
  const total = Math.min(sparse ? 45 : 154, Math.ceil(w * 0.16))
  const drift = clock * 0.084 + Math.sin(clock) * 0.024
  for (let layer = 0; layer < 3; layer++) {
    const width = Math.max(1, (0.0026 + layer * 0.0016) * h)
    ctx.strokeStyle = ['#cbe7ff69', '#ecf8ffac', '#ffffffcb'][layer]
    ctx.lineWidth = width
    ctx.beginPath()
    for (let i = layer; i < total; i += 3) {
      const r = mod(i * 0.69137 + car.s * (0.003 + layer * 0.0016), 1)
      // Wrap offscreen, even when the flakes are far from the camera.
      const size = 1.14 + r * r * 1.18
      const x = w * (0.5 + (mod(i * 0.397 + drift * (1 + layer * 0.33), 1) - 0.5) * size)
      const y = horizon + (mod(i * 0.7243 + clock * (0.119 + 0.067 * layer), 1) - 0.47) * h * size
      const stretch = car.speed * (0.00017 + 0.00022 * layer)
      ctx.moveTo(x, y)
      ctx.lineTo(x + 0.6 * width + (x - w * 0.5) * stretch, y + width + (y - horizon) * stretch)
    }
    ctx.stroke()
  }
  if (gust > 0.04 && !sparse) {
    ctx.fillStyle = '#effbff'
    ctx.globalAlpha = gust * 0.105
    for (let i = 0; i < 6; i++) {
      const x = w * (mod(i * 0.47 + clock * 0.47, 1) * 1.56 - 0.28)
      ctx.beginPath()
      ctx.ellipse(x, horizon + h * (0.04 + 0.01 * i), w * 0.25, h * 0.007, 0, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
}

export function startBridge() {
  return paintedCanvas(768, 304, (g) => {
    g.fillStyle = '#222637'
    g.fillRect(0, 0, 768, 85)
    for (const x of [6, 725]) {
      g.fillRect(x, 85, 37, 220)
      g.fillStyle = '#ffce20'
      g.fillRect(x + 9, 90, 15, 200)
      g.fillStyle = '#222637'
      g.fillRect(x - 5, 265, 47, 40)
    }
    g.font = 'italic 900 72px Arial,sans-serif'
    g.textBaseline = 'middle'
    g.fillStyle = '#fff'
    g.textAlign = 'right'
    g.fillText('STRADA', 486, 47, 323)
    g.fillStyle = '#ffda21'
    g.textAlign = 'left'
    g.fillText('GT', 484, 47)
    g.fillRect(0, 83, 768, 3)
    g.fillStyle = '#fff'
    for (const edge of [4, 652])
      for (let x = 0; x < 7; x++)
        for (let y = 0; y < 5; y++) if ((x + y) % 2 === 0) g.fillRect(edge + x * 16, 1 + y * 16, 16, 16)
  })
}
