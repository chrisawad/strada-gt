import { paintEdges } from './markings.ts'
import { flurries, startBridge } from './frost.ts'
import { iceMarkers, lodges, pineTiles, snowSpray } from '../game/frost.ts'
import { baseline, driverSheet, fieldSheet, nearestView, span as carSpan } from './angles.ts'
import { LightChase } from './chase.ts'
import { asphaltWidth, cliffs, containerStack, panorama, pavement } from './scenery.ts'
import { paints, type Car } from '../game/drive.ts'
import { clamp, delta, mod, TAU } from '../game/math.ts'
import { bridges, type Track } from '../game/tracks.ts'
import type { Storm } from '../game/storm.ts'
import { boltSize, lightningAtlas, strikeHeading } from '../render/lightning.ts'
import { chevron, iceBoard } from '../render/chevron.ts'
import { paintedCanvas } from '../render/paintedCanvas.ts'
import { paintJet } from '../render/nitrous.ts'
import type { Tile } from '../render/world.ts'
import type { Art } from '../render/art.ts'
import type { DriverView } from '../render/lightRace.ts'

// TV Light and Very Low on the driving device share one Canvas 2D renderer.
// Project the same banked track, curves and other cars, with a bounded number
// of draw calls. All seats share the same textures and prepainted road.
const image = (name: string) => {
  const img = new Image()
  img.decoding = 'async'
  img.src = './art/' + name + '.webp' + (name.startsWith('gt-') ? '?views=3' : '')
  return img
}
// All circuits use the same car sheet. Load it once while the TV is on
// the starting screen so a graphics change doesn't start another download.
let sheet: HTMLImageElement | undefined
export function prepareCars() {
  if (!sheet || (sheet.complete && !sheet.naturalWidth)) {
    sheet = image('gt-cars')
    void sheet.decode?.().catch(() => {})
  }
  return sheet
}
export function liteView(canvas: HTMLCanvasElement, track: Track, art?: Art, local?: DriverView) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  const chase = new LightChase()
  // Smaller offscreen surfaces cut the memory and sampling cost of each
  // roadside texture to a quarter on the device running the simulation.
  const resolution = local ? 0.5 : 1
  const snow = track.snow
  const desert = track.info.id === 'canyon',
    coast = track.info.id === 'riviera',
    wet = track.info.weather === 'Rain',
    port = track.info.id === 'harbor'
  // TextureLoader owns HTML images. They survive GPU disposal and can
  // go straight into Canvas without decoding a second set of textures.
  function source(texture: Art['sky'] | null | undefined, name: string) {
    const img = texture?.image instanceof HTMLImageElement ? texture.image : image(name)
    local?.textures.push(img)
    return img
  }
  const sky = panorama(source(art?.sky, track.info.id), resolution),
    cars = prepareCars(),
    trees = port
      ? null
      : source(desert ? art?.shrubs : art?.leaves, snow ? 'lapland-pines' : desert ? 'scrub' : 'vegetation')
  local?.textures.push(cars)
  const asphalt = source(art?.road, snow ? 'lapland-ice' : 'asphalt')
  const rock = coast || desert ? source(art?.stone, desert ? 'sandstone' : 'stone') : undefined
  const ground = coast || snow ? undefined : port ? asphalt : desert ? rock : source(art?.grass, 'grass')
  const road = pavement(asphalt, ground, track.info, resolution)
  const bolts = wet ? (art?.bolts?.image ?? lightningAtlas(resolution)) : null
  const boltPixels = boltSize * resolution
  const cloud =
    wet || port || snow
      ? paintedCanvas(64, 64, (g) => {
          const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
          fade.addColorStop(0, snow ? '#ecf5ffc0' : wet ? '#deefff91' : '#e3c2ee88')
          fade.addColorStop(1, 'transparent')
          g.fillStyle = fade
          g.fillRect(0, 0, 64, 64)
        })
      : null
  const bridge = snow ? startBridge() : null
  const warning = snow ? iceBoard() : null
  const amber = snow
    ? paintedCanvas(64, 64, (g) => {
        const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32)
        glow.addColorStop(0, '#fff4a5')
        glow.addColorStop(0.12, '#ffb65a97')
        glow.addColorStop(1, '#ff6c0500')
        g.fillStyle = glow
        g.fillRect(0, 0, 64, 64)
      })
    : null
  const cabins = snow ? source(null, 'lapland-lodges') : null
  const sites = new Map(snow ? lodges.map(([s, x]) => [Math.round(mod(s, track.length) / 8), x]) : [])
  const base = snow
    ? '#96aecb'
    : wet
      ? '#263c39'
      : port
        ? '#29233f'
        : desert
          ? '#ad6740'
          : coast
            ? '#59492e'
            : '#628143'
  const crags = rock ? cliffs(rock, resolution) : []
  const stacks = port ? [containerStack(true), containerStack(false)] : []
  const markers = [chevron(true, port), chevron(false, port)]
  const jet = paintedCanvas(96, 192, paintJet)
  const halfWidth = track.info.width + 0.74
  const treeRects = snow
    ? pineTiles
    : desert
      ? [
          [0.001, 0.312, 0.021, 0.86],
          [0.313, 0.43, 0.018, 0.999],
        ]
      : [
          [0.48, 0.749, 0.018, 0.999],
          [0.751, 0.999, 0.018, 0.999],
        ]
  function plant(x: number, y: number, size: number, species: number) {
    if (!trees?.naturalWidth) return
    const [u, v, b, t] = treeRects[species]
    const width = ((snow ? 1.5 : 2) * size * (v - u)) / (t - b)
    if (!coast && size > 40)
      ctx.drawImage(contact, x - width * 0.55, y - width * 0.07, width * 1.1, width * 0.14)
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
  // Decode one high-resolution car per large view. Dense splits and rivals
  // share the small atlas. Keep the cache bounded if drivers leave or switch.
  const drivers = new Map<number, HTMLImageElement>()
  function driver(paint: number) {
    let tile = drivers.get(paint)
    if (!tile) {
      if (drivers.size >= 2) drivers.delete(drivers.keys().next().value!)
      tile = image('gt-driver-' + paint)
      drivers.set(paint, tile)
      void tile.decode?.().catch(() => {})
    }
    return tile
  }
  const trail =
    wet || port || snow
      ? paintedCanvas(64, 160, (r) => {
          const glow = r.createRadialGradient(32, 32, 0, 32, 32, 32)
          glow.addColorStop(0, '#ff44319c')
          glow.addColorStop(0.4, '#ef201050')
          glow.addColorStop(1, '#ef201000')
          r.fillStyle = glow
          r.scale(1, 2.5)
          r.fillRect(0, 0, 64, 64)
          // Break up the reflected light into wet, rippled patches.
          r.globalCompositeOperation = 'destination-out'
          r.fillStyle = '#0006'
          for (let i = 0; i < 64; i += 2) r.fillRect(0, i, 64, 0.35 + 0.25 * Math.sin(i * 4))
        })
      : null
  const contact = paintedCanvas(160, 160, (g) => {
    const shade = g.createRadialGradient(80, 80, 0, 80, 80, 80)
    shade.addColorStop(0, '#0a0911e8')
    shade.addColorStop(0.54, '#0c0a13a6')
    shade.addColorStop(1, '#0c0a1300')
    g.fillStyle = shade
    g.fillRect(0, 0, 160, 160)
  })
  let coldVapor = false
  let vaporTime = 0
  function drawCar(c: Car, x: number, y: number, width: number, yaw: number, detail?: HTMLImageElement) {
    const large = detail?.complete && !!detail.naturalWidth
    const atlas = large ? detail : cars
    const sheet = large ? driverSheet : fieldSheet
    const { angles, cellWidth, cellHeight } = sheet
    const turn = clamp(yaw, angles[0], angles[angles.length - 1])
    const tail = x - Math.sin(turn) * 0.95 * width
    const effects = !local?.budget.sparse || width > 35
    if (trail && effects) {
      const alpha = ctx.globalAlpha
      ctx.globalAlpha = alpha * (c.braking ? 1 : wet ? 0.76 : 0.45)
      for (const side of [-1, 1])
        ctx.drawImage(trail, tail + (side * 0.27 - 0.17) * width, y - width * 0.13, 0.34 * width, 0.79 * width)
      ctx.globalAlpha = alpha
    }
    if (!atlas.naturalWidth) {
      ctx.fillStyle = paints[c.paint]
      ctx.fillRect(x - 0.49 * width, y - 0.46 * width, width, 0.46 * width)
      return
    }
    const i = nearestView(angles, turn)
    const angle = angles[i]
    const scale = (width * carSpan) / sheet.width
    ctx.save()
    // The wheels and their shadow share one view. Rotating the entire
    // picture with suspension roll lifts the inside tires off the road.
    // Let the tail follow the continuous heading between baked views.
    ctx.translate(tail + Math.sin(angle) * 0.95 * width, y)
    ctx.drawImage(
      atlas,
      sheet.column(i, c.paint) * cellWidth,
      sheet.row(i) * cellHeight,
      cellWidth,
      cellHeight,
      -cellWidth * 0.5 * scale,
      (sheet.top - baseline * sheet.height) * scale,
      cellWidth * scale,
      cellHeight * scale,
    )
    if (c.boosting && width >= 16) {
      ctx.globalCompositeOperation = 'lighter'
      for (const [start, end] of sheet.anchors[i].jets) {
        const dx = end.x - start.x, dy = end.y - start.y
        ctx.save()
        ctx.translate(start.x * width, start.y * width)
        ctx.rotate(Math.atan2(-dx, dy))
        ctx.drawImage(jet, -width * 0.14, 0, width * 0.28, width * Math.hypot(dx, dy))
        ctx.restore()
      }
    }
    if (c.braking) {
      ctx.beginPath()
      for (const [a, b, c] of sheet.anchors[i].lights) {
        ctx.moveTo(a.x * width, a.y * width)
        ctx.lineTo(b.x * width, b.y * width)
        ctx.lineTo(c.x * width, c.y * width)
      }
      ctx.lineCap = ctx.lineJoin = 'round'
      ctx.lineWidth = width * 0.046
      ctx.strokeStyle = '#ff251790'
      ctx.stroke()
      ctx.lineWidth = width * 0.014
      ctx.strokeStyle = '#ffb598'
      ctx.stroke()
    }
    ctx.restore()
    if (cloud && coldVapor && effects && c.speed < 4 && width > 24) {
      const alpha = ctx.globalAlpha
      for (const side of [-1, 1]) {
        const age = mod(vaporTime * 1.21 + side * 0.23 + c.paint * 0.37, 1)
        const size = width * (0.13 + 0.32 * age)
        ctx.globalAlpha = alpha * Math.sin(age * Math.PI) * 0.74
        ctx.drawImage(cloud, tail + side * width * 0.175 - size * 0.5, y - size * 0.77, size, size)
      }
      ctx.globalAlpha = alpha
    }
    if (snow && cloud && coldVapor && effects && c.speed > 7) {
      const intensity = snowSpray(snow(c.s), c.x)
      if (intensity < 0.11) return
      // Two soft wakes from the contact patches. Keep the wheel and its
      // shadow visible, and spread powder sideways during a slide.
      const alpha = ctx.globalAlpha
      const power = clamp(c.speed / 36)
      for (const side of [-1, 1]) {
        const drift = Math.sin(11 * vaporTime + side * 2 + c.paint)
        const size = width * (0.43 + 0.55 * power + 0.07 * drift)
        ctx.globalAlpha = alpha * intensity * power * (0.64 - drift * 0.08)
        const x = tail + width * (side * (0.45 + 0.08 * power) - c.slip * 0.44)
        ctx.drawImage(cloud, x - size * 0.55, y - size * 0.27, size * 1.1, size * 0.52)
      }
      ctx.globalAlpha = alpha
    }
    if (cloud && effects && ((wet && c.speed > 7) || (port && Math.abs(c.slip) > 0.1))) {
      const extent = width * clamp(c.speed / 49, 0.28, 1.13)
      for (const side of [-1, 1])
        ctx.drawImage(
          cloud,
          tail + side * width * 0.43 - extent * 0.51,
          y - extent * 0.34,
          extent,
          extent * 0.76,
        )
    }
  }
  return (c: Car, others: Car[], cell: Tile, results = false, clock = 0, storm?: Storm, reduced = false) => {
    coldVapor = !!snow && !reduced
    vaporTime = clock
    const w = canvas.width * cell.width,
      h = canvas.height * cell.height
    // Lower resolutions should also save CPU time. A tile smaller than
    // 540p needs fewer cross-sections and fewer subpixel paint layers.
    const compact = w * h < 960 * 540
    // Under sustained load cut draw calls as well as pixels. Road markings,
    // warning signs and all visible competitors still use the same projection.
    const sparse = local?.budget.sparse
    ctx.save()
    ctx.translate(canvas.width * cell.x, canvas.height * cell.y)
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.clip()
    const pose = chase.view(track, c, clock, results)
    const f = pose.frame
    const portrait = results && w <= h
    const center = results && !portrait ? w * 0.746 : w * 0.5
    const area = portrait ? h * 0.52 : h
    const lens = local?.lens(c, pose, w, area, results)
    const { heading, side: offset, back, yaw } = lens ?? pose
    const focal = lens?.focal ?? Math.min(area * 0.97, w * 0.925)
    const horizon = lens?.horizon ?? area * 0.342
    const height = lens?.height ?? (area * 2.61) / focal
    const sin = Math.sin(heading),
      cos = Math.cos(heading)
    const skyAngle = coast ? heading + 0.41 * sin + 0.125 * Math.sin(2 * heading) : heading * 2
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)
    if (sky.width) {
      const u = mod(
        skyAngle / TAU + (snow ? 0.365 : coast ? 0.408 : desert ? 0.555 : wet ? 0.5 : port ? 0.474 : 0.824),
        1,
      )
      const period = (TAU * focal) / (coast ? 1.5 : 2)
      const panoramaH = Math.max(h * 1.02, period / 3)
      const origin = center - u * period
      const top =
        horizon -
        panoramaH * (snow ? 0.667 : coast ? 0.632 : desert ? 0.514 : wet ? 0.538 : port ? 0.602 : 0.472)
      for (let i = -1; i <= 1; i++) {
        const x = origin + i * period
        if (x >= w || x + period + 1 <= 0) continue
        ctx.drawImage(sky, x, top, period + 1, panoramaH)
        // The water is visible below the panorama along the outside rail.
        if (local && coast && top + panoramaH < h) {
          const y = top + panoramaH * 0.94
          ctx.drawImage(sky, 0, sky.height * 0.94, sky.width, sky.height * 0.06, x, y, period + 1, h - y)
        }
      }
    }
    if (!coast) {
      // Blend the edge of the moving surface into the lower portion of the
      // panorama. The hills and skyline remain visible behind the road.
      const terrain = ctx.createLinearGradient(0, horizon, 0, horizon + 0.31 * area)
      terrain.addColorStop(0, base + '00')
      terrain.addColorStop(0.55, base + 'bb')
      terrain.addColorStop(1, base)
      ctx.fillStyle = terrain
      ctx.fillRect(0, horizon, w, h - horizon)
    }
    // Draw behind the ridges, bridge spans and cedars. All cells reuse the
    // same prepainted channels, including on a mid-race switch from WebGL.
    const strikeX = storm?.cloud
      ? center + focal * Math.tan(strikeHeading(track, c, storm) - heading)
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
        storm.strike.fork * boltPixels,
        0,
        boltPixels,
        boltPixels,
        strikeX - focal * 0.28,
        horizon - focal * 0.554,
        focal * 0.56,
        focal * 0.54,
      )
      ctx.restore()
    }
    const project = (distance: number, x: number) => {
      const p = track.sample(c.s + distance, x)
      const lateral = offset + (p.x - f.x) * cos + (p.z - f.z) * sin
      // Project on the camera axis. On a hairpin the road curves out of
      // view well before an equal length of straight road would.
      const ahead = (p.x - f.x) * sin - (p.z - f.z) * cos
      const depth = distance > 0 ? Math.max(distance * 0.42, ahead) : ahead
      const scale = focal / Math.max(2, back + depth)
      return {
        x: center + lateral * scale,
        y: horizon + (height - clamp(p.y - f.y - depth * f.slope, -6, 4)) * scale,
        scale,
        heading: p.heading,
        curve: p.curve,
      }
    }
    const reach = local ? 132 : compact ? 152 : 192
    let end = Math.floor((c.s + reach) / 4) * 4
    let last = project(end - c.s, 0)
    let rows = [{ ...last, s: end }]
    let far = true
    // Align asphalt samples to world distance. The finer strips are only
    // needed close to the camera. Paint the markings separately below.
    while (end > c.s - (lens?.hood ? 0 : 4.2)) {
      const distance = end - c.s
      if (far && distance <= 48 && end % 4 === 0) {
        // Distant rails must be behind the next bend's trees and cliffs.
        paintEdges(ctx, rows, w, halfWidth, track, 'far', markers)
        rows = [{ ...last, s: end }]
        far = false
      }
      const spacing =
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
      // Keep the intermediate two-metre samples for the alternating curbs.
      const step = compact ? Math.min(4, spacing * (sparse && distance <= 14 ? 4 : 2)) : spacing
      const start = end - step
      const p = project(start - c.s, 0)
      // Include the first point below the picture so road markings always
      // reach the near edge, including on very large drawing surfaces.
      const interval = distance < 0 ? 1 : distance < 44 ? 2 : distance < 84 ? 4 : 8
      if (start % interval === 0 && (p.y < h || rows[rows.length - 1].y < h)) rows.push({ ...p, s: start })
      const scale = (p.scale + last.scale) * 0.5
      const left = p.x - halfWidth * p.scale
      const right = p.x + halfWidth * p.scale
      const top = Math.floor(last.y)
      const height = Math.ceil(p.y) - top
      if (height > 0 && top < h) {
        const span = 2 * halfWidth * scale
        const combined = (span * road.width) / (asphaltWidth * resolution)
        const extra = (combined - span) * 0.5
        if (left - extra < w && right + extra > 0) {
          ctx.drawImage(
            road,
            0,
            mod(-end, 16) * 64 * resolution,
            road.width,
            step * 64 * resolution,
            (last.x + p.x - combined) * 0.5,
            top,
            combined,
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
        const stride = sparse || distance > 96 ? 16 : distance > 40 || compact ? 8 : 4
        if (crags.length && bank > 0.04 && start % stride === 0) {
          const j = Math.floor(start * 0.25)
          const tall = bank * ((coast ? 13 : 15) + Math.sin(start * 0.047) * 3 + Math.cos(start * 0.16) * 1.7)
          const span = (10 + Math.cos(j) * 1.5) * p.scale
          const xx = x + side * p.scale * (0.65 + 0.45 * Math.sin(j * 9))
          const yy = p.y - tall * p.scale
          const tex = crags[mod(local ? Math.floor(start / (sparse ? 16 : 8)) : j, crags.length)]
          ctx.drawImage(tex, xx - (side < 0 ? span : 0), yy, span, (tall + 0.12) * p.scale)
        }
        if (port && start % 20 === 0 && distance > 2 && Math.sin(start * 0.034 + side) > -0.38) {
          const size = p.scale
          const stack = stacks[side > 0 ? 1 : 0]
          const baseX = x + (side > 0 ? 1.6 : -11.6) * size
          const single = Math.abs(start / 20 + side) % 3 === 0
          const from = single ? 104 : 0
          const high = (single ? 2.65 : 5.3) * size
          ctx.drawImage(stack, 0, from, 400, 208 - from, baseX, p.y - high, 10 * size, high)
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
        const shore = snow?.(start)
        if (snow && start % 8 === 0 && distance > 0) {
          const station = mod(start, track.length)
          const lodge = sites.get(Math.round(station / 8))
          if (lodge && Math.sign(lodge) === side) {
            const front = project(start - c.s, lodge)
            const span = front.scale * 14.5
            if (cabins?.naturalWidth) {
              const house = Math.round(station / 8) % 2
              ctx.save()
              ctx.translate(front.x, front.y)
              if (side < 0) ctx.scale(-1, 1)
              ctx.drawImage(cabins, house * 440, 0, 440, 352, -span * 0.5, -span * 0.676, span, span * 0.8)
              ctx.restore()
            }
          }
        }
        if ((wet || port || (snow && !shore?.lake)) && start % 32 === 0 && distance > 0) {
          ctx.fillStyle = '#373d50'
          ctx.fillRect(x, p.y - 7 * p.scale, Math.max(1, p.scale * 0.18), p.scale * 7)
          ctx.fillStyle = wet || snow ? '#ffde91' : '#d1edff'
          ctx.fillRect(x - (side > 0 ? 1.6 : 0) * p.scale, p.y - 7 * p.scale, p.scale * 1.6, p.scale * 0.29)
          if (amber)
            ctx.drawImage(
              amber,
              x - (3 + side * 1.12) * p.scale,
              p.y - 10 * p.scale,
              p.scale * 6,
              p.scale * 6,
            )
        }
        if (snow && shore) {
          if (shore.lake > 0 || distance < 0 || start % (sparse ? 16 : 8)) continue
          const j = Math.abs(start / 8 + side * 31)
          const station = mod(start, track.length)
          const far = station < 154 || station > track.length - 134
          const height = (far ? 19 : 14) + 5.1 * Math.sin(j * 11.73)
          plant(
            x + side * p.scale * ((far ? 22 : 7.2) + 2.47 * Math.sin(j * 9)),
            p.y,
            p.scale * height,
            j % 3,
          )
          if (!sparse && !compact && !far && distance < 83)
            plant(x + side * p.scale * 16, p.y, p.scale * (height + 6.1), (j + 1) % 3)
        } else if (coast && side > 0 && start % stride === 0 && distance > 0) {
          const j = Math.floor(start * 0.25)
          const species = (j + Math.floor(j / 4)) % 3 === 0 ? 0 : 1
          const tall = (species === 0 ? 9.2 : 6.3) + Math.sin(j * 33.42) * 2.8
          plant(x + p.scale * (0.78 + 0.45 * Math.sin(j * 9)), p.y, p.scale * tall, species)
          if (!sparse && distance < 50 && j % 2 === 0) plant(x + p.scale * 2.2, p.y, p.scale * (tall + 2), 1)
        } else if (!port && !coast && start % (sparse ? 24 : 12) === 0 && start - c.s > 0) {
          const j = Math.abs(start / 12 + side * 31)
          const species = j % 3 === 0 ? 1 : 0
          const tall = (desert ? (species === 0 ? 4.1 : 1.6) : 12.6) + Math.sin(j * 15.7) * (desert ? 1 : 3)
          plant(x + side * p.scale * (2.4 + Math.sin(j * 9)), p.y, p.scale * tall, species)
        }
      }
      end = start
      last = p
    }
    const smooth = paintEdges(ctx, rows, w, halfWidth, track, compact ? 'compact' : 'near', markers)
    if (coast) {
      const sun = mod(-0.12 - skyAngle / TAU + 0.5, 1) - 0.5
      const sx = center + sun * focal * 4.19
      const ly = horizon - focal * 0.08
      const amber = ctx.createRadialGradient(sx, ly, 0, sx, ly, focal * 0.48)
      amber.addColorStop(0, '#ffb76968')
      amber.addColorStop(0.58, '#ffb26a25')
      amber.addColorStop(1, '#ffbd7200')
      ctx.fillStyle = amber
      ctx.fillRect(sx - focal * 0.48, ly - focal * 0.48, focal * 0.96, focal * 0.96)
      const sunVisible = clamp((1.12 - Math.abs(sun * 4.19)) * 1.8)
      if (sunVisible > 0) {
        ctx.save()
        ctx.globalAlpha = sunVisible
        ctx.beginPath()
        for (const p of smooth) ctx.lineTo(p.x - halfWidth * p.scale, p.y)
        for (let i = smooth.length - 1; i >= 0; i--) {
          const p = smooth[i]
          ctx.lineTo(p.x + halfWidth * p.scale, p.y)
        }
        ctx.clip()
        const light = ctx.createLinearGradient(sx - 0.25 * focal, 0, sx + 0.28 * focal, 0)
        light.addColorStop(0, '#ffae7200')
        light.addColorStop(0.22, '#ffab6322')
        light.addColorStop(0.46, '#ffc9938d')
        light.addColorStop(0.55, '#ffcd9182')
        light.addColorStop(0.88, '#ffad6625')
        light.addColorStop(1, '#ffae7200')
        ctx.fillStyle = light
        ctx.fillRect(sx - 0.27 * focal, horizon - focal * 0.07, focal * 0.56, h)
        ctx.restore()
      }
    }
    if (snow) {
      if (warning) {
        for (const sign of iceMarkers) {
          const distance = delta(sign - c.s, track.length)
          if (distance <= 0 || distance > 115) continue
          const side = Math.sign(track.near(sign).curve) || 1
          const p = project(distance, (halfWidth + 2) * side)
          ctx.fillStyle = '#495675'
          ctx.fillRect(p.x, p.y - 1.6 * p.scale, 0.11 * p.scale, 1.55 * p.scale)
          ctx.drawImage(warning, p.x - 1.27 * p.scale, p.y - 3.04 * p.scale, 2.54 * p.scale, 1.69 * p.scale)
        }
      }
      const finish = delta(-c.s, track.length)
      if (bridge && finish > 0.6 - back && finish < 116) {
        const gate = project(finish, 0)
        const width = 19.65 * gate.scale
        ctx.drawImage(bridge, gate.x - width * 0.5, gate.y - 7.68 * gate.scale, width, 7.79 * gate.scale)
      }
      // A single mirrored slice of the actual sky on the smooth lake ice.
      const gleam = snow(c.s + 8).ice
      if (gleam > 0.01 && sky.width && !sparse) {
        ctx.save()
        ctx.beginPath()
        for (const p of rows) ctx.lineTo(p.x - (halfWidth - 1.6) * p.scale, p.y)
        for (let i = rows.length - 1; i >= 0; i--) {
          const p = rows[i]
          ctx.lineTo(p.x + (halfWidth - 1.6) * p.scale, p.y)
        }
        ctx.clip()
        ctx.globalAlpha = gleam * 0.45
        const u = mod(skyAngle / TAU + 0.365, 1)
        const period = TAU * focal * 0.5
        const height = Math.max(h * 1.02, period / 3)
        ctx.translate(0, horizon * 2)
        ctx.scale(1, -1)
        for (let i = -1; i <= 1; i++) {
          const x = center + (i - u) * period
          if (x < w && x + period > 0) ctx.drawImage(sky, x, horizon - height * 0.667, period + 1, height)
        }
        ctx.restore()
      }
      // Cool shadows across the forest, then a pool of light on the road ahead.
      ctx.fillStyle = '#0d214334'
      ctx.fillRect(0, 0, w, h)
      const beam = ctx.createRadialGradient(
        center,
        horizon + 0.25 * h,
        0,
        center,
        horizon + 0.25 * h,
        0.35 * h,
      )
      beam.addColorStop(0, '#ecf7ff76')
      beam.addColorStop(1, '#e6f5ff00')
      ctx.fillStyle = beam
      ctx.fillRect(0, horizon, w, h - horizon)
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
      .filter(({ d }) => d > (lens?.hood ? 1.2 : -2) && d < (local ? reach : 155))
      .sort((a, b) => b.d - a.d)
    for (const { o, d } of visible) {
      const p = project(d, o.x)
      if (local && (p.x < -p.scale * 3 || p.x > w + p.scale * 3)) continue
      const opacity = local?.rival(c, o, d, p, w, h) ?? 1
      if (!opacity) continue
      if (opacity < 1) ctx.globalAlpha = opacity
      const ray = heading + Math.atan2(p.x - center, focal)
      drawCar(o, p.x, p.y, 2.36 * p.scale, delta(p.heading + o.yaw + o.slip - ray, TAU))
      if (opacity < 1) ctx.globalAlpha = 1
    }
    if (lens?.hood) local?.cockpit(ctx, c, others, sky)
    else {
      const detail = cell.width * cell.height >= 0.5 ? driver(c.paint) : undefined
      drawCar(c, center + (offset * focal) / back, lens?.y ?? area * 0.746, lens?.size ?? focal * 0.36, yaw, detail)
    }
    if (snow && !reduced)
      flurries(ctx, c, snow(c.s), w, h, horizon, clock, !!sparse || cell.width * cell.height < 1)
    if (wet) {
      if (storm?.cloud) {
        ctx.globalAlpha = storm.cloud
        ctx.fillStyle = '#b3d0ff22'
        ctx.fillRect(0, 0, w, h)
        ctx.globalAlpha = 1
      }
      ctx.strokeStyle = '#d2eeff55'
      ctx.lineWidth = Math.max(1, h / 870)
      ctx.beginPath()
      const drops = Math.min(sparse ? 44 : local ? 80 : 180, Math.floor(w * 0.24))
      for (let i = 0; i < drops; i++) {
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
