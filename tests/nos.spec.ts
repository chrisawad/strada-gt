import { expect, test, type Page } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const remaining = (p: Page) =>
  p.locator('.pedal.nos small').evaluate((el) => parseInt(el.textContent!) || 0)
const boosting = (p: Page, on: boolean) =>
  expect(p.locator('.nos-pad')).toHaveAttribute('data-boosting', String(on))

test.use({ hasTouch: true, viewport: { width: 844, height: 390 }, isMobile: true })

async function start(page: Page, manual: boolean) {
  await page.addInitScript((manual) => {
    localStorage.setItem(
      'strada-gt:v1:driver',
      JSON.stringify({
        mode: 'Time trial',
        touch: true,
        quality: 'Low',
        sound: false,
        throttle: manual ? 'Manual' : 'Auto',
      }),
    )
  }, manual)
  await page.goto('./')
  await button(page, 'Start trial').click()
  await expect(button(page, 'NOS boost')).toBeVisible()
  expect(await remaining(page)).toBe(100)
}

test('NOS works with a steering thumb, stops on brake, cancel and pause, and saves the rest', async ({
  page,
}) => {
  await start(page, true)
  const touch = await page.context().newCDPSession(page)
  async function at(id: number, name: string) {
    const b = (await button(page, name).boundingBox())!
    return { id, x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const nos = await at(1, 'NOS boost')
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [nos] })
  await boosting(page, true)
  await expect.poll(() => remaining(page)).toBeLessThan(95)
  await expect(page.locator('.dial.injecting')).toBeVisible()
  await expect.poll(() => page.locator('.dial strong').textContent()).not.toBe('0')
  await expect(page.locator('.steer-zone.held')).toHaveCount(0)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [nos, await at(2, 'Steer right')],
  })
  await expect(page.locator('.steer-zone.right.held')).toHaveCount(1)
  await boosting(page, true)
  await page.keyboard.down('ArrowDown')
  await boosting(page, false)
  const first = await remaining(page)
  await expect(page.locator('.dial.injecting')).toHaveCount(0)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await page.keyboard.up('ArrowDown')
  await expect(page.locator('[data-pedal].held')).toHaveCount(0)
  const time = await page.locator('.timing b').textContent()
  await expect(page.locator('.timing b')).not.toHaveText(time!)
  expect(await remaining(page)).toBe(first)
  await page.keyboard.down('n')
  await expect.poll(() => remaining(page)).toBeLessThan(first)
  await page.keyboard.press('Escape')
  await page.keyboard.up('n')
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible()
  await boosting(page, false)
  const second = await remaining(page)
  expect(second).toBeGreaterThan(0)
  await button(page, 'Resume').click()
  const resumed = await page.locator('.timing b').textContent()
  await expect(page.locator('.timing b')).not.toHaveText(resumed!)
  expect(await remaining(page)).toBe(second)
  await boosting(page, false)
})

test('right bumper and Shift share one finite bottle, and a new race starts full', async ({ page }) => {
  await page.addInitScript(() => {
    const rb = { value: 0 }
    const buttons = Array.from({ length: 6 }, (_, i) => i === 5 ? rb : { value: 0 })
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{ mapping: 'standard', axes: [0], buttons }],
    })
    ;(window as any).holdRB = (held: boolean) => (rb.value = held ? 1 : 0)
  })
  await start(page, false)
  await page.evaluate(() => (window as any).holdRB(true))
  await boosting(page, true)
  await expect.poll(() => remaining(page)).toBeLessThan(97)
  await page.evaluate(() => (window as any).holdRB(false))
  await boosting(page, false)
  expect(await remaining(page)).toBeGreaterThan(0)
  await page.keyboard.down('Shift')
  await boosting(page, true)
  await expect(button(page, 'NOS boost')).toHaveAttribute('aria-disabled', 'true', { timeout: 45000 })
  await boosting(page, false)
  await expect(page.locator('.pedal.nos small')).toHaveText('Empty')
  await page.keyboard.up('Shift')
  await page.keyboard.down('n')
  await expect(page.locator('.pedal.nos.held')).toHaveCount(1)
  await boosting(page, false)
  expect(await remaining(page)).toBe(0)
  await page.keyboard.up('n')
  await button(page, 'Pause race').click()
  await button(page, 'Restart race').click()
  await expect(page.locator('.pedal.nos small')).toHaveText('100%')
  await expect(button(page, 'NOS boost')).toBeEnabled()
  await boosting(page, false)
})
