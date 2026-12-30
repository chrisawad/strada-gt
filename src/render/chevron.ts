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

// Blue warning boards are placed before the polished stretches, giving
// drivers a visible braking cue even with all particle effects reduced.
export function iceBoard() {
  return paintedCanvas(384, 256, (ctx) => {
    ctx.fillStyle = '#d6f9ff'
    ctx.fillRect(0, 0, 384, 256)
    ctx.fillStyle = '#063464'
    ctx.fillRect(9, 9, 366, 238)
    ctx.fillStyle = '#fff'
    ctx.font = 'italic 900 116px Arial, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText('ICE', 187, 181)
    ctx.translate(192, 71)
    ctx.lineWidth = 7
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#6feaff'
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      ctx.moveTo(0, 0)
      ctx.lineTo(0, -47)
      ctx.moveTo(-13, -40)
      ctx.lineTo(0, -26)
      ctx.lineTo(13, -40)
      ctx.rotate(Math.PI / 3)
    }
    ctx.stroke()
  })
}
