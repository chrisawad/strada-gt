import { read, write } from '../game/profile.ts'
import type { Frame } from './protocol.ts'
import type { TVSize } from './performance.ts'

export type TVStart = {
  surface: TVSize
  size: TVSize
  view: '3D' | 'Light'
  measured: number
}

// Store only proven Auto settings on the display. Even if Cast blocks
// local storage, a repeat race in the same session can reuse its result.
const day = 24 * 60 * 60 * 1000
// Remeasure after the low-resolution 3D changes, including cached Light starts.
const keyFor = (race: Frame, seats: number) => `tv-start:2:${race.track}:${race.mode}:${seats}`
export class TVHistory {
  private saved = new Map<string, TVStart>()

  load(race: Frame, seats: number, surface: TVSize, now = Date.now()): TVStart | undefined {
    const key = keyFor(race, seats)
    const item: TVStart = this.saved.get(key) ?? read(key)
    if (
      !item ||
      (item.view !== 'Light' && item.view !== '3D') ||
      !Number.isFinite(item.measured) ||
      now < item.measured ||
      now - item.measured >= day ||
      item.surface?.width !== surface.width ||
      item.surface?.height !== surface.height ||
      !Number.isInteger(item.size?.width) ||
      !Number.isInteger(item.size?.height) ||
      item.size.width <= 0 ||
      item.size.height <= 0 ||
      item.size.width > surface.width ||
      item.size.height > surface.height
    )
      return
    return item
  }

  save(race: Frame, seats: number, item: TVStart) {
    const key = keyFor(race, seats)
    this.saved.set(key, item)
    write(key, item)
  }
}
