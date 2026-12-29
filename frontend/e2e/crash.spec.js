import { expect, test } from '@playwright/test'

const me = { id: 7, name: 'Sam Lee', email: 'student@wsu.edu', created_at: '2026-10-01T03:00:00' }
const listing = {
  id: 42, owner_id: 8, owner: { id: 8, name: 'Kai Park' }, title: 'Desk lamp', description: 'Works.', category: 'other',
  listing_type: 'sell', price: 9, status: 'available', images: [], created_at: '2026-10-01T03:00:00',
}
const serve = async (page, answers = {}) => {
  const crashes = []
  await page.route('http://localhost:8000/**', route => {
    const request = route.request(), { pathname } = new URL(request.url())
    if (pathname === '/crashes' && request.method() === 'POST') crashes.push({ body: request.postDataJSON(), headers: request.headers() })
    return route.fulfill({ json: {
      '/auth/refresh': { token: 'secret-token', user: me }, '/auth/ws-ticket': { ticket: 'sample' }, '/listings/42': listing, ...answers,
    }[pathname] ?? [] })
  })
  return crashes
}

test('a page that crashes says so once, without saying who was there', async ({ page }) => {
  const crashes = await serve(page, { '/listings/42': { ...listing, title: { broken: true } } })
  await page.goto('/listing/42?from=student@wsu.edu')
  await expect(page.getByText('Something went wrong')).toBeVisible()
  await expect.poll(() => crashes.length).toBe(1)
  await page.waitForTimeout(300)
  expect(crashes).toHaveLength(1)
  const [{ body, headers }] = crashes
  expect(Object.keys(body).sort()).toEqual(['message', 'name', 'page', 'places'])
  expect(body.name).toMatch(/Error$/)
  expect(body.page).toBe('/listing/:id')
  for (const place of body.places) expect(place).toMatch(/^[\w.-]{1,80}\.jsx?:\d+:\d+$/)
  expect(headers.authorization).toBeUndefined()
  expect(JSON.stringify(body)).not.toMatch(/student|secret|Sam|42\b.*from/)
})

test('a lost connection, a refusal and a browser add-on are not crashes', async ({ page }) => {
  const crashes = await serve(page)
  await page.goto('/wanted')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(async () => {
    const { api } = await import('/src/api.js')
    const real = window.fetch
    window.fetch = (url, options) => String(url).endsWith('/crashes') ? real(url, options) : Promise.reject(new TypeError('Failed to fetch'))
    api('/listings') // Nobody handles this one.
    Promise.reject(Object.assign(new Error('Not allowed'), { status: 403 }))
    const addOn = new TypeError('add-on')
    addOn.stack = 'TypeError: add-on\n at chrome-extension://abc/content.js:1:1'
    window.dispatchEvent(new ErrorEvent('error', { error: addOn }))
  })
  await page.waitForTimeout(300)
  expect(crashes).toEqual([])
})

test('a button that breaks is reported', async ({ page }) => {
  const crashes = await serve(page)
  await page.goto('/wanted')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(async () => {
    const { imgUrl } = await import('/src/api.js')
    setTimeout(() => imgUrl(5))
  })
  await expect.poll(() => crashes.length).toBe(1)
  expect(crashes[0].body.places[0]).toMatch(/^api\.js:/)
})
