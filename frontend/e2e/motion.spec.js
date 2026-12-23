import { expect, test } from '@playwright/test'

test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route => route.fulfill({ json: [] })))

test('sections wait until they are on screen, then animate in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Campus sales that outlast a story')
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
