import { paintedCanvas } from './paintedCanvas.ts'

// Reuse the roadside turn marker in both the 3D sign atlas and Canvas.
export function chevron(right: boolean, neon = false) {
  return paintedCanvas(256, 256, (ctx) => drawChevron(ctx, right, neon))
}

function drawChevron(ctx: CanvasRenderingContext2D, right: boolean, neon: boolean) {
  ctx.translate(128, 128)
  ctx.scale(right ? 1 : -1, 1)
  const accent = neon ? (right ? '#11d9ec' : '#fb398b') : '#ffda21'
  ctx.fillStyle = accent
  ctx.fillRect(-128, -128, 256, 256)
  ctx.fillStyle = '#121519'
  ctx.fillRect(-116, -116, 232, 232)
  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.moveTo(-88, -107)
  ctx.lineTo(-5, -107)
  ctx.lineTo(94, 0)
  ctx.lineTo(-5, 107)
  ctx.lineTo(-88, 107)
  ctx.lineTo(7, 0)
  ctx.fill()
}
