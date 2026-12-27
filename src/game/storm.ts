import { clamp, random } from './math.ts'

// The race clock is already shared with opponents and TV receivers. A seeded
// pattern lets each display reconstruct the same weather after a reconnect.
const slot = 12
const rand = random(76077)
export const forkCount = 4
export const thunderKinds = ['near', 'far'] as const
const storms = Array.from({ length: 19 }, (_, i) => {
  const far = i > 0 && rand() < 0.5
  const distance = far ? 635 + 440 * rand() : 220 + 245 * rand()
  return {
    at: i === 0 ? 3.5 : 1.2 + 3.9 * rand(),
    delay: distance / 343,
    sample: thunderKinds[far ? 1 : 0],
    level: clamp(1.17 - distance / 1570, 0.52, 1),
    rate: 0.86 + 0.22 * rand(),
    offset: i === 0 ? 0.069 : (rand() - 0.5) * (far ? 0.96 : 0.45),
    fork: (i + Math.floor(i / forkCount)) % forkCount,
  }
})

export function stormAt(time: number) {
  if (time < 0 || !Number.isFinite(time)) return
  const id = Math.floor(time / slot)
  const strike = storms[id % storms.length]
  const age = time - (id * slot + strike.at)
  if (age < 0 || age > strike.delay + 0.5) return
  // A single return stroke against longer-lived illuminated cloud. Keep the
  // peak legible on low-rate displays without rapid repeated flashes.
  const rise = clamp(age / 0.055)
  const bolt = rise * clamp(1 - (age - 0.17) / 0.22)
  const cloud = rise * strike.level * clamp(1 - (age - 0.1) / 0.92) ** 2
  return { id, age, strike, bolt, cloud }
}
export type Storm = NonNullable<ReturnType<typeof stormAt>>
