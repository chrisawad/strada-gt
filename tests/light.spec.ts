import { test, expect, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 1024, height: 600 },
  deviceScaleFactor: 1.5,
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const selected = (page: Page) =>
  page.getByRole('group', { name: 'Graphics' }).locator('button[aria-pressed=true]')
const profile = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('strada-gt:v1:driver')!))

async function disableWebGL(page: Page) {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(target, canvas, args) {
        if (String(args[0]).includes('webgl')) {
          document.documentElement.dataset.triedWebgl = 'yes'
          return null
        }
        return Reflect.apply(target, canvas, args)
      },
    })
  })
}

for (const track of ['riviera', 'hakone', 'harbor', 'lapland']) {
  test(`Very Low repaints its cached scenery after a 2D context reset on ${track}`, async ({ page }) => {
    await disableWebGL(page)
    await page.addInitScript((track) => {
      localStorage.setItem('strada-gt:v1:driver', JSON.stringify({ track, quality: 'Very Low', sound: false }))
    }, track)
    await page.goto('./')
    const textures = await page.evaluateHandle(() => {
      const cached = new Set<HTMLCanvasElement>()
      const proto = HTMLCanvasElement.prototype
      proto.getContext = new Proxy(proto.getContext, {
        apply(get, canvas, args) {
          if (args[0] === '2d' && !canvas.isConnected) cached.add(canvas)
          return Reflect.apply(get, canvas, args)
        },
      })
      return cached
    })
    await button(page, 'Start race').tap()
    await expect(page.locator('.dash')).toBeVisible()
    const result = await textures.evaluate((cached) => {
      const layers = [...cached].filter((c) => !c.isConnected && c.width && c.height)
      const missing = []
      for (const c of layers) {
        const ctx = c.getContext('2d')!
        function coverage() {
          const pixels = ctx.getImageData(0, 0, c.width, c.height).data
          let painted = 0
          for (let a = 3; a < pixels.length; a += 4) if (pixels[a]) painted++
          return painted
        }
        const before = coverage()
        // Simulate the browser discarding the bitmap and resetting all
        // transforms and clips, then making this same context usable again.
        c.width = c.width
        c.dispatchEvent(new Event('contextrestored'))
        if (!before || coverage() < before * 0.98) missing.push([c.width, c.height])
      }
      return { count: layers.length, missing }
    })
    expect(result.count).toBeGreaterThanOrEqual(8)
    expect(result.missing).toEqual([])
    await expect(page.locator('.status b').first()).toContainText('/ 4')
  })
}

test('a tablet can switch from Low to Very Low and race offline without WebGL', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await disableWebGL(page)
  await page.addInitScript(() => {
    const key = 'strada-gt:v1:driver'
    if (!localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify({ quality: 'Low', track: 'hakone', paint: 6, reduced: false, sound: false }),
      )
    const proto = CanvasRenderingContext2D.prototype
    proto.drawImage = new Proxy(proto.drawImage, {
      apply(draw, ctx, args) {
        const img = args[0]
        if (img instanceof HTMLImageElement && !ctx.canvas.dataset.car && img.src.includes('/gt-driver-')) {
          ctx.canvas.dataset.car = new URL(img.src).pathname.split('/').pop()
        }
        return Reflect.apply(draw, ctx, args)
      },
    })
  })
  await page.goto('./')
  await button(page, 'Settings').tap()
  await expect(selected(page)).toHaveText('Low')
  await button(page, 'Very Low').tap()
  await expect(selected(page)).toHaveText('Very Low')
  await button(page, 'Hood').tap()
  await button(page, 'Done').tap()
  await expect.poll(async () => (await profile(page)).quality).toBe('Very Low')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await button(page, 'Settings').tap()
  await expect(selected(page)).toHaveText('Very Low')
  await button(page, 'Done').tap()
  await button(page, 'Start race').tap()
  await expect(page.locator('.dash')).toBeVisible()
  const canvas = page.locator('.viewport')
  const picture = await canvas.evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!
    const pixels = ctx.getImageData(0, 0, c.width, 1).data
    return { colors: new Set(pixels).size, area: c.width * c.height, aspect: c.width / c.height }
  })
  expect(picture.area).toBeLessThanOrEqual(360000)
  expect(picture.aspect).toBeCloseTo(1024 / 600, 2)
  expect(picture.colors).toBeGreaterThan(16)
  await expect(page.locator('.rear-mirror')).toBeHidden()
  await page.keyboard.down('n')
  await expect(page.locator('.nos-pad')).toHaveAttribute('data-boosting', 'true')
  await expect(page.locator('.rear-mirror.visible canvas')).toBeVisible()
  await expect(canvas).not.toHaveAttribute('data-car')
  await page.keyboard.up('n')
  await button(page, 'Change camera').tap()
  await expect(page.locator('.rear-mirror')).toBeHidden()
  await expect(canvas).toHaveAttribute('data-car', 'gt-driver-6.webp')
  await button(page, 'Change camera').tap()
  await expect.poll(async () => (await profile(page)).camera).toBe('Close')
  // Rotate the device while racing in fullscreen, keeping the window intact.
  const cdp = await context.newCDPSession(page)
  async function rotate(width: number, height: number) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1.5,
      mobile: true,
      screenOrientation: width > height
        ? { angle: 90, type: 'landscapePrimary' }
        : { angle: 0, type: 'portraitPrimary' },
    })
    await expect
      .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width / c.height))
      .toBeCloseTo(width / height, 2)
  }
  await rotate(600, 1024)
  await button(page, 'Pause race').tap()
  await button(page, 'Photo mode').tap()
  await rotate(1024, 600)
  const photo = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.4).length)
  const original = await photo()
  await button(page, 'Rotate right').tap()
  await button(page, 'Zoom in').tap()
  expect(await photo()).not.toBe(original)
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Save photo').tap()])
  expect(download.suggestedFilename()).toBe('Strada-GT-hakone.png')
  await button(page, 'Back to pause menu').tap()
  await button(page, 'Restart race').tap()
  await expect(page.locator('.pedal.nos small')).toHaveText('100%')
  await expect(page.locator('.rear-mirror canvas')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveAttribute('data-tried-webgl', 'yes')
  const assets = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.split('/').pop()!),
  )
  expect(assets.filter((file) => /^world-.*\.js$/.test(file))).toEqual([])
  expect(assets).toContain('gt-cars.webp')
  expect([...new Set(assets.filter((file) => file.startsWith('gt-driver-')))]).toEqual(['gt-driver-6.webp'])
  expect(errors).toEqual([])
})

test('race tips and turn warnings fit their text and keep the road clear', async ({ page }) => {
  await disableWebGL(page)
  await page.addInitScript(() => {
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({ quality: 'Very Low', track: 'riviera', throttle: 'Auto', touch: true, sound: false }),
    )
  })
  await page.goto('./')
  await button(page, 'Start race').tap()
  const tip = page.locator('.auto-help')
  await expect(tip).toBeVisible()
  const bounds = await tip.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const brake = document.querySelector('.pedal.brake')!.getBoundingClientRect()
    return { width: r.width, height: r.height, gap: brake.top - r.bottom }
  })
  expect(bounds.width).toBeLessThan(220)
  expect(bounds.height).toBeLessThan(55)
  expect(bounds.gap).toBeGreaterThan(0)
  await page.keyboard.down('n')
  const warning = page.locator('.announcement .brake-call')
  const box = await warning.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const map = document.querySelector('.minimap')!.getBoundingClientRect()
    return { width: r.width, center: r.x + r.width / 2, left: r.left, mapRight: map.right }
  })
  await page.keyboard.up('n')
  expect(box.width).toBeLessThan(220)
  expect(box.center).toBeCloseTo(page.viewportSize()!.width / 2, 0)
  expect(box.left).toBeGreaterThan(box.mapRight)
})

test('graphics choices fit small screens and a WebGL failure can be retried on Very Low', async ({ page }) => {
  await disableWebGL(page)
  await page.goto('./')
  await button(page, 'Settings').tap()
  await expect(selected(page)).toHaveText('Auto')
  const choices = page.getByRole('group', { name: 'Graphics' }).getByRole('button')
  await expect(choices).toHaveText(['Auto', 'High', 'Low', 'Very Low'])
  for (const [width, height] of [[320, 568], [568, 320]]) {
    await page.setViewportSize({ width, height })
    await button(page, 'Very Low').tap()
    await expect(selected(page)).toHaveText('Very Low')
    const fits = await choices.evaluateAll((buttons) =>
      buttons.every((el) => {
        const r = el.getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth && r.height >= 40
      }),
    )
    expect(fits).toBe(true)
    await button(page, 'Low').tap()
    await expect(selected(page)).toHaveText('Low')
  }
  await button(page, 'Done').tap()
  await button(page, 'Start race').tap()
  await button(page, 'Retry on Very Low').tap()
  await expect(page.locator('.dash')).toBeVisible()
  expect((await profile(page)).quality).toBe('Very Low')
  await expect(page.locator('html')).toHaveAttribute('data-tried-webgl', 'yes')
  const works = await page.locator('.viewport').evaluate((c: HTMLCanvasElement) => !!c.getContext('2d'))
  expect(works).toBe(true)
})
