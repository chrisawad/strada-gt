import { test, expect, type Page } from '@playwright/test'
import { namespace, publicCar, type Frame } from '../src/cast/protocol.ts'
import type { CastPacket } from '../src/cast/delivery.ts'
import { makeCar } from '../src/game/drive.ts'
import { validFrame } from '../src/cast/protocol.ts'

const sdk = `
window.answers=[]
const ctx = {
  addCustomMessageListener(ns, cb) {
    window.channel = ns
    window.feed = (data, senderId = 'a') => cb({ data, senderId })
  },
  addEventListener(_, cb) { window.leave = () => cb({ senderId:'a' }) },
  sendCustomMessage(ns, id, msg) { window.answers.push(msg) },
  start(opts) { window.receiverOptions = opts },
  getSenders() { return [] },
  stop() {}
}
window.cast = {framework:{
  CastReceiverContext: { getInstance: () => ctx },
  system: { EventType:{ SENDER_DISCONNECTED:'leave' }, MessageType:{ JSON:'JSON' } }
}}`
// Only the Google SDK boundary is replaced. Both sides run the production
// shared Cast library and the production game bundles in separate documents.
const senderSDK = `
let current = null, listener
const session = {
  getSessionId: () => 'test-device',
  addMessageListener(_, cb) { listener = cb },
  removeMessageListener() { listener = null },
  async sendMessage(ns,msg) {
    const reply = await window.forward(ns,msg)
    if (reply) listener?.(ns,JSON.stringify(reply))
  }
}
const context = {
  setOptions(opts) { window.castOptions = opts },
  addEventListener(_, cb) { window.castEvents = cb },
  async requestSession() { current = session },
  getCurrentSession() { return current },
  endCurrentSession(stop) {
    current = null
    if (stop) window.displayOff()
  }
}
window.chrome = window.chrome || {}
window.chrome.cast = {
  media: {}, AutoJoinPolicy:{ TAB_AND_ORIGIN_SCOPED:'tab', PAGE_SCOPED:'page' },
  requestSessionById(id) {
    if (id === session.getSessionId()) {
      current=session
      window.castEvents({ sessionState:'SESSION_STARTED' })
    }
  }
}
window.cast={ framework:{
  CastContext:{ getInstance: () => context },
  CastContextEventType:{ SESSION_STATE_CHANGED:'session' }
}}
window.__onGCastApiAvailable(true)`
const frame = (n: number, revision: number): Frame => ({
  type: 'raceView',
  revision,
  stage: 'running',
  mode: 'Multiplayer',
  time: 5,
  count: -1,
  laps: 2,
  track: 'riviera',
  units: 'km/h',
  cars: Array.from({ length: n }, (_, i) =>
    publicCar({
      ...makeCar(i, ['Ari', 'Leo', 'Max', 'Eva', 'Lin', 'Jay'][i], i),
      speed: 40 + i * 5,
      s: 125 - i * 9,
    }),
  ),
})
async function send(page: Page, msg: unknown, id = 'a') {
  await page.evaluate(([value, from]) => (window as any).feed(value, from), [msg, id])
}

// A TV may withhold the renderer name entirely. Keep the actual WebGL
// context, shaders and drawing calls in these tests, even on a CPU runner.
function hideRendererName() {
  const gl = WebGL2RenderingContext.prototype
  const get = gl.getExtension
  gl.getExtension = function (this: WebGL2RenderingContext, name: string) {
    return name === 'WEBGL_debug_renderer_info' ? null : Reflect.apply(get, this, [name])
  } as typeof get
}

test('the game sends only display frames to Cast, resumes its own session and stops', async ({
  page,
  context,
}) => {
  const display = await context.newPage()
  const errors: string[] = []
  const frames: Frame[] = []
  let dropped = false
  let measured = false
  let lostConfirmation: number | undefined
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await display.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: sdk }),
  )
  await display.goto('./receiver.html')
  await page.addInitScript(() => {
    if (!('PresentationRequest' in window))
      Object.defineProperty(window, 'PresentationRequest', { value: class {} })
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({ name: 'Vera', quality: 'Low', sound: false, throttle: 'Auto' }),
    )
  })
  await page.exposeFunction('forward', async (ns: string, msg: CastPacket | { type: 'hello' }) => {
    if (ns !== namespace) errors.push('wrong channel')
    if (msg.type === 'raceState') {
      // The Cast route can open before the TV accepts the first frame.
      if (!dropped) {
        dropped = true
        return
      }
      if (validFrame(msg.snapshot)) frames.push(msg.snapshot)
      else errors.push('unexpected fields')
    }
    const reply = await display.evaluate((value) => {
      const tv = window as any
      tv.feed({ ...value, sessionId: 'test-device', sequenceNumber: 7 })
      return tv.answers.pop()
    }, msg)
    // Lose one reply after the receiver has accepted the picture. The
    // sender must safely retry that same revision, even on a slow TV.
    if (lostConfirmation === undefined && reply?.stradaGT && frames.length) {
      lostConfirmation = reply.stradaGT
      return
    }
    if (reply?.display?.fps > 0) measured = true
    return reply
  })
  await page.exposeFunction('displayOff', () => display.evaluate(() => (window as any).leave()))
  await page.route('https://www.gstatic.com/cv/js/sender/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: senderSDK }),
  )
  await page.goto('./')
  await click('Cast')
  await expect(page.getByText('Loading Cast…')).toHaveCount(0)
  if (await page.getByText(/Google Cast is unavailable/).count()) {
    expect(process.env.VITE_CAST_APP_ID).toBeFalsy()
    await expect(page.getByRole('button', { name: 'Pair TV browser' })).toBeVisible()
    return
  }
  await click('Choose TV')
  await expect(page.getByText(/Your TV is ready/)).toBeVisible()
  const modes = page.getByRole('group', { name: 'TV graphics' })
  await expect(modes.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true')
  expect(dropped).toBe(true)
  expect(lostConfirmation).toBeDefined()
  expect(frames.filter((v) => v.revision === lostConfirmation).length).toBeGreaterThan(1)
  await click('Continue')
  expect(await page.evaluate(() => (window as any).castOptions)).toMatchObject({
    receiverApplicationId: process.env.VITE_CAST_APP_ID || expect.stringMatching(/^[a-f0-9]{8}$/i),
    autoJoinPolicy: 'tab',
  })
  await expect(display.locator('h1')).toContainText('Riviera')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Manage Cast' })).toBeVisible()
  await click('Start race')
  await expect(display.locator('.driver b')).toHaveText('Vera')
  await expect(display.locator('.seat')).toHaveCount(1)
  await expect.poll(() => frames.some((v) => v.stage === 'running' && v.cars[0].speed > 0)).toBe(true)
  await expect(display.locator('.speed')).toHaveText(/^[1-9]\d* mph$/)
  await expect.poll(() => frames.some((v) => v.stage === 'running' && v.time >= 1.2)).toBe(true)
  // Race time on the phone can run ahead of the first complete TV sample.
  // A paused TV deliberately stops counting frames.
  await expect.poll(() => measured).toBe(true)
  await page.keyboard.down('n')
  await expect(page.locator('.pedal.nos small')).not.toHaveText('100%')
  await page.keyboard.up('n')
  await expect(page.locator('.nos-pad')).toHaveAttribute('data-boosting', 'false')
  const saved = await page.locator('.pedal.nos small').textContent()
  await page.keyboard.press('Escape')
  await expect(display.locator('.cue')).toHaveText('Paused')
  await expect(display.locator('.nos-gauge span')).toHaveText(saved === 'Empty' ? '0%' : saved!)
  await click('Manage Cast')
  await expect(page.getByText(/TV · (3D|Light) · \d+ fps · \d+ updates\/s/)).toBeVisible()
  await expect(page.getByText('Race image', { exact: true })).toBeVisible()
  await expect(page.getByText('TV app size', { exact: true })).toBeVisible()
  await expect(page.locator('.tv-picture dd').last()).toHaveText('1100 × 720')
  await expect(page.locator('.tv-picture dd').first()).toHaveText(/\d+ × \d+/)
  if (process.env.SAVE_CAST) {
    await page.screenshot({ path: 'screenshots/cast-phone.jpg', quality: 94 })
  }
  // The Cast menu is available while simulation time is stopped. Changing
  // graphics must reach the display without waiting for a new race tick.
  await page.evaluate(async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
  })
  await page.setViewportSize({ width: 568, height: 320 })
  const dialog = page.getByRole('dialog', { name: 'Casting to TV' })
  expect(
    await dialog.evaluate((d) => d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth),
  ).toBe(true)
  for (const [label, view] of [
    ['Light', 'light'],
    ['3D', '3d'],
  ] as const) {
    await click(label)
    await expect(modes.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true')
    await expect(display.locator('#screen')).toHaveAttribute('data-view', view)
    await expect(display.locator('.cue')).toHaveText('Paused')
    await expect(page.locator('.tv-rates')).toContainText(`TV · ${label} · Resume to measure fps`)
  }
  await click('Auto')
  await expect(modes.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true')
  await click('Stop casting')
  await expect(display.locator('h1')).toContainText('Waiting')
  expect(errors).toEqual([])
  // Only an exact retransmission can reuse a revision. Distinct pictures
  // must always advance the sequence, including across a phone reload.
  let last: Frame | undefined
  for (const frame of frames) {
    if (last?.revision === frame.revision) expect(frame).toEqual(last)
    else expect(frame.revision).toBeGreaterThan(last?.revision ?? 0)
    last = frame
  }
  await display.close()
})

test('the phone recovers a single view on a TV still running the previous receiver', async ({
  page,
  context,
}) => {
  test.skip(!process.env.VITE_CAST_APP_ID, 'No native Cast app configured')
  const display = await context.newPage()
  await display.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: sdk }),
  )
  await display.goto('./receiver.html')
  await page.addInitScript(() => {
    if (!('PresentationRequest' in window))
      Object.defineProperty(window, 'PresentationRequest', { value: class {} })
  })
  await page.route('https://www.gstatic.com/cv/js/sender/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: senderSDK }),
  )
  await page.exposeFunction('forward', async (_: string, msg: CastPacket | { type: 'hello' }) => {
    if (msg.type === 'raceState') return
    return display.evaluate((value) => {
      const tv = window as any
      tv.feed({ ...value, sessionId: 'test-device' })
      const response = tv.answers.pop()
      if (response) delete response.stradaGT
      return response
    }, msg)
  })
  await page.goto('./')
  await page.getByRole('button', { name: 'Cast', exact: true }).click()
  await page.getByRole('button', { name: 'Choose TV' }).click()
  await expect(page.getByText(/earlier TV version/)).toBeVisible()
  await expect(display.locator('h1')).toContainText('Riviera')
  await display.close()
})
for (const light of [false, true]) {
  test(
    'Cast TV pairs, splits, validates and clears the race in ' + (light ? 'light' : '3D') + ' mode',
    async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('response', (res) => {
        if (res.status() >= 400) errors.push(res.url())
      })
      await page.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', (r) =>
        r.fulfill({ contentType: 'application/javascript', body: sdk }),
      )
      // Simulate an older embedded receiver. Build targets handle syntax,
      // but they do not supply newer browser or array methods.
      await page.addInitScript(() => {
        Reflect.deleteProperty(Array.prototype, 'at')
        Reflect.deleteProperty(AbortSignal.prototype, 'throwIfAborted')
      })
      if (!light) await page.addInitScript(hideRendererName)
      if (light)
        await page.addInitScript(() => {
          const original = HTMLCanvasElement.prototype.getContext
          HTMLCanvasElement.prototype.getContext = function (
            this: HTMLCanvasElement,
            name: string,
            ...rest: unknown[]
          ) {
            return name === 'webgl2' ? null : Reflect.apply(original, this, [name, ...rest])
          } as typeof original
        })
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.goto('./receiver.html')
      expect(await page.evaluate(() => (window as any).channel)).toBe(namespace)
      await send(page, frame(2, 1))
      await expect(page.locator('h1')).toContainText('Waiting')
      await send(page, { type: 'hello' })
      await send(page, { type: 'getDisplayStatus', requestId: 42 })
      expect(await page.evaluate(() => (window as any).answers)).toEqual([
        { type: 'displayStatus', requestId: 42, stradaGT: null },
      ])
      // Cached senders may still deliver an unwrapped view with Cast metadata.
      await send(page, { ...frame(2, 2), requestId: 883, sessionId: 'test' })
      await expect(page.locator('#screen')).toHaveAttribute('data-view', light ? 'light' : '3d')
      await expect(page.locator('.driver b')).toHaveText(['Ari', 'Leo'])
      await expect(page.locator('.speed')).toHaveText(['144 km/h', '162 km/h'])
      await expect(page.locator('.seat .needle')).toHaveCount(2)
      await expect(page.locator('.seat .gear')).toHaveCount(0)
      await expect(page.locator('.nos-gauge:visible')).toHaveCount(0)
      // A delayed retry cannot replace an already accepted picture.
      await send(page, { type: 'raceState', snapshot: frame(4, 2) })
      await send(page, frame(3, 1))
      await send(page, frame(3, 3), 'b')
      await send(page, { ...frame(3, 3), code: 'private' })
      await send(page, { type: 'raceState', snapshot: { ...frame(3, 3), token: 'private' } })
      await expect(page.locator('.seat')).toHaveCount(2)
      if (process.env.SAVE_CAST)
        await page.screenshot({ path: 'screenshots/tv-' + (light ? 'light' : '3d') + '.jpg', quality: 92 })
      await send(page, {
        type: 'raceState',
        snapshot: { ...frame(2, 3), units: 'mph' },
        tanks: [{ percent: 37, active: true }, { percent: 96, active: false }],
      })
      await expect(page.locator('.speed')).toHaveText(['89 mph', '101 mph'])
      await expect(page.locator('.seat .dial svg text').last()).toHaveText('200')
      await expect(page.locator('.nos-gauge span')).toHaveText(['37%', '96%'])
      await expect(page.locator('.nos-gauge.injecting span')).toHaveText('37%')
      await send(page, frame(6, 4))
      await expect(page.locator('.nos-gauge:visible')).toHaveCount(0)
      await expect(page.locator('.driver b')).toHaveText(['Ari', 'Leo', 'Max', 'Eva', 'Lin', 'Jay'])
      await expect(page.locator('.seat .needle')).toHaveCount(0)
      await expect(page.locator('.seat > .speed')).toHaveCount(6)
      const five = frame(6, 5)
      five.cars.splice(2, 1)
      // Check the change in one task. Between animation frames slow TV hardware
      // can legitimately replace a 3D canvas with the lightweight renderer.
      const retained = await page.evaluate((update) => {
        const track = document.querySelector('#screen canvas')
        ;(window as any).feed(update)
        return !!track && track === document.querySelector('#screen canvas')
      }, five)
      expect(retained).toBe(true)
      await expect(page.locator('.driver b')).toHaveText(['Ari', 'Leo', 'Eva', 'Lin', 'Jay'])
      await page.setViewportSize({ width: 720, height: 1000 })
      await expect.poll(async () => (await page.locator('.seat').last().boundingBox())?.width).toBe(720)
      if (!light) {
        const reloads: string[] = []
        page.on('request', (req) => {
          if (req.url().includes('/art/')) reloads.push(req.url())
        })
        const retainedSeats = await page.locator('#screen canvas').evaluate((el) => {
          const seat = document.querySelector('.seat')
          el.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
          return !!seat && seat === document.querySelector('.seat')
        })
        expect(retainedSeats).toBe(true)
        await expect(page.locator('#screen')).toHaveAttribute('data-view', 'light')
        await expect(page.locator('.driver b')).toHaveText(['Ari', 'Leo', 'Eva', 'Lin', 'Jay'])
        expect(reloads).toEqual([])
      }
      // Other drivers can still boost after the casting driver finishes.
      await send(page, {
        type: 'raceState',
        snapshot: {
          ...five,
          revision: 6,
          stage: 'finished',
          cars: five.cars.map((car, i) => ({ ...car, finish: i === 1 ? 0 : 86 - i })),
        },
        tanks: five.cars.map((_, i) => ({ percent: i === 1 ? 42 : 0, active: i === 1 })),
      })
      await expect(page.locator('.nos-gauge.injecting span')).toHaveText('42%')
      const results = {
        ...five,
        revision: 7,
        stage: 'results',
        cars: five.cars.map((car, i) => ({ ...car, finish: i === 4 ? 0 : 86 - i })),
      }
      await send(page, results)
      await expect(page.locator('h1')).toHaveText('Race results')
      await expect(page.locator('li')).toHaveCount(5)
      await expect(page.locator('.seat')).toHaveCount(0)
      await expect(page.locator('#screen canvas')).toBeVisible()
      await expect(page.locator('.drivers li strong')).toHaveText([
        '01:23.000',
        '01:24.000',
        '01:25.000',
        '01:26.000',
        'DNF',
      ])
      // Keep-alive snapshots must not put the cars back on the line.
      const first = await page.screenshot()
      await send(page, { ...results, revision: 8 })
      await expect.poll(async () => first.equals(await page.screenshot())).toBe(false)
      await page.evaluate(() => (window as any).leave())
      await expect(page.locator('h1')).toContainText('Waiting')
      await expect(page.locator('li,canvas')).toHaveCount(0)
      expect(errors).toEqual([])
    },
  )
}

test('Auto skips CPU-only 3D startup, while a manual 3D selection still works', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: sdk }),
  )
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const get = gl.getParameter
    gl.getParameter = function (pname: number) {
      // UNMASKED_RENDERER_WEBGL. Do not replace any WebGL capabilities.
      if (pname === 0x9246) return 'ANGLE (Google, Vulkan SwiftShader Device)'
      return get.call(this, pname)
    }
  })
  await page.goto('./receiver.html')
  await send(page, { type: 'hello' })
  const race: Frame = { ...frame(6, 1), mode: 'Race', stage: 'paused' }
  async function change(revision: number, graphics: string, view: string) {
    await send(page, { type: 'raceState', snapshot: { ...race, revision }, graphics })
    await expect(page.locator('#screen')).toHaveAttribute('data-view', view)
    await send(page, { type: 'getDisplayStatus', requestId: revision })
    return page.evaluate(() => (window as any).answers.pop().display)
  }
  const auto = await change(1, 'Auto', 'light')
  expect(auto).toMatchObject({ view: 'Light', picture: { reason: 'software' } })
  expect(JSON.stringify(auto)).not.toContain('SwiftShader')
  expect(await change(2, '3D', '3d')).toMatchObject({ view: '3D', picture: { height: 360 } })
  expect((await change(3, 'Light', 'light')).picture.reason).toBeUndefined()
})

async function timedReceiver(page: Page, disable3D: boolean) {
  if (!disable3D) await page.addInitScript(hideRendererName)
  await page.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: sdk }),
  )
  await page.addInitScript((disable3D) => {
    if (disable3D) {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        name: string,
        ...args: unknown[]
      ) {
        return name === 'webgl2' ? null : Reflect.apply(get, this, [name, ...args])
      } as typeof get
      Object.defineProperty(window, 'devicePixelRatio', { value: 1.5, configurable: true })
    }
    // Drive whole requestAnimationFrame intervals without depending on the
    // host GPU's speed. All drawing and status messages use the actual bundle.
    let id = 0
    let now = 500
    let sent = now
    let sequence = 0
    performance.now = () => now
    const queue = new Map<number, FrameRequestCallback>()
    window.requestAnimationFrame = (fn) => {
      queue.set(++id, fn)
      return id
    }
    window.cancelAnimationFrame = (key) => {
      queue.delete(key)
    }
    ;(window as any).framesAt = (rate: number, count: number, race: Frame, graphics?: string) => {
      for (let i = 0; i < count; i++) {
        now += 1000 / rate
        while (now + 0.001 >= sent + 50) {
          sent += 50
          const elapsed = (sent - 500) / 1000
          const snapshot = {
            ...race,
            revision: race.revision + ++sequence,
            time: race.time + elapsed,
            cars: race.cars.map((car) => ({ ...car, s: car.s + car.speed * elapsed })),
          }
          ;(window as any).feed(graphics ? { type: 'raceState', snapshot, graphics } : snapshot)
        }
        const frames = Array.from(queue.values())
        queue.clear()
        for (const fn of frames) fn(now)
      }
      ;(window as any).feed({ type: 'getDisplayStatus', requestId: 10 })
      return (window as any).answers.pop().display
    }
  }, disable3D)
  await page.goto('./receiver.html')
  await send(page, { type: 'hello' })
}

test('Hakone keeps steady 24 fps in Auto and reduces rain per view at 360p', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push(m.text())
  })
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElementsInstanced
    const counts = new Set<number>()
    ;(window as any).instances = counts
    gl.drawElementsInstanced = function (...args) {
      counts.add(args[4])
      return draw.apply(this, args)
    }
  })
  await timedReceiver(page, false)
  const race: Frame = { ...frame(1, 1), mode: 'Race', track: 'hakone' }
  await send(page, { type: 'raceState', snapshot: race, graphics: 'Auto' })
  await page.waitForFunction(() => document.querySelector<HTMLElement>('#screen')?.dataset.view === '3d',
    null, { polling: 50 })
  const { stats, instances } = await page.evaluate((race) => ({
    stats: (window as any).framesAt(24, 54, race, 'Auto'),
    instances: Array.from((window as any).instances),
  }), race)
  expect(stats).toMatchObject({ view: '3D', fps: 24, picture: { width: 640, height: 360 } })
  expect(instances).toEqual(expect.arrayContaining([880, 14]))
  expect(errors).toEqual([])
})

test('Auto learns only a sustained slowdown on this track and 3D can override it', async ({ page }) => {
  await page.setViewportSize({ width: 1918, height: 1078 })
  await timedReceiver(page, false)
  const solo: Frame = { ...frame(6, 1), mode: 'Race' }
  let race = solo
  let graphics = 'Auto'
  async function load(revision: number, view: string) {
    race = { ...race, revision }
    await send(page, { type: 'raceState', snapshot: race, graphics })
    await page.waitForFunction(
      (view) => document.querySelector<HTMLElement>('#screen')?.dataset.view === view,
      view,
      { polling: 50 },
    )
  }
  const tick = (rate: number, count: number) =>
    page.evaluate(
      ({ rate, count, race, graphics }) => (window as any).framesAt(rate, count, race, graphics),
      { rate, count, race, graphics },
    )
  await load(1, '3d')
  await tick(12, 14)
  expect(await page.locator('#screen').getAttribute('data-view')).toBe('light')
  const fallback = await tick(30, 96)
  expect(fallback).toMatchObject({
    view: 'Light',
    fps: 30,
    updates: 20,
    picture: { reason: 'slow', last3D: { fps: 12, height: 360 } },
  })
  await page.reload()
  await send(page, { type: 'hello' })
  await load(1000, 'light')
  expect(await tick(30, 35)).toMatchObject({
    view: 'Light',
    picture: { reason: 'remembered', width: 1281, height: 720 },
  })
  graphics = '3D'
  await load(2000, '3d')
  // Measure a full second of packets after the 14-frame startup probe.
  const forced = await tick(12, 26)
  expect(forced).toMatchObject({ view: '3D', fps: 12, updates: 20, picture: { height: 360 } })
  await send(page, { type: 'raceState', snapshot: solo, graphics: 'Light' })
  expect(await page.locator('#screen').getAttribute('data-view')).toBe('3d')
  await page
    .locator('canvas.track')
    .evaluate((el) => el.dispatchEvent(new Event('webglcontextlost', { cancelable: true })))
  expect(await tick(30, 36)).toMatchObject({ view: 'Light', picture: { reason: 'lost' } })
  race = { ...solo, track: 'hakone' }
  graphics = 'Auto'
  await load(3000, '3d')
  expect(
    await page.locator('canvas.track').evaluate((el: HTMLCanvasElement) => [el.width, el.height]),
  ).toEqual([1281, 720])
})

test('a 30 Hz Light receiver uses the graphics surface, recovers after load and explains the fallback', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await timedReceiver(page, true)
  const solo: Frame = { ...frame(6, 1), mode: 'Race' }
  let race = solo
  await send(page, { type: 'raceState', snapshot: solo })
  // Light creates its canvas synchronously. Avoid waiting on a frozen rAF.
  await expect(page.locator('canvas.track')).toHaveCount(1)
  const tick = (rate: number, n: number) =>
    page.evaluate(({ rate, n, race }) => (window as any).framesAt(rate, n, race), { rate, n, race })
  const start = await tick(30, 35)
  expect(start).toMatchObject({
    view: 'Light',
    fps: 30,
    updates: 20,
    picture: { width: 1280, height: 720, surfaceWidth: 1920, surfaceHeight: 1080, reason: 'unavailable' },
  })
  const top = await tick(30, 150)
  expect(top.picture).toMatchObject({ width: 1920, height: 1080 })
  await tick(30, 125)
  const slow = await tick(12, 37)
  expect(slow.picture.height).toBeLessThan(1080)
  const back = await tick(30, 430)
  expect(back.picture).toEqual(top.picture)
  race = frame(4, 10000)
  await send(page, race)
  const split = await tick(30, 36)
  expect(split.picture).toMatchObject({ width: 960, height: 540 })
  expect(await page.locator('.seat').count()).toBe(4)
  race = { ...solo, revision: 20000 }
  await send(page, race)
  await page.waitForFunction(() => document.querySelectorAll('.seat').length === 1, undefined, {
    polling: 50,
  })
  const again = await tick(30, 33)
  expect(again.picture).toEqual(start.picture)
  await page.evaluate(() => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 1 })
  })
  expect((await tick(30, 34)).picture).toMatchObject({
    surfaceWidth: 1280,
    surfaceHeight: 720,
    width: 1280,
    height: 720,
  })
})

test('Lapland keeps all four TV views and the same drivers across 3D and Light', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push(m.text())
  })
  await page.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: sdk }),
  )
  await page.goto('./receiver.html')
  await send(page, { type: 'hello' })
  // Exercise the village, forest, switchbacks and ice in the same frame.
  const snapshot: Frame = { ...frame(4, 1), track: 'lapland', units: 'mph', time: 83 }
  snapshot.cars.forEach((car, i) => {
    car.s = [2360, 1305, 697, 7][i]
  })
  const screen = page.locator('#screen')
  for (const graphics of ['3D', 'Light'] as const) {
    await send(page, { type: 'raceState', snapshot, graphics })
    await expect(screen).toHaveAttribute('data-view', graphics.toLowerCase())
    await expect(screen).toHaveAttribute('data-weather', 'Snow')
    await expect(page.locator('.driver b')).toHaveText(['Ari', 'Leo', 'Max', 'Eva'])
    await expect(page.locator('.speed')).toHaveText(['89 mph', '101 mph', '112 mph', '123 mph'])
    await expect(page.locator('.seat')).toHaveCount(4)
    const context = await screen.locator('canvas.track').evaluate((el: HTMLCanvasElement) => {
      return el.getContext('2d') ? 'Light' : el.getContext('webgl2') ? '3D' : 'missing'
    })
    expect(context).toBe(graphics)
    if (process.env.SAVE_CAST) {
      await page.waitForTimeout(450)
      await page.screenshot({ path: 'screenshots/lapland-tv-' + graphics + '.jpg', quality: 94 })
    }
    snapshot.revision++
  }
  expect(errors).toEqual([])
})
