import type { Car } from '../game/drive.ts'
import { delta, mod, TAU } from '../game/math.ts'
import { behind } from '../game/mirror.ts'
import type { Track } from '../game/tracks.ts'
import { hoodSheet, nearestView } from '../cast/angles.ts'

// The hood and five front views per paint are baked from the actual car.
// Load this extra sheet only if the driver chooses the hood camera.
export class LightMirror {
  private sheet?: HTMLImageElement
  private frame: HTMLElement | null
  private feed?: CanvasRenderingContext2D
  private refreshed = -Infinity
  private track: Track

  constructor(canvas: HTMLCanvasElement, track: Track) {
    this.frame = canvas.parentElement?.querySelector<HTMLElement>('.rear-mirror') ?? null
    this.track = track
  }

  hide() {
    if (this.refreshed === -Infinity) return
    this.refreshed = -Infinity
    this.frame?.classList.remove('visible')
  }

  cockpit(
    ctx: CanvasRenderingContext2D,
    c: Car,
    rivals: Car[],
    sky: HTMLCanvasElement,
    time: number,
    countdown: number,
  ) {
    if (!this.sheet) {
      this.sheet = new Image()
      this.sheet.decoding = 'async'
      this.sheet.src = './art/gt-hood.webp'
    }
    const sheet = this.sheet
    if (!sheet.complete || !sheet.naturalWidth) return
    const { width, hood, front } = hoodSheet
    const { width: w, height: h } = ctx.canvas
    const span = Math.max(w, Math.min(h * 1.85, w * 2.6))
    const high = Math.min(h * 0.29, (span * hood) / width)
    ctx.drawImage(sheet, 0, c.paint * (hood + front), width, hood, (w - span) / 2, h - high, span, high)

    if (!this.frame || countdown >= 0 || !behind(c, rivals, this.track.length, this.refreshed >= 0)) {
      this.hide()
      return
    }
    // Only draw the small rear feed while another car is actually behind.
    if (time - this.refreshed < 1 / 15 - 0.001) return
    if (!this.feed) {
      const canvas = document.createElement('canvas')
      canvas.width = 288
      canvas.height = 72
      this.feed = canvas.getContext('2d', { alpha: false })!
      this.frame.append(canvas)
    }
    this.draw(this.feed, c, rivals, sky, sheet)
    if (this.refreshed < 0) this.frame.classList.add('visible')
    this.refreshed = time
  }

  private draw(g: CanvasRenderingContext2D, c: Car, rivals: Car[], sky: HTMLCanvasElement, sheet: HTMLImageElement) {
    const { width: w, height: h } = g.canvas
    const track = this.track
    const eye = track.sample(c.s, c.x)
    const angle = track.sample(c.s - 12).heading
    const sin = Math.sin(angle), cos = Math.cos(angle)
    const project = (d: number, x: number) => {
      const p = track.sample(c.s - d, x)
      const depth = (p.z - eye.z) * cos - (p.x - eye.x) * sin
      const scale = w * 0.54 / Math.max(2.5, depth + 1)
      const side = (p.x - eye.x) * cos + (p.z - eye.z) * sin
      return { x: w / 2 + side * scale, y: h * 0.29 + 1.4 * scale, scale, heading: p.heading }
    }
    g.fillStyle = track.snow ? '#9db6d7' : track.info.id === 'harbor' ? '#38244f' : '#434e45'
    g.fillRect(0, 0, w, h)
    if (sky.width) {
      const left = -mod(angle / TAU + 0.5, 1) * w
      g.drawImage(sky, left, -h * 0.38, w + 1, h * 1.25)
      g.drawImage(sky, left + w, -h * 0.38, w + 1, h * 1.25)
    }
    // The track is sampled backwards, keeping cars to the driver's right
    // on the right side of the mirror, including across the lap boundary.
    const rows = [88, 72, 56, 44, 35, 28, 22, 17, 13, 10, 8, 6, 4, 2].map((d) => project(d, 0))
    const edge = track.info.width + 0.72
    g.beginPath()
    for (const p of rows) g.lineTo(p.x - edge * p.scale, p.y)
    for (let i = rows.length - 1; i >= 0; i--) g.lineTo(rows[i].x + edge * rows[i].scale, rows[i].y)
    g.fillStyle = track.snow ? (track.snow(c.s).ice > 0.6 ? '#486b99' : '#778fb4') : '#30323b'
    g.fill()
    g.strokeStyle = '#dde1eb'
    g.lineWidth = 1.4
    for (const side of [-1, 1]) {
      g.beginPath()
      for (const p of rows) g.lineTo(p.x + side * edge * p.scale, p.y)
      g.stroke()
    }
    const { width, hood, front, angles } = hoodSheet
    const cell = Math.floor(width / angles.length)
    const visible = rivals
      .map((car) => ({ car, gap: delta(c.s - car.s, track.length) }))
      .filter(({ car, gap }) => !car.finish && gap > 1.6 && gap < 90)
      .sort((a, b) => b.gap - a.gap)
    for (const { car, gap } of visible) {
      const p = project(gap, car.x)
      const yaw = delta(p.heading + car.yaw + car.slip - angle, TAU)
      const pose = nearestView(angles, -yaw)
      const size = 3.7 * p.scale
      g.drawImage(sheet, pose * cell, car.paint * (hood + front) + hood, cell, front,
        p.x - size / 2, p.y - size * 0.39, size, size * (front / cell))
    }
  }

  dispose() {
    this.hide()
    this.feed?.canvas.remove()
  }
}
