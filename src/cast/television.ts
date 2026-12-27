import { Cooldown, paints, rankCars, type Car } from '../game/drive.ts'
import { formatClock, clamp } from '../game/math.ts'
import { getTrack } from '../game/tracks.ts'
import { stormAt } from '../game/storm.ts'
import { createWorld, type Tile, type World } from '../render/world.ts'
import { splitGrid, toCar, validFrame, type Frame } from './protocol.ts'
import { liteView, prepareCars } from './lite.ts'
import { RacePlayback } from './playback.ts'
import { TVPerformance } from './performance.ts'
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
  driver.append(position, name)
  box.append(driver, lap, speed, timer, cue)
  return { box, driver, name, position, lap, showSpeed, timer, cue }
}
type Layer = ReturnType<typeof overlay>
type LightView = { canvas: HTMLCanvasElement; draw: ReturnType<typeof liteView> }
export class Television {
  private root: HTMLElement
  private latest?: Frame
  private world?: World
  private flat?: ReturnType<typeof liteView>
  private spare?: LightView
  private canvas?: HTMLCanvasElement
  private layers: Layer[] = []
  private cells: Tile[] = []
  private playback = new RacePlayback()
  private performance = new TVPerformance()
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
  private forceLite = false
  constructor(root: HTMLElement) {
    this.root = root
    this.clear()
  }
  // A connected Cast route alone doesn't mean a race reached the display.
  // Only the accepted revision and aggregate rates go back to the phone.
  status() {
    const stats = this.performance.stats
    return { stradaGT: this.latest?.revision ?? null, ...(stats ? { display: stats } : {}) }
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
    this.performance.reset()
    cancelAnimationFrame(this.schedule)
    delete this.root.dataset.view
    delete this.root.dataset.seats
    this.root.textContent = ''
  }
  clear(message = 'Waiting for your phone…') {
    clearTimeout(this.timeout)
    this.release()
    this.key = ''
    this.latest = undefined
    this.performance.stats = undefined
    this.playback = new RacePlayback()
    this.current = []
    this.root.className = 'standby'
    this.root.style.backgroundImage = cover('riviera')
    this.root.append(logo(), tag('h1', '', message))
  }
  receive = (incoming: unknown) => {
    if (!validFrame(incoming) || (this.latest && incoming.revision <= this.latest.revision)) return
    const previous = this.latest
    const v = (this.latest = incoming)
    const resultsChanged = (v.stage === 'results') !== (previous?.stage === 'results')
    if (previous?.stage === 'results' && resultsChanged) this.cooldown = new Cooldown()
    prepareCars()
    const now = performance.now()
    const changed =
      this.current.length !== v.cars.length || this.current.some((c, i) => c.paint !== v.cars[i].paint)
    this.current = v.cars.map(toCar)
    clearTimeout(this.timeout)
    this.timeout = window.setTimeout(() => this.clear('Waiting for your phone to reconnect…'), 15000)
    if (menuStage(v)) {
      const key = JSON.stringify([v.track, v.mode, v.laps, v.stage, v.cars])
      if (key === this.key) return
      this.key = key
      this.release()
      this.playback = new RacePlayback()
      this.performance.stats = undefined
      this.standings(v)
      return
    }
    const key = [v.track, v.mode].join('-')
    if (this.key !== key) {
      this.key = key
      this.release()
      this.playback = new RacePlayback()
      this.playback.push(v, now)
      this.performance.stats = undefined
      this.root.style.backgroundImage = cover(v.track)
      this.root.className = 'standby'
      this.root.append(logo(), tag('h1', '', 'Loading ' + getTrack(v.track).info.name + '…'))
      void this.load(v)
    } else {
      this.playback.push(v, now)
      this.performance.receive()
      // Keep the loaded track and GPU context when seats are compacted.
      if (this.canvas && (changed || resultsChanged || previous?.units !== v.units)) this.layout()
      else if (this.results && previous && v.cars.some((c, i) => c.finish !== previous.cars[i].finish))
        this.standings(v, this.results)
    }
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
    if (
      !this.forceLite &&
      canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
    ) {
      canvas.addEventListener('webglcontextlost', (e) => {
        if (abort.signal.aborted) return
        e.preventDefault()
        this.fallback()
      })
      try {
        const world = await createWorld(canvas, track, 'Low', abort.signal)
        if (abort.signal.aborted) {
          world.dispose()
          return
        }
        this.world = world
        this.canvas = canvas
      } catch {
        if (abort.signal.aborted) return
        this.forceLite = true
      }
    }
    if (!this.world) {
      this.canvas = tag('canvas', 'track')
      this.flat = liteView(this.canvas, track)
    } else {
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
    this.schedule = requestAnimationFrame(this.draw)
  }
  // All seats use the interpolated display clock, including the first
  // frame after switching from WebGL to the lightweight renderer.
  private storm() {
    const frame = this.latest
    if (frame?.stage === 'running' && !this.reduced.matches && getTrack(frame.track).info.weather === 'Rain')
      return stormAt(this.playback.time)
  }
  private fallback() {
    if (!this.latest || !this.world || !this.canvas) return
    this.forceLite = true
    if (!this.spare) {
      this.release()
      void this.load(this.latest)
      return
    }
    // Keep the clock, seat overlays and animation callback intact.
    const { canvas, draw } = this.spare
    this.flat = draw
    this.spare = undefined
    this.signal?.abort()
    this.world.dispose()
    this.world = undefined
    this.canvas.replaceWith(canvas)
    this.canvas = canvas
    this.performance.reset()
    this.root.dataset.view = 'light'
    this.sizeCanvas()
    const cars = this.playback.cars
    const storm = this.storm()
    for (const cell of this.cells)
      draw(
        cars[cell.id],
        cars.filter((_, i) => i !== cell.id),
        cell,
        false,
        this.sceneTime,
        storm,
      )
  }
  private layout() {
    const frame = this.latest
    if (!frame) return
    this.hud = 0
    for (const l of this.layers) l.box.remove()
    this.width = innerWidth
    this.height = innerHeight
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
      this.sizeCanvas()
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
    this.sizeCanvas()
  }
  private sizeCanvas() {
    this.world?.setTVScale(this.performance.level ? 0.72 : 1)
    if (this.canvas && this.flat) {
      const budget = this.performance.level >= 3 ? 640 * 360 : 960 * 540
      const scale = Math.min(2, Math.sqrt(budget / Math.max(1, this.width * this.height)))
      const width = Math.max(1, Math.round(this.width * scale))
      const height = Math.max(1, Math.round(this.height * scale))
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
    if (still || document.hidden) this.performance.reset()
    else if (this.performance.frame(now, !!this.world)) {
      if (this.world && this.performance.level >= 2) {
        this.fallback()
        return
      }
      this.sizeCanvas()
    }
    const dt = clamp(elapsed / 1000, 0.001, 0.18)
    this.prev = now
    if (innerWidth !== this.width || innerHeight !== this.height) this.layout()
    const track = getTrack(v.track)
    if (!still) this.sceneTime += dt
    this.playback.draw(now, track)
    const results = v.stage === 'results'
    const cars = this.playback.cars
    const storm = this.storm()
    const drawn =
      results || cars.some((c) => c.finish)
        ? this.cooldown.advance(cars, track, still ? 0 : dt, results)
        : cars
    const hud = !this.hud || now - this.hud >= 80
    if (hud) this.hud = now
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
          false,
          v.mode !== 'Race' || cars !== drawn,
          undefined,
          cell,
          results,
          storm,
        )
      else this.flat?.(c, rivals, cell, results, this.sceneTime, storm)
      if (results || !hud) continue
      const el = this.layers[cell.id]
      const place = 1 + this.current.filter((other) => rankCars(other, this.current[cell.id]) < 0).length
      update(el.position, v.mode === 'Time trial' ? 'TT' : place + '/' + this.current.length)
      el.showSpeed(c)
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
