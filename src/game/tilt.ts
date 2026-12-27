import { clamp } from './math.ts'
import type { Profile } from './profile.ts'

type Sensitivity = Profile['sensitivity']
const toRadians = Math.PI / 180
const fullLock = { Gentle: 32, Normal: 23, Quick: 15 }
const deadzone = 2

// Project gravity onto the right edge of the screen. This works even when
// the phone is held upright and the Euler angles cross a quadrant boundary.
export function screenTilt(beta: number, gamma: number, angle: number) {
  const b = beta * toRadians,
    g = gamma * toRadians,
    a = angle * toRadians
  const across = Math.sin(g) * Math.cos(b) * Math.cos(a) + Math.sin(b) * Math.sin(a)
  return Math.asin(clamp(across, -1, 1)) / toRadians
}
export function normalizedTilt(degrees: number, sensitivity: Sensitivity) {
  const magnitude = Math.abs(degrees)
  if (magnitude <= deadzone) return 0
  const v = clamp((magnitude - deadzone) / (fullLock[sensitivity] - deadzone))
  return Math.sign(degrees) * v * (0.68 + 0.32 * v)
}

// Steering reaches full lock before a more deliberate tilt reaches the
// handbrake. A little hysteresis keeps sensor noise from pulsing the brake.
export const driftSpeed = 12.5 // metres per second
export const driftAngle = (s: Sensitivity) => fullLock[s] + 8
export function tiltMeter(degrees: number, sensitivity: Sensitivity, drift: boolean) {
  return drift
    ? clamp((0.8 * degrees) / driftAngle(sensitivity), -1, 1)
    : normalizedTilt(degrees, sensitivity)
}
export class TiltDrift {
  private direction = 0
  private since: number | undefined
  private sliding = false
  private blocked = false
  clear() {
    this.direction = 0
    this.since = undefined
    this.sliding = this.blocked = false
  }
  sample(degrees: number, mode: Sensitivity, speed: number, override: boolean, now: number) {
    const angle = Math.abs(degrees)
    const direction = Math.sign(degrees)
    if (angle <= fullLock[mode] || direction !== this.direction) this.clear()
    if (angle <= fullLock[mode]) return false
    this.direction = direction
    // After braking or a manual steering override, require a fresh tilt.
    if (override || (this.sliding && speed <= 10)) this.blocked = true
    if (this.blocked) return false
    if (this.sliding) return true
    if (speed < driftSpeed || angle < driftAngle(mode)) {
      this.since = undefined
      return false
    }
    this.since ??= now
    this.sliding = now - this.since >= 90
    return this.sliding
  }
}

type Permission = { requestPermission?: () => Promise<string> }
type Status = 'idle' | 'waiting' | 'ready' | 'unavailable' | 'denied' | 'insecure'
const observers = new Set<() => void>()
let status: Status = 'idle'
let angle: number | undefined
let center: number | undefined
let degrees = 0
let timer = 0
let listening = false
let generation = 0
const screenAngle = () => window.screen.orientation?.angle ?? window.orientation ?? 0
function set(value: Status) {
  if (status === value) return
  status = value
  observers.forEach((fn) => fn())
}
function receive(e: DeviceOrientationEvent) {
  if (
    !listening ||
    e.beta === null ||
    e.gamma === null ||
    !Number.isFinite(e.beta) ||
    !Number.isFinite(e.gamma)
  )
    return
  const next = screenAngle()
  degrees = screenTilt(e.beta, e.gamma, next)
  if (angle !== next || center === undefined) {
    center = degrees
    angle = next
  }
  clearTimeout(timer)
  set('ready')
}
function stop() {
  listening = false
  clearTimeout(timer)
  window.removeEventListener('deviceorientation', receive)
}
function start() {
  stop()
  if (document.hidden) {
    set('idle')
    return
  }
  if (!window.isSecureContext) {
    set('insecure')
    return
  }
  if (!window.DeviceOrientationEvent) {
    set('unavailable')
    return
  }
  listening = true
  set('waiting')
  window.addEventListener('deviceorientation', receive)
  timer = window.setTimeout(() => {
    if (status === 'waiting') set('unavailable')
  }, 2800)
}
export const tilt = {
  status: () => status,
  subscribe(fn: () => void) {
    observers.add(fn)
    return () => {
      observers.delete(fn)
    }
  },
  // Only the user's explicit Enable action invokes a system prompt.
  async enable() {
    const id = ++generation
    if (!window.isSecureContext) {
      set('insecure')
      return false
    }
    if (!window.DeviceOrientationEvent) {
      set('unavailable')
      return false
    }
    const sensor = window.DeviceOrientationEvent as Permission
    try {
      if (sensor.requestPermission && (await sensor.requestPermission()) !== 'granted') {
        if (generation === id) set('denied')
        return false
      }
    } catch {
      if (generation === id) set('denied')
      return false
    }
    if (generation !== id) return false
    center = undefined
    return true
  },
  watch() {
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      generation++
      stop()
      set('idle')
      document.removeEventListener('visibilitychange', start)
    }
  },
  recenter() {
    if (status === 'ready') center = degrees
  },
  offset() {
    return status === 'ready' && center !== undefined && angle === screenAngle() ? degrees - center : 0
  },
}
