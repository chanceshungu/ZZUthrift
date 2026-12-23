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

test('the side bar opens on hover, closes after, and never covers the page while closed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mock(page)
  await page.goto('/')
  const bar = page.locator('.side-nav')
  const width = () => bar.evaluate(node => node.getBoundingClientRect().width)
  const closed = await width()
  expect(closed).toBeLessThan(80)
  expect(await page.locator('#hero-title').evaluate(node => node.getBoundingClientRect().left)).toBeGreaterThan(closed)
  await expect(bar.getByText('Wanted')).toHaveCSS('opacity', '0')
  await bar.hover()
  await expect.poll(width).toBeGreaterThan(180)
  await expect(bar.getByText('Wanted')).toHaveCSS('opacity', '1')
  await bar.getByRole('link', { name: 'Wanted' }).click()
  await expect(page).toHaveURL(/\/wanted$/)
  await expect(bar.getByRole('link', { name: 'Wanted' })).toHaveAttribute('aria-current', 'page')
  await page.mouse.move(900, 400)
  await expect.poll(width).toBe(closed)
})

test('the side bar opens for keyboard users and shows more when signed in', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mock(page, true)
  await page.goto('/')
  const bar = page.locator('.side-nav')
  await expect(bar.getByRole('link', { name: 'Dashboard' })).toBeAttached()
  await page.getByRole('button', { name: 'Account menu' }).focus()
  await page.keyboard.press('Tab')
  await expect(bar.getByRole('link').first()).toBeFocused()
  await expect.poll(() => bar.evaluate(node => node.getBoundingClientRect().width)).toBeGreaterThan(180)
})

test('phones use the bottom bar instead', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await mock(page)
  await page.goto('/')
  await expect(page.locator('.side-nav')).toBeHidden()
  await expect(page.locator('.bottom-nav')).toBeVisible()
})
