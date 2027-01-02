import { expect, test } from '@playwright/test'

const user = { id: 7, name: 'Test Coug', email: 'student@wsu.edu' }
const mock = (page, signedIn) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  const auth = { '/auth/refresh': { token: 'access', user }, '/auth/ws-ticket': { ticket: 'sample' } }
  return route.fulfill({ json: (signedIn && auth[pathname]) || [] })
})
const offCenter = page => page.locator('.wordmark').evaluate(node => {
  const box = node.getBoundingClientRect()
  return Math.abs(box.left + box.width / 2 - document.documentElement.clientWidth / 2)
})

for (const width of [320, 390, 800, 1280, 1900]) {
  test(`the logo is centered at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mock(page, true)
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible()
    expect(await offCenter(page)).toBeLessThan(3)
    const overlap = await page.locator('.masthead-inner').evaluate(row => {
      const boxes = [...row.children].map(node => node.getBoundingClientRect())
      return boxes.some((box, i) => i && box.left < boxes[i - 1].right - 1) || boxes.at(-1).right > innerWidth
    })
    expect(overlap).toBe(false)
  })
}

test('the menu stays hidden until its button is clicked, and closes after a choice', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mock(page)
  await page.goto('/')
  const menu = page.getByRole('dialog', { name: 'Menu' })
  await expect(page.locator('.side-nav')).toHaveCount(0)
  expect((await page.locator('.front-rail').boundingBox()).x).toBe(0)
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(menu).toBeVisible()
  await expect(menu).toHaveCSS('padding-left', '12px')
  await expect(menu.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  await menu.getByRole('link', { name: 'Marketplace' }).click()
  await expect(page).toHaveURL(/\/marketplace$/)
  await expect(menu).toHaveCount(0)
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(menu.getByRole('link', { name: 'Marketplace' })).toHaveAttribute('aria-current', 'page')
  await page.mouse.click(900, 400)
  await expect(menu).toHaveCount(0)
})

test('the menu works from the keyboard and shows more when signed in', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mock(page, true)
  await page.goto('/')
  const open = page.getByRole('button', { name: 'Open menu' })
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible()
  await open.focus()
  await page.keyboard.press('Enter')
  const menu = page.getByRole('dialog', { name: 'Menu' })
  await expect(menu.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('phones use the bottom bar instead', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await mock(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden()
  await expect(page.locator('.bottom-nav')).toBeVisible()
})

test('scrolling down leaves only the menu button, and it opens the menu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await mock(page, true)
  await page.goto('/legal')
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible()
  await page.mouse.move(640, 400)
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 150); await page.waitForTimeout(60) }
  await expect(page.locator('.wordmark')).not.toBeInViewport()
  await expect(page.getByRole('button', { name: 'Open search' })).not.toBeInViewport()
  const button = page.getByRole('button', { name: 'Open menu' })
  await expect(button).toBeInViewport({ ratio: 1 })
  // The empty bar must not block what is under it.
  expect(await page.evaluate(() => Boolean(document.elementFromPoint(640, 20).closest('.masthead')))).toBe(false)
  const at = await page.evaluate(() => scrollY)
  // A plain mouse click. The test tool's own click may scroll the page first.
  await page.waitForTimeout(600)
  const box = await button.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible()
  await page.mouse.click(900, 400)
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0)
  await expect(button).toHaveCSS('outline-style', 'none')
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => scrollY)).toBe(at)
  await page.mouse.move(640, 400)
  await page.mouse.wheel(0, -150)
  await expect(page.locator('.wordmark')).toBeInViewport({ ratio: 1 })
})

test('moving into the top bar with Tab part way down leaves the page where it was', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await mock(page)
  await page.goto('/legal')
  await expect(page.locator('main h1')).toBeVisible()
  await page.evaluate(() => { scrollTo({ top: 500, behavior: 'instant' }); document.querySelector('.skip-link').focus({ preventScroll: true }) })
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused()
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => scrollY)).toBe(500)
})
