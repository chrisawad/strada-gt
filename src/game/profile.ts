import {
  difficulties,
  handling,
  paints,
  views,
  type CameraMode,
  type Difficulty,
  type Car,
  isInput,
} from './drive.ts'
import { isCircuit, type CircuitId } from './tracks.ts'

export const graphicsLevels = ['Auto', 'High', 'Low', 'Very Low'] as const

export type Profile = {
  name: string
  paint: number
  track: CircuitId
  laps: number
  mode: 'Race' | 'Time trial'
  difficulty: Difficulty
  assist: boolean
  tilt: boolean
  tiltDrift: boolean
  holdLandscape: boolean
  sensitivity: 'Gentle' | 'Normal' | 'Quick'
  throttle: 'Auto' | 'Manual'
  camera: CameraMode
  quality: (typeof graphicsLevels)[number]
  sound: boolean
  units: 'km/h' | 'mph'
  reduced: boolean
  touch: boolean
}

const prefix = 'strada-gt:v1:'
// Contact races and older non-contact clients cannot share a simulation.
// Keep time-trial recordings on their original handling version.
export const roomVersion = handling + '-contact-1'
export const roomKey = 'resume:' + roomVersion
export function read(key: string, tab = false) {
  try {
    const raw = (tab ? sessionStorage : localStorage).getItem(prefix + key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
export function write(key: string, value: unknown, tab = false) {
  try {
    const storage = tab ? sessionStorage : localStorage
    if (value === null) storage.removeItem(prefix + key)
    else storage.setItem(prefix + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function validName(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    s.length <= 16 &&
    s.trim().length > 0 &&
    !/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/u.test(s)
  )
}
export function validPaint(n: unknown): n is number {
  return Number.isInteger(n) && typeof n === 'number' && n >= 0 && n < paints.length
}
export const validLaps = (n: unknown): n is number => n === 1 || n === 2 || n === 3

export function speedUnits(saved: unknown, locale: string): Profile['units'] {
  if (saved === 'km/h' || saved === 'mph') return saved
  try {
    // A language alone doesn't identify a country. Skip world and unknown tags too.
    const { region } = new Intl.Locale(locale)
    if (!region || region === '001' || region === 'ZZ') return 'mph'
    // Unicode CLDR uses mph for the US and UK. Locale also accepts
    // unassigned region codes, so check those before choosing metric.
    if (region === 'US' || region === 'GB') return 'mph'
    if (Intl.DisplayNames && !new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }).of(region))
      return 'mph'
    return 'km/h'
  } catch {
    return 'mph'
  }
}

export function loadProfile(): Profile {
  const p = read('driver') || {}
  const toggle = (key: string, def: boolean) => (typeof p[key] === 'boolean' ? (p[key] as boolean) : def)
  const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0
  return {
    name: validName(p.name) ? p.name : 'Driver',
    paint: validPaint(p.paint) ? p.paint : 0,
    track: isCircuit(p.track) ? p.track : 'riviera',
    laps: validLaps(p.laps) ? p.laps : 2,
    mode: p.mode === 'Time trial' ? 'Time trial' : 'Race',
    difficulty: difficulties.includes(p.difficulty) ? p.difficulty : 'Rookie',
    assist: toggle('assist', true),
    tilt: toggle('tilt', touch && window.isSecureContext && !!window.DeviceOrientationEvent),
    tiltDrift: toggle('tiltDrift', false),
    holdLandscape: toggle('holdLandscape', true),
    sensitivity: p.sensitivity === 'Gentle' || p.sensitivity === 'Quick' ? p.sensitivity : 'Normal',
    throttle: p.throttle === 'Manual' || p.throttle === 'Auto' ? p.throttle : touch ? 'Auto' : 'Manual',
    camera: views.includes(p.camera) ? p.camera : 'Hood',
    quality: graphicsLevels.includes(p.quality) ? p.quality : 'Auto',
    sound: toggle('sound', true),
    units: speedUnits(p.units, navigator.language),
    reduced: toggle('reduced', matchMedia('(prefers-reduced-motion: reduce)').matches),
    touch: toggle('touch', touch),
  }
}

export function setupKey(profile: Profile) {
  return [
    profile.track,
    profile.mode,
    profile.mode === 'Time trial' ? 'solo' : profile.difficulty + '-' + profile.laps,
  ].join('-')
}
export type RaceRecord = {
  time: number
  lap: number
  wins: number
  races: number
  place: number
  drift?: number
}
export function bestFor(key: string): RaceRecord | null {
  const b = read('best:' + key)
  if (!b || ![b.time, b.lap, b.wins, b.races, b.place].every((v) => Number.isFinite(v) && v >= 0)) return null
  if (!Number.isSafeInteger(b.drift) || b.drift < 0) delete b.drift
  return b
}
export function getGhost(track: CircuitId) {
  const r = read('ghost:' + track)
  if (
    !r ||
    !Array.isArray(r.tape) ||
    r.tape.length > 54000 ||
    !r.tape.every(isInput) ||
    typeof r.assist !== 'boolean' ||
    (r.model !== undefined && r.model !== 2 && r.model !== handling)
  )
    return null
  return { tape: r.tape as number[], assist: r.assist as boolean, model: Number(r.model ?? 1) }
}
export function saveResult(p: Profile, c: Car, place: number, tape: number[], drift?: number) {
  const key = setupKey(p)
  const old = bestFor(key)
  const lap = Math.min(...c.laps.map((v, i) => v - (c.laps[i - 1] || 0)))
  const personalBest = !old || c.finish < old.time
  const data: RaceRecord = {
    time: personalBest ? c.finish : old.time,
    lap: Math.min(lap, old?.lap ?? Infinity),
    wins: (old?.wins || 0) + (place === 1 ? 1 : 0),
    races: (old?.races || 0) + 1,
    place: Math.min(old?.place ?? Infinity, place),
    ...(drift !== undefined && { drift: Math.max(old?.drift || 0, drift) }),
  }
  const saved = write('best:' + key, data)
  if (saved && personalBest && p.mode === 'Time trial') {
    if (tape.length > 54000 || !write('ghost:' + p.track, { tape, assist: p.assist, model: handling }))
      write('ghost:' + p.track, null)
  }
  return { personalBest, saved, lap, old }
}
