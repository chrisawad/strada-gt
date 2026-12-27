import { paints, type Car } from '../game/drive.ts'
import { clamp, delta, mod, TAU } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'
import type { Storm } from '../game/storm.ts'
import { boltSize, lightningAtlas, strikeHeading } from '../render/lightning.ts'
import { bridges } from '../render/night.ts'
import type { Tile } from '../render/world.ts'
import type { Art } from '../render/art.ts'

// The smallest TV receivers have Canvas 2D but no usable WebGL context.
// Project the same banked track, curves and other cars, with a bounded number
// of draw calls. All seats share the same textures and prepainted road.
const image = (name: string) => {
  const img = new Image()
  img.decoding = 'async'
  img.src = './art/' + name + '.webp'
  return img
}
// All circuits use the same car sheet. Load it once while the TV is on
// the starting screen so a graphics change doesn't start another download.
let sheet: HTMLImageElement | undefined
export function prepareCars() {
  if (!sheet) {
    sheet = image('gt-cars')
    void sheet.decode?.().catch(() => {})
  }
  return sheet
}
// The horizon photographs overlap at their edges. Crossfade once per
// circuit so the sky can wrap smoothly as the camera completes a lap.
function panorama(source: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 0
  function paint() {
    const width = source.naturalWidth,
      height = source.naturalHeight
    const overlap = Math.round(width * 0.055)
    canvas.width = width - overlap
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(source, 0, 0)
    const fade = ctx.createLinearGradient(0, 0, overlap, 0)
    fade.addColorStop(0, '#000')
    fade.addColorStop(1, 'transparent')
    ctx.fillStyle = fade
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillRect(0, 0, overlap, height)
    ctx.globalCompositeOperation = 'destination-over'
    ctx.drawImage(source, -canvas.width, 0)
  }
  if (source.complete && source.naturalWidth) paint()
  else source.addEventListener('load', paint, { once: true })
  return canvas
}
function pavement(desert: boolean, tex: HTMLImageElement, wet: boolean, port: boolean) {
  const strip = document.createElement('canvas')
  strip.width = 896
  strip.height = 1024
  const ctx = strip.getContext('2d')!
  function paint() {
    ctx.fillStyle = '#41444d'
    ctx.fillRect(0, 0, 896, 1024)
    if (tex.naturalWidth) {
      ctx.globalAlpha = 0.66
      ctx.drawImage(tex, 0, 0, 896, 1024)
      ctx.globalAlpha = 1
    }
    const shade = ctx.createLinearGradient(0, 0, 896, 0)
    shade.addColorStop(0, '#13172890')
    shade.addColorStop(0.22, '#16182549')
    shade.addColorStop(0.48, '#f2daba29')
    shade.addColorStop(0.67, '#a6a2ad10')
    shade.addColorStop(1, '#14172785')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, 896, 1024)
    if (wet || port) {
      ctx.fillStyle = wet ? '#1a334d70' : '#280a4282'
      ctx.fillRect(0, 0, 896, 1024)
      for (const side of [-1, 1]) {
        const shine = ctx.createRadialGradient(0, 0, 0, 0, 0, 124)
        shine.addColorStop(0, wet ? '#ffcb7599' : side < 0 ? '#00cbff80' : '#ff149680')
        shine.addColorStop(1, 'transparent')
        ctx.save()
        ctx.translate(448 + side * (wet ? 235 : 350), 512)
        ctx.scale(1, 4.12)
        ctx.fillStyle = shine
        ctx.fillRect(-124, -124, 248, 248)
        ctx.restore()
      }
    }
    for (const x of [175, 262, 625, 712]) {
      const mark = ctx.createLinearGradient(x - 29, 0, x + 29, 0)
      mark.addColorStop(0, '#0c0d1900')
      mark.addColorStop(0.5, '#0c0d1931')
      mark.addColorStop(1, '#0c0d1900')
      ctx.fillStyle = mark
      ctx.fillRect(x - 29, 0, 58, 1024)
    }
    for (const s of [-1, 1]) {
      ctx.fillStyle = desert ? '#ffd159' : '#edeae4'
      ctx.fillRect(444 + s * 7, 0, 8, desert ? 1024 : 512)
      ctx.fillStyle = '#f7f3ed'
      ctx.fillRect(443 + s * 392, 0, 10, 1024)
      for (let j = 0; j < 8; j++) {
        ctx.fillStyle = j % 2 ? '#d8422b' : '#e4e1d9'
        ctx.fillRect(428 + s * 428, 128 * j, 40, 128)
      }
    }
  }
  if (!tex.complete) tex.addEventListener('load', paint, { once: true })
  paint()
  return strip
}
export function liteView(canvas: HTMLCanvasElement, track: Track, art?: Art) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  const desert = track.info.id === 'canyon',
    coast = track.info.id === 'riviera',
    wet = track.info.weather === 'Rain',
    port = track.info.id === 'harbor'
  // TextureLoader owns HTML images. They survive GPU disposal and can
  // go straight into Canvas without decoding a second set of textures.
  function source(texture: Art['sky'] | null | undefined, name: string) {
    return texture?.image instanceof HTMLImageElement ? texture.image : image(name)
  }
  const sky = panorama(source(art?.sky, track.info.id)),
    cars = prepareCars(),
    trees = source(desert ? art?.shrubs : art?.leaves, desert ? 'scrub' : 'vegetation')
  const road = pavement(desert, source(art?.road, 'asphalt'), wet, port)
  const bolts = wet ? (art?.bolts?.image ?? lightningAtlas()) : null
  const cloud = document.createElement('canvas')
  if (wet || port) {
    cloud.width = cloud.height = 64
    const g = cloud.getContext('2d')!
    const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    fade.addColorStop(0, wet ? '#deefff91' : '#e3c2ee88')
    fade.addColorStop(1, 'transparent')
    g.fillStyle = fade
    g.fillRect(0, 0, 64, 64)
  }
  const base = wet ? '#263c39' : port ? '#29233f' : desert ? '#ad6740' : coast ? '#846640' : '#628143'
  const rock = source(art?.stone, desert ? 'sandstone' : 'stone')
  const halfWidth = track.info.width + 0.74
  const treeRects = desert
    ? [
        [0.005, 0.21, 0.045, 1],
        [0.207, 0.469, 0.045, 0.61],
      ]
    : coast
      ? [
          [0.001, 0.312, 0.021, 0.86],
          [0.313, 0.43, 0.018, 0.999],
        ]
      : [
          [0.48, 0.749, 0.018, 0.999],
          [0.751, 0.999, 0.018, 0.999],
        ]
  function plant(x: number, y: number, size: number, species: number) {
    if (!trees.naturalWidth) return
    const [u, v, b, t] = treeRects[species]
    const width = (2 * size * (v - u)) / (t - b)
    ctx.drawImage(
      trees,
      u * trees.naturalWidth,
      (1 - t) * trees.naturalHeight,
      (v - u) * trees.naturalWidth,
      (t - b) * trees.naturalHeight,
      x - width / 2,
      y - size,
      width,
      size,
    )
  }
  function drawCar(c: Car, x: number, y: number, width: number) {
    if (wet) {
      ctx.fillStyle = '#ff343855'
      for (const side of [-1, 1])
        ctx.fillRect(x + side * width * 0.27 - width * 0.068, y, 0.136 * width, 0.47 * width)
    }
    if (!cars.naturalWidth) {
      ctx.fillStyle = paints[c.paint]
      ctx.fillRect(x - 0.49 * width, y - 0.46 * width, width, 0.46 * width)
      return
    }
    const yaw = clamp(Math.round((c.yaw + c.slip + c.steer * 0.035) / 0.15), -3, 3)
    const span = width * 1.99,
      height = (span * 192) / 336
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(c.roll * 0.027)
    ctx.drawImage(cars, (yaw + 3) * 336, c.paint * 192, 336, 192, -span / 2, -0.84 * height, span, height)
    if (c.braking) {
      ctx.fillStyle = '#ff2d20cc'
      const angle = yaw * 0.15
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.ellipse(
          (side * 0.245 - angle * 0.95) * width,
          -width * (0.28 + angle * 0.063 * side),
          0.145 * width,
          0.026 * width,
          -angle * 0.27,
          0,
          TAU,
        )
        ctx.fill()
      }
    }
    ctx.restore()
    if ((wet && c.speed > 7) || (port && Math.abs(c.slip) > 0.1)) {
      const extent = width * clamp(c.speed / 49, 0.28, 1.13)
      for (const side of [-1, 1])
        ctx.drawImage(
          cloud,
          x + side * width * 0.43 - extent * 0.51,
          y - extent * 0.34,
          extent,
          extent * 0.76,
        )
    }
  }
  return (c: Car, others: Car[], cell: Tile, results = false, clock = 0, storm?: Storm) => {
    const w = canvas.width * cell.width,
      h = canvas.height * cell.height
    ctx.save()
    ctx.translate(canvas.width * cell.x, canvas.height * cell.y)
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.clip()
    const f = track.sample(c.s, c.x)
    const portrait = results && w <= h
    const center = results && !portrait ? w * 0.746 : w * 0.5
    const area = portrait ? h * 0.52 : h
    const focal = Math.min(area * 0.97, w * 0.925)
    const horizon = area * 0.414
    const height = (area * 2.7) / focal
    const sin = Math.sin(f.heading),
      cos = Math.cos(f.heading)
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)
    if (sky.width) {
      const angle = coast ? f.heading + 0.41 * sin + 0.125 * Math.sin(2 * f.heading) : f.heading * 2
      const u = mod(angle / TAU + (coast ? 0.408 : desert ? 0.555 : wet ? 0.5 : port ? 0.474 : 0.824), 1)
      const period = (TAU * focal) / (coast ? 1.5 : 2)
      const panoramaH = Math.max(h * 1.02, period / 3)
      const origin = center - u * period
      const top = horizon - panoramaH * (coast ? 0.632 : desert ? 0.514 : wet ? 0.538 : port ? 0.602 : 0.472)
      for (let i = -1; i <= 1; i++) ctx.drawImage(sky, origin + i * period, top, period + 1, panoramaH)
    }
    // Draw behind the ridges, bridge spans and cedars. All cells reuse the
    // same prepainted channels, including on a mid-race switch from WebGL.
    const strikeX = storm?.cloud
      ? center + focal * Math.tan(strikeHeading(track, c, storm) - f.heading)
      : center
    if (bolts && storm?.cloud) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = storm.cloud
      const y = horizon - focal * 0.32
      const glow = ctx.createRadialGradient(strikeX, y, 0, strikeX, y, focal * 0.62)
      glow.addColorStop(0, '#7497deaa')
      glow.addColorStop(1, '#7196ff00')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, horizon)
      ctx.globalAlpha = storm.bolt
      ctx.drawImage(
        bolts,
        storm.strike.fork * boltSize,
        0,
        boltSize,
        boltSize,
        strikeX - focal * 0.28,
        horizon - focal * 0.554,
        focal * 0.56,
        focal * 0.54,
      )
      ctx.restore()
    }
    const project = (distance: number, x: number) => {
      const p = track.sample(c.s + distance, x)
      const lateral = (p.x - f.x) * cos + (p.z - f.z) * sin
      const scale = focal / Math.max(2, 7.5 + distance)
      return {
        x: center + lateral * scale,
        y: horizon + (height - clamp(p.y - f.y - distance * f.slope, -6, 4)) * scale,
        scale,
      }
    }
    let end = Math.floor((c.s + 192) / 4) * 4
    let last = project(end - c.s, 0)
    const rail = (x: number, y: number, x2: number, y2: number, size: number, post: boolean) => {
      ctx.lineWidth = Math.max(1, 0.35 * size)
      ctx.strokeStyle = '#4c5261'
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x2, y2)
      ctx.stroke()
      ctx.lineWidth = Math.max(0.75, 0.16 * size)
      ctx.strokeStyle = port ? (x < center ? '#00ddff' : '#ff36a4') : wet ? '#94a5b5' : '#c5c4bf'
      ctx.stroke()
      if (post) {
        ctx.fillStyle = '#555761'
        ctx.fillRect(x2 - size * 0.06, y2, 0.12 * size, size * 0.67)
        ctx.fillStyle = '#ffbd44'
        ctx.fillRect(x2 - size * 0.08, y2 - size * 0.32, 0.16 * size, size * 0.17)
      }
    }
    // Sample more densely near the camera. Align slices to the asphalt
    // texture so the lane markings flow continuously at any frame rate.
    while (end > c.s - 4.2) {
      const distance = end - c.s
      const step =
        distance > 64
          ? 4
          : distance > 32
            ? 2
            : distance > 14
              ? 1
              : distance > 6
                ? 0.5
                : distance > 0
                  ? 0.25
                  : 0.125
      const start = end - step
      const p = project(start - c.s, 0)
      const scale = (p.scale + last.scale) * 0.5
      const left = p.x - halfWidth * p.scale
      const right = p.x + halfWidth * p.scale
      const top = Math.floor(last.y)
      const height = Math.ceil(p.y) - top
      if (height > 0 && top < h) {
        ctx.fillStyle = base
        if (coast) ctx.fillRect(left - 2.1 * p.scale, top, w - left + 2.1 * p.scale, height + 1)
        else ctx.fillRect(0, top, w, height + 1)
        const span = 2 * halfWidth * scale
        if (left < w && right > 0) {
          ctx.drawImage(
            road,
            0,
            mod(-end, 16) * 64,
            896,
            step * 64,
            (last.x + p.x - span) * 0.5,
            top,
            span,
            height + 0.5,
          )
        }
        if (mod(start, track.length) < 1) {
          for (let j = 0; j < 24; j++) {
            ctx.fillStyle = (j + Math.floor(mod(start, track.length) * 2)) % 2 ? '#fff' : '#10131c'
            ctx.fillRect(left + (span * j) / 24, top, span / 24 + 1, height + 1)
          }
        }
      }
      for (const side of [-1, 1]) {
        const edge = halfWidth + 1
        const x = p.x + side * edge * p.scale
        const prev = last.x + side * edge * last.scale
        if ((side === -1 && x < 0) || (side === 1 && x > w)) continue
        const bank = coast
          ? Number(side > 0)
          : desert
            ? clamp((Math.sin(start * 0.015 + side) - 0.13) * 2.1)
            : 0
        if (rock.naturalWidth && bank > 0) {
          const cliff =
            bank * ((coast ? 10 : 14) + Math.sin(start * 0.055) * 2 + Math.cos(start * 0.105) * 1.2)
          const width = Math.max(2, Math.abs(x - prev) + 1)
          const src = (mod(start, 32) * rock.naturalWidth) / 32
          ctx.drawImage(
            rock,
            src,
            0,
            Math.max(1, (step * rock.naturalWidth) / 32),
            rock.naturalHeight,
            Math.min(x, prev),
            p.y - cliff * p.scale,
            width,
            cliff * p.scale + 1,
          )
        }
        if (port && start % 20 === 0 && distance > 2 && Math.sin(start * 0.034 + side) > -0.38) {
          const size = p.scale
          ctx.fillStyle = (start / 20) % 2 ? '#27618a' : '#762d52'
          ctx.fillRect(x + (side > 0 ? 2 : -11) * size, p.y - 6 * size, 9 * size, 6 * size)
          ctx.fillStyle = '#16162f'
          ctx.fillRect(x + (side > 0 ? 2 : -11) * size, p.y - 3 * size, 9 * size, 0.24 * size)
        }
        if (wet && distance > 0) {
          const s = mod(start, track.length)
          for (const [from, to] of bridges) {
            if (s < from || s > to) continue
            const rise = (q: number) => 0.7 + 17.5 * (1 - ((2 * (q - from)) / (to - from) - 1) ** 2)
            ctx.strokeStyle = '#ae301f'
            ctx.lineWidth = Math.max(1, scale * 0.87)
            ctx.beginPath()
            ctx.moveTo(prev, last.y - rise(s + step) * last.scale)
            ctx.lineTo(x, p.y - rise(s) * p.scale)
            if (start % 12 === 0) ctx.lineTo(x, p.y)
            ctx.stroke()
          }
        }
        if ((wet || port) && start % 32 === 0 && distance > 0) {
          ctx.fillStyle = '#373d50'
          ctx.fillRect(x, p.y - 7 * p.scale, Math.max(1, p.scale * 0.18), p.scale * 7)
          ctx.fillStyle = wet ? '#ffde91' : '#d1edff'
          ctx.fillRect(x - (side > 0 ? 1.6 : 0) * p.scale, p.y - 7 * p.scale, p.scale * 1.6, p.scale * 0.29)
        }
        if (!port && start % 12 === 0 && start - c.s > 0 && (side > 0 || !coast || start % 72 === 0)) {
          const j = Math.abs(start / 12 + side * 31)
          const species = j % 3 === 0 ? 1 : 0
          const tall =
            (desert ? (species === 0 ? 4.1 : 1.6) : coast ? 9.2 : 12.6) +
            Math.sin(j * 15.7) * (desert ? 1 : 3)
          plant(x + side * p.scale * (2.4 + Math.sin(j * 9)), p.y, p.scale * tall, species)
        }
        rail(prev, last.y - 0.72 * last.scale, x, p.y - 0.72 * p.scale, scale, start % 4 === 0)
      }
      end = start
      last = p
    }
    if (wet && storm?.cloud) {
      ctx.save()
      ctx.globalAlpha = storm.cloud
      const shine = ctx.createLinearGradient(strikeX - focal * 0.19, 0, strikeX + focal * 0.19, 0)
      shine.addColorStop(0, '#8cbcff00')
      shine.addColorStop(0.5, '#bedfff4a')
      shine.addColorStop(1, '#8cbcff00')
      ctx.fillStyle = shine
      ctx.fillRect(0, horizon, w, h - horizon)
      ctx.restore()
    }
    const visible = others
      .map((o) => ({ o, d: delta(o.s - c.s, track.length) }))
      .filter(({ d }) => d > -2 && d < 155)
      .sort((a, b) => b.d - a.d)
    for (const { o, d } of visible) {
      const p = project(d, o.x)
      drawCar(o, p.x, p.y, 2.16 * p.scale)
    }
    drawCar(c, center, area * 0.804, focal * 0.325)
    if (wet) {
      if (storm?.cloud) {
        ctx.globalAlpha = storm.cloud
        ctx.fillStyle = '#b3d0ff22'
        ctx.fillRect(0, 0, w, h)
        ctx.globalAlpha = 1
      }
      ctx.strokeStyle = '#d2eeff55'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let i = 0; i < Math.min(180, Math.floor(w * 0.24)); i++) {
        const z = 0.5 + (i % 7) * 0.11
        const x = mod(i * 0.676 - z * clock * 0.148, 1) * w
        const y = mod(i * 0.433 + z * clock * 1.45, 1) * h
        ctx.moveTo(x, y)
        ctx.lineTo(x - z * 0.004 * w + (x - center) * c.speed * 0.00053, y + z * 0.029 * h)
      }
      ctx.stroke()
    }
    ctx.restore()
  }
}
