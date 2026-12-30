import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'

const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const logErrors = (page: Page) => {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && /THREE|GL_INVALID|shader/i.test(m.text())) failures.push(m.text())
  })
  return failures
}
const saveProfile = (page: Page, p: object) =>
  page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('strada-gt:v1:driver'))
        localStorage.setItem('strada-gt:v1:driver', JSON.stringify(profile))
    },
    { sound: false, quality: 'Low', ...p },
  )
const speed = async (page: Page) => Number(await page.locator('.dial strong').textContent())
const pressPause = async (page: Page) => {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible()
}
const sizes = [
  [1440, 900],
  [1366, 768],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [360, 640],
  [320, 568],
  [470, 800],
  [501, 820],
  [641, 891],
  [568, 320],
  [496, 284],
  [844, 390],
  [1280, 540],
]
test('the menu fits desktops, tablets, narrow phones and short landscape', async ({ page }) => {
  const errors = logErrors(page)
  await page.goto('./')
  await expect(page.locator('.home')).toBeVisible()
  await expect(page.locator('.track-stats')).toContainText(' mi')
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(
      (part) => document.querySelector<HTMLImageElement>('.cover img')?.currentSrc.includes(part),
      width / height <= 0.88 ? 'phone-riviera' : 'cover.webp',
    )
    const bad = await page.evaluate(() => {
      return [
        ...document.querySelectorAll<HTMLElement>(
          '.install-now, .cast-tool, .share, .records-tool, .expand, [aria-label="Settings"], .tune, .race-button, .course, .wordmark, .track-copy h2',
        ),
      ]
        .filter((el) => {
          const b = el.getBoundingClientRect()
          const x = b.left + b.width / 2,
            y = b.top + b.height / 2
          return (
            (el.matches('.expand') && (b.width < 44 || b.height < 44)) ||
            b.width < 15 ||
            b.height < 8 ||
            b.left < -0.5 ||
            b.right > innerWidth + 0.5 ||
            b.top < 0 ||
            b.bottom > innerHeight + 1 ||
            (el.matches('button') && !el.contains(document.elementFromPoint(x, y)))
          )
        })
        .map((el) => el.getAttribute('aria-label') || el.className)
    })
    expect(bad, width + ' by ' + height).toEqual([])
  }
  await click(page, '03 Alpine Pass')
  await expect(page.getByRole('heading', { name: 'Alpine Pass' })).toBeVisible()
  for (const name of ['Hakone Rain', 'Harbor Drift', 'Lapland Frost', 'Riviera Coast']) {
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('heading', { name: 'Lapland Frost' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await click(page, 'Race setup')
  await click(page, '3')
  await click(page, 'Pro')
  await click(page, 'Jade')
  await click(page, 'Done')
  await click(page, 'Settings')
  await page.getByLabel('Driver name').fill('Chris')
  await click(page, 'km/h')
  await click(page, 'Done')
  await page.reload()
  await expect(page.locator('.track-stats')).toContainText('3 laps')
  await expect(page.locator('.track-stats')).toContainText('Pro')
  await expect(page.locator('.track-stats')).toContainText(' km')
  await click(page, 'Race setup')
  await expect(page.getByRole('button', { name: 'Jade' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(errors).toEqual([])
})

test.describe('a metric region with an English browser', () => {
  test.use({ locale: 'en-CA' })

  test('the lobby and speedometer start in metric units', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.track-stats')).toContainText(' km')
    await click(page, 'Settings')
    await expect(page.getByRole('button', { name: 'km/h', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await click(page, 'Very Low')
    await click(page, 'Done')
    await click(page, 'Start race')
    await expect(page.locator('.dial .unit')).toHaveText('km/h')
    await expect(page.locator('.dial text').last()).toHaveText('320')
  })
})

test('lobby stays fixed from the first frame through refresh, fonts and installation', async ({ page }) => {
  await saveProfile(page, { track: 'harbor' })
  await page.addInitScript(() => {
    // Force the optional button to arrive after the lobby is mounted.
    Object.defineProperty(navigator, 'getInstalledRelatedApps', {
      value: () => new Promise((resolve) => Object.assign(window, { checked: () => resolve([]) })),
    })
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.start-actions')) return
      observer.disconnect()
      const snapshot = () =>
        [
          ...document.querySelectorAll(
            '.top-bar, .wordmark, .menu-tools, .share, .menu-icons, .menu-icons button, .cover img, .country-row, .track-copy h2, .course, .number, .track-stats > span, .tune, .race-button',
          ),
        ].map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height]
        })
      const initial = JSON.stringify(snapshot())
      const check = () => {
        if (JSON.stringify(snapshot()) !== initial) document.body.dataset.shifted = 'true'
        else requestAnimationFrame(check)
      }
      requestAnimationFrame(check)
    })
    observer.observe(document, { subtree: true, childList: true })
  })
  await page.goto('./')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Harbor Drift' })).toBeVisible()
    await page.waitForFunction(() => 'checked' in window)
    await page.evaluate(() => (window as typeof window & { checked(): void }).checked())
    await expect(page.locator('.install-now')).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
    await expect(page.locator('.install-now')).toHaveCount(0)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((img) => img.decode()))
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    await expect(page.locator('body')).not.toHaveAttribute('data-shifted', 'true')
    const cards = await page.locator('.course').evaluateAll((all) =>
      all.map((el) => {
        const { width, height } = el.getBoundingClientRect()
        return Math.min(width, height)
      }),
    )
    expect(cards).toHaveLength(6)
    expect(Math.min(...cards)).toBeGreaterThanOrEqual(44)
  }
})

test.describe('mobile lobby', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
  test('revealing phone bars preserves the lobby geometry and safe areas', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page)
    const insets = { topMax: 48, bottomMax: 42 }
    await page.goto('./')
    await expect(page.locator('.home')).toBeVisible()
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await cdp.send('Emulation.setSmallViewportHeightDifferenceOverride', { difference: 60 })
    const layout = () =>
      page
        .locator('.top-bar,.share,.expand,.cover img,.selection,.course,.race-button')
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
    const before = await layout()
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { ...insets, top: 48, bottom: 42 } })
    await page.setViewportSize({ width: 390, height: 784 })
    await cdp.send('Emulation.setSmallViewportHeightDifferenceOverride', { difference: 0 })
    expect(await layout()).toEqual(before)
    expect((await page.locator('.top-bar').boundingBox())!.y).toBeGreaterThanOrEqual(48)
    expect(before.at(-1)!.bottom).toBeLessThanOrEqual(784 - 42)
  })

  test('the lobby button enters and exits fullscreen without moving the toolbar', async ({ page }) => {
    await page.goto('./')
    const button = page.locator('.expand')
    await expect(button).toHaveText('Fullscreen')
    const rect = await button.boundingBox()
    await button.tap()
    await expect(button).toHaveAccessibleName('Exit fullscreen')
    expect(await page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
    await expect.poll(() => button.boundingBox()).toEqual(rect)
    await button.tap()
    await expect(button).toHaveAccessibleName('Fullscreen')
    await page.locator('#track-hakone').tap()
    await expect(page.locator('h2')).toHaveText('Hakone Rain')
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false)
  })
})

test('personal records distinguish a first win and a first attempt', async ({ page }) => {
  await page.addInitScript(() => {
    const result = { time: 83.1, lap: 42, place: 1, races: 1, wins: 1 }
    localStorage.setItem('strada-gt:v1:best:riviera-Race-Rookie-2', JSON.stringify(result))
    localStorage.setItem('strada-gt:v1:best:riviera-Time trial-solo', JSON.stringify(result))
    localStorage.setItem(
      'strada-gt:v1:best:harbor-Time trial-solo',
      JSON.stringify({ ...result, drift: 681 }),
    )
  })
  await page.goto('./')
  await click(page, 'Personal records')
  const record = page.locator('.records li').first().locator('small')
  await expect(record).toHaveText('Best 1st · 1 win')
  await expect(page.getByText(/Best drift/)).toHaveCount(0)
  await click(page, 'Time trial')
  await expect(record).toHaveText('1 attempt')
  await expect(page.getByText('Best drift · 681 pts')).toBeVisible()
})

test('private invite is consumed once and Share never includes a code', async ({ page, baseURL }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'share', {
      value: async (data: ShareData) => {
        document.body.dataset.out = data.url
      },
    }),
  )
  await page.goto('./?campaign=play#room=ACE23')
  await expect(page.getByLabel('Room code')).toHaveValue('ACE23')
  await expect(page).not.toHaveURL(/room=/)
  await click(page, 'Close')
  await click(page, 'Share')
  await expect(page.locator('body')).toHaveAttribute('data-out', baseURL!)
  await click(page, 'Multiplayer')
  await click(page, 'Close')
})

test('home, setup, settings and network choices have no serious accessibility findings', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.home')).toBeVisible()
  for (const name of ['', 'Race setup', 'Settings', 'Multiplayer']) {
    if (name) await click(page, name)
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect
      .soft(
        serious.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]),
        name || 'Home',
      )
      .toEqual([])
    if (name) await page.getByLabel('Close', { exact: true }).click()
  }
})

test('only a matching Strada GT installation hides Install in the browser', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getInstalledRelatedApps', {
      value: async () => {
        const app = sessionStorage.getItem('installed') === 'yes' ? './' : '/other-game/'
        const id = new URL(app, location.href).href
        document.body.dataset.appChecked = id
        return [{ platform: 'webapp', id, url: id + 'manifest.webmanifest' }]
      },
    })
  })
  await page.goto('./')
  const header = page.getByRole('button', { name: 'Install Strada GT', exact: true })
  await expect(header).toBeVisible()
  const toolbar = () =>
    page.locator('.wordmark,.share,.menu-icons button').evaluateAll((buttons) =>
      buttons.map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect()
        return [x, y, width, height]
      }),
    )
  const original = await toolbar()
  await click(page, 'Settings')
  const install = page.getByRole('button', { name: 'Install', exact: true })
  await expect(page.locator('body')).toHaveAttribute('data-app-checked', /\/other-game\/$/)
  await expect(install).toBeVisible()
  await click(page, 'Done')
  await page.evaluate(() => sessionStorage.setItem('installed', 'yes'))
  await click(page, 'Settings')
  await expect(page.locator('body')).toHaveAttribute('data-app-checked', page.url())
  await expect(install).toHaveCount(0)
  await click(page, 'Done')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(header).toHaveCount(0)
  expect(await toolbar()).toEqual(original)
})

test('PWA precaches a complete race on a subpath and survives a cold offline reload', async ({
  page,
  context,
  baseURL,
}) => {
  const errors = logErrors(page)
  await saveProfile(page, { track: 'alpine', mode: 'Time trial', throttle: 'Manual', units: 'mph' })
  await page.goto('./')
  await expect(page.locator('.home')).toBeVisible()
  const result = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    const url = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href
    const m = await (await fetch(url)).json()
    const keys = await caches.keys()
    const key = keys.find((s) => s.startsWith('strada-gt:' + location.pathname + ':'))!
    const items = await (await caches.open(key)).keys()
    const sizes = await Promise.all(
      [...m.icons, ...m.screenshots].map(async (icon: { src: string; sizes: string }) => {
        const img = new Image()
        img.src = new URL(icon.src, url).href
        await img.decode()
        if (icon.sizes !== img.naturalWidth + 'x' + img.naturalHeight)
          throw Error('Incorrect image dimensions for ' + icon.src)
        return [img.naturalWidth, img.naturalHeight]
      }),
    )
    return {
      sizes,
      scope: reg.scope,
      // Browsers resolve manifest ID against the start URL's origin, not its directory.
      id: new URL(m.id, new URL(m.start_url, url).origin).href,
      related: m.related_applications[0].id,
      manifestScope: new URL(m.scope, url).href,
      start: new URL(m.start_url, url).href,
      display: m.display,
      names: items.map((f) => f.url.slice(reg.scope.length)),
    }
  })
  expect(result.scope).toBe(baseURL)
  expect(result.manifestScope).toBe(baseURL)
  expect(result.id).toBe(baseURL)
  expect(result.related).toBe('https://chrisawad.github.io/strada-gt/')
  expect(result.start).toBe(baseURL)
  expect(result.sizes).toEqual([
    [192, 192],
    [512, 512],
    [512, 512],
    [1280, 720],
    [585, 1266],
  ])
  expect(result.display).toEqual('fullscreen')
  expect(result.names).toEqual(
    expect.arrayContaining([
      'index.html',
      'manifest.webmanifest',
      'art/gt-cars.webp',
      ...Array.from({ length: 8 }, (_, i) => 'art/gt-driver-' + i + '.webp'),
      'art/vegetation.webp',
      'art/alpine.webp',
      'art/hakone.webp',
      'art/harbor.webp',
      'art/cover-hakone.webp',
      'art/phone-harbor.webp',
      'art/cover-harbor.webp',
      'art/phone-hakone.webp',
      'art/harbor-card.webp',
      'art/lapland.webp',
      'art/lapland-pines.webp',
      'art/lapland-ice.webp',
      'art/lapland-lodges.webp',
      'art/lapland-card.webp',
      'art/cover-lapland.webp',
      'art/phone-lapland.webp',
      'art/hakone-card.webp',
      'audio/thunder-near.mp3',
      'audio/thunder-far.mp3',
      'art/canyon.webp',
      'art/riviera.webp',
    ]),
  )
  expect(result.names.some((s) => s.includes('world-'))).toBe(true)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await click(page, 'Multiplayer')
  await expect(page.getByText('Connect to the internet to race online.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Host a race/ })).toBeDisabled()
  await click(page, 'Close')
  await click(page, 'Start trial')
  await expect(page.locator('.dash')).toBeVisible({ timeout: 60000 })
  const dial = page.getByRole('group', { name: 'Speedometer' })
  await expect(dial.locator('.speed')).toHaveText('0 mph')
  await expect(dial.locator('.gear')).toHaveText('N')
  await expect(dial.locator('text').last()).toHaveText('200')
  await expect(dial.locator('.needle')).toHaveCSS('transition-duration', '0s')
  await page.keyboard.down('ArrowUp')
  await expect.poll(() => speed(page), { timeout: 32000 }).toBeGreaterThan(16)
  await expect(dial.locator('rect.on').first()).toBeVisible()
  const { digits, angle } = await dial.evaluate((el) => ({
    digits: Number(el.querySelector('strong')!.textContent),
    angle: parseFloat(el.querySelector<HTMLElement>('.needle')!.style.transform.slice(7)),
  }))
  expect(Math.abs(digits - ((angle + 122) * 200) / 244)).toBeLessThan(0.51)
  await page.keyboard.up('ArrowUp')
  await page.keyboard.press('c')
  await expect(page.locator('.toast')).toHaveText('Chase camera')
  await pressPause(page)
  const time = await page.locator('.timing b').textContent()
  await click(page, 'Photo mode')
  await expect(page.locator('.dash')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await click(page, 'Zoom in')
  const download = page.waitForEvent('download')
  await click(page, 'Save photo')
  const saved = await download
  expect(saved.suggestedFilename()).toBe('Strada-GT-alpine.png')
  const data = await readFile(await saved.path())
  expect(data.subarray(1, 4).toString()).toBe('PNG')
  expect(data.length).toBeGreaterThan(25000)
  await click(page, 'Back to pause menu')
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible()
  await click(page, 'Controls')
  await expect(page.getByText('Handbrake', { exact: true })).toBeVisible()
  await click(page, 'Back')
  expect(await page.locator('.timing b').textContent()).toBe(time)
  await click(page, 'Resume')
  await expect(page.locator('.timing b')).not.toHaveText(time!)
  await pressPause(page)
  await click(page, 'Main menu')
  await expect(page.locator('.home')).toBeVisible()
  expect(errors).toEqual([])
})

test.describe('touch driving', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('automatic throttle, simultaneous steering and brake, rotation and restart', async ({ page }) => {
    const errors = logErrors(page)
    await saveProfile(page, { track: 'canyon' })
    await page.goto('./')
    await click(page, 'Start race')
    await expect(page.locator('.dash')).toBeVisible({ timeout: 60000 })
    await expect(page.locator('.pedals .gas')).toHaveCount(0)
    await expect.poll(() => speed(page)).toBeGreaterThan(18)
    const cdp = await page.context().newCDPSession(page)
    const touchPoints = await Promise.all(
      ['left', 'brake'].map(async (key, id) => {
        const rect = (await page.locator('[data-pedal="' + key + '"]').boundingBox())!
        return { id, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }),
    )
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
    await expect(page.locator('[data-pedal].held')).toHaveCount(2)
    await expect.poll(() => speed(page)).toBe(0)
    await expect(page.locator('.dial .gear')).toHaveText('N')
    await expect(page.locator('.dial rect.on')).toHaveCount(0)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.locator('[data-pedal].held')).toHaveCount(0)
    await page.evaluate(() => document.exitFullscreen())
    await page.setViewportSize({ width: 568, height: 320 })
    await expect(page.getByRole('button', { name: 'Steer left' })).toBeInViewport({ ratio: 0.99 })
    await expect(page.getByRole('button', { name: 'Brake', exact: true })).toBeInViewport({ ratio: 0.99 })
    await click(page, 'Pause race')
    await click(page, 'Restart race')
    await expect(page.locator('.dash')).toBeVisible({ timeout: 60000 })
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await click(page, 'Pause race')
    await click(page, 'Main menu')
    await expect(page.locator('.home')).toBeVisible()
    expect(errors).toEqual([])
  })
})

test('both new circuits start offline and a handbrake slide earns drift points', async ({
  page,
  context,
}) => {
  const errors = logErrors(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await saveProfile(page, {
    track: 'harbor',
    mode: 'Time trial',
    throttle: 'Auto',
    units: 'km/h',
    touch: true,
    reduced: false,
  })
  await page.goto('./')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await click(page, 'Start trial')
  await expect(page.locator('.drift-score b')).toHaveText('0', { timeout: 60000 })
  await expect.poll(() => speed(page), { timeout: 30000 }).toBeGreaterThan(57)
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('Space')
  await expect
    .poll(async () => Number(await page.locator('.drift-score b').textContent()), { timeout: 15000 })
    .toBeGreaterThan(0)
  await page.keyboard.up('Space')
  await page.keyboard.up('ArrowRight')
  await pressPause(page)
  await click(page, 'Main menu')
  await click(page, '04 Hakone Rain')
  await click(page, 'Start trial')
  await expect(page.locator('.dash')).toBeVisible({ timeout: 60000 })
  await expect(page.getByRole('img', { name: 'Racing on Hakone Rain' })).toBeVisible()
  await expect(page.locator('.drift-score')).toHaveCount(0)
  await expect.poll(() => speed(page), { timeout: 32000 }).toBeGreaterThan(19)
  await pressPause(page)
  expect(errors).toEqual([])
})

test('offline lightning precedes thunder, which waits for resume and stops on mute', async ({
  page,
  context,
}) => {
  const errors = logErrors(page)
  await page.setViewportSize({ width: 716, height: 352 })
  await saveProfile(page, { track: 'hakone', sound: true, reduced: false, throttle: 'Auto' })
  await page.goto('./')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  // Observe the real shader and audio nodes without exposing a debug API in the game.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const locations = new WeakSet<WebGLUniformLocation>()
    const locate = gl.getUniformLocation
    const set = gl.uniform4f
    gl.getUniformLocation = function (program, name) {
      const location = locate.call(this, program, name)
      if (location && name === 'flash') locations.add(location)
      return location
    }
    let paused = false
    gl.uniform4f = function (location, x, y, z, w) {
      set.call(this, location, x, y, z, w)
      if (!paused && location && locations.has(location) && w > 0) {
        paused = true
        queueMicrotask(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' })))
      }
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (!this.loop && this.buffer && this.buffer.duration > 4) {
        performance.mark('thunder')
        this.addEventListener('ended', () => performance.mark('ended'))
      }
      start.apply(this, args)
    }
  })
  await page.reload()
  await click(page, 'Start race')
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible({ timeout: 60000 })
  // The first sound travels for about 1.16 seconds of race time.
  await page.waitForTimeout(1500)
  const claps = () => page.evaluate(() => performance.getEntriesByName('thunder').length)
  expect(await claps()).toBe(0)
  await click(page, 'Resume')
  await expect.poll(claps).toBe(1)
  await page.keyboard.press('m')
  await page.waitForFunction(() => performance.getEntriesByName('ended').length === 1)
  const elapsed = await page.evaluate(
    () => performance.getEntriesByName('ended')[0].startTime - performance.getEntriesByName('thunder')[0].startTime,
  )
  expect(elapsed).toBeLessThan(4000)
  expect(await claps()).toBe(1)
  expect(errors).toEqual([])
})

test('Install stays in the top bar with instructions or a native prompt until installation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.addEventListener('beforeinstallprompt', (e) => {
      if (e.isTrusted) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    })
    Object.defineProperty(navigator, 'getInstalledRelatedApps', { value: async () => [] })
  })
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('./')
  const install = page.getByRole('button', { name: 'Install Strada GT' })
  await expect(install).toHaveText('Install')
  await install.click()
  await expect(page.getByRole('dialog', { name: 'Install Strada GT' })).toBeVisible()
  await click(page, 'Got it')
  for (const outcome of ['dismissed', 'accepted']) {
    expect(
      await page.evaluate((choice) => {
        const prompt = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: async () => {
            document.body.dataset.prompted = choice
          },
          userChoice: Promise.resolve({ outcome: choice }),
        })
        window.dispatchEvent(prompt)
        return prompt.defaultPrevented
      }, outcome),
    ).toBe(true)
    await install.click()
    await expect(page.locator('body')).toHaveAttribute('data-prompted', outcome)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(install).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cast', exact: true })).toBeVisible()
})
for (const mode of ['browser', 'fullscreen', 'standalone']) {
  test(
    'launch in ' + mode + ' mode uses the first game action and honors fullscreen exit',
    async ({ page }) => {
      await saveProfile(page, { touch: true })
      await page.setViewportSize({ width: 360, height: 640 })
      await page.addInitScript((mode) => {
        const match = window.matchMedia.bind(window)
        window.matchMedia = (query) => {
          const media = match(query)
          if (query.includes('display-mode:'))
            Object.defineProperty(media, 'matches', { value: query === '(display-mode: ' + mode + ')' })
          return media
        }
        Object.defineProperty(navigator, 'share', { value: async () => {} })
        const request = HTMLElement.prototype.requestFullscreen
        HTMLElement.prototype.requestFullscreen = function (options) {
          document.body.dataset.requests = String(1 + Number(document.body.dataset.requests || '0'))
          document.body.dataset.navigation = options?.navigationUI
          document.body.dataset.activated = String(navigator.userActivation.isActive)
          return request.call(this, options)
        }
      }, mode)
      await page.goto('./')
      const button = page.locator('.expand')
      await expect(button).toBeVisible()
      await expect(page.locator('.install-now')).toHaveCount(mode === 'browser' ? 1 : 0)
      await click(page, 'Share')
      await expect(page.locator('body')).not.toHaveAttribute('data-requests', /.+/)
      await click(page, '03 Alpine Pass')
      await expect(button).toHaveAccessibleName('Exit fullscreen')
      await expect(page.locator('body')).toHaveAttribute('data-navigation', 'hide')
      await expect(page.locator('body')).toHaveAttribute('data-activated', 'true')
      await page.evaluate(() => document.exitFullscreen())
      await expect(button).toHaveAccessibleName('Fullscreen')
      await click(page, 'Start race')
      await expect(page.locator('.race')).toBeVisible()
      await expect(page.locator('body')).toHaveAttribute('data-requests', '1')
      expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    },
  )
}

for (const blocked of [false, true]) {
  test(
    blocked ? 'a denied launch can retry on the first tap' : 'a permitted launch expands without a tap',
    async ({ page, baseURL }) => {
      const cdp = await page.context().newCDPSession(page)
      const { targetInfo } = await cdp.send('Target.getTargetInfo')
      await cdp.send('Browser.setPermission', {
        permission: { name: 'fullscreen', allowWithoutGesture: true },
        setting: 'granted',
        origin: new URL(baseURL!).origin,
        browserContextId: targetInfo.browserContextId,
      })
      await page.addInitScript((blocked) => {
        Object.defineProperty(navigator, 'standalone', { value: true })
        const request = HTMLElement.prototype.requestFullscreen
        HTMLElement.prototype.requestFullscreen = async function (options) {
          if (!navigator.userActivation.isActive) {
            document.body.dataset.automatic = 'true'
            if (blocked) throw new Error('Activation required')
          }
          return request.call(this, options)
        }
      }, blocked)
      await page.goto('./')
      await expect(page.locator('body')).toHaveAttribute('data-automatic', 'true')
      if (blocked) {
        await expect(page.locator('.expand')).toHaveAccessibleName('Fullscreen')
        await click(page, '02 Red Canyon')
      }
      await expect(page.locator('.expand')).toHaveAccessibleName('Exit fullscreen')
      expect(await page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
    },
  )
}

test('browsers without element fullscreen get actionable help in the lobby', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
  await page.goto('./')
  await click(page, 'Fullscreen')
  await expect(page.getByRole('dialog', { name: 'Fullscreen' })).toContainText('Add to Home Screen')
  await click(page, 'Got it')
  await expect(page.locator('.home')).toBeVisible()
})

test('Lapland Frost loads its first 3D race offline from the lobby cache', async ({ page, context }) => {
  await page.setViewportSize({ width: 960, height: 540 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const errors = logErrors(page)
  await saveProfile(page, { reduced: false, camera: 'Hood', throttle: 'Auto', units: 'mph' })
  await page.goto('./')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await click(page, '06 Lapland Frost')
  await expect(page.locator('.track-stats')).toContainText('2.19 mi')
  await click(page, 'Start race')
  const canvas = page.getByRole('img', { name: 'Racing on Lapland Frost' })
  await expect(page.locator('.dash')).toHaveAttribute('data-weather', 'Snow')
  await expect(page.locator('.status b').first()).toContainText('/ 4')
  await expect.poll(() => speed(page)).toBeGreaterThan(15)
  expect(await canvas.evaluate((el: HTMLCanvasElement) => !!el.getContext('webgl2'))).toBe(true)
  await page.keyboard.press('c')
  await expect(page.locator('.toast')).toHaveText('Chase camera')
  await pressPause(page)
  expect(errors).toEqual([])
})
