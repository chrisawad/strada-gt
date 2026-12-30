import { clamp, mix, mod } from './math.ts'
import type { Frame } from './tracks.ts'

export type SnowSection = { line: number; ice: number; lake: number; exposure: number }
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

function span(s: number, from: number, to: number, fade: number) {
  return smooth(from - fade, from, s) * (1 - smooth(to, to + fade, s))
}

// Cache one sample per metre. Both renderers use the same grooves and blue
// ice as the fixed-step simulation. Powder thrown up by cars is visual only.
export function winterRoad(frames: Frame[], length: number) {
  const sections = frames.map((frame, i) => {
    const s = (i * length) / frames.length
    const lake = span(s, 2240, 2950, 48)
    frame.bank *= 1 - lake
    // Sweep the fast line towards the apex, smoothed over a few car lengths.
    let turn = 0
    for (let k = -36; k <= 36; k += 4) turn += frames[mod(i + k, frames.length)].curve
    const line = 2.1 * Math.tanh(turn * 4.3) * span(s, 175, length - 235, 80)
    const ice = Math.max(
      0.81 * span(s, 1355, 1405, 20),
      lake * (0.37 + 0.63 * Math.max(span(s, 2340, 2475, 34), span(s, 2680, 2750, 42))),
    )
    const exposure = Math.max(lake, span(s, 766, 1140, 70))
    return { line, ice, lake, exposure }
  })
  return (s: number) => sections[mod(Math.round((s / length) * frames.length), frames.length)]
}

// x is the car centre. At the centre of the groove the two tires sit
// 0.87 m either side of it. Blend the transitions over a tire's width.
export function snowGrip(section: SnowSection, x: number, width: number) {
  const clear = 1 - smooth(0.32, 1.45, Math.abs(x - section.line))
  const powder = smooth(width - 2.5, width - 0.44, Math.abs(x))
  return mix(0.65 + 0.13 * clear - 0.1 * powder, 0.45, section.ice)
}

// Disturbed powder trails follow each car. A rival can be on the lake
// while the driver's tires are still on the bank.
export function snowSpray(section: SnowSection, x: number) {
  const loose = smooth(0.8, 6.3, Math.abs(x - section.line))
  return (0.72 + 0.45 * loose) * (1 - 0.91 * section.ice)
}

export function snowGust(s: number, time: number, section: SnowSection) {
  return section.exposure * smooth(0.17, 0.94, Math.sin(0.92 * time + s * 0.014))
}

// Signs are on the approach, never at the first slippery metre.
export const iceMarkers = [1264, 2144, 2272, 2608]

// Nordic lodge sites in road metres. Share their positions with the
// lightweight renderer. Negative stations sit on the finishing straight.
export const lodges = [
  [-119, -19],
  [-91, 22],
  [-65, -23],
  [-43, 18],
  [-17, -19],
  [18, 18],
  [35, -21],
  [60, 23],
  [81, -18],
  [110, 21],
  [138, -23],
  [550, 24],
  [942, 22],
  [1130, 19],
  [1760, -22],
  [2140, -25],
  [3040, 24],
  [3165, -26],
] as const

// UV bounds with the origin at the lower left.
export const pineTiles = [
  [0.001, 0.332, 0.031, 0.985],
  [0.334, 0.665, 0.031, 0.985],
  [0.668, 0.999, 0.031, 0.985],
] as const
