import { Cooldown, paints, rankCars, type Car } from '../game/drive.ts'
import { formatClock, clamp } from '../game/math.ts'
import { getTrack } from '../game/tracks.ts'
import { stormAt } from '../game/storm.ts'
import { createWorld, type Tile, type World } from '../render/world.ts'
import { splitGrid, toCar, validFrame, validTanks, type Frame, type Tank } from './protocol.ts'
import { liteView, prepareCars } from './lite.ts'
import { RacePlayback } from './playback.ts'
import {
  readGraphics,
  surfacePixels,
  TVPerformance,
  type TVGraphics,
  type TVSize,
  type LightReason,
  type TVStats,
} from './performance.ts'
import { TVHistory, type TVStart } from './history.ts'
import { mountSpeedometer, speedReading } from '../ui/speedometer.ts'

function tag<K extends keyof HTMLElementTagNameMap>(name: K, cls: string, text = '') {
  const el = document.createElement(name)
  el.className = cls
  el.textContent = text
  return el
}
function logo() {
  const el = tag('div', 'word', 'STRADA')
  el.append(tag('span', '', 'GT'))
  return el
}
function cover(id: string) {
  return 'url("./art/cover' + (id === 'riviera' ? '' : '-' + id) + '.webp")'
}
const menuStage = (v: Frame) => ['home', 'grid'].includes(v.stage)
const update = (el: HTMLElement, value: string) => {
  if (el.textContent !== value) el.textContent = value
}
function overlay(cell: Tile, units: Frame['units'], seats: number) {
  const box = tag('section', 'seat')
  Object.assign(box.style, {
    left: cell.x * 100 + '%',
    top: cell.y * 100 + '%',
    width: cell.width * 100 + '%',
    height: cell.height * 100 + '%',
  })
  const driver = tag('div', 'driver')
  const name = tag('b', ''),
    position = tag('strong', ''),
    lap = tag('div', 'lap')
  // Keep the digits large in small split-screen tiles. Cast only sends road
  // speed, so the driver's gear and shift lights stay on their device.
  const diameter = Math.min(innerHeight * cell.height * 0.3, innerWidth * cell.width * 0.25)
  const analog = seats <= 2 && diameter >= 116 && 'inset' in box.style
  const speed = tag('div', analog ? 'dial' : 'speed'),
    timer = tag('span', 'timer'),
    cue = tag('div', 'cue')
  if (analog) speed.style.fontSize = diameter + 'px'
  const showSpeed = analog
    ? mountSpeedometer(speed, units, false)
    : (car: Car) => update(speed, speedReading(car.speed, units).value + ' ' + units)
  const tank = tag('div', 'nos-gauge')
  const fill = tag('i', '')
  const amount = tag('span', '')
  tank.append(tag('b', '', 'NOS'), fill, amount)
  tank.hidden = true
  function showTank(gauge: Tank | undefined, boosting: boolean) {
    const hidden = gauge === undefined
    if (tank.hidden !== hidden) tank.hidden = hidden
    if (!gauge) return
    const value = gauge.percent + '%'
    if (amount.textContent !== value) {
      amount.textContent = value
      fill.style.setProperty('--remaining', value)
    }
    tank.classList.toggle('injecting', boosting)
  }
  driver.append(position, name)
  box.append(driver, lap, speed, timer, cue, tank)
  return { box, driver, name, position, lap, showSpeed, showTank, timer, cue }
}
// Ask the graphics API itself. A 4K video decoder and the number of CPU
// cores don't tell us how large a game framebuffer can be.
function gpuLimit(gl: WebGL2RenderingContext): TVSize {
  const viewport: Int32Array = gl.getParameter(gl.MAX_VIEWPORT_DIMS)
  const max = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE))
  return { width: Math.min(max, viewport[0]), height: Math.min(max, viewport[1]) }
}
// Some browsers expose WebGL 2 even when every triangle runs on the CPU.
// Only use an explicit software indication locally. A masked or unknown
// renderer gets the ordinary frame test. Never store or send a GPU name.
function softwareRenderer(gl: WebGL2RenderingContext) {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    return (
      typeof name === 'string' &&
      /\b(swiftshader|llvmpipe|softpipe|lavapipe|software rasterizer|microsoft basic render driver)\b/i.test(
        name,
      )
    )
  } catch {
    return false
  }
}
function openGL(canvas: HTMLCanvasElement, antialias: boolean) {
  const options = { alpha: false, powerPreference: 'high-performance' } as const
  if (antialias) {
    try {
      const gl = canvas.getContext('webgl2', { ...options, antialias: true })
      if (gl) return gl
    } catch {
      // Some embedded devices only accept a single-sample framebuffer.
    }
  }
  return canvas.getContext('webgl2', { alpha: false, antialias: false })
}

type Layer = ReturnType<typeof overlay>
type LightView = { canvas: HTMLCanvasElement; draw: ReturnType<typeof liteView> }
export class Television {
  private root: HTMLElement
  private latest?: Frame
  private tanks?: Tank[]
  private world?: World
  private flat?: ReturnType<typeof liteView>
  private spare?: LightView
  private canvas?: HTMLCanvasElement
  private layers: Layer[] = []
  private cells: Tile[] = []
  private playback = new RacePlayback()
  private performance?: TVPerformance
  private graphics: TVGraphics = 'Auto'
  private history = new TVHistory()
  private hint?: TVStart
  private last3D?: { fps: number; height: number }
  private gl?: WebGL2RenderingContext
  private software = false
  private limit?: TVSize
  private reason?: LightReason
  private reflections = false
  private density = 1
  private compactNext?: Frame['track']
  private current: Car[] = []
  private cooldown = new Cooldown()
  private results?: HTMLElement
  private focus = 0
  private sceneTime = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private key = ''
  private schedule = 0
  private timeout = 0
  private prev = 0
  private hud = 0
  private signal?: AbortController
  private width = 0
  private height = 0
  constructor(root: HTMLElement) {
    this.root = root
    this.clear()
  }
  // A connected Cast route alone doesn't mean a race reached the display.
  // Only rates and picture settings accompany the accepted revision.
  status() {
    const display = this.stats()
    return { stradaGT: this.latest?.revision ?? null, ...(display ? { display } : {}) }
  }
  stats(): TVStats | undefined {
    const perf = this.performance
    if (!perf || !this.canvas || (!perf.stats && this.latest?.stage !== 'paused')) return
    const { surface } = perf.layout
    return {
      ...(perf.stats ?? { fps: 0, updates: 0, view: this.world ? '3D' : 'Light', measuring: true }),
      picture: {
        width: this.gl?.drawingBufferWidth ?? this.canvas.width,
        height: this.gl?.drawingBufferHeight ?? this.canvas.height,
        surfaceWidth: surface.width,
        surfaceHeight: surface.height,
        ...(this.reason ? { reason: this.reason } : {}),
        ...(this.last3D ? { last3D: this.last3D } : {}),
      },
    }
  }
  private release() {
    this.signal?.abort()
    this.world?.dispose()
    this.world = undefined
    this.flat = undefined
    this.spare = undefined
    this.canvas = undefined
    this.layers = []
    this.cells = []
    this.cooldown = new Cooldown()
    this.results = undefined
    this.focus = 0
    this.prev = this.hud = this.sceneTime = 0
    this.performance = undefined
    this.last3D = this.hint = undefined
    this.software = false
    this.gl = this.limit = this.reason = undefined
    this.reflections = false
    cancelAnimationFrame(this.schedule)
    delete this.root.dataset.view
    delete this.root.dataset.seats
    this.root.textContent = ''
  }
  clear(message = 'Waiting for your phone…') {
    clearTimeout(this.timeout)
    this.release()
    this.key = ''
    this.compactNext = undefined
    this.latest = undefined
    this.tanks = undefined
    this.playback = new RacePlayback()
    this.current = []
    this.root.className = 'standby'
    this.root.style.backgroundImage = cover('riviera')
    this.root.append(logo(), tag('h1', '', message))
  }
  private watchConnection() {
    clearTimeout(this.timeout)
    this.timeout = window.setTimeout(() => this.clear('Waiting for your phone to reconnect…'), 15000)
  }
  receive = (incoming: unknown, graphics?: unknown, tanks?: unknown) => {
    if (!validFrame(incoming) || (this.latest && incoming.revision <= this.latest.revision)) return
    this.graphics = readGraphics(graphics)
    const previous = this.latest
    const v = (this.latest = incoming)
    this.tanks = validTanks(tanks, v.cars.length) ? tanks : undefined
    const resultsChanged = (v.stage === 'results') !== (previous?.stage === 'results')
    if (previous?.stage === 'results' && resultsChanged) this.cooldown = new Cooldown()
    prepareCars()
    const now = performance.now()
    const changed =
      this.current.length !== v.cars.length || this.current.some((c, i) => c.paint !== v.cars[i].paint)
    this.current = v.cars.map(toCar)
    this.watchConnection()
    if (menuStage(v)) {
      const key = JSON.stringify([v.track, v.mode, v.laps, v.stage, v.cars])
      if (key === this.key) return v
      this.key = key
      this.release()
      this.playback = new RacePlayback()
      this.standings(v)
      return v
    }
    const key = [v.track, v.mode, this.graphics].join('-')
    const restarting =
      previous &&
      (previous.stage === 'running' ||
        previous.stage === 'results' ||
        previous.stage === 'finished' ||
        previous.stage === 'paused') &&
      (v.stage === 'loading' ||
        v.stage === 'countdown' ||
        (v.stage === 'running' && previous.time > v.time + 1))
    if (this.key !== key || (restarting && this.reason)) {
      this.key = key
      this.release()
      this.playback = new RacePlayback()
      this.playback.push(v, now)
      this.root.style.backgroundImage = cover(v.track)
      this.root.className = 'standby'
      this.root.append(logo(), tag('h1', '', 'Loading ' + getTrack(v.track).info.name + '…'))
      void this.load(v)
    } else {
      this.playback.push(v, now)
      if (restarting) this.performance = undefined
      this.performance?.receive()
      // Keep the loaded track and GPU context when seats are compacted.
      if (this.canvas && (changed || restarting || resultsChanged || previous?.units !== v.units))
        this.layout()
      else if (this.results && previous && v.cars.some((c, i) => c.finish !== previous.cars[i].finish))
        this.standings(v, this.results)
    }
    return v
  }
  private standings(v: Frame, panel = this.root) {
    panel.textContent = ''
    if (panel === this.root) {
      panel.className = 'standby'
      panel.style.backgroundImage = cover(v.track)
    }
    const track = getTrack(v.track).info
    const text = v.stage === 'results' ? 'Race results' : v.stage === 'grid' ? 'Starting grid' : track.name
    panel.append(logo(), tag('h1', '', text))
    panel.append(
      tag(
        'p',
        'event',
        (v.stage === 'home' ? v.mode : track.name) + '   /   ' + v.laps + (v.laps === 1 ? ' lap' : ' laps'),
      ),
    )
    if (v.stage === 'home') {
      panel.append(
        tag(
          'p',
          'start-hint',
          'Start a ' + (v.mode === 'Time trial' ? 'time trial' : 'race') + ' on your phone.',
        ),
      )
      return
    }
    const list = tag('ol', 'drivers')
    const cars = this.current.slice(0, v.mode === 'Time trial' ? 1 : undefined)
    if (v.stage === 'results') {
      cars.sort(rankCars)
      this.focus = v.mode === 'Multiplayer' ? this.current.indexOf(cars[0]) : 0
    }
    cars.forEach((c, i) => {
      const row = tag('li', '')
      row.style.borderColor = paints[c.paint]
      row.append(tag('b', '', String(i + 1)), tag('span', '', c.name))
      if (v.stage === 'results')
        row.append(tag('strong', '', c.finish ? formatClock(c.finish) : v.mode === 'Race' ? 'Racing' : 'DNF'))
      list.append(row)
    })
    panel.append(list)
  }
  private async load(v: Frame) {
    const abort = (this.signal = new AbortController())
    const track = getTrack(v.track)
    const canvas = tag('canvas', 'track')
    const seats = v.mode === 'Multiplayer' ? v.cars.length : 1
    const surface = surfacePixels(innerWidth, innerHeight, window.devicePixelRatio)
    const saved = this.history.load(v, seats, surface)
    const remembered = this.graphics === 'Auto' && saved?.view === 'Light'
    const detailed = seats === 1 && this.compactNext !== v.track && saved?.view !== 'Light'
    this.compactNext = undefined
    let lost = false
    let gl: WebGL2RenderingContext | null = null
    try {
      if (remembered) this.reason = 'remembered'
      else if (this.graphics !== 'Light') gl = openGL(canvas, detailed)
      const software = gl && softwareRenderer(gl)
      if (gl && software && this.graphics === 'Auto') {
        this.reason = 'software'
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      } else if (gl) {
        canvas.addEventListener('webglcontextlost', (e) => {
          if (abort.signal.aborted) return
          e.preventDefault()
          lost = true
          this.fallback('lost')
        })
        const limit = gpuLimit(gl)
        const quality = software ? 'TV software' : detailed ? 'TV' : 'TV compact'
        const world = await createWorld(canvas, track, quality, abort.signal)
        if (abort.signal.aborted || lost || gl.isContextLost()) {
          world.dispose()
          if (abort.signal.aborted) return
          this.reason = 'lost'
        } else {
          this.limit = limit
          this.gl = gl
          this.software = !!software
          this.world = world
          this.canvas = canvas
          this.reflections = quality === 'TV' && (track.info.weather === 'Rain' || track.info.id === 'harbor')
        }
      } else if (!remembered && this.graphics !== 'Light') this.reason = 'unavailable'
    } catch {
      if (abort.signal.aborted) return
      this.reason = lost || gl?.isContextLost() ? 'lost' : 'failed'
    }
    if (!this.world) {
      if (this.reason === 'lost' || this.reason === 'failed' || this.reason === 'software')
        this.compactNext = v.track
      this.canvas = tag('canvas', 'track')
      this.flat = liteView(this.canvas, track)
    } else if (this.graphics === 'Auto') {
      // The first Canvas draw can take much longer than later frames.
      // Pay that one-time cost while the TV is still loading the circuit.
      try {
        const canvas = tag('canvas', 'track')
        canvas.width = 960
        canvas.height = 540
        const draw = liteView(canvas, track, this.world.art)
        this.spare = { canvas, draw }
        draw(this.current[0], this.current.slice(1), { id: 0, x: 0, y: 0, width: 1, height: 1 })
        if (typeof createImageBitmap === 'function') {
          // Flush the detached canvas without putting a test image on the TV.
          void createImageBitmap(canvas)
            .then((bitmap) => bitmap.close())
            .catch(() => {})
        }
      } catch {
        // Memory-constrained receivers can refuse a second drawing surface.
        // Keep their working 3D view and retry after releasing it if needed.
        this.spare = undefined
      }
    }
    this.root.className = 'running'
    this.root.dataset.weather = track.info.weather
    this.root.style.backgroundImage = ''
    this.root.textContent = ''
    this.root.append(this.canvas!)
    this.layout()
    // Compiling a scene can block incoming messages on slow receivers.
    // Give the queued phone updates time to arrive after the first layout.
    this.watchConnection()
    this.schedule = requestAnimationFrame(this.draw)
  }
  // All seats use the interpolated display clock, including the first
  // frame after switching from WebGL to the lightweight renderer.
  private storm() {
    const frame = this.latest
    if (frame?.stage === 'running' && !this.reduced.matches && getTrack(frame.track).info.weather === 'Rain')
      return stormAt(this.playback.time)
  }
  private fallback(reason: LightReason) {
    if (!this.latest || !this.world || !this.canvas) return
    if (reason === 'slow' && this.performance?.stats)
      this.last3D = { fps: this.performance.stats.fps, height: this.canvas.height }
    this.reason = reason
    this.compactNext = this.latest.track
    this.signal?.abort()
    const art = this.world.art
    this.world.dispose()
    this.world = this.gl = this.limit = undefined
    this.software = false
    this.reflections = false
    // Preserve the clock, camera assignments and HUD. If prewarming failed,
    // retry after freeing the GPU using the images already loaded by Three.
    const canvas = this.spare?.canvas ?? tag('canvas', 'track')
    const draw = this.spare?.draw ?? liteView(canvas, getTrack(this.latest.track), art)
    this.flat = draw
    this.spare = undefined
    this.canvas.replaceWith(canvas)
    this.canvas = canvas
    this.root.dataset.view = 'light'
    this.performance = undefined
    this.configurePicture()
    this.paint(this.latest, 0, false)
  }
  private layout() {
    const frame = this.latest
    if (!frame) return
    this.hud = 0
    for (const l of this.layers) l.box.remove()
    this.width = innerWidth
    this.height = innerHeight
    this.density = window.devicePixelRatio || 1
    this.results?.remove()
    this.results = undefined
    this.focus = 0
    if (frame.stage === 'results') {
      this.layers = []
      this.cells = splitGrid(1, false)
      this.root.dataset.seats = '1'
      this.root.dataset.view = this.world ? '3d' : 'light'
      this.results = tag('section', 'standby results')
      this.root.append(this.results)
      this.standings(frame, this.results)
      this.configurePicture()
      return
    }
    this.cells = splitGrid(frame.mode === 'Multiplayer' ? this.current.length : 1, this.height > this.width)
    this.layers = this.cells.map((cell) => overlay(cell, frame.units, this.cells.length))
    this.root.dataset.seats = String(this.layers.length)
    this.root.dataset.view = this.world ? '3d' : 'light'
    for (const [i, layer] of this.layers.entries()) {
      layer.driver.style.borderColor = paints[this.current[i].paint]
      update(layer.name, this.current[i].name)
      this.root.append(layer.box)
    }
    this.configurePicture()
  }
  private configurePicture() {
    const surface = surfacePixels(this.width, this.height, this.density)
    const previous = this.performance?.layout
    const seats = this.cells.length
    if (
      previous &&
      previous.seats === seats &&
      previous.surface.width === surface.width &&
      previous.surface.height === surface.height
    )
      return
    // A slowdown measured with more cameras or a different screen size
    // must not teach the new layout to skip its own 3D test next race.
    if (previous) this.last3D = undefined
    const hint = this.latest && this.history.load(this.latest, seats, surface)
    this.hint = hint?.view === (this.world ? '3D' : 'Light') ? hint : undefined
    this.performance = new TVPerformance({
      surface,
      limit: this.limit,
      seats,
      webgl: !!this.world,
      reflections: this.reflections,
      keep3D: this.graphics === '3D',
      software: this.software,
      start: this.hint?.size,
    })
    this.sizeCanvas()
  }
  private rememberPicture(frame: Frame) {
    const perf = this.performance
    if (
      !perf?.proven ||
      this.graphics !== 'Auto' ||
      frame.stage !== 'running' ||
      (!this.world && !this.last3D && !(this.reason === 'remembered' && this.hint))
    )
      return
    const size = perf.proven
    if (this.hint?.size.width === size.width && this.hint.size.height === size.height) return
    // An upward probe is provisional. Store its last sustainable size and
    // retain the original age so a remembered fallback expires even with daily use.
    this.hint = {
      surface: perf.layout.surface,
      size,
      view: this.world ? '3D' : 'Light',
      measured: this.hint?.measured ?? Date.now(),
    }
    this.history.save(frame, perf.layout.seats, this.hint)
  }
  private sizeCanvas() {
    if (!this.canvas || !this.performance) return
    const { width, height } = this.performance.size
    if (this.world) {
      this.world.setTVSize(width, height, this.performance.reflections)
    } else {
      if (this.canvas.width !== width) this.canvas.width = width
      if (this.canvas.height !== height) this.canvas.height = height
    }
  }
  private draw = (now: number) => {
    const v = this.latest
    if (!v || menuStage(v)) return
    this.schedule = requestAnimationFrame(this.draw)
    const elapsed = now - this.prev
    const still = v.stage === 'paused' || v.stage === 'loading'
    if (elapsed < (still ? 120 : 12)) return
    if (
      innerWidth !== this.width ||
      innerHeight !== this.height ||
      this.density !== (window.devicePixelRatio || 1)
    )
      this.layout()
    if (still || document.hidden) this.performance?.reset()
    else {
      const action = this.performance?.frame(now)
      if (action === 'fallback') {
        this.prev = now
        this.fallback('slow')
        return
      }
      if (action === 'resize') this.sizeCanvas()
      this.rememberPicture(v)
    }
    const dt = clamp(elapsed / 1000, 0.001, 0.18)
    this.prev = now
    const track = getTrack(v.track)
    if (!still) this.sceneTime += dt
    this.playback.draw(now, track)
    const hud = !this.hud || now - this.hud >= 80
    if (hud) this.hud = now
    this.paint(v, dt, hud)
  }
  private paint(v: Frame, dt: number, hud: boolean) {
    const track = getTrack(v.track)
    const results = v.stage === 'results'
    const cars = this.playback.cars
    // The sender may have crossed the line while other seats are racing.
    const racing = v.stage === 'running' || v.stage === 'finished'
    for (let i = 0; i < cars.length; i++)
      cars[i].boosting = racing && !cars[i].finish && !!this.tanks?.[i].active
    const storm = this.storm()
    const drawn =
      results || cars.some((c) => c.finish)
        ? this.cooldown.advance(cars, track, v.stage === 'paused' || v.stage === 'loading' ? 0 : dt, results)
        : cars
    for (const cell of this.cells) {
      const seat = results ? this.focus : cell.id
      const c = drawn[seat]
      const rivals = results && v.mode === 'Time trial' ? [] : drawn.filter((o) => o !== c)
      if (this.world)
        this.world.draw(
          c,
          rivals,
          'Chase',
          dt,
          results ? -1 : v.count,
          !!track.snow && this.reduced.matches,
          v.mode === 'Time trial' || cars !== drawn,
          undefined,
          cell,
          results,
          storm,
        )
      else this.flat?.(c, rivals, cell, results, this.sceneTime, storm, this.reduced.matches)
      if (results || !hud) continue
      const el = this.layers[cell.id]
      const place = 1 + this.current.filter((other) => rankCars(other, this.current[cell.id]) < 0).length
      update(el.position, v.mode === 'Time trial' ? 'TT' : place + '/' + this.current.length)
      el.showSpeed(c)
      el.showTank(this.tanks?.[seat], c.boosting)
      update(el.timer, formatClock(cars[seat].finish || this.playback.time))
      const completed = Math.floor(this.current[cell.id].s / track.length)
      update(el.lap, 'Lap ' + clamp(1 + completed, 1, v.laps) + ' / ' + v.laps)
      update(
        el.cue,
        v.stage === 'loading'
          ? 'Get ready'
          : v.stage === 'paused'
            ? 'Paused'
            : cars[seat].finish
              ? 'Finish'
              : v.count === 0
                ? 'GO'
                : v.count > 0
                  ? String(v.count)
                  : '',
      )
    }
  }
}
