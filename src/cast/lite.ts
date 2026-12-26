import { paints, type Car } from '../game/drive.ts'
import { clamp, delta } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'
import type { Tile } from '../render/world.ts'

// Receivers with no WebGL 2 still get a live chase view per seat. Project the
// same road samples, bends, elevation and competitors into a small 2D canvas.
export function liteView(canvas: HTMLCanvasElement, track: Track) {
  const ctx = canvas.getContext('2d')!
  const sky = new Image()
  sky.src = './art/' + track.info.id + '.webp'
  const desert = track.info.id === 'canyon'
  const background = desert ? '#d48d59' : track.info.id === 'alpine' ? '#72924b' : '#715c46'
  const poly = (color: string, ...v: number[]) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(v[0], v[1])
    for (let i = 2; i < v.length; i += 2) ctx.lineTo(v[i], v[i + 1])
    ctx.closePath()
    ctx.fill()
  }
  function drawCar(c: Car, x: number, y: number, width: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(width / 100, width / 100)
    ctx.rotate(c.roll * 0.028)
    const paint = paints[c.paint]
    ctx.fillStyle = '#0709118a'
    ctx.beginPath()
    ctx.ellipse(0, -2, 58, 7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#11151b'
    for (const d of [-1, 1]) ctx.fillRect(d * 40 - 8, -23, 16, 23)
    const roof = (c.yaw + c.slip) * 36
    poly(paint, -49, -24, roof - 30, -47, roof + 30, -47, 49, -24, 46, -6, -46, -6)
    poly('#142133', roof - 26, -45, roof + 26, -45, 34, -32, -34, -32)
    poly('#ffffff57', -46, -26, -35, -32, 35, -32, 48, -26)
    poly('#161820', -45, -23, 45, -23, 38, -12, -38, -12)
    poly('#11141c', -28, -13, 28, -13, 37, -5, -37, -5)
    ctx.fillStyle = '#0c1017'
    ctx.fillRect(-48, -37, 96, 3)
    for (const d of [-1, 1]) {
      ctx.fillStyle = '#14151a'
      ctx.fillRect(d * 26 - 1, -35, 3, 9)
      ctx.fillStyle = c.braking ? '#ffbe7b' : '#fd3235'
      ctx.fillRect(d * 27 - 16, -22, 32, c.braking ? 5 : 2)
      ctx.strokeStyle = '#b9bfc8'
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.arc(d * 25, -8, 3.5, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
  return (c: Car, others: Car[], cell: Tile) => {
    const w = canvas.width * cell.width
    const h = canvas.height * cell.height
    ctx.save()
    ctx.translate(canvas.width * cell.x, canvas.height * cell.y)
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.clip()
    const f = track.sample(c.s, c.x)
    const focal = Math.min(h * 0.93, w * 0.88)
    const horizon = h * 0.42
    const height = (h * 2.65) / focal
    ctx.fillStyle = background
    ctx.fillRect(0, 0, w, h)
    if (sky.naturalWidth > 0) {
      const offset = 0.5 + Math.sin(f.heading) * 0.47
      ctx.drawImage(
        sky,
        sky.naturalWidth * 0.69 * offset,
        0,
        sky.naturalWidth * 0.31,
        sky.naturalHeight * 0.79,
        0,
        0,
        w,
        h * 0.56,
      )
    }
    const project = (d: number, offset: number) => {
      const p = track.sample(c.s + d, offset)
      const x = p.x - f.x,
        z = p.z - f.z
      const lateral = x * Math.cos(f.heading) + z * Math.sin(f.heading)
      const dist = Math.max(2, 7.5 + d)
      const scale = focal / dist
      return {
        x: w * 0.5 + lateral * scale,
        y: horizon + (height - clamp(p.y - f.y - d * f.slope, -6, 4)) * scale,
        scale,
      }
    }
    let last = project(180, 0)
    for (let d = 177; d >= -4; d -= d > 18 ? 3 : 1) {
      const p = project(d, 0),
        a = track.info.width
      const band = (l: number, r: number, color: string) =>
        poly(
          color,
          last.x + l * last.scale,
          last.y - 1,
          last.x + r * last.scale,
          last.y - 1,
          p.x + r * p.scale,
          p.y,
          p.x + l * p.scale,
          p.y,
        )
      const odd = Math.floor((d + c.s) / 6) % 2 === 0
      ctx.fillStyle = background
      ctx.fillRect(0, last.y - 1, w, Math.max(0, p.y - last.y + 2))
      band(-a - 0.7, a + 0.7, odd ? '#e8402d' : '#f8f3eb')
      band(-a, a, odd ? '#464c55' : '#424853')
      for (const d of [-1, 1]) {
        band(d * (a - 0.18), d * a, '#fff')
        if (odd) band(d * 0.07, d * 0.16, desert ? '#ffca5c' : '#fff')
        const x = p.x + d * (a + 1.8) * p.scale,
          l = last.x + d * (a + 1.8) * last.scale
        poly(
          '#b0b1b1',
          l,
          last.y - 0.88 * last.scale,
          l,
          last.y - 0.5 * last.scale,
          x,
          p.y - 0.5 * p.scale,
          x,
          p.y - 0.88 * p.scale,
        )
      }
      last = p
    }
    const visible = others
      .map((o) => ({ o, d: delta(o.s - c.s, track.length) }))
      .filter(({ d }) => d > -2 && d < 155)
      .sort((a, b) => b.d - a.d)
    for (const { o, d } of visible) {
      const p = project(d, o.x)
      drawCar(o, p.x, p.y, 2.16 * p.scale)
    }
    drawCar(c, w * 0.5, h * 0.8, focal * 0.325)
    ctx.restore()
  }
}
