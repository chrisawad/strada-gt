import type { LightReason, TVStats } from './performance.ts'

function reason(value: unknown): LightReason | undefined {
  if (
    value === 'unavailable' ||
    value === 'failed' ||
    value === 'lost' ||
    value === 'slow' ||
    value === 'remembered' ||
    value === 'software'
  )
    return value
}

// A TV may still be running the earlier receiver. Preserve its rates, and
// accept only bounded dimensions and a known reason from newer receivers.
export function readTVStats(value: unknown): TVStats | undefined {
  if (!value || typeof value !== 'object') return
  const { fps, updates, view, picture } = value as TVStats
  if (view !== '3D' && view !== 'Light') return
  if (![fps, updates].every((n) => Number.isInteger(n) && n >= 0 && n <= 240)) return
  const stats: TVStats = { fps, updates, view }
  if ((value as TVStats).measuring === true) stats.measuring = true
  if (!picture || typeof picture !== 'object') return stats
  const { width, height, surfaceWidth, surfaceHeight } = picture
  if (![width, height, surfaceWidth, surfaceHeight].every((n) => Number.isInteger(n) && n > 0 && n <= 32768))
    return stats
  if (width > surfaceWidth || height > surfaceHeight) return stats
  stats.picture = { width, height, surfaceWidth, surfaceHeight }
  if (view === 'Light') stats.picture.reason = reason(picture.reason)
  const previous = picture.last3D
  if (
    stats.picture.reason === 'slow' &&
    previous &&
    Number.isInteger(previous.fps) &&
    previous.fps >= 0 &&
    previous.fps <= 240 &&
    Number.isInteger(previous.height) &&
    previous.height > 0 &&
    previous.height <= surfaceHeight
  )
    stats.picture.last3D = { fps: previous.fps, height: previous.height }
  return stats
}
