import { paintedCanvas } from '../render/paintedCanvas.ts'
import type { Circuit } from '../game/tracks.ts'

// These textures are prepared once per circuit, outside the animation loop.
// The horizon photographs overlap at their edges. Crossfade once per
// circuit so the sky can wrap smoothly as the camera completes a lap.
export function panorama(source: HTMLImageElement, resolution = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = 0
  function paint() {
    const width = Math.round(source.naturalWidth * resolution),
      height = Math.round(source.naturalHeight * resolution)
    const overlap = Math.round(width * 0.055)
    canvas.width = width - overlap
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(source, 0, 0, width, height)
    const fade = ctx.createLinearGradient(0, 0, overlap, 0)
    fade.addColorStop(0, '#000')
    fade.addColorStop(1, 'transparent')
    ctx.fillStyle = fade
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillRect(0, 0, overlap, height)
    ctx.globalCompositeOperation = 'destination-over'
    ctx.drawImage(source, -canvas.width, 0, width, height)
  }
  canvas.addEventListener('contextrestored', paint)
  if (source.complete && source.naturalWidth) paint()
  else source.addEventListener('load', paint, { once: true })
  return canvas
}
export const asphaltWidth = 896
export function pavement(
  tex: HTMLImageElement,
  soil: HTMLImageElement | undefined,
  info: Circuit,
  resolution = 1,
) {
  const snow = info.weather === 'Snow'
  const wet = info.weather === 'Rain',
    port = info.id === 'harbor',
    desert = info.id === 'canyon'
  // Bake gravel, grass or tarmac on both sides of the road so the ground
  // moves in perspective with the asphalt in the very same draw call.
  const margin = soil && !snow ? 512 : 0
  const strip = document.createElement('canvas')
  strip.width = (asphaltWidth + 2 * margin) * resolution
  strip.height = 1024 * resolution
  const ctx = strip.getContext('2d')!
  function edges() {
    if (!soil?.naturalWidth || snow) return
    ctx.save()
    for (const x of [-margin, asphaltWidth]) {
      ctx.fillStyle = wet ? '#142328' : port ? '#161328' : desert ? '#c07c50' : '#546235'
      ctx.fillRect(x, 0, margin, 1024)
      ctx.globalAlpha = port ? 0.28 : wet ? 0.26 : desert ? 0.35 : 0.8
      ctx.drawImage(soil, x, 0, margin, 1024)
      ctx.globalAlpha = 1
      const shadow = ctx.createLinearGradient(x, 0, x + margin, 0)
      shadow.addColorStop(x < 0 ? 1 : 0, '#10131c80')
      shadow.addColorStop(x < 0 ? 0.6 : 0.4, '#19131b00')
      ctx.fillStyle = shadow
      ctx.fillRect(x, 0, margin, 1024)
      const fade = ctx.createLinearGradient(x, 0, x + margin, 0)
      fade.addColorStop(x < 0 ? 0 : 1, 'transparent')
      fade.addColorStop(x < 0 ? 0.65 : 0.35, 'black')
      ctx.globalCompositeOperation = 'destination-in'
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, 0, margin, 1024)
      ctx.clip()
      ctx.fillStyle = fade
      ctx.fillRect(x, 0, margin, 1024)
      ctx.restore()
      ctx.globalCompositeOperation = 'source-over'
    }
    ctx.restore()
  }
  if (soil && !soil.complete) soil.addEventListener('load', edges, { once: true })
  function paint() {
    ctx.fillStyle = snow ? '#7589ae' : '#41444d'
    ctx.fillRect(0, 0, 896, 1024)
    if (tex.naturalWidth) {
      ctx.globalAlpha = 0.57
      const n = 3
      for (let i = 0; i < n; i++) ctx.drawImage(tex, (i * 896) / n, 0, 896 / n + 1, 1024)
      ctx.globalAlpha = 1
      let seed = 302
      function ran() {
        seed = (seed * 16807) % 2147483647
        return seed / 2147483647
      }
      // Streaks of aggregate move with the strip instead of shimmering on
      // the screen. Batch by tint so the receiver only fills two paths.
      for (const tint of ['#d9d9da14', '#0d12231f']) {
        ctx.fillStyle = tint
        ctx.beginPath()
        for (let i = 0; i < 2500; i++) ctx.rect(ran() * 896, ran() * 1024, ran() * 1.5, ran() * 54)
        ctx.fill()
      }
    }
    const shade = ctx.createLinearGradient(0, 0, 896, 0)
    if (snow) {
      shade.addColorStop(0, '#dfedffcb')
      shade.addColorStop(0.18, '#adc7e94a')
      shade.addColorStop(0.48, '#23436a40')
      shade.addColorStop(0.8, '#bcd1e81f')
      shade.addColorStop(1, '#dfedffcb')
    } else {
      shade.addColorStop(0, '#13172890')
      shade.addColorStop(0.22, '#16182549')
      shade.addColorStop(0.48, '#f2daba29')
      shade.addColorStop(0.67, '#a6a2ad10')
      shade.addColorStop(1, '#14172785')
    }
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
    if (!wet && !port && !snow) {
      // Warm, directional variation in the pavement, baked just once.
      for (const t of [63, 564]) {
        ctx.save()
        ctx.transform(1, t === 63 ? 0.312 : 0.204, 0, 1, 0, t)
        const shadow = ctx.createLinearGradient(0, -25, 0, 142)
        shadow.addColorStop(0, '#0e193000')
        shadow.addColorStop(0.22, '#101a324b')
        shadow.addColorStop(0.4, '#0c13264d')
        shadow.addColorStop(0.72, '#0e193020')
        shadow.addColorStop(1, '#0e193000')
        ctx.fillStyle = shadow
        ctx.fillRect(0, -25, 896, 167)
        ctx.restore()
      }
    }
  }
  if (!tex.complete) tex.addEventListener('load', paint, { once: true })
  function redraw() {
    ctx.setTransform(resolution, 0, 0, resolution, margin * resolution, 0)
    edges()
    paint()
  }
  strip.addEventListener('contextrestored', redraw)
  redraw()
  return strip
}

export function cliffs(rock: HTMLImageElement, resolution = 1) {
  // Overlap irregular textured slabs instead of stretching one rock slice
  // for every road segment. All seats reuse these four cutouts.
  const crags: HTMLCanvasElement[] = []
  function makeCrags() {
    if (!rock.naturalWidth) return
    for (let i = 0; i < 4; i++) {
      const tile = paintedCanvas(340 * resolution, 474 * resolution, (k) => {
        k.scale(resolution, resolution)
        k.beginPath()
        k.moveTo(0, 474)
        for (let n = 23; n >= 0; n--) {
          const s = n / 23
          const t = i * 3.15 + n * 4.3
          const x = 28 + 132 * (1 - s) + 19 * Math.sin(18 * s + i) + 13 * Math.cos(t)
          k.lineTo(x, 25 + 449 * s)
        }
        if (resolution < 1) {
          // With fewer overlapping slabs both edges can be silhouetted.
          // Bake an uneven ridge so the cutout never ends in a vertical seam.
          const peak = 217 + Math.sin(i * 14) * 26
          k.lineTo(peak, 6 + Math.cos(i) * 5)
          for (let n = 1; n < 17; n++) {
            const t = n / 17
            const x = peak + (335 - peak) * Math.sqrt(t) + 11 * Math.sin(n * 8.8 + i)
            k.lineTo(x, 9 + (307 + Math.cos(i) * 115) * t)
          }
        } else {
          k.lineTo(254, 5 + Math.cos(i) * 5)
          k.lineTo(340, 19)
        }
        k.lineTo(340, 474)
        k.closePath()
        k.clip()
        k.save()
        k.translate(170, 237)
        k.rotate((i % 2 ? -1 : 1) * 0.24)
        k.drawImage(rock, -240 - i * 28, -314, 552, 630)
        k.restore()
        const shade = k.createLinearGradient(0, 419, 260, 45)
        shade.addColorStop(0, '#27262dc0')
        shade.addColorStop(0.21, '#201c236e')
        shade.addColorStop(0.32, '#efbe8521')
        shade.addColorStop(0.59, '#11141e82')
        shade.addColorStop(0.81, '#f2b57923')
        shade.addColorStop(1, '#130e154e')
        k.fillStyle = shade
        k.fillRect(0, 0, 340, 474)
      })
      crags.push(tile)
    }
  }
  if (rock.complete) makeCrags()
  else rock.addEventListener('load', makeCrags, { once: true })
  return crags
}

// Draw both ends of the harbor stacks once. The corrugations, doors and
// colored rim lighting cost a single image operation as a car passes.
export function containerStack(left: boolean) {
  return paintedCanvas(400, 208, (ctx) => drawStack(ctx, left))
}

function drawStack(ctx: CanvasRenderingContext2D, left: boolean) {
  if (left) {
    ctx.translate(400, 0)
    ctx.scale(-1, 1)
  }
  for (const row of [0, 1]) {
    const y = row * 99 + 4
    const tint = left ? (row ? '#1c2440' : '#1b4a69') : row ? '#272143' : '#70304d'
    ctx.fillStyle = tint
    ctx.fillRect(6, y, 392, 99)
    for (let x = 124; x < 393; x += 11) {
      ctx.fillStyle = '#040a2480'
      ctx.fillRect(x, y + 5, 6, 89)
      ctx.fillStyle = '#bbc8ff44'
      ctx.fillRect(x + 6, y + 5, 1.5, 89)
    }
    ctx.fillStyle = '#03041280'
    ctx.fillRect(8, y + 4, 106, 90)
    for (let x = 13; x < 112; x += 50) {
      ctx.fillStyle = tint
      ctx.fillRect(x, y + 7, 46, 84)
      for (let k = y + 13; k < y + 84; k += 13) {
        ctx.fillStyle = '#02061566'
        ctx.fillRect(x + 4, k, 38, 8)
      }
      for (const dx of [8, 36]) {
        ctx.fillStyle = '#77869b'
        ctx.fillRect(x + dx, y + 6, 2, 86)
      }
    }
    ctx.fillStyle = '#edd3aa'
    for (const x of [10, 103, 380]) ctx.fillRect(x, y + 6, 10, 4)
    ctx.fillStyle = '#0b081a'
    ctx.fillRect(6, y + 94, 392, 6)
    ctx.fillStyle = left ? '#71d3f3' : '#ff82be'
    ctx.fillRect(6, y, 392, 2)
    ctx.fillRect(7, y, 2, 95)
    ctx.fillRect(113, y, 2, 95)
  }
  const shade = ctx.createLinearGradient(0, 0, 0, 208)
  shade.addColorStop(0, '#a5b7ff29')
  shade.addColorStop(0.65, '#10091722')
  shade.addColorStop(1, '#090b22bf')
  ctx.fillStyle = shade
  ctx.fillRect(6, 4, 392, 200)
}
