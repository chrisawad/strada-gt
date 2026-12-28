import { paints } from '../game/drive.ts'
import { outlet } from '../render/nitrous.ts'

// Match the lower viewing angle of the cars up the road. Using the close
// camera on distant cars lifts their front wheels above the road perspective.
const chaseLens = { fov: 23, height: 2.05, back: 8.3, aim: 0.57 }
const fieldLens = { fov: 13.5, height: 2.2, back: 13.5, aim: 0.69 }
export const span = 2.14
export const baseline = 0.81

// Project three points along each rear light strip with the same camera
// used to bake the cars. This also foreshortens the far lamp during a slide.
function anchors(yaw: number, lens: typeof chaseLens) {
  const pitch = Math.atan2(lens.height - lens.aim, lens.back)
  const height = (span * 4) / 7
  const focal = height / (2 * Math.tan((lens.fov * Math.PI) / 360))
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  function point(x: number, y: number, z: number) {
    const d = lens.back - x * sin - z * cos
    const h = y - lens.height
    const scale = focal / (d * Math.cos(pitch) - h * Math.sin(pitch))
    return {
      x: (x * cos - z * sin) * scale,
      y: (0.5 - baseline) * height - (h * Math.cos(pitch) + d * Math.sin(pitch)) * scale,
    }
  }
  return {
    lights: [-1, 1].map((side) => [
      point(0.25 * side, 0.76, 2.27),
      point(0.6 * side, 0.749, 2.24),
      point(0.89 * side, 0.78, 2.16),
    ]),
    jets: [-1, 1].map((side) => [
      point(outlet.x * side, outlet.y, outlet.z),
      point(outlet.x * side, outlet.y, outlet.z + 1),
    ]),
  }
}

// The bake, TV and tablet share the same lens and pose table. Allocate more
// views to the small steering angles that make up most of a lap.
function sheet(right: number[], detailed: boolean) {
  const angles = [...right.map((n) => -n).reverse(), 0, ...right]
  const scale = detailed ? 2 : 1
  // Keep both dimensions under 2048 even on the shared eight-paint sheet.
  const columns = detailed ? 3 : paints.length
  const lens = detailed ? chaseLens : fieldLens
  return {
    angles,
    lens,
    anchors: angles.map((angle) => anchors(angle, lens)),
    columns,
    rows: detailed ? angles.length / columns : angles.length,
    width: 294 * scale,
    height: 168 * scale,
    left: 21 * scale,
    top: 28 * scale,
    cellWidth: 252 * scale,
    cellHeight: 140 * scale,
    column: (i: number, paint: number) => detailed ? i % columns : paint,
    row: (i: number) => detailed ? Math.floor(i / columns) : i,
  }
}

export const driverSheet = sheet([0.025, 0.052, 0.083, 0.12, 0.164, 0.217, 0.28, 0.352, 0.434, 0.526], true)
export const fieldSheet = sheet([0.045, 0.102, 0.178, 0.272, 0.385, 0.526], false)

// One row per paint. The lower strip holds front views for the mirror.
export const hoodSheet = {
  width: 768,
  hood: 136,
  front: 80,
  angles: [-0.38, -0.16, 0, 0.16, 0.38],
}

export function nearestView(angles: number[], yaw: number) {
  let i = 0
  while (i + 1 < angles.length && yaw * 2 > angles[i] + angles[i + 1]) i++
  return i
}
