import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
const motion = (p: Page, beta: number, gamma: number, angle = 0) =>
  p.evaluate(
    ([beta, gamma, angle]) => {
      Object.defineProperty(screen.orientation, 'angle', { configurable: true, value: angle })
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta, gamma }))
    },
    [beta, gamma, angle],
  )
const active = (p: Page, button: string) => p.locator('[data-pedal="' + button + '"].held')

// Chrome only lets the test runner resize a regular window.
async function allowRotation(page: Page) {
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await page.evaluate(() => document.exitFullscreen())
}

async function motionGate(p: Page, permission: 'denied' | 'granted' | 'pending') {
  await p.addInitScript((allow) => {
    const state = window as any
    state.permissionRequests = 0
    state.orientationListeners = 0
    Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
      value: async () => {
        state.permissionRequests++
        if (allow === 'pending')
          return new Promise((resolve) => {
            state.grantMotion = () => resolve('granted')
          })
        return allow
      },
    })
    const add = window.addEventListener.bind(window),
      remove = window.removeEventListener.bind(window)
    window.addEventListener = ((event: string, ...args: unknown[]) => {
      if (event === 'deviceorientation') state.orientationListeners++
      return Reflect.apply(add, window, [event, ...args])
    }) as typeof window.addEventListener
    window.removeEventListener = ((event: string, ...args: unknown[]) => {
      if (event === 'deviceorientation')
        state.orientationListeners = Math.max(0, state.orientationListeners - 1)
      return Reflect.apply(remove, window, [event, ...args])
    }) as typeof window.removeEventListener
  }, permission)
}

async function phone(p: Page, permission: 'denied' | 'granted') {
  await motionGate(p, permission)
  await p.addInitScript(() =>
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({ sound: false, touch: true, tilt: false, quality: 'Low', throttle: 'Manual', units: 'km/h' }),
    ),
  )
  await p.goto('./')
  await click(p, 'Settings')
  expect(await p.evaluate(() => (window as any).permissionRequests)).toBe(0)
  expect(await p.evaluate(() => (window as any).orientationListeners)).toBe(0)
  await p.getByRole('switch', { name: /Tilt steering/ }).click()
}

test('a new touch driver gets tilt, Hood and Auto, and changed choices survive a reload', async ({ page }) => {
  await motionGate(page, 'granted')
  await page.goto('./')
  await click(page, 'Settings')
  const steering = page.getByRole('switch', { name: /Tilt steering/ })
  const selected = (name: string) => page.getByRole('group', { name }).locator('[aria-pressed=true]')
  await expect(steering).toHaveAttribute('aria-checked', 'true')
  await expect(selected('Camera')).toHaveText('Hood')
  await expect(selected('Graphics')).toHaveText('Auto')
  await expect(selected('Acceleration')).toHaveText('Auto')
  await expect(selected('Speed')).toHaveText('mph')
  expect(await page.evaluate(() => (window as any).permissionRequests)).toBe(0)
  await click(page, 'Allow motion access')
  await expect.poll(() => page.evaluate(() => (window as any).orientationListeners)).toBe(1)
  await motion(page, 0, 0)
  await expect(selected('Tilt sensitivity')).toHaveText('Normal')
  await expect(page.getByRole('switch', { name: /Tilt to drift/ })).toContainText('28 mph')
  await expect(page.getByRole('switch', { name: /Hold landscape/ })).toHaveAttribute('aria-checked', 'true')
  await steering.click()
  await click(page, 'Chase')
  await click(page, 'Very Low')
  await click(page, 'Done')
  await page.reload()
  await click(page, 'Settings')
  await expect(steering).toHaveAttribute('aria-checked', 'false')
  await expect(selected('Camera')).toHaveText('Chase')
  await expect(selected('Graphics')).toHaveText('Very Low')
  await click(page, 'Done')
  await click(page, 'Start race')
  await expect(page.locator('.dash')).toBeVisible()
  expect(await page.evaluate(() => (window as any).permissionRequests)).toBe(0)
})

test('default tilt asks once on Start and works without opening Settings', async ({ page }) => {
  await motionGate(page, 'pending')
  await page.goto('./')
  const requests = () => page.evaluate(() => (window as any).permissionRequests)
  expect(await requests()).toBe(0)
  await click(page, 'Start race')
  await click(page, 'Start race')
  await expect(page.locator('.race')).toHaveCount(0)
  expect(await requests()).toBe(1)
  await page.evaluate(() => (window as any).grantMotion())
  await expect(page.locator('.dash')).toBeVisible()
  expect(await requests()).toBe(1)
  await motion(page, 0, 0)
  await motion(page, 0, 17)
  await expect(active(page, 'right')).toHaveCount(1)
  await click(page, 'Pause race')
  await click(page, 'Restart race')
  await expect(page.locator('.dash')).toBeVisible()
  expect(await requests()).toBe(1)
})

test('declining motion at first start keeps the race playable by touch', async ({ page }) => {
  await motionGate(page, 'denied')
  await page.goto('./')
  await click(page, 'Settings')
  await expect(page.getByRole('button', { name: 'Allow motion access' })).toBeVisible()
  expect(await page.evaluate(() => (window as any).permissionRequests)).toBe(0)
  await click(page, 'Done')
  await click(page, 'Start race')
  await expect(page.locator('.dash')).toBeVisible()
  expect(await page.evaluate(() => (window as any).permissionRequests)).toBe(1)
  expect(await page.evaluate(() => (window as any).orientationListeners)).toBe(0)
  await page.mouse.move(60, 300)
  await page.mouse.down()
  await expect(active(page, 'left')).toHaveCount(1)
  await page.mouse.up()
  await click(page, 'Pause race')
  await expect(page.getByRole('switch', { name: /Tilt steering/ })).toHaveAttribute('aria-checked', 'false')
})

test('touch devices without orientation support default to tap steering', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'DeviceOrientationEvent', { value: undefined }))
  await page.goto('./')
  await click(page, 'Settings')
  await expect(page.getByRole('switch', { name: /Tilt steering/ })).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('switch', { name: /Touch controls/ })).toHaveAttribute('aria-checked', 'true')
})

test('motion permission is explicit and a denial leaves screen steering enabled', async ({ page }) => {
  await phone(page, 'denied')
  await expect(page.getByText(/Motion access was denied/)).toBeVisible()
  await expect(page.getByRole('switch', { name: /Tilt steering/ })).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('switch', { name: /Touch controls/ })).toHaveAttribute('aria-checked', 'true')
  expect(await page.evaluate(() => (window as any).orientationListeners)).toBe(0)
})
test('tilt calibration, screen rotation, thumb override and sliding across controls', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await phone(page, 'granted')
  const listening = () => page.evaluate(() => (window as any).orientationListeners)
  await expect.poll(listening).toBe(1)
  await motion(page, 0, 7)
  await click(page, 'Quick')
  await motion(page, 0, 22)
  const marker = () => page.locator('.tilt-line span').evaluate((e) => e.style.left)
  await expect.poll(marker).toBe('98%')
  await click(page, 'Center steering')
  await expect.poll(marker).toBe('50%')
  expect(await page.evaluate(() => (window as any).permissionRequests)).toBe(1)
  await click(page, 'Done')
  await expect.poll(listening).toBe(0)
  await click(page, 'Start race')
  await expect(page.locator('.dash')).toBeVisible()
  await expect.poll(listening).toBe(1)
  await motion(page, 0, 22)
  await expect(page.locator('[data-pedal].held')).toHaveCount(0)
  await motion(page, 0, 8)
  await expect(active(page, 'left')).toHaveCount(1)
  await allowRotation(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await motion(page, 3, 0, 90)
  await expect(page.locator('[data-pedal].held')).toHaveCount(0)
  await motion(page, 20, 0, 90)
  await expect(active(page, 'right')).toHaveCount(1)
  const touch = await page.context().newCDPSession(page)
  const point = async (id: number, name: string) => {
    const rect = (await page.locator('[data-pedal="' + name + '"]').boundingBox())!
    return { id, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [await point(1, 'left'), await point(2, 'handbrake'), await point(3, 'gas')],
  })
  await expect(active(page, 'left')).toHaveCount(1)
  await expect(active(page, 'right')).toHaveCount(0)
  await expect(active(page, 'handbrake')).toHaveCount(1)
  await expect(active(page, 'gas')).toHaveCount(1)
  await motion(page, 3, 0, 90)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [await point(1, 'right'), await point(2, 'brake'), await point(3, 'gas')],
  })
  await expect(active(page, 'handbrake')).toHaveCount(0)
  await expect(active(page, 'left')).toHaveCount(0)
  await expect(active(page, 'right')).toHaveCount(1)
  await expect(active(page, 'brake')).toHaveCount(1)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ id: 1, x: 375, y: 190 }, { id: 2, x: 455, y: 190 }, await point(3, 'gas')],
  })
  // Crossing the center turns left. The brake finger moved off the pedals
  // onto the right half and should release without becoming a steering finger.
  await expect(active(page, 'left')).toHaveCount(1)
  await expect(active(page, 'right')).toHaveCount(0)
  await expect(active(page, 'brake')).toHaveCount(0)
  await expect(active(page, 'gas')).toHaveCount(1)
  await expect(page.locator('[data-pedal].held')).toHaveCount(2)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await expect(page.locator('[data-pedal].held')).toHaveCount(0)
  await page.keyboard.down('h')
  await expect(active(page, 'horn')).toHaveCount(1)
  await expect(active(page, 'horn')).toHaveCount(0, { timeout: 5000 })
  await page.keyboard.up('h')
  await click(page, 'Pause race')
  await page.getByRole('switch', { name: /Tilt steering/ }).click()
  await expect.poll(listening).toBe(0)
  await click(page, 'Resume')
  await motion(page, -24, 0, 90)
  await expect(page.locator('[data-pedal].held')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the full race surface steers by click, hold and swipe without capturing pedals or menus', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() =>
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({ touch: true, sound: false, throttle: 'Auto', quality: 'Low' }),
    ),
  )
  await page.goto('./')
  await click(page, 'Start race')
  await expect(page.locator('.dash')).toBeVisible()
  await expect(page.locator('.pedals [data-pedal="left"], .pedals [data-pedal="right"]')).toHaveCount(0)
  const zones = page.locator('.steer-zone')
  await expect(zones).toHaveCount(2)
  await allowRotation(page)
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [564, 564],
    [496, 284],
    [568, 320],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect
      .poll(() =>
        zones.evaluateAll((nodes) =>
          nodes.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect()
            return [x, y, width, height]
          }),
        ),
      )
      .toEqual([
        [0, 0, width / 2, height],
        [width / 2, 0, width / 2, height],
      ])
    const dial = page.locator('.dial')
    const box = (await dial.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(90)
    expect(box.height).toBeCloseTo(box.width)
    expect(box.y + box.height).toBeLessThan(height)
    expect(box.x + box.width).toBeLessThan(width)
    expect(box.x).toBeGreaterThan(0)
    expect(box.y).toBeGreaterThan(0)
    await expect(dial.locator('.unit')).toHaveText('mph')
    await expect(dial.locator('text').last()).toHaveText('200')
    expect(
      await dial.evaluate((el) => {
        const b = el.getBoundingClientRect()
        return [...document.querySelectorAll('.pedal, .minimap')].every((control) => {
          const c = control.getBoundingClientRect()
          return b.bottom <= c.top || b.top >= c.bottom || b.left >= c.right || b.right <= c.left
        })
      }),
    ).toBe(true)
    // The instrument is glass over the steering surface, even at the hub.
    await page.mouse.move(box.x + box.width / 2 - 1, box.y + box.height / 2)
    await page.mouse.down()
    await expect(active(page, 'left')).toHaveCount(1)
    await page.mouse.move(width * 0.72, height * 0.45)
    await expect(active(page, 'right')).toHaveCount(1)
    await expect(active(page, 'left')).toHaveCount(0)
    await page.mouse.up()
    await expect(page.locator('.steer-zone.held')).toHaveCount(0)
  }
  // Observe across frames so even a click shorter than one frame must register.
  await page.evaluate(() => {
    const race = document.querySelector<HTMLElement>('.steer-zones')!
    new MutationObserver(() => {
      const el = race.querySelector<HTMLElement>('.held')
      if (el) race.dataset.last = el.dataset.pedal
    }).observe(race, { attributes: true, attributeFilter: ['class'], subtree: true })
  })
  const area = page.locator('.steer-zones')
  await page.touchscreen.tap(180, 345)
  await expect(area).toHaveAttribute('data-last', 'left')
  await expect(page.locator('.steer-zone.held')).toHaveCount(0)
  await page.mouse.click(685, 165)
  await expect(area).toHaveAttribute('data-last', 'right')
  await expect(page.locator('.steer-zone.held')).toHaveCount(0)
  await area.evaluate((el) => el.removeAttribute('data-last'))
  for (const name of ['Horn', 'Drift with handbrake', 'Brake', 'Change camera', 'Pause race']) {
    await click(page, name)
  }
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible()
  await click(page, 'Resume')
  await expect(page.locator('.steer-zone.held')).toHaveCount(0)
  await expect(area).not.toHaveAttribute('data-last', /.+/)
  expect(errors).toEqual([])
})

test('optional tilt drifting leaves normal turns alone and Brake cancels a deep tilt', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await phone(page, 'granted')
  await motion(page, 0, 0)
  const assist = page.getByRole('switch', { name: /Tilt to drift/ })
  await expect(assist).toHaveAttribute('aria-checked', 'false')
  await assist.click()
  await motion(page, 0, 35)
  await expect(page.locator('.tilt-line.drift-range .at-limit')).toHaveCount(0)
  await motion(page, 0, 42)
  await expect(page.locator('.tilt-line.drift-range .at-limit')).toHaveCount(1)
  await motion(page, 0, 0)
  await expect(page.locator('.tilt-line .at-limit')).toHaveCount(0)
  await page
    .locator('fieldset')
    .filter({ hasText: 'Acceleration' })
    .getByRole('button', { name: 'Auto' })
    .click()
  await click(page, 'Done')
  await click(page, 'Start race')
  await expect(page.locator('.dash')).toBeVisible()
  // Position the pointer while the car is going straight. Waiting on
  // WebGL layout with the wheel at full lock can leave the car against
  // the barrier, below the minimum speed required to start a drift.
  const brake = await page.getByRole('button', { name: 'Brake', exact: true }).boundingBox()
  await page.mouse.move(brake!.x + brake!.width / 2, brake!.y + brake!.height / 2)
  await motion(page, 0, 0)
  await expect.poll(async () => Number(await page.locator('.dial strong').textContent())).toBeGreaterThan(62)
  await motion(page, 0, 35)
  await expect(active(page, 'right')).toHaveCount(1)
  await expect(active(page, 'handbrake')).toHaveCount(0)
  await motion(page, 0, 0)
  await expect(active(page, 'right')).toHaveCount(0)
  await expect.poll(async () => Number(await page.locator('.dial strong').textContent())).toBeGreaterThan(62)
  await motion(page, 0, 43)
  await expect(active(page, 'handbrake')).toHaveCount(1)
  await page.mouse.down()
  await expect(active(page, 'brake')).toHaveCount(1)
  await expect(active(page, 'handbrake')).toHaveCount(0)
  await expect.poll(async () => Number(await page.locator('.dial strong').textContent())).toBe(0)
  await page.mouse.up()
  await expect(active(page, 'brake')).toHaveCount(0)
  // Confirm acceleration resumes even with the phone tilted, then straighten
  // up to gain speed without holding the car against the outside barrier.
  await expect.poll(async () => Number(await page.locator('.dial strong').textContent())).toBeGreaterThan(5)
  await expect(active(page, 'handbrake')).toHaveCount(0)
  await motion(page, 0, 0)
  await expect(active(page, 'right')).toHaveCount(0)
  await expect.poll(async () => Number(await page.locator('.dial strong').textContent())).toBeGreaterThan(56)
  await motion(page, 0, -43)
  await expect(active(page, 'handbrake')).toHaveCount(1)
  await motion(page, 0, -20)
  await expect(active(page, 'handbrake')).toHaveCount(0)
  await click(page, 'Pause race')
  await expect(assist).toHaveAttribute('aria-checked', 'true')
  await assist.click()
  await expect(assist).toHaveAttribute('aria-checked', 'false')
  await click(page, 'Resume')
  await motion(page, 0, -46)
  await expect(active(page, 'left')).toHaveCount(1)
  await expect(active(page, 'handbrake')).toHaveCount(0)
  expect(errors).toEqual([])
})
