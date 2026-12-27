import { paints, rankCars, type Car } from '../game/drive.ts'
import { formatClock, mix, clamp } from '../game/math.ts'
import { getTrack } from '../game/tracks.ts'
import { createWorld, type Tile, type World } from '../render/world.ts'
import { splitGrid, toCar, validFrame, type Frame } from './protocol.ts'
import { liteView } from './lite.ts'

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
const menuStage = (v: Frame) => ['home', 'grid', 'results'].includes(v.stage)
const update = (el: HTMLElement, value: string) => {
  if (el.textContent !== value) el.textContent = value
}
function overlay(cell: Tile) {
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
  const speed = tag('span', 'speed'),
    timer = tag('span', 'timer'),
    cue = tag('div', 'cue')
  driver.append(position, name)
  box.append(driver, lap, speed, timer, cue)
  return { box, driver, name, position, lap, speed, timer, cue }
}
type Layer = ReturnType<typeof overlay>
export class Television {
  private root: HTMLElement
  private latest?: Frame
  private world?: World
  private flat?: ReturnType<typeof liteView>
  private canvas?: HTMLCanvasElement
  private layers: Layer[] = []
  private cells: Tile[] = []
  private drawn: Car[] = []
  private current: Car[] = []
  private key = ''
  private schedule = 0
  private timeout = 0
  private prev = 0
  private arrived = 0
  private gap = 0.07
  private signal?: AbortController
  private width = 0
  private height = 0
  private smallCanvas = false
  private slow = 0
  private forceLite = false
  constructor(root: HTMLElement) {
    this.root = root
    this.clear()
  }
  // A connected Cast route alone doesn't mean a race reached the display.
  // Report only the last accepted revision. Keep all driver data on the TV.
  revision() {
    return this.latest?.revision ?? null
  }
  private release() {
    this.signal?.abort()
    this.world?.dispose()
    this.world = undefined
    this.flat = undefined
    this.canvas = undefined
    this.layers = []
    this.cells = []
    this.drawn = []
    this.prev = this.slow = 0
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
    this.current = []
    this.root.className = 'standby'
    this.root.style.backgroundImage = cover('riviera')
    this.root.append(logo(), tag('h1', '', message))
  }
  receive = (incoming: unknown) => {
    if (!validFrame(incoming) || (this.latest && incoming.revision <= this.latest.revision)) return
    const v = (this.latest = incoming)
    const now = performance.now()
    this.gap = clamp((now - this.arrived) * 0.001, 0.033, 0.15)
    this.arrived = now
    this.current = v.cars.map(toCar)
    clearTimeout(this.timeout)
    this.timeout = window.setTimeout(() => this.clear('Waiting for your phone to reconnect…'), 15000)
    if (menuStage(v)) {
      const key = JSON.stringify([v.track, v.mode, v.laps, v.stage, v.cars])
      if (key === this.key) return
      this.key = key
      this.release()
      this.standings(v)
      return
    }
    const key = [v.track, v.mode].join('-')
    if (this.key !== key) {
      this.key = key
      this.release()
      this.drawn = v.cars.map(toCar)
      this.root.style.backgroundImage = cover(v.track)
      this.root.className = 'standby'
      this.root.append(logo(), tag('h1', '', 'Loading ' + getTrack(v.track).info.name + '…'))
      void this.load(v)
    } else if (
      this.drawn.length !== v.cars.length ||
      this.drawn.some((c, i) => c.paint !== v.cars[i].paint)
    ) {
      // Keep the loaded track and GPU context when seats are compacted.
      this.drawn = v.cars.map(toCar)
      if (this.canvas) this.layout()
    }
  }
  private standings(v: Frame) {
    this.root.className = 'standby'
    this.root.style.backgroundImage = cover(v.track)
    const track = getTrack(v.track).info
    const text = v.stage === 'results' ? 'Race results' : v.stage === 'grid' ? 'Starting grid' : track.name
    this.root.append(logo(), tag('h1', '', text))
    this.root.append(
      tag(
        'p',
        'event',
        (v.stage === 'home' ? v.mode : track.name) + '   /   ' + v.laps + (v.laps === 1 ? ' lap' : ' laps'),
      ),
    )
    if (v.stage === 'home') {
      this.root.append(tag('p', 'start-hint', 'Start a ' + (v.mode === 'Time trial' ? 'time trial' : 'race') + ' on your phone.'))
      return
    }
    const list = tag('ol', 'drivers')
    const cars = this.current.slice()
    if (v.stage === 'results') cars.sort(rankCars)
    cars.forEach((c, i) => {
      const row = tag('li', '')
      row.style.borderColor = paints[c.paint]
      row.append(tag('b', '', String(i + 1)), tag('span', '', c.name))
      if (v.stage === 'results') row.append(tag('strong', '', c.finish ? formatClock(c.finish) : 'DNF'))
      list.append(row)
    })
    this.root.append(list)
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
    }
    this.root.className = 'running'
    this.root.style.backgroundImage = ''
    this.root.textContent = ''
    this.root.append(this.canvas!)
    this.layout()
    this.schedule = requestAnimationFrame(this.draw)
  }
  private fallback() {
    if (!this.latest || !this.world) return
    this.forceLite = true
    this.release()
    this.drawn = this.latest.cars.map(toCar)
    void this.load(this.latest)
  }
  private layout() {
    for (const l of this.layers) l.box.remove()
    this.width = innerWidth
    this.height = innerHeight
    this.cells = splitGrid(
      this.latest?.mode === 'Multiplayer' ? this.current.length : 1,
      this.height > this.width,
    )
    this.layers = this.cells.map(overlay)
    this.root.dataset.seats = String(this.layers.length)
    this.root.dataset.view = this.world ? '3d' : 'light'
    for (const layer of this.layers) this.root.append(layer.box)
    if (this.canvas && this.flat) {
      const budget = this.smallCanvas ? 960 * 540 : 1280 * 720
      const scale = Math.min(2, Math.sqrt(budget / Math.max(1, this.width * this.height)))
      this.canvas.width = Math.max(1, Math.round(this.width * scale))
      this.canvas.height = Math.max(1, Math.round(this.height * scale))
    }
  }
  private draw = (now: number) => {
    const v = this.latest
    if (!v || menuStage(v)) return
    this.schedule = requestAnimationFrame(this.draw)
    const elapsed = now - this.prev
    const still = v.stage === 'paused' || v.stage === 'loading'
    if (elapsed < (still ? 85 : 30)) return
    if (this.prev && !still && !document.hidden && (this.world || !this.smallCanvas)) {
      this.slow = elapsed > 100 ? this.slow + 1 : Math.max(0, this.slow - 1)
      if (this.slow >= 12) {
        if (this.world) {
          this.fallback()
          return
        }
        this.smallCanvas = true
        this.layout()
      }
    }
    const dt = clamp(elapsed / 1000, 0.001, 0.18)
    this.prev = now
    if (innerWidth !== this.width || innerHeight !== this.height) this.layout()
    const track = getTrack(v.track)
    // Interpolate the latest authoritative snapshots. Limit extrapolation
    // to a fraction of a second and never change race ordering or lap counts.
    const advance = v.stage === 'running' ? clamp((now - this.arrived) / 1000, 0, 0.12) : 0
    const factor = clamp(dt / this.gap, 0.16, 1)
    for (let i = 0; i < this.drawn.length; i++) {
      const target = this.current[i],
        c = this.drawn[i]
      const d = target.s + (target.finish ? 0 : target.speed * advance)
      const blend = Math.abs(d - c.s) > 26 || !!target.finish || v.stage === 'paused' ? 1 : factor
      const s = mix(c.s, d, blend),
        x = mix(c.x, target.x, blend),
        yaw = mix(c.yaw, target.yaw, blend)
      Object.assign(c, target, { s, x, yaw })
    }
    for (const cell of this.cells) {
      const c = this.drawn[cell.id]
      const rivals = this.drawn.filter((o) => o !== c)
      if (this.world)
        this.world.draw(c, rivals, 'Chase', dt, v.count, false, v.mode !== 'Race', undefined, cell)
      else this.flat?.(c, rivals, cell)
      const el = this.layers[cell.id]
      const place = 1 + this.current.filter((other) => rankCars(other, this.current[cell.id]) < 0).length
      el.driver.style.borderColor = paints[c.paint]
      update(el.name, c.name)
      update(el.position, v.mode === 'Time trial' ? 'TT' : place + '/' + this.current.length)
      update(el.speed, Math.round(c.speed * (v.units === 'mph' ? 2.236936 : 3.6)) + ' ' + v.units)
      update(el.timer, formatClock(c.finish || v.time))
      update(el.lap, 'Lap ' + clamp(1 + Math.floor(c.s / track.length), 1, v.laps) + ' / ' + v.laps)
      update(
        el.cue,
        v.stage === 'loading'
          ? 'Get ready'
          : v.stage === 'paused'
            ? 'Paused'
            : c.finish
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
