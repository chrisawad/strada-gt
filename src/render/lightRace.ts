import { liteView } from '../cast/lite.ts'
import type { LightChase } from '../cast/chase.ts'
import type { Car, CameraMode } from '../game/drive.ts'
import type { Track } from '../game/tracks.ts'
import { clamp, damp, delta, TAU } from '../game/math.ts'
import { LightBudget } from './lightBudget.ts'
import { LightMirror } from './lightMirror.ts'
import type { PhotoView, World } from './world.ts'

type Label = { x: number; y: number; visible: boolean }
type Point = { x: number; y: number; scale: number }
const hidden = { x: 0, y: 0, visible: false }
const full = { id: 0, x: 0, y: 0, width: 1, height: 1 }

// The TV uses a chase camera for every seat. A driver can also get closer,
// look out over the hood or frame a paused photo, all on the same road.
export class DriverView {
  readonly budget = new LightBudget()
  readonly textures: HTMLImageElement[] = []
  readonly labels = new Map<number, Label>()
  readonly mirror: LightMirror
  private track: Track
  mode: CameraMode = 'Chase'
  photo?: PhotoView
  noContact = false
  clock = 0
  count = -1
  zoom = 0

  constructor(canvas: HTMLCanvasElement, track: Track) {
    this.track = track
    this.mirror = new LightMirror(canvas, track)
  }

  lens(c: Car, pose: ReturnType<LightChase['view']>, w: number, h: number, results: boolean) {
    this.labels.clear()
    const hood = !results && !this.photo && this.mode === 'Hood'
    if (!hood) this.mirror.hide()
    if (results) return
    let { heading, side, back, yaw } = pose
    let focal = Math.min(h * 0.97, w * 0.925) * (1 - this.zoom * 0.075)
    let horizon = h * 0.342
    let height = (h * 2.61) / focal
    if (this.photo) {
      const p = this.photo
      const angle = Math.atan2(p.side, p.back)
      heading = pose.frame.heading - angle
      yaw = c.yaw + c.slip + angle
      side = 0
      back = Math.hypot(p.side, p.back)
      focal = Math.min(w * 1.37, h / (2 * Math.tan((p.fov * Math.PI) / 360)))
      height = p.height
      horizon = h / 2 - ((height - p.target) * focal) / back
    } else if (hood) {
      const look = this.track.sample(c.s + 24)
      const lead = delta(look.heading - pose.frame.heading, TAU)
      heading = pose.frame.heading + (c.yaw + 0.25 * c.slip) * 0.71 + lead * 0.52
      side = 0
      back = -0.85
      focal *= 0.81
      horizon = h * 0.413
      height = (h * 1.14) / focal
    } else if (this.mode === 'Close') {
      back *= 0.8
      side *= 0.8
      horizon = h * 0.385
      height = (h * 2.18) / focal
    }
    // Tall screens center the speedometer underneath the car. Keep the
    // tires and exhaust clear of the gauge, including in the close view.
    if (!hood && !this.photo && w / h < 0.63) {
      horizon = h * 0.3
      height = (h * 0.3 * back) / focal
    }
    const y = horizon + (height * focal) / back
    return { heading, side, back, yaw, focal, horizon, height, y, size: (2.36 * focal) / back, hood }
  }

  rival(c: Car, other: Car, gap: number, p: Point, w: number, h: number) {
    const separation = Math.hypot(gap * 0.51, other.x - c.x)
    const opacity = this.noContact ? clamp((separation - 1.15) / 1.17) : 1
    if (opacity > 0.25 && gap > 0 && gap <= 90) {
      this.labels.set(other.paint, {
        x: (100 * p.x) / w,
        y: (100 * (p.y - 1.93 * p.scale)) / h,
        visible: true,
      })
    }
    return opacity
  }

  cockpit(ctx: CanvasRenderingContext2D, c: Car, rivals: Car[], sky: HTMLCanvasElement) {
    this.mirror.cockpit(ctx, c, rivals, sky, this.clock, this.count)
  }
}

export async function createLightRace(
  canvas: HTMLCanvasElement,
  track: Track,
  signal: AbortSignal,
): Promise<Pick<World, 'draw' | 'project' | 'dispose'>> {
  const view = new DriverView(canvas, track)
  const { budget } = view
  const draw = liteView(canvas, track, undefined, view)
  // The shared car sheet and road are enough to start. TV Light's detailed
  // car is optional and loads only when the player can see their own car.
  await Promise.all(view.textures.map((img) => img.decode()))
  view.textures.length = 0
  if (signal.aborted) throw new DOMException('Scene closed', 'AbortError')
  // Reading layout between HUD updates and every draw can force a reflow.
  // Observe the CSS dimensions so a rotated playfield works in fullscreen.
  let w = 0
  let h = 0
  const resize = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    if (width && height) {
      w = width
      h = height
    }
  })
  resize.observe(canvas)
  return {
    draw(c, rivals, mode, dt, countdown, reduced, noContact, photo, _tile, results, storm) {
      view.clock += dt
      view.zoom = reduced ? 0 : damp(view.zoom, c.boosting ? 1 : 0, c.boosting ? 9 : 5, dt)
      if (!budget.paint(dt) && mode === view.mode && countdown === view.count) return
      // Paused photos get a single redraw on resize, before the observer fires.
      if (dt === 0 || !w || !h) {
        w = canvas.clientWidth || innerWidth
        h = canvas.clientHeight || innerHeight
      }
      const size = budget.size(w, h)
      if (canvas.width !== size.width) canvas.width = size.width
      if (canvas.height !== size.height) canvas.height = size.height
      view.mode = mode
      view.noContact = !!noContact
      view.count = countdown
      view.photo = photo
      draw(c, rivals, full, results, view.clock, storm, reduced && !photo)
    },
    project: (car) => view.labels.get(car.paint) ?? hidden,
    dispose() {
      resize.disconnect()
      view.mirror.dispose()
      canvas.width = canvas.height = 0
    },
  }
}
