import { chromium, expect } from '@playwright/test'
import { PeerServer } from 'peer'
import { build, preview } from 'vite'
import { createServer } from 'node:http'
import { once } from 'node:events'

const live = process.env.RACE_URL
const full = !!process.env.FINISH_RACE
const circuit = process.env.RACE_TRACK || 'riviera'
const four = !!process.env.FOUR_DRIVERS
const contact = !live && !!process.env.CONTACT_RACE
const errors = []
const useChrome = !!process.env.USE_CHROME
const sites = []
let browser

async function local() {
  // The signaling server runs only for this test. ICE still connects two real
  // browser clients. No public room is advertised outside the test server.
  const signal = createServer()
  signal.listen(0, '127.0.0.1')
  await once(signal, 'listening')
  const port = signal.address().port
  await new Promise((resolve) => signal.close(resolve))
  await new Promise((resolve) => PeerServer({ host: '127.0.0.1', port, path: '/' }, resolve))
  process.env.VITE_PEER_HOST = '127.0.0.1'
  process.env.VITE_PEER_PORT = String(port)
  process.env.VITE_PEER_SECURE = 'false'
  delete process.env.VITE_TURN_WORKER_URL
  const outDir = '.qa/network'
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true } })
  const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 37640 } })
  return server.resolvedUrls.local[0]
}

const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const click = (page, name) => button(page, name).click()
const wait = { timeout: 58000 }
async function enter(url, name, paint) {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: four ? { width: 496, height: 284 } : { width: 854, height: 480 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(58000)
  sites.push(page)
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('THREE.')) errors.push(m.text())
  })
  if (four) {
    // Leave GPU time for all four clients on the same machine. This does not
    // change the fixed simulation step, network clock or the TV's frame rate.
    await page.addInitScript(() => {
      const request = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (fn) => window.setTimeout(() => request(fn), 70)
      window.cancelAnimationFrame = (id) => window.clearTimeout(id)
    })
  }
  await page.addInitScript(
    (profile) => {
      window.hornPeak = 0
      const connect = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (to, ...args) {
        if (this instanceof OscillatorNode && this.frequency.value === 410 && to instanceof GainNode) {
          const volume = to.gain.setTargetAtTime
          to.gain.setTargetAtTime = function (value, ...params) {
            window.hornPeak = Math.max(value, window.hornPeak)
            return volume.call(this, value, ...params)
          }
        }
        return connect.call(this, to, ...args)
      }
      if (!localStorage.getItem('strada-gt:v1:driver'))
        localStorage.setItem('strada-gt:v1:driver', JSON.stringify(profile))
    },
    {
      name,
      paint,
      // A host keeps driving while the guest switches TV renderers. On a
      // software GPU this can take longer than a lap. Keep the end-race
      // action available and reserve one lap for the finish-line test.
      laps: full ? 1 : 3,
      track: circuit,
      throttle: 'Auto',
      units: 'km/h',
      quality: process.env.SAVE_RACE ? 'High' : contact || paint === 0 ? 'Very Low' : 'Low',
      sound: paint < 2,
      reduced: !contact,
      camera: paint === 0 ? 'Hood' : 'Chase',
      touch: paint === 0,
    },
  )
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  return page
}
async function burst(page) {
  const level = page.locator('.pedal.nos small')
  await expect(level).toHaveText('100%')
  await page.keyboard.down('n')
  await expect(level).not.toHaveText('100%', wait)
  await page.keyboard.up('n')
  await expect(page.locator('.nos-pad')).toHaveAttribute('data-boosting', 'false', wait)
  const saved = await level.textContent()
  return saved === 'Empty' ? '0%' : saved
}

async function room(url) {
  const a = await enter(url, 'Ariel', 0)
  await click(a, 'Multiplayer')
  await click(a, /Host a race/i)
  await click(a, 'Create room')
  const codeNode = a.locator('[data-room-code]')
  await expect(codeNode).toBeVisible(wait)
  const code = await codeNode.innerText()
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/)
  await expect(a.locator('.invite canvas')).toBeVisible()
  await expect
    .poll(async () => a.locator('.invite canvas').evaluate((c) => c.toDataURL().length > 2000))
    .toBe(true)
  await expect(button(a, /Start race/i)).toBeDisabled()
  if (!live) {
    const viewport = a.viewportSize()
    // The browser requires a normal window before resizing the test device.
    await click(a, 'Exit fullscreen')
    await expect(button(a, 'Fullscreen')).toBeVisible()
    await a.setViewportSize({ width: 320, height: 568 })
    await expect(a.locator('.room-menu .expand')).toBeInViewport()
    await click(a, 'Fullscreen')
    await click(a, 'Exit fullscreen')
    await expect(button(a, 'Fullscreen')).toBeVisible()
    await a.setViewportSize(viewport)
    await expect(codeNode).toHaveText(code)
    console.log('PASS  Fullscreen in a narrow multiplayer lobby keeps the same room')
  }
  const b = await enter(url + '#room=' + code, 'Blair', 1)
  await expect(b.getByLabel('Room code')).toHaveValue(code)
  expect(new URL(b.url()).hash).toBe('')
  await click(b, 'Join race')
  await expect(a.locator('.roster li')).toHaveCount(2, wait)
  await expect(b.locator('.roster li')).toHaveCount(2, wait)
  await expect(b.locator('.roster li.self')).toContainText('Blair')
  await expect(button(b, 'Start race')).toHaveCount(0)
  console.log('PASS  Two private seats, invitation, roster and host-only start')
  if (!live) {
    await b.reload()
    await click(b, 'Multiplayer')
    await click(b, 'Return to room')
    await expect(b.locator('.roster li.self')).toContainText('Blair', wait)
    await expect(a.locator('.roster li')).toHaveCount(2)
    console.log('PASS  Reload and resume the same seat')
  }
  if (contact) return contactRace(a, b)
  if (!live || four) {
    const friends = []
    for (const [i, name] of ['Casey', 'Dani'].entries()) {
      const guest = await enter(url, name, i + 2)
      await click(guest, 'Multiplayer')
      await click(guest, /Join a friend/i)
      await guest.getByLabel('Room code').fill(code.toLowerCase())
      await click(guest, 'Join race')
      await expect(a.locator('.roster li')).toHaveCount(i + 3, wait)
      await expect(guest.locator('.roster li.self')).toContainText(name, wait)
      friends.push(guest)
    }
    await expect(b.locator('.roster li')).toHaveCount(4, wait)
    if (!live) {
      const fifth = await enter(url + '#room=' + code, 'Ellis', 4)
      await click(fifth, 'Join race')
      await expect(fifth.getByText(/room is full/i)).toBeVisible(wait)
      await expect(a.locator('.roster li')).toHaveCount(4)
      await fifth.close()
      console.log('PASS  A fifth driver is refused without disrupting the four-player grid')
    }
    if (four) {
      await fourDriverRace(a, b, friends)
      return [a, b]
    }
    for (const guest of friends) {
      await click(guest, 'Leave')
      await expect(a.locator('.roster li')).toHaveCount(3 - friends.indexOf(guest), wait)
      await guest.close()
    }
    console.log('PASS  Four private seats, typed code and driver departures')
    if (!full) {
      // Exercise a very slow, still visible renderer. Keep network delivery,
      // the clock and the game itself unmodified during this regression check.
      await a.evaluate(() => {
        const request = window.requestAnimationFrame.bind(window)
        window.requestAnimationFrame = (fn) => window.setTimeout(() => request(fn), 720)
        window.cancelAnimationFrame = (id) => window.clearTimeout(id)
      })
    }
  }
  // Cast from the guest to verify TV camera order always follows the grid.
  await click(b, 'Cast')
  await click(b, 'Pair TV browser')
  const pairCode = await b.locator('.screen-code strong').innerText()
  expect(pairCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
  const viewer = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })
  sites.push(viewer)
  viewer.on('pageerror', (e) => errors.push(e.message))
  await viewer.goto(new URL('tv.html', url).href)
  await viewer.getByLabel('TV code').fill(pairCode.toLowerCase())
  await click(viewer, 'Connect')
  await expect(viewer.locator('.drivers li span')).toHaveText(['Ariel', 'Blair'], wait)
  await click(b, 'Continue')
  console.log('PASS  Read-only TV paired using a separate six-character code')
  await click(a, /Start race/i)
  await Promise.all(
    [a, b].map(async (page) => {
      await expect(page.locator('.dash')).toBeVisible(wait)
      await expect(page.locator('.status')).toContainText('/ 2')
      await expect
        .poll(async () => Number(await page.locator('.dial strong').textContent()), { timeout: 30000 })
        .toBeGreaterThan(18)
    }),
  )
  console.log('PASS  Loaded both worlds and accelerated through a synchronized start')
  if (!process.env.SAVE_RACE) {
    expect(await a.locator('.viewport').evaluate((c) => !!c.getContext('2d'))).toBe(true)
    expect(await b.locator('.viewport').evaluate((c) => !!c.getContext('webgl2'))).toBe(true)
    console.log('PASS  Very Low and Low drivers race together on Canvas 2D and WebGL')
  }
  await expect(viewer.locator('.driver b')).toHaveText(['Ariel', 'Blair'], wait)
  await expect(viewer.locator('.speed').first()).toHaveText(/^[1-9]\d* km\/h$/, wait)
  expect((await viewer.locator('body').innerText()).includes(code)).toBeFalsy()
  console.log('PASS  TV shows one separate live view per driver in grid order')
  if (process.env.SAVE_CAST) await viewer.screenshot({ path: 'screenshots/tv-live-grid.jpg', quality: 94 })
  const hornLevel = (page) => page.evaluate(() => window.hornPeak)
  expect(await hornLevel(b)).toBe(0)
  await a.keyboard.down('h')
  await expect.poll(() => hornLevel(a)).toBeGreaterThan(0.4)
  await expect.poll(() => hornLevel(b), { timeout: 8000 }).toBeGreaterThan(0)
  await a.keyboard.up('h')
  expect(await hornLevel(b)).toBeLessThan(await hornLevel(a))
  console.log('PASS  Horn is louder locally and audible on the nearby second client')
  // Lose speed in one client and verify the other sees the change over WebRTC.
  await b.keyboard.down('ArrowDown')
  await expect
    .poll(async () => Number(await b.locator('.dial strong').textContent()), { timeout: 12000 })
    .toBeLessThan(4)
  await b.keyboard.up('ArrowDown')
  await expect(a.locator('.status b').first()).toContainText('1 / 2', wait)
  await expect(b.locator('.status b').first()).toContainText('2 / 2', wait)
  await expect(a.getByRole('img', { name: 'Rear-view mirror' })).toBeVisible({ timeout: 12000 })
  await expect(b.locator('.rear-mirror')).toBeHidden()
  if (process.env.SAVE_RACE) {
    await a.screenshot({ path: 'screenshots/hood-mirror.jpg', quality: 95 })
    await a.setViewportSize({ width: 390, height: 844 })
    await a.waitForTimeout(240)
    await a.screenshot({ path: 'screenshots/hood-portrait.jpg', quality: 95 })
    await a.setViewportSize({ width: 854, height: 480 })
  }
  await a.keyboard.press('c')
  await expect(a.locator('.rear-mirror')).toBeHidden()
  console.log('PASS  A trailing driver appears in the hood mirror, hidden in chase view')
  console.log('PASS  Independent controls and replicated positions')
  const saved = await burst(a)
  await expect(viewer.locator('.nos-gauge span')).toHaveText([saved, '100%'], wait)
  console.log('PASS  Host NOS reaches the guest’s paired TV with the other tank untouched')
  await click(b, 'Race menu')
  await click(b, 'Manage Cast')
  await expect(b.locator('.tv-picture dd').last()).toHaveText('1280 × 720', wait)
  await expect(b.locator('.tv-picture dd').first()).toHaveText(/\d+ × \d+/, wait)
  for (const [choice, view] of [
    ['Light', 'light'],
    ['3D', '3d'],
  ]) {
    await click(b, choice)
    await expect(viewer.locator('#screen')).toHaveAttribute('data-view', view, wait)
    await expect(viewer.locator('.driver b')).toHaveText(['Ariel', 'Blair'], wait)
    await expect(viewer.locator('.nos-gauge span')).toHaveText([saved, '100%'], wait)
    await expect(button(b, choice)).toHaveAttribute('aria-pressed', 'true')
  }
  await click(b, 'Auto')
  await expect(viewer.locator('.driver b')).toHaveText(['Ariel', 'Blair'], wait)
  console.log('PASS  The paired TV switches graphics while preserving camera order')
  await click(b, 'Continue')
  await click(b, 'Resume')
  console.log('PASS  The paired TV reports its picture size to the casting driver')
  if (full) {
    if (process.env.SAVE_CAST) {
      await expect
        .poll(async () => Number(await b.locator('.dial strong').textContent()), { timeout: 32000 })
        .toBeGreaterThan(125)
      await viewer.screenshot({ path: 'screenshots/tv-live-race.jpg', quality: 95 })
    }
    await Promise.all(
      [a, b].map((page) =>
        expect(page.getByRole('heading', { name: 'Race results' })).toBeVisible({ timeout: 195000 }),
      ),
    )
    const standings = async (page) =>
      (await page.locator('.roster li').allTextContents()).map((s) => s.replace('You', ''))
    const result = await standings(a)
    console.log('Race finish', result)
    expect(result).toEqual(await standings(b))
    expect(result.every((s) => !s.includes('DNF'))).toBe(true)
    await expect(viewer.locator('#screen h1')).toHaveText('Race results', wait)
    const times = await a.locator('.roster li > span:last-child').allTextContents()
    expect(times).toHaveLength(2)
    await expect(viewer.locator('.drivers li strong')).toHaveText(times)
    await expect(viewer.locator('#screen canvas')).toBeVisible()
    await expect(viewer.locator('.seat')).toHaveCount(0)
    await Promise.all(
      [a, b, viewer].map(async (page) => {
        // Only the road moves now. The official positions and times stay put.
        const first = await page.screenshot()
        await expect.poll(async () => first.equals(await page.screenshot())).toBe(false)
      }),
    )
    await expect(a.locator('.roster li > span:last-child')).toHaveText(times)
    await expect(viewer.locator('.drivers li strong')).toHaveText(times)
    if (process.env.SAVE_CAST) {
      await viewer.screenshot({ path: 'screenshots/' + circuit + '-tv-results.jpg', quality: 95 })
      await a.screenshot({ path: 'screenshots/' + circuit + '-phone-results.jpg', quality: 95 })
    }
    await click(a, 'Return to grid')
    console.log('PASS  Both drivers and the TV agreed on both finish times')
  } else {
    await click(a, 'Race menu')
    await click(a, /End race for everyone/)
  }
  await expect(button(a, /Start race/i)).toBeEnabled(wait)
  await expect(b.locator('.roster li')).toHaveCount(2, wait)
  await expect(viewer.locator('#screen h1')).toHaveText('Starting grid', wait)
  await click(b, 'Manage Cast')
  await expect(b.locator('.tv-picture')).toHaveCount(0, wait)
  await click(b, 'Stop casting')
  await click(b, 'Close')
  await expect(viewer.getByLabel('TV code')).toBeVisible(wait)
  await viewer.close()
  console.log('PASS  The TV clears on disconnect')
  await click(b, 'Leave')
  await expect(a.locator('.lobby-problem')).toContainText('left the game', wait)
  await click(a, 'Back to menu')
  console.log('PASS  Return to grid, leave and close')
  return [a, b]
}
async function fourDriverRace(host, second, friends) {
  const names = ['Ariel', 'Blair', 'Casey', 'Dani']
  // Two earlier seats leaving will change this guest's seat number twice.
  const caster = friends[1]
  await click(caster, 'Cast')
  await click(caster, 'Pair TV browser')
  const viewer = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  sites.push(viewer)
  viewer.on('pageerror', (e) => errors.push(e.message))
  const link = await caster.getByRole('link', { name: 'Open TV view' }).getAttribute('href')
  await viewer.goto(link)
  expect(new URL(viewer.url()).hash).toBe('')
  await expect(viewer.locator('.drivers li span')).toHaveText(names, wait)
  await click(caster, 'Continue')
  await click(host, 'Start race')
  await expect(viewer.locator('.driver b')).toHaveText(names, wait)
  await expect
    .poll(async () => {
      const speeds = await viewer.locator('.speed').allTextContents()
      return speeds.length === 4 && speeds.every((speed) => Number.parseInt(speed) > 61)
    }, wait)
    .toBeTruthy()
  const saved = await burst(caster)
  const levels = names.map((name) => name === 'Dani' ? saved : '100%')
  await expect(viewer.locator('.nos-gauge span')).toHaveText(levels, wait)
  if (process.env.SAVE_CAST) await viewer.screenshot({ path: 'screenshots/nos-four-drivers.jpg', quality: 95 })
  console.log('PASS  All four players racing on a TV paired by link from the fourth driver')
  for (const guest of [friends[0], second]) {
    await click(guest, 'Race menu')
    await click(guest, 'Leave room')
    names.splice(-2, 1)
    levels.splice(-2, 1)
    await expect(viewer.locator('.driver b')).toHaveText(names, wait)
    await expect(viewer.locator('.nos-gauge span')).toHaveText(levels, wait)
  }
  await viewer.setViewportSize({ width: 768, height: 1024 })
  await expect.poll(async () => (await viewer.locator('.seat').first().boundingBox())?.height).toBe(512)
  await expect(viewer.locator('.driver b')).toHaveText(names, wait)
  console.log('PASS  Three and two drivers after two departures, then portrait orientation')
  await click(host, 'Race menu')
  await click(host, /End race for everyone/)
  await expect(viewer.locator('#screen h1')).toHaveText('Starting grid', wait)
  await viewer.mouse.move(200, 150)
  await click(viewer, 'Disconnect')
  await expect(button(caster, 'Cast')).toBeVisible(wait)
  await expect(viewer.locator('.drivers')).toHaveCount(0)
  console.log('PASS  Disconnect initiated by TV')
  await click(host, 'Leave')
}

async function contactRace(a, b) {
  // Press both steering keys before the lights go out. Independent ghosts
  // would pass through one another and reach the opposite sides of the road.
  const drivers = [a, b]
  const keys = ['ArrowRight', 'ArrowLeft']
  await click(a, /Start race/i)
  await Promise.all(
    drivers.map(async (page, i) => {
      await expect(page.locator('.dash')).toBeVisible(wait)
      await page.locator('.dash').evaluate((dash) => {
        window.impact = 0
        new MutationObserver(() => {
          const hit = Number(dash.style.getPropertyValue('--hit'))
          if (hit > window.impact) window.impact = hit
        }).observe(dash, { attributes: true, attributeFilter: ['style'] })
      })
      await page.keyboard.down(keys[i])
    }),
  )
  const state = await a.waitForFunction(() => {
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith('strada-gt:')) continue
      const { cars, stage } = JSON.parse(sessionStorage.getItem(key))
      if (stage === 'racing' && cars?.[0].ticks >= 120)
        return cars.map(({ ticks, x, s }) => ({ ticks, x, s }))
    }
  }, null, { timeout: 20000 })
  const [left, right] = await state.jsonValue()
  expect(left.ticks).toBe(right.ticks)
  expect(left.x).toBeLessThan(0)
  expect(right.x).toBeGreaterThan(0)
  expect(right.x - left.x).toBeCloseTo(2.04, 2)
  expect(Math.abs(left.s - right.s)).toBeLessThan(1)
  const impacts = await Promise.all(drivers.map((page) => page.evaluate(() => window.impact)))
  console.log('Two drivers steering into contact', { left, right, impacts })
  for (const impact of impacts) expect(impact).toBeGreaterThan(0)
  if (process.env.SAVE_CONTACT)
    await b.screenshot({ path: 'screenshots/multiplayer-contact.jpg', quality: 95 })
  await Promise.all(drivers.map((page, i) => page.keyboard.up(keys[i])))
  console.log('PASS  Both drivers register the same sideswipe, staying one car width apart')
}

async function match([a, b]) {
  for (const page of [a, b]) {
    await click(page, 'Multiplayer')
    await click(page, /Public match/)
    await click(page, 'Find race')
    if (page === a) await expect(a.getByText('Looking for an opponent…')).toBeVisible(wait)
  }
  await Promise.all(
    [a, b].map(async (page) => {
      await expect(page.locator('.roster li')).toHaveCount(2, wait)
      await expect(page.locator('.invite')).toHaveCount(0)
    }),
  )
  await Promise.all([a, b].map((page) => click(page, 'Leave')))
  console.log('PASS  Isolated public matchmaking, no room link')
}

try {
  const url = live || (await local())
  browser = await chromium.launch({
    ...(useChrome ? { channel: 'chrome' } : {}),
    args: [
      '--enable-gpu',
      '--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  })
  const drivers = await room(url)
  if (!live && !four && !contact) await match(drivers)
  expect(errors).toEqual([])
} catch (e) {
  console.error(e)
  for (const page of sites) {
    console.error(
      await page
        .locator('body')
        .innerText({ timeout: 3000 })
        .then((t) => t.replace(/[A-Z2-9]{5}/g, '*****'))
        .catch(() => ''),
    )
  }
  process.exitCode = 1
} finally {
  await browser?.close()
  process.exit(process.exitCode || 0)
}
