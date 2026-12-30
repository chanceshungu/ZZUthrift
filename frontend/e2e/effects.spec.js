import { expect, test } from '@playwright/test'

const listings = Array.from({ length: 16 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`,
  description: 'Good shape.', category: 'textbooks', listing_type: 'sell', status: 'available',
  price: 10, images: [], created_at: '2026-10-01T03:00:00',
}))
test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route =>
  route.fulfill({ json: new URL(route.request().url()).pathname === '/listings' ? listings : [] })))

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the sun turns into a moon with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion, colorScheme: 'light' })
    await page.goto('/')
    // The page records the start itself, so a slow computer cannot miss the animation.
    await page.getByRole('button', { name: 'Switch to dark mode' }).evaluate(node => {
      window.moved = false
      node.addEventListener('transitionrun', () => { window.moved = true })
    })
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    const button = page.getByRole('button', { name: 'Switch to light mode' })
    await expect(button).toBeVisible()
    await expect.poll(() => button.evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0)
    expect(await page.evaluate(() => window.moved)).toBe(reducedMotion === 'no-preference')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  })

  test(`checkboxes fill and draw their check with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/register')
    const box = page.getByLabel(/I am 18 years/)
    const parts = await box.evaluate(node => {
      node.click()
      return node.getAnimations({ subtree: true }).map(animation => animation.effect.pseudoElement)
    })
    if (reducedMotion === 'reduce') expect(parts).toEqual([])
    else expect(parts).toEqual(expect.arrayContaining(['::before', '::after']))
    await expect(box).toBeChecked()
    await expect.poll(() => box.evaluate(node => getComputedStyle(node, '::after').backgroundSize)).toBe('100% 100%')
    await box.press('Space')
    await expect(box).not.toBeChecked()
    await expect.poll(() => box.evaluate(node => getComputedStyle(node, '::after').backgroundSize)).toBe('0px 100%')
  })

  test(`items fade at the edges with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')
    const photos = page.locator('.grid .card-media')
    await expect(photos).toHaveCount(16)
    await page.waitForTimeout(1200)
    // The first row is nearly under the header, the second is in the middle.
    await photos.first().evaluate(node => scrollTo({ top: node.getBoundingClientRect().bottom + scrollY - 110, behavior: 'instant' }))
    const opacity = index => photos.nth(index).evaluate(node => Number(getComputedStyle(node).opacity))
    // Until the next frame is drawn, every item still looks the way it did before the jump.
    await expect.poll(() => opacity(4)).toBe(1)
    if (reducedMotion === 'reduce') expect(await opacity(0)).toBe(1)
    else await expect.poll(() => opacity(0)).toBeLessThan(.6)
  })
}
