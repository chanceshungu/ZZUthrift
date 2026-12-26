import { expect, test } from '@playwright/test'

const me = { id: 7, name: 'Sam Lee', email: 'student@wsu.edu', created_at: '2026-10-01T03:00:00', verified_wsu: true }
const seller = { id: 8, name: 'Kai Park', verified_wsu: true, created_at: '2026-10-01T03:00:00' }
const photo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="teal"/></svg>')}`
const listing = {
  id: 42, owner_id: 8, owner: seller, title: 'Winter coat', category: 'clothes', condition: 'good', negotiable: true, description: 'Warm.',
  pickup_area: 'CUB', listing_type: 'sell', price: 30, status: 'available', images: [{ id: 1, url: photo }], created_at: '2026-10-01T03:00:00',
}
const mock = (page, answer = () => undefined) => page.route('http://localhost:8000/**', async route => {
  const { pathname } = new URL(route.request().url())
  const custom = await answer(route.request(), pathname)
  if (custom) return route.fulfill(custom)
  return route.fulfill({ json: {
    '/auth/refresh': { token: 'access', user: me }, '/auth/ws-ticket': { ticket: 'sample' }, '/users/7': me, '/users/8': seller,
    '/listings': [listing], '/listings/42': listing,
  }[pathname] ?? [] })
})
// Where the first letter starts, not the box around it.
const textLeft = locator => locator.evaluateAll(nodes => nodes.map(node => {
  const text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode()
  const range = document.createRange()
  range.selectNodeContents(text)
  return Math.round(range.getBoundingClientRect().left)
}))

for (const width of [1366, 390]) {
  test(`text in the item boxes lines up at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 850 })
    await mock(page)
    await page.goto('/listing/42')
    await expect(page.locator('.listing-facts dd')).toHaveCount(3)
    expect(new Set(await textLeft(page.locator('.listing-facts dd'))).size).toBe(1)
    expect(new Set(await textLeft(page.locator('.seller-card strong, .seller-verified, .seller-stats'))).size).toBe(1)
    expect(new Set(await textLeft(page.locator('.safe-meetup h2, .safe-meetup p, .campus-map-open'))).size).toBe(1)
    const icon = await page.locator('.safe-meetup > svg').boundingBox()
    // The drawing starts 5px into its 24px box, so the box begins that much earlier.
    const label = (await textLeft(page.locator('.listing-facts dt').first()))[0]
    expect(Math.abs(icon.x + 5 - label)).toBeLessThanOrEqual(1)
  })
}

test('Report and Block sit in a menu that works from the keyboard', async ({ page }) => {
  await mock(page)
  await page.goto('/listing/42')
  const more = page.getByRole('button', { name: 'More options' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Block seller' })).toHaveCount(0)
  await more.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Report listing' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Report listing' })).toHaveCount(0)
  await expect(more).toBeFocused()
  await more.click()
  await page.locator('.detail-panel h1').click()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await page.getByRole('button', { name: 'Report listing' }).click()
  await expect(page.getByRole('dialog', { name: 'Report listing' })).toBeVisible()
})

for (const reducedMotion of ['no-preference', 'reduce']) {
  test.describe(`motion set to ${reducedMotion}`, () => {
    test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion }))
    const moves = reducedMotion === 'no-preference'

    test('an item photo grows into its page', async ({ page }) => {
      // The item page has to open from what the card already knows, before the server answers.
      let finish
      await mock(page, async (request, path) => {
        if (path === '/listings/42') await new Promise(done => { finish = done })
      })
      await page.addInitScript(() => {
        const start = document.startViewTransition
        window.grew = []
        document.startViewTransition = function (update) {
          const transition = start.call(document, update)
          transition.ready.then(() => window.grew.push(...document.getAnimations().map(item => item.effect.pseudoElement)), () => {})
          return transition
        }
      })
      await page.goto('/')
      await page.locator('.grid .card-body').click()
      await expect(page.locator('.detail-panel h1')).toHaveText('Winter coat')
      await expect(page).toHaveURL(/listing\/42$/)
      if (moves) await expect.poll(() => page.evaluate(() => window.grew)).toContain('::view-transition-group(listing-photo)')
      else expect(await page.evaluate(() => window.grew)).toEqual([])
      await expect.poll(() => typeof finish).toBe('function')
      finish()
      await expect(page.locator('.detail-photo img')).toBeVisible()
      await expect.poll(() => page.evaluate(() => document.querySelector('.detail-photo').style.viewTransitionName)).toBe('')
    })

    test('sell steps slide and posting shows a check mark', async ({ page }) => {
      await mock(page, (request, path) => path === '/listings' && request.method() === 'POST' ? { status: 201, json: listing } : undefined)
      await page.addInitScript(() => {
        window.started = []
        addEventListener('animationstart', event => window.started.push(event.animationName), true)
      })
      await page.goto('/sell')
      const started = name => page.evaluate(value => window.started.includes(value), name)
      await page.getByRole('button', { name: 'Skip photos for now' }).click()
      await expect(page.getByRole('heading', { name: 'What are you listing?' })).toBeFocused()
      if (moves) await expect.poll(() => started('step-forward')).toBe(true)
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      if (moves) await expect.poll(() => started('step-back')).toBe(true)
      await page.getByRole('button', { name: 'Skip photos for now' }).click()
      await page.getByLabel('Title').fill('Winter coat')
      await page.getByLabel('Price (USD)').fill('30')
      await page.getByRole('button', { name: 'Continue to details' }).click()
      await page.getByRole('button', { name: 'Preview listing' }).click()
      await page.getByRole('button', { name: 'Publish listing' }).click()
      await expect(page.getByRole('status').filter({ hasText: 'Your item is posted' })).toBeVisible()
      await expect(page).toHaveURL(/listing\/42$/)
      if (moves) expect(await started('check-draw')).toBe(true)
      else expect(await page.evaluate(() => window.started.some(name => /^(step|check)-/.test(name)))).toBe(false)
      expect(await page.evaluate(() => localStorage.getItem('zzu_listing_draft_7'))).toBeNull()
    })
  })
}

test('the account section stays folded until it is opened', async ({ page }) => {
  await mock(page)
  await page.goto('/profile')
  const download = page.getByRole('button', { name: 'Download my data' })
  // The first load can take a while on a busy computer.
  await expect(page.getByText('Your data and account')).toBeVisible({ timeout: 15_000 })
  await expect(download).toBeHidden()
  await page.getByText('Your data and account').click()
  await expect(download).toBeVisible()
})
