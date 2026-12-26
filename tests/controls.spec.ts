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

async function phone(p: Page, permission: 'denied' | 'granted') {
  await p.addInitScript((allow) => {
    const state = window as any
    state.permissionRequests = 0
    state.orientationListeners = 0
    Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
      value: async () => {
        state.permissionRequests++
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
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({ sound: false, touch: true, quality: 'Low', throttle: 'Manual' }),
    )
  }, permission)
  await p.goto('./')
  await click(p, 'Settings')
  expect(await p.evaluate(() => (window as any).permissionRequests)).toBe(0)
  expect(await p.evaluate(() => (window as any).orientationListeners)).toBe(0)
  await p.getByRole('switch', { name: /Tilt steering/ }).click()
}
test('motion permission is explicit and a denial leaves arrow controls enabled', async ({ page }) => {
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
  await expect(page.locator('.pedal.held')).toHaveCount(0)
  await motion(page, 0, 8)
  await expect(active(page, 'left')).toHaveCount(1)
  await page.setViewportSize({ width: 844, height: 390 })
  await motion(page, 3, 0, 90)
  await expect(page.locator('.pedal.held')).toHaveCount(0)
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
  await expect(page.locator('.pedal.held')).toHaveCount(1)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await expect(page.locator('.pedal.held')).toHaveCount(0)
  await page.keyboard.down('h')
  await expect(active(page, 'horn')).toHaveCount(1)
  await expect(active(page, 'horn')).toHaveCount(0, { timeout: 5000 })
  await page.keyboard.up('h')
  await click(page, 'Pause race')
  await page.getByRole('switch', { name: /Tilt steering/ }).click()
  await expect.poll(listening).toBe(0)
  await click(page, 'Resume')
  await motion(page, -24, 0, 90)
  await expect(page.locator('.pedal.held')).toHaveCount(0)
  expect(errors).toEqual([])
})
