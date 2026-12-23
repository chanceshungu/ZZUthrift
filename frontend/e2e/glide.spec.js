import { expect, test } from '@playwright/test'

const listings = Array.from({ length: 14 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`,
  description: 'Good shape.', category: 'textbooks', listing_type: index % 2 ? 'sell' : 'trade', status: 'available',
  price: 100 - index, images: [], created_at: '2026-10-01T03:00:00',
}))

const open = async (page, items = listings) => {
  await page.route('http://localhost:8000/**', route => {
    const { pathname, searchParams } = new URL(route.request().url())
    if (pathname !== '/listings') return route.fulfill({ json: [] })
    const type = searchParams.get('type') || searchParams.get('listing_type')
    const found = items.filter(item => !type || item.listing_type === type)
    return route.fulfill({ json: searchParams.get('sort') === 'price_asc' ? found.toReversed() : found })
  })
  await page.goto('/')
  await expect(page.locator('.grid .card').first()).toBeVisible()
}
const sortByPrice = async page => {
  await page.getByRole('combobox', { name: 'Sort' }).click()
  await page.getByRole('option', { name: 'Price: low to high' }).click()
  await expect(page.locator('.grid .card-title').first()).toHaveText('Item 14')
}
const gliding = page => page.locator('.grid').evaluate(grid => [...grid.children].filter(node =>
  node.getAnimations().some(animation => !(animation instanceof CSSAnimation) && animation.playState === 'running')).length)

test('every item is the same width', async ({ page }) => {
  await open(page)
  const widths = await page.locator('.grid .card').evaluateAll(nodes => nodes.map(node => node.offsetWidth))
  expect(new Set(widths).size).toBe(1)
})

test('items glide to their new spots after sorting and filtering', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await open(page)
  await page.waitForTimeout(1200)
  await page.locator('.grid').evaluate(node => scrollTo({ top: node.getBoundingClientRect().top + scrollY - 200, behavior: 'instant' }))
  await sortByPrice(page)
  expect(await gliding(page)).toBeGreaterThan(3)
  await expect.poll(() => gliding(page)).toBe(0)
  await page.getByRole('button', { name: 'Trades' }).click()
  await expect(page.locator('.grid .card')).toHaveCount(7)
  expect(await gliding(page)).toBeGreaterThan(1)
})

test('reduced motion switches the order at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await sortByPrice(page)
  expect(await gliding(page)).toBe(0)
})
