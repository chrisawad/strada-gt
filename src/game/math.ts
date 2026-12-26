export const TAU = Math.PI * 2
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const mod = (n: number, period: number) => ((n % period) + period) % period
export const delta = (n: number, period: number) => mod(n + period / 2, period) - period / 2
export const damp = (from: number, to: number, rate: number, step: number) =>
  mix(from, to, 1 - Math.exp(-rate * step))

export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}

export function formatClock(seconds: number, full = true) {
  const ms = Math.max(0, Math.round(seconds * 1000))
  const pad = (n: number, size = 2) => String(n).padStart(size, '0')
  return (
    pad(Math.floor(ms / 60000)) +
    ':' +
    pad(Math.floor(ms / 1000) % 60) +
    (full ? '.' + pad(ms % 1000, 3) : '')
  )
}

export const ordinal = (place: number) => place + (['th', 'st', 'nd', 'rd'][place] || 'th')
