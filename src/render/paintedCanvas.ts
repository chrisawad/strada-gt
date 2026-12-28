// A restored 2D context is usable again but its bitmap and drawing state
// are blank. Repaint static textures in place so every view keeps the same
// canvas reference, without polling pixels or retaining backup bitmaps.
export function paintedCanvas(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const repaint = () => {
    ctx.save()
    draw(ctx)
    ctx.restore()
  }
  canvas.addEventListener('contextrestored', repaint)
  repaint()
  return canvas
}
