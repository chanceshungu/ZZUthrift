import { expect, test } from '@playwright/test'

const listings = Array.from({ length: 12 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`,
  category: 'textbooks', listing_type: 'sell', status: 'available', price: 10, images: [], created_at: '2026-10-01T03:00:00',
}))
test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  return route.fulfill(pathname === '/auth/refresh' ? { status: 401, json: {} } : { json: pathname === '/listings' ? listings : [] })
}))
const scrollBy = (page, top) => page.evaluate(value => window.scrollBy({ top: value, behavior: 'instant' }), top)

for (const [width, height] of [[320, 568], [390, 664], [768, 1024], [1280, 800]]) {
  test(`creating an account is one tap from the header at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const header = page.getByRole('banner')
    const join = header.getByRole('link', { name: width < 761 ? 'Sign up' : 'Create account' })
    await expect(join).toBeInViewport({ ratio: 1 })
    const [mark, button] = await Promise.all([header.locator('.wordmark').boundingBox(), join.boundingBox()])
    expect(button.x).toBeGreaterThanOrEqual(mark.x + mark.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width > 760) await expect(header.getByRole('link', { name: 'Log in' })).toBeVisible()
    await join.click()
    await expect(page).toHaveURL(/\/register$/)
  })
}

test('the home photo offers an account to visitors', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.hero').getByRole('link', { name: 'Create account' })).toHaveAttribute('href', '/register')
})

test('the home photo scrolls away without changing', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.grid .card')).toHaveCount(12)
  await scrollBy(page, 400)
  const following = await page.locator('.hero').evaluate(node =>
    node.getAnimations({ subtree: true }).filter(item => item.timeline !== document.timeline).length)
  expect(following).toBe(0)
  const gap = await page.evaluate(() =>
    document.querySelector('.market-band').getBoundingClientRect().top - document.querySelector('.hero').getBoundingClientRect().bottom)
  expect(Math.abs(gap)).toBeLessThan(1)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true })

  test('nothing fades, shrinks or leaves while scrolling', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.grid .card')).toHaveCount(12)
    expect(await page.evaluate(() => document.getAnimations().filter(item => item.timeline !== document.timeline).length)).toBe(0)
    expect(await page.locator('.info-band .container > *, .steps li').evaluateAll(nodes =>
      nodes.filter(node => getComputedStyle(node).opacity !== '1').length)).toBe(0)
    for (let step = 0; step < 5; step++) { await scrollBy(page, 150); await page.waitForTimeout(60) }
    await page.waitForTimeout(400)
    expect((await page.locator('.masthead').boundingBox()).y).toBe(0)
  })

  test('both home buttons are above the bottom bar', async ({ page }) => {
    await page.goto('/')
    const bar = await page.locator('.bottom-nav').boundingBox()
    await expect.poll(async () => {
      const last = await page.locator('.hero-actions a').last().boundingBox()
      return bar.y - last.y - last.height
    }).toBeGreaterThanOrEqual(8)
  })
})
