import { chromium, expect } from '@playwright/test'
import { PeerServer } from 'peer'
import { build, preview } from 'vite'
import { createServer } from 'node:http'
import { once } from 'node:events'

const live = process.env.RACE_URL
const full = !!process.env.FINISH_RACE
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
    viewport: { width: 854, height: 480 },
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
  await page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('strada-gt:v1:driver'))
        localStorage.setItem('strada-gt:v1:driver', JSON.stringify(profile))
    },
    { name, paint, laps: 1, track: 'riviera', throttle: 'Auto', quality: 'Low', sound: false, touch: false },
  )
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  return page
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
    const friends = []
    for (const [i, name] of ['Casey', 'Dani', 'Ellis', 'Frankie'].entries()) {
      const guest = await enter(url, name, i + 2)
      await click(guest, 'Multiplayer')
      await click(guest, /Join a friend/i)
      await guest.getByLabel('Room code').fill(code.toLowerCase())
      await click(guest, 'Join race')
      await expect(a.locator('.roster li')).toHaveCount(i + 3, wait)
      await expect(guest.locator('.roster li.self')).toContainText(name, wait)
      friends.push(guest)
    }
    await expect(b.locator('.roster li')).toHaveCount(6, wait)
    for (const guest of friends) {
      await click(guest, 'Leave')
      await expect(a.locator('.roster li')).toHaveCount(5 - friends.indexOf(guest), wait)
      await guest.close()
    }
    console.log('PASS  Six private seats, typed code and driver departures')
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
  // Lose speed in one client and verify the other sees the change over WebRTC.
  await b.keyboard.down('ArrowDown')
  await expect
    .poll(async () => Number(await b.locator('.dial strong').textContent()), { timeout: 12000 })
    .toBeLessThan(4)
  await b.keyboard.up('ArrowDown')
  await expect(a.locator('.status b').first()).toContainText('1 / 2', wait)
  await expect(b.locator('.status b').first()).toContainText('2 / 2', wait)
  console.log('PASS  Independent controls and replicated positions')
  if (full) {
    await Promise.all(
      [a, b].map((page) =>
        expect(page.getByRole('heading', { name: 'Race results' })).toBeVisible({ timeout: 160000 }),
      ),
    )
    const standings = async (page) =>
      (await page.locator('.roster li').allTextContents()).map((s) => s.replace('You', ''))
    const result = await standings(a)
    console.log('Race finish', result)
    expect(result).toEqual(await standings(b))
    expect(result.every((s) => !s.includes('DNF'))).toBe(true)
    await click(a, 'Return to grid')
    console.log('PASS  Both drivers finished with identical results')
  } else {
    await click(a, 'Race menu')
    await click(a, /End race for everyone/)
  }
  await expect(button(a, /Start race/i)).toBeEnabled(wait)
  await expect(b.locator('.roster li')).toHaveCount(2, wait)
  await click(b, 'Leave')
  await expect(a.locator('.lobby-problem')).toContainText('left the game', wait)
  await click(a, 'Back to menu')
  console.log('PASS  Return to grid, leave and close')
  return [a, b]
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
  if (!live) await match(drivers)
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
