import { paintedCanvas } from './paintedCanvas.ts'
import { random } from '../game/math.ts'
import { forkCount, type Storm } from '../game/storm.ts'
import type { Track } from '../game/tracks.ts'
import type { Car } from '../game/drive.ts'

// Project the discharge from the direction of the pass when it struck. The
// sky stays put as the camera yaws or changes to the hood or mirror view.
export function strikeHeading(track: Track, car: Car, storm: Storm) {
  return track.sample(car.s - car.speed * storm.age).heading + storm.strike.offset
}

export const boltSize = 512
type Point = [number, number]

// Build four different fractal channels once, shared by every seat and both
// renderers. Multiple widths form a hot core, corona and much fainter filaments.
export function lightningAtlas(resolution = 1) {
  return paintedCanvas(forkCount * boltSize * resolution, boltSize * resolution, (ctx) =>
    drawBolts(ctx, resolution),
  )
}

function drawBolts(ctx: CanvasRenderingContext2D, resolution: number) {
  ctx.scale(resolution, resolution)
  const rand = random(93017)
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < forkCount; i++) {
    ctx.save()
    ctx.translate(i * boltSize, 0)
    ctx.beginPath()
    ctx.rect(0, 0, boltSize, boltSize)
    ctx.clip()
    const paths = [new Path2D(), new Path2D(), new Path2D()]
    function branch(start: Point, end: Point, depth: number) {
      let nodes = [start, end]
      for (let pass = 0; pass < 8 - depth * 2; pass++) {
        const split: Point[] = [nodes[0]]
        for (let j = 1; j < nodes.length; j++) {
          const [x, y] = nodes[j - 1]
          const [u, v] = nodes[j]
          const spread = (rand() - 0.5) * (pass === 0 && !depth ? 0.15 : 0.56)
          split.push([(x + u) / 2 + (v - y) * spread, (y + v) / 2 - (u - x) * spread], nodes[j])
        }
        nodes = split
      }
      const path = paths[depth]
      path.moveTo(...start)
      for (let j = 1; j < nodes.length; j++) path.lineTo(...nodes[j])
      if (depth === 2) return
      for (let j = 0; j < (depth ? 3 : 10); j++) {
        const p = nodes[Math.floor((0.04 + rand() * 0.78) * nodes.length)]
        const span = (0.25 + rand() * 0.75) * (depth ? 58 : 175)
        const side = depth ? Math.sign(end[0] - start[0]) : j % 2 ? -1 : 1
        branch(p, [p[0] + side * span, p[1] + span * (rand() * 1.42 - 0.16)], depth + 1)
      }
    }
    branch([228 + rand() * 56, 0], [218 + rand() * 76, boltSize], 0)
    const stroke = ctx.createLinearGradient(0, 0, 0, boltSize)
    stroke.addColorStop(0, '#fff0')
    stroke.addColorStop(0.18, '#fff')
    stroke.addColorStop(0.79, '#fff')
    stroke.addColorStop(1, '#fff0')
    ctx.strokeStyle = stroke
    paths.forEach((path, depth) => {
      for (const [width, alpha] of [
        [58, 0.031],
        [24, 0.071],
        [9, 0.145],
        [4.6, 0.27],
        [2, 1],
      ]) {
        ctx.lineWidth = width * [1, 0.55, 0.28][depth]
        ctx.globalAlpha = alpha * [1, 0.52, 0.31][depth]
        ctx.stroke(path)
      }
    })
    ctx.restore()
  }
}
