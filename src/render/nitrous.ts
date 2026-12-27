// Both renderers use the same exhaust location and blue-white plume.
// The origin sits just inside the outlet. Local +Z points out of the car.
export const outlet = { x: 0.406, y: 0.307, z: 2.35 }

export function paintJet(ctx: CanvasRenderingContext2D) {
  ctx.scale(ctx.canvas.width, ctx.canvas.height)
  ctx.globalCompositeOperation = 'lighter'
  function flare(x: number, y: number, w: number, h: number, core: string, edge: string) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(w, h)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    glow.addColorStop(0, core)
    glow.addColorStop(0.44, edge)
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  flare(0.5, 0.18, 0.5, 0.51, '#388fffab', '#2530fd6b')
  flare(0.5, 0.3, 0.22, 0.69, '#73baffed', '#3e39ff8a')
  flare(0.46, 0.04, 0.13, 0.72, '#d1ffff', '#32c4ffbb')
  flare(0.55, 0.06, 0.12, 0.46, '#fff4cf', '#62caffb3')
}
