import { television } from '../cast/sender.ts'
import { publicCar, publicTank } from '../cast/protocol.ts'
import { clamp } from './math.ts'
import {
  cloneCar,
  Cooldown,
  drive,
  grid,
  hz,
  makeCar,
  neutral,
  packInput,
  rankCars,
  replayClock,
  step,
  stepPack,
  unpackInput,
  type Car,
} from './drive.ts'
import { getTrack, type Track } from './tracks.ts'
import { getGhost, saveResult, type Profile } from './profile.ts'
import { DriftScore } from './drift.ts'
import { stormAt, type Storm } from './storm.ts'
import { Input } from './input.ts'
import type { Sound } from './sound.ts'
import type { PhotoView, World } from '../render/world.ts'
import type { Session } from '../online/session.ts'
import { packetSize } from '../online/rules.ts'

export type Phase = 'loading' | 'waiting' | 'countdown' | 'running' | 'finished' | 'paused' | 'error'
export type Reading = {
  phase: Phase
  time: number
  count: number
  place: number
  car: Car
  rivals: Car[]
  split?: number
  remain: number
  labels: { name: string; x: number; y: number }[]
  drift?: DriftScore['reading']
  record?: ReturnType<typeof saveResult>
}
type Hooks = {
  report: (reading: Reading) => void
  settings: (what: 'camera' | 'sound') => void
  menu: () => void
}
export class Run {
  track: Track
  settings: Profile
  input: Input
  private session?: Session
  private hooks: Hooks
  private ctx: AbortController
  private sound: Sound
  private world?: Pick<World, 'draw' | 'project' | 'dispose'>
  private player: Car
  private others: Car[] = []
  private pack: Car[] = []
  private laps: number
  private phase: Phase = 'loading'
  private beforePause: Phase = 'running'
  private count = -1
  private clock = -3.14
  private raf = 0
  private prev = 0
  private lastReport = 0
  private lastTV = 0
  private tape: number[] = []
  private drift?: DriftScore
  private ghost: ReturnType<typeof getGhost> = null
  private ghostAt: ReturnType<typeof replayClock> = null
  private outbox: number[] = []
  private coastUntil = 0
  private record?: ReturnType<typeof saveResult>
  private pausedAt = 0
  private afterLine = new Cooldown()
  private lastResults?: Car[]
  private pendingTime = 0
  holdCamera = false
  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement, profile: Profile, audio: Sound, hooks: Hooks, session?: Session) {
    this.ctx = new AbortController()
    this.canvas = canvas
    this.hooks = hooks
    this.sound = audio
    this.session = session
    this.settings = profile
    this.track = getTrack(profile.track)
    if (profile.track === 'harbor') this.drift = new DriftScore()
    this.laps = profile.mode === 'Time trial' && !session ? 1 : profile.laps
    const state = session?.view.race
    if (session && state) {
      this.player = cloneCar(state.cars[session.view.seat])
      this.others = session.rivals()
    } else if (profile.mode === 'Time trial') {
      this.player = makeCar(0, profile.name, profile.paint, true)
      this.ghost = getGhost(profile.track)
      if (this.ghost) {
        this.ghostAt = replayClock(this.track, this.ghost.tape, this.ghost.assist, this.ghost.model)
        if (this.ghostAt) this.others = [makeCar(0, 'Best lap', profile.paint === 7 ? 2 : 7, true)]
        else this.ghost = null
      }
    } else {
      this.pack = grid(profile.name, profile.paint)
      this.player = this.pack.at(-1)!
      this.others = this.pack.slice(0, -1)
    }
    this.input = new Input((cmd) => {
      if (cmd === 'pause') this.pause()
      else this.hooks.settings(cmd)
    })
    document.addEventListener('visibilitychange', this.visibility, { signal: this.ctx.signal })
    window.addEventListener('blur', this.blur, { signal: this.ctx.signal })
    canvas.addEventListener('webglcontextlost', this.failure, { signal: this.ctx.signal })
    this.report()
    void this.prepare()
  }
  private async prepare() {
    try {
      const { quality } = this.settings
      const { signal } = this.ctx
      if (quality === 'Very Low') {
        const { createLightRace } = await import('../render/lightRace.ts')
        if (signal.aborted) return
        this.world = await createLightRace(this.canvas, this.track, signal)
      } else {
        const { createWorld } = await import('../render/world.ts')
        if (signal.aborted) return
        this.world = await createWorld(this.canvas, this.track, quality, signal)
      }
      if (this.ctx.signal.aborted) {
        this.world.dispose()
        return
      }
      this.render(0)
      this.phase = this.session ? 'waiting' : 'countdown'
      this.report()
      if (this.session?.view.race?.stage === 'loading') this.session.command('ready')
      this.markAbsentTicks()
      this.prev = performance.now()
      this.raf = requestAnimationFrame(this.frame)
    } catch (error) {
      if (!this.ctx.signal.aborted) {
        console.error('Race scene initialization failed', error)
        this.failure()
      }
    }
  }
  private failure = () => {
    this.phase = 'error'
    this.input.enabled = false
    this.sound.quiet()
    cancelAnimationFrame(this.raf)
    this.report()
  }
  private markAbsentTicks() {
    if (this.session?.view.race?.stage === 'racing')
      this.coastUntil = Math.max(0, Math.floor(this.session.elapsed() * hz))
  }
  private visibility = () => {
    if (document.hidden) {
      if (!this.session) this.blur()
      this.sound.quiet()
    } else this.markAbsentTicks()
    this.prev = performance.now()
  }
  private blur = () => {
    if (!this.session && (this.phase === 'countdown' || this.phase === 'running')) this.pause()
  }
  pause() {
    if (this.session) {
      this.hooks.menu()
      return
    }
    if (this.phase !== 'running' && this.phase !== 'countdown') return
    this.beforePause = this.phase
    this.phase = 'paused'
    this.pausedAt = performance.now()
    this.input.enabled = false
    this.input.clear()
    this.sound.quiet()
    cancelAnimationFrame(this.raf)
    this.report()
  }
  resume() {
    if (this.phase !== 'paused') return
    this.phase = this.beforePause
    this.input.enabled = true
    this.prev = Math.max(performance.now(), this.pausedAt)
    this.sound.start(this.settings.sound)
    this.report()
    this.raf = requestAnimationFrame(this.frame)
  }
  private render(dt: number, storm?: Storm, photo?: PhotoView) {
    const finished = this.phase === 'finished'
    const rolling = finished || this.others.some((c) => c.finish)
    const visible = rolling
      ? this.afterLine.advance([this.player, ...this.others], this.track, dt, !!this.lastResults)
      : null
    this.world?.draw(
      visible ? visible[0] : this.player,
      finished && this.ghost ? [] : visible ? visible.slice(1) : this.others,
      finished ? 'Chase' : this.settings.camera,
      dt,
      this.count,
      this.settings.reduced || !!photo,
      !!(this.session || this.ghost || rolling),
      photo,
      undefined,
      finished,
      this.settings.reduced ? undefined : storm,
    )
  }
  photo(view?: PhotoView) {
    if (this.phase !== 'paused' || this.session) return
    // Keep the paused instant in every shot, even when orbiting the car.
    const storm = this.track.info.weather === 'Rain' ? stormAt(this.clock) : undefined
    if (!view) {
      this.render(0, storm)
      return
    }
    const offset = this.player.x + view.side
    const ledge = clamp((Math.abs(offset) - this.track.info.width + 0.3) * 0.6)
    const height = view.height + this.track.near(this.player.s).bank * view.side + ledge * 1.85
    this.render(0, storm, { ...view, height })
  }
  capture() {
    return new Promise<Blob>((resolve, reject) => {
      this.canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Image unavailable'))),
        'image/png',
      )
    })
  }
  private broadcast() {
    const seat = this.session?.view.seat
    const c = this.player
    const cars = this.others.slice()
    cars.splice(seat ?? 0, 0, c)
    television.show(
      {
        mode: this.session ? 'Multiplayer' : this.settings.mode,
        track: this.settings.track,
        units: this.settings.units,
        laps: this.laps,
        stage:
          this.phase === 'waiting'
            ? 'loading'
            : this.phase === 'error'
              ? 'home'
              : this.phase === 'finished' && (!this.session || this.lastResults)
                ? 'results'
                : this.phase,
        count: this.count,
        time: this.session ? Math.max(0, this.clock) : c.finish || c.ticks * step,
        cars: cars.map(publicCar),
      },
      cars.map(publicTank),
    )
  }
  private report(broadcast = true) {
    if (broadcast) this.broadcast()
    const seat = this.session?.view.seat
    const race = this.session?.view.race
    const c = this.player
    const labels =
      this.session && this.world
        ? this.others.flatMap((o) => {
            if (c.s > o.s || o.s - c.s > 90 || o.finish) return []
            const p = this.world!.project(o)
            return p.visible && p.x > 8 && p.x < 92 && p.y > 15 && p.y < 66
              ? [{ name: o.name, x: p.x, y: p.y }]
              : []
          })
        : []
    this.hooks.report({
      phase: this.phase,
      time: c.finish || c.ticks * step,
      car: cloneCar(c),
      count: this.count,
      record: this.record,
      drift: this.drift?.reading,
      rivals: this.others.map(cloneCar),
      labels,
      split: this.ghostAt && c.s > 0 ? (c.finish || c.ticks * step) - this.ghostAt(c.s) : undefined,
      place: this.ghost ? 1 : 1 + this.others.filter((o) => rankCars(o, c) < 0).length,
      remain:
        race?.stage === 'racing' && seat !== undefined && this.session
          ? Math.ceil((race.deadline - this.session.now()) / 1000)
          : 0,
    })
  }
  // Keep unfinished opponents on the race clock. Once they cross, each
  // gets its own rolling double. No more player inputs or record writes.
  private resultsFrame(dt: number) {
    const online = this.session
    const race = online?.view.race
    if (online && race && this.lastResults !== race.cars) {
      this.lastResults = race.cars
      this.player = cloneCar(race.cars[online.view.seat])
      this.others = race.cars.filter((_, i) => i !== online.view.seat).map(cloneCar)
      this.phase = 'finished'
      this.input.enabled = false
      this.input.clear()
      this.sound.quiet()
      this.report()
    }
    if (this.pack.length && this.others.some((o) => !o.finish)) {
      this.pendingTime += dt
      const pending = this.others.filter((o) => !o.finish).length
      while (this.pendingTime >= step) {
        stepPack(this.pack, this.player, neutral(), this.track, this.laps, true, this.settings.difficulty)
        this.pendingTime -= step
      }
      if (this.others.filter((o) => !o.finish).length !== pending) this.report()
    }
    if (!this.holdCamera) this.render(dt)
    this.raf = requestAnimationFrame(this.frame)
  }
  private frame = (now: number) => {
    if (this.ctx.signal.aborted || this.phase === 'paused' || this.phase === 'error') return
    const dt = clamp((now - this.prev) / 1000, 0, 0.25)
    this.prev = now
    if (this.session?.view.race?.stage === 'results' || (!this.session && this.phase === 'finished')) {
      this.resultsFrame(dt)
      return
    }
    const controls = this.input.sample(this.settings, this.player.speed)
    if (!this.input.enabled && !this.session) return
    const online = this.session
    const race = online?.view.race
    if (online) {
      if (race?.stage !== 'racing' || online.view.status !== 'connected') {
        this.sound.quiet()
        this.raf = requestAnimationFrame(this.frame)
        return
      }
      this.clock = online.elapsed()
      // A host snapshot can compact the grid if another driver left while
      // our last few inputs were in flight. Resume at its confirmed tick.
      const confirmed = race.cars[online.view.seat]
      if (confirmed.ticks !== this.player.ticks - this.outbox.length) {
        this.player = cloneCar(confirmed)
        this.outbox = []
        this.input.enabled = !confirmed.finish && !document.querySelector('dialog[open]')
      }
      this.others = online.rivals()
    } else this.clock += dt

    const nextCount =
      this.clock < -3.14
        ? -1
        : this.clock <= 0
          ? Math.min(3, Math.ceil(-this.clock))
          : this.clock < 0.7
            ? 0
            : -1
    const change = this.count !== nextCount
    if (change && nextCount >= 0) this.sound.beep(nextCount === 0)
    this.count = nextCount
    const c = this.player
    if (!c.finish) this.phase = this.clock < 0 ? 'countdown' : 'running'
    const target = Math.max(0, Math.floor(this.clock * hz))
    let ticks = target - c.ticks
    // Coasting is tied to visibility and reconnects. A slow GPU can take
    // multiple ticks to draw one frame while the driver is still in control.
    const bits = packInput(controls)
    const u = unpackInput(bits)
    while (ticks-- > 0 && !c.finish) {
      if (this.pack.length)
        stepPack(this.pack, c, u, this.track, this.laps, this.settings.assist, this.settings.difficulty)
      else {
        const input = c.ticks < this.coastUntil ? neutral() : u
        drive(c, input, this.track, this.laps, this.settings.assist)
        if (online) this.outbox.push(input === u ? bits : packInput(input))
        else if (this.tape.length < 54001) this.tape.push(bits)
      }
      this.drift?.tick(c, this.track.info.width)
      const ghost = this.others[0]
      if (this.ghost && !ghost.finish && ghost.ticks < this.ghost.tape.length)
        drive(
          ghost,
          unpackInput(this.ghost.tape[ghost.ticks]),
          this.track,
          1,
          this.ghost.assist,
          this.ghost.model,
        )
    }
    if (online && (this.outbox.length >= packetSize || c.finish) && this.outbox.length) {
      online.transmit(this.outbox)
      this.outbox = []
    }
    const wet = this.track.info.weather === 'Rain'
    const storm = wet && !c.finish ? stormAt(this.clock) : undefined
    if (!c.finish && !document.hidden) {
      const horn = u.horn ? 1 : (online?.hornVolume(c, this.track.length) ?? 0)
      this.sound.tick(
        c,
        u.throttle,
        this.ghost ? [] : this.others,
        this.clock >= 0,
        horn,
        wet,
        storm,
      )
    }
    const crossed = c.finish && this.phase !== 'finished'
    if (crossed) {
      this.phase = 'finished'
      this.input.enabled = false
      this.input.clear()
      this.sound.quiet()
      if (!online)
        this.record = saveResult(
          this.settings,
          c,
          this.ghost ? 1 : this.others.filter((o) => o.finish && o.finish < c.finish).length + 1,
          this.tape,
          this.drift?.reading.points,
        )
      this.report()
    }
    if (!this.holdCamera) this.render(dt, storm)
    if (crossed) {
      this.raf = requestAnimationFrame(this.frame)
      return
    }
    // A TV needs a steadier feed than the phone's text and gauges. Sample
    // the current state at up to 20 Hz without driving React at that rate.
    const casting = television.connected()
    if (casting && (change || now - this.lastTV >= 49)) {
      this.lastTV = now
      this.broadcast()
    }
    if (change || now - this.lastReport >= 68) {
      this.lastReport = now
      this.report(!casting)
    }
    this.raf = requestAnimationFrame(this.frame)
  }
  dispose() {
    this.ctx.abort()
    cancelAnimationFrame(this.raf)
    this.input.dispose()
    this.sound.quiet()
    this.world?.dispose()
  }
}
