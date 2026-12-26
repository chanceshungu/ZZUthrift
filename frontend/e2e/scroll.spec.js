import { expect, test } from '@playwright/test'

const listings = Array.from({ length: 12 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`,
  category: 'textbooks', listing_type: 'sell', status: 'available', price: 10, images: [], created_at: '2026-10-01T03:00:00',
}))
test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route =>
  route.fulfill({ json: new URL(route.request().url()).pathname === '/listings' ? listings : [] })))

const scrollBy = (page, top) => page.evaluate(value => window.scrollBy({ top: value, behavior: 'instant' }), top)
const headerBottom = page => page.locator('.masthead').evaluate(node => Math.round(node.getBoundingClientRect().bottom))

for (const reducedMotion of ['no-preference', 'reduce']) {
  test.describe(`motion set to ${reducedMotion}`, () => {
    const moves = reducedMotion === 'no-preference'
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion })
      await page.goto('/')
      await expect(page.locator('.grid .card')).toHaveCount(12)
    })

    test('the header leaves on the way down and returns on the way up or for the keyboard', async ({ page }) => {
      for (let step = 0; step < 4; step++) { await scrollBy(page, 150); await page.waitForTimeout(40) }
      if (!moves) {
        await page.waitForTimeout(300)
        expect(await headerBottom(page)).toBe(48)
        return
      }
      await expect.poll(() => headerBottom(page)).toBeLessThanOrEqual(0)
      await scrollBy(page, -60)
      await expect.poll(() => headerBottom(page)).toBe(48)
      await scrollBy(page, 150)
      await expect.poll(() => headerBottom(page)).toBeLessThanOrEqual(0)
      await page.getByRole('button', { name: 'Open search' }).focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect.poll(() => headerBottom(page)).toBe(48)
    })

    test('the home photo pulls in while the marketplace covers it', async ({ page }) => {
      const width = () => page.locator('.hero').evaluate(node => Math.round(node.getBoundingClientRect().width))
      const full = await width()
      await scrollBy(page, 420)
      if (!moves) { expect(await width()).toBe(full); return }
      await expect.poll(width).toBeLessThan(full - 20)
      // Whatever is drawn just under the marketplace's top edge belongs to the marketplace.
      expect(await page.evaluate(() => {
        const band = document.querySelector('.market-band')
        return band.contains(document.elementFromPoint(innerWidth / 2, band.getBoundingClientRect().top + 4))
      })).toBe(true)
      // Other changes redraw the big photo on every frame, which makes scrolling stutter.
      const changed = await page.locator('.hero').evaluate(node => node.getAnimations({ subtree: true })
        .filter(item => item.timeline !== document.timeline)
        .flatMap(item => item.effect.getKeyframes()).flatMap(Object.keys))
      expect(changed).toContain('scale')
      expect(changed.filter(name => !['scale', 'translate', 'opacity', 'offset', 'computedOffset', 'easing', 'composite'].includes(name))).toEqual([])
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
      await expect.poll(width).toBe(full)
    })

    test('the line at the top follows the page', async ({ page }) => {
      const filled = () => page.locator('.scroll-progress').evaluate(node => node.getBoundingClientRect().width / innerWidth)
      expect(await filled()).toBe(0)
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      if (moves) await expect.poll(filled).toBeGreaterThan(.98)
      else expect(await filled()).toBe(0)
    })
  })
}

for (const [width, height] of [[1366, 768], [390, 844], [1920, 1440]]) {
  test(`every section headline is fully lit once it can be read at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.locator('.grid .card')).toHaveCount(12)
    const faded = id => page.locator(`#${id} .lit-word`).evaluateAll(nodes => nodes.map(node => Number(getComputedStyle(node).opacity)).filter(value => value < 1).length)
    await expect(page.getByRole('heading', { name: 'How it works' })).toHaveAccessibleName('How it works')
    expect(await faded('how-it-works')).toBe(3)
    for (const id of ['how-it-works', 'safety', 'campus-map', 'trust']) {
      // Its middle at the middle of the screen, or as close as the page end allows.
      await page.locator(`#${id} h2`).evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await expect.poll(() => faded(id)).toBe(0)
    }
  })
}
