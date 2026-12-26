import type { Car } from './drive.ts'
import { delta } from './math.ts'

// Distance wraps over the line, so a car on a different lap can still be
// immediately behind. A wider exit threshold prevents flicker at the limit.
export function behind(driver: Car, others: Car[], length: number, showing: boolean) {
  if (driver.finish || driver.ticks <= 0) return false
  return others.some((other) => {
    if (other.finish) return false
    const gap = delta(driver.s - other.s, length)
    return (
      gap > (showing ? 1.6 : 2.4) &&
      gap <= (showing ? 87 : 73) &&
      Math.abs(other.x - driver.x) < 1.1 * gap + 1.1
    )
  })
}
