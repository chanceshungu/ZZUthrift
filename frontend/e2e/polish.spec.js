import { expect, test } from '@playwright/test'

const owner = { id: 7, name: 'Test Coug', email: 'student@wsu.edu', created_at: '2026-10-01T03:00:00' }
// 03:00 UTC on October 1 is still the evening of September 30 in Pullman.
const listings = Array.from({ length: 12 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`,
  description: 'Good shape.', category: 'textbooks', listing_type: 'sell', status: 'available',
  price: 25, images: [], created_at: '2026-10-01T03:00:00', expires_at: '2027-01-29T03:00:00',
}))

const mock = (page, responses = {}) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  const item = listings.find(entry => pathname === `/listings/${entry.id}`)
  return route.fulfill({ json: responses[pathname] ?? item ?? (pathname === '/listings' ? listings : []) })
})
const signedIn = { '/auth/refresh': { token: 'access', user: owner }, '/auth/ws-ticket': { ticket: 'sample' }, '/users/7': owner }

for (const start of ['/', '/#marketplace']) {
  test(`Back returns to the same place in the listings from ${start}`, async ({ page }) => {
    await mock(page)
    await page.goto(start)
    const card = page.locator('.grid .card').nth(9)
    await card.evaluate(node => scrollTo({ top: node.getBoundingClientRect().top + scrollY - 200, behavior: 'instant' }))
    await page.waitForTimeout(200)
    // Measured at the click, ignoring entrance animations, because the page may still be moving before it.
    const top = () => card.evaluate(node => { let y = -scrollY; for (; node; node = node.offsetParent) y += node.offsetTop; return y })
    await card.evaluate(node => node.addEventListener('click', () => {
      let y = -scrollY
      for (let part = node; part; part = part.offsetParent) y += part.offsetTop
      sessionStorage.setItem('clicked', y)
    }, true))
    // A plain mouse click, because locator clicks can scroll the page themselves.
    const box = await card.locator('.card-body').boundingBox()
    await page.mouse.click(box.x + 40, box.y + 12)
    await expect(page.getByRole('heading', { level: 1, name: 'Item 10' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
    await page.goBack()
    // A recently viewed row now sits above the list, but the item stays where it was on screen.
    await expect(page.getByRole('heading', { name: 'Recently viewed' })).toBeAttached()
    const before = await page.evaluate(() => Number(sessionStorage.getItem('clicked')))
    await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(8)
    await page.getByRole('link', { name: 'Wanted', exact: true }).first().click()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  })
}

test('same-page links still jump to their section', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Browse the marketplace' }).click()
  await expect.poll(() => page.locator('#marketplace').evaluate(node => Math.abs(node.getBoundingClientRect().top))).toBeLessThan(120)
})

test('a category photo stays steady under a mouse on its bottom edge', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  const panel = page.locator('.category-panel').nth(2)
  await panel.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const box = await panel.boundingBox()
  await page.evaluate(() => {
    window.leaves = 0
    document.querySelectorAll('.category-panel').forEach(node => node.addEventListener('pointerleave', () => window.leaves++))
  })
  for (let i = 0; i < 15; i++) {
    await page.mouse.move(box.x + 30 + i % 2, box.y + box.height - 3)
    await page.waitForTimeout(80)
  }
  expect(await page.evaluate(() => window.leaves)).toBe(0)
})

test('the theme follows the device until someone picks one', async ({ page }) => {
  await mock(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await page.locator('.nav-actions').getByRole('button', { name: /light|theme/i }).click()
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'light')
})

test('sections that were never scrolled to still print', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await expect(page.locator('#trust')).toHaveClass(/waiting/)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#trust p')).toHaveCSS('opacity', '1')
})

test.describe('in Pullman', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })
  test('dates use local time', async ({ page }) => {
    await mock(page, { ...signedIn, '/notifications': [{ id: 1, title: 'New offer', body: 'Hi', created_at: '2026-10-01T03:00:00' }] })
    await page.goto('/listing/40')
    await expect(page.locator('.detail-meta')).toContainText('Sep 30, 2026')
    await page.goto('/activity')
    await expect(page.locator('.activity-row time')).toHaveText('Sep 30')
    await page.goto('/profile')
    await expect(page.locator('.profile-member-since')).toHaveText('Member since September 2026')
  })
})

test('the download message leaves room above the account buttons', async ({ page }) => {
  await mock(page, signedIn)
  await page.goto('/profile')
  const button = page.getByRole('button', { name: 'Download my data' })
  await button.click()
  const message = await page.getByText('Your data is ready in your downloads.').elementHandle()
  // Both are measured in the same frame, since the page may still be sliding in.
  const gap = await button.evaluate((node, above) => node.getBoundingClientRect().top - above.getBoundingClientRect().bottom, message)
  expect(gap).toBeGreaterThanOrEqual(12)
})
