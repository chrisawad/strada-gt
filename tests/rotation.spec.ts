import { expect, test, type Page } from '@playwright/test'

test.use({ isMobile: true, hasTouch: true, viewport: { width: 844, height: 390 } })

const pose = (page: Page, beta: number, gamma: number) =>
  page.evaluate(([beta, gamma]) => {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta, gamma }))
  }, [beta, gamma])

async function start(page: Page, support: 'lock' | 'reject' | 'absent') {
  const cdp = await page.context().newCDPSession(page)
  const rotate = (angle: 0 | 90 | 270) =>
    cdp.send('Emulation.setDeviceMetricsOverride', {
      width: angle ? 844 : 390,
      height: angle ? 390 : 844,
      deviceScaleFactor: 1,
      mobile: true,
      screenOrientation: {
        angle,
        type: angle === 0 ? 'portraitPrimary' : angle === 90 ? 'landscapePrimary' : 'landscapeSecondary',
      },
    })
  await page.addInitScript((support) => {
    // Model a phone that delivers motion directly, without a permission prompt.
    Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', { value: undefined })
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({ touch: true, tiltDrift: true, sound: false, quality: 'Low', throttle: 'Manual' }),
    )
    const calls: string[] = []
    Object.assign(window, { calls })
    const lock = async (mode: string) => {
      calls.push(mode)
      if (support === 'reject') throw new DOMException('Fullscreen required', 'SecurityError')
    }
    Object.defineProperties(screen.orientation, {
      lock: { value: support === 'absent' ? undefined : lock },
      unlock: { value: () => calls.push('unlock') },
    })
  }, support)
  await page.goto('./')
  const history = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  expect(await history()).toEqual([])
  await page.getByRole('button', { name: 'Start race' }).click()
  await expect(page.locator('.dash')).toBeVisible()
  return { rotate, history }
}

test('the landscape lock waits for a deliberate turn, respects portrait and releases on pause', async ({ page }) => {
  const { rotate, history } = await start(page, 'lock')
  await rotate(0)
  await pose(page, 60, 0)
  expect(await history()).toEqual([])
  await rotate(90)
  await pose(page, 0, -60)
  expect(await history()).toEqual(['landscape'])
  // A momentary excursion to vertical or holding a drift must not unlock.
  await pose(page, 84, -12)
  await pose(page, 48, -41)
  await expect(page.locator('.steer-zone.right.held')).toHaveCount(1)
  await page.waitForTimeout(550)
  expect(await history()).toEqual(['landscape'])
  await pose(page, 87, -5)
  expect(await history()).toEqual(['landscape'])
  await expect.poll(history).toEqual(['landscape', 'unlock'])
  await pose(page, 89, 0)
  await rotate(0)
  await pose(page, 83, 0)
  await expect(page.locator('.steer-zone.held')).toHaveCount(0)
  expect(await history()).toEqual(['landscape', 'unlock'])
  await rotate(270)
  await pose(page, 0, 60)
  await expect.poll(history).toEqual(['landscape', 'unlock', 'landscape'])
  await page.getByRole('button', { name: 'Pause race' }).click()
  await expect.poll(history).toEqual(['landscape', 'unlock', 'landscape', 'unlock'])
  const option = page.getByRole('switch', { name: /Hold landscape/ })
  await expect(option).toHaveAttribute('aria-checked', 'true')
  await option.click()
  await page.getByRole('button', { name: 'Resume' }).click()
  await pose(page, 0, 60)
  await pose(page, -20, 58)
  await expect(page.locator('.steer-zone.right.held')).toHaveCount(1)
  expect(await history()).toEqual(['landscape', 'unlock', 'landscape', 'unlock'])
})

for (const angle of [90, 270] as const) {
  test('steering, pedals and the HUD stay in landscape during an early OS flip from ' + angle, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const { rotate, history } = await start(page, angle === 90 ? 'reject' : 'absent')
    const sign = angle === 90 ? 1 : -1
    await rotate(angle)
    await pose(page, 0, -sign * 60)
    await pose(page, sign * 55, -sign * 40)
    await expect(page.locator('.steer-zone.right.held')).toHaveCount(1)
    const layout = () =>
      page.locator('.viewport, .race-top, .rear-mirror, .dial, .pedal, .steer-zone').evaluateAll((nodes) =>
        nodes.map((n) => [n.clientWidth, n.clientHeight, (n as HTMLElement).offsetLeft, (n as HTMLElement).offsetTop]),
      )
    const before = await layout()
    await rotate(0)
    await pose(page, sign * 58, -sign * 36)
    const surface = page.locator('.race')
    await expect(surface).toHaveAttribute('data-turn', angle === 90 ? 'right' : 'left')
    await expect.poll(layout).toEqual(before)
    await expect(page.locator('.steer-zone.right.held')).toHaveCount(1)
    await page.mouse.move(195, sign > 0 ? 155 : 689)
    await page.mouse.down()
    await expect(page.locator('.steer-zone.left.held')).toHaveCount(1)
    await page.mouse.up()
    const pedal = (await page.locator('.pedal.brake').boundingBox())!
    await page.mouse.move(pedal.x + pedal.width / 2, pedal.y + pedal.height / 2)
    await page.mouse.down()
    await expect(page.locator('.pedal.brake.held')).toHaveCount(1)
    await page.mouse.up()
    await rotate(angle)
    await pose(page, 0, -sign * 60)
    await expect(surface).not.toHaveAttribute('data-turn')
    await expect(page.locator('.held')).toHaveCount(0)
    await rotate(0)
    await pose(page, sign * 52, -sign * 43)
    await expect(surface).toHaveAttribute('data-turn')
    await pose(page, 86, 0)
    await expect(surface).not.toHaveAttribute('data-turn')
    await pose(page, 60, 0)
    await expect(page.locator('.viewport')).toHaveCSS('width', '390px')
    await expect(page.locator('.held')).toHaveCount(0)
    expect(await history()).toEqual(angle === 90 ? ['landscape'] : [])
    expect(errors).toEqual([])
  })
}
