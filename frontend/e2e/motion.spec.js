import { expect, test } from '@playwright/test'

test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route => route.fulfill({ json: [] })))

test('sections wait until they are on screen, then animate in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Buy, sell and trade with fellow WSU Cougs')
  const steps = page.locator('#how-it-works')
  // Just below the fold is still waiting, so visitors see it move.
  await steps.evaluate(node => scrollTo({ top: node.getBoundingClientRect().top + scrollY - innerHeight - 40, behavior: 'instant' }))
  await page.waitForTimeout(300)
  await expect(steps).toHaveClass(/waiting/)
  await steps.evaluate(node => node.scrollIntoView({ behavior: 'instant' }))
  await expect(steps).not.toHaveClass(/waiting/)
  await expect(steps.locator('li').last()).toHaveCSS('opacity', '1')
})

test('reduced motion shows everything at once with no animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('#how-it-works')).toBeAttached()
  await expect(page.locator('.waiting')).toHaveCount(0)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the sort menu opens and closes with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/')
    const sort = page.getByRole('combobox', { name: 'Sort' })
    const menu = page.locator('#market-sort-options')
    // The page records the start itself, so a slow computer cannot miss the animation.
    await menu.evaluate(node => {
      window.moved = false
      node.addEventListener('transitionrun', () => { window.moved = true })
    })
    await sort.click()
    await expect(menu).toHaveCSS('opacity', '1')
    expect(await page.evaluate(() => window.moved)).toBe(reducedMotion === 'no-preference')
    await page.getByRole('option', { name: 'Price: low to high' }).click()
    await expect(menu).toBeHidden()
    await expect(sort).toContainText('Price: low to high')
    await sort.press('ArrowDown')
    await expect(page.getByRole('option')).toHaveCount(3)
    await sort.press('Escape')
    await expect(page.getByRole('option')).toHaveCount(0)
  })
}
