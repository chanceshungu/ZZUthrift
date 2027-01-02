import { expect, test } from '@playwright/test'

const me = { id: 7, name: 'Sam Lee', email: 'student@wsu.edu', created_at: '2026-10-01T03:00:00', verified_wsu: true }
test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  return route.fulfill({ json: {
    '/auth/refresh': { token: 'access', user: me }, '/auth/ws-ticket': { ticket: 'sample' }, '/users/7': me,
    '/users/me/blocked': [{ id: 9, name: 'Kai Park' }],
  }[pathname] ?? [] })
}))

test('Settings opens from the menu, the account menu and the profile', async ({ page }) => {
  await page.goto('/profile')
  await expect(page.getByRole('heading', { name: 'Sam Lee' })).toBeVisible()
  await expect(page.getByText('Your data and account')).toHaveCount(0)
  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page).toHaveTitle('Settings | ZZU Thrift')
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  await page.goto('/')
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('navigation', { name: 'Account pages' }).getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
})

for (const [width, height] of [[320, 568], [390, 844], [1280, 800]]) {
  test(`Settings has even rows, no boxes, and fits at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/settings')
    const main = page.locator('.settings-page')
    await expect(main.getByText('student@wsu.edu')).toBeVisible()
    await expect(main.getByRole('button', { name: 'Unblock Kai Park' })).toBeVisible()
    const rows = await main.locator('.setting-row').evaluateAll(nodes => nodes.map(node => {
      const { left, width, height } = node.getBoundingClientRect()
      return { at: `${Math.round(left)} ${Math.round(width)}`, height }
    }))
    expect(rows.length).toBe(10)
    expect(new Set(rows.map(row => row.at)).size).toBe(1)
    expect(Math.min(...rows.map(row => row.height))).toBeGreaterThanOrEqual(44)
    const outlined = await main.locator('*').evaluateAll(nodes => nodes.filter(node => {
      const style = getComputedStyle(node)
      return ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(style[`border${side}Width`]) > 0
        && !/^rgba\(.*, 0\)$|^transparent$/.test(style[`border${side}Color`]))
    }).map(node => node.outerHTML.slice(0, 80)))
    expect(outlined).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    // A mouse leaves no ring behind, but the keyboard still shows where it is.
    const button = main.getByRole('button', { name: /^Download my data/ })
    await button.click()
    expect(await button.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('none')
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)).toBe('solid')
  })
}

test('the dark mode switch changes the page and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/settings')
  const dark = page.getByRole('switch', { name: /^Dark mode/ })
  await expect(dark).not.toBeChecked()
  await dark.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(dark).toBeChecked()
})

for (const [width, height] of [[390, 664], [1280, 800]]) {
  test(`deleting an account opens on the warning at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/settings')
    await page.getByRole('button', { name: /^Delete my account/ }).click()
    await expect(page.getByLabel('Code from the email')).toBeFocused()
    await expect(page.getByRole('heading', { level: 1, name: 'Delete your account' })).toBeInViewport({ ratio: 1 })
    await expect(page.getByText('This permanently deletes')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })
}
