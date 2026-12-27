import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { extname, resolve, sep } from 'node:path'

test('a second build waits for an explicit update and leaves sibling game caches alone', async ({
  page,
  context,
}) => {
  // Serve two release versions on one private origin using the real dist tree.
  // No changes to the on-disk artifact or the user's browser profile.
  const base = '/strada-gt/'
  const root = resolve('dist')
  const mime: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.webmanifest': 'application/manifest+json',
  }
  let version = 1
  const server = createServer(async (req, res) => {
    const path = new URL(req.url || '/', 'http://localhost').pathname
    const file = resolve(root, path.slice(base.length) || 'index.html')
    if (!path.startsWith(base) || !file.startsWith(root + sep)) {
      res.writeHead(404).end()
      return
    }
    try {
      const bytes = await readFile(file)
      res.setHeader('Content-Type', mime[extname(file)] || 'text/plain')
      res.setHeader('Cache-Control', 'no-cache')
      if (file.endsWith('sw.js'))
        res.end(bytes.toString().replace(/'[a-f0-9]{16}'/, "'test-release-" + version + "'"))
      else if (file.endsWith('index.html'))
        res.end(bytes.toString().replace('<head>', '<head><meta name="release" content="' + version + '">'))
      else res.end(bytes)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected a test port')
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('http://127.0.0.1:' + address.port + base)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.evaluate(async () => {
      const other = await caches.open('strada-gt:/other-game/:1')
      await other.put('/other-game/keep', new Response('kept'))
    })
    const meta = page.locator('meta[name="release"]')
    await expect(meta).toHaveAttribute('content', '1')
    const toolbar = () =>
      page
        .locator('.wordmark,.share,.menu-icons,.menu-icons button:not(.update)')
        .evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().toJSON()))
    const positions = await toolbar()
    version = 2
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      await reg.update()
    })
    const button = page.getByRole('button', { name: 'Update Strada GT' })
    await expect(button).toBeInViewport({ ratio: 1 })
    expect(await toolbar()).toEqual(positions)
    await expect(meta).toHaveAttribute('content', '1')
    await button.click()
    await expect(meta).toHaveAttribute('content', '2')
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Start race' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible()
    expect(await toolbar()).toEqual(positions)
    await expect(meta).toHaveAttribute('content', '2')
    const keys = await page.evaluate(() => caches.keys())
    expect(keys).toContain('strada-gt:/other-game/:1')
    expect(keys.filter((x) => x.startsWith('strada-gt:/strada-gt/:'))).toEqual([
      'strada-gt:/strada-gt/:test-release-2',
    ])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
  }
})
