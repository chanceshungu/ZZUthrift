import { expect, test } from '@playwright/test'

test('student can register and publish a structured listing', async ({ page }) => {
  const user = { id: 7, email: 'student@wsu.edu', name: 'Test Coug', bio: '', avatar_url: null, created_at: new Date().toISOString(), is_admin: false }
  const listing = {
    id: 1, owner_id: user.id, title: 'CPTS 121 textbook', description: 'Clean copy',
    category: 'textbooks', listing_type: 'sell', status: 'available', price: 25,
    created_at: new Date().toISOString(), expires_at: null, sold_to_user_id: null,
    images: [], owner: user, is_favorited: false, condition: 'good', course_code: 'CPTS 121',
    isbn: null, brand: null, size: null, pickup_area: 'CUB', negotiable: true,
  }

  await page.route('http://localhost:8000/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const json = value => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) })
    if (url.pathname === '/auth/request-code') return json({ ok: true, debug_code: '123456' })
    if (url.pathname === '/auth/verify') return json({ token: 'access', refresh_token: 'refresh-token-with-more-than-32-characters', user })
    if (url.pathname === '/listings' && request.method() === 'POST') return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(listing) })
    if (url.pathname === '/listings/1') return json(listing)
    if (url.pathname === '/listings') return json([])
    if (url.pathname === '/events') return route.fulfill({ status: 202, contentType: 'application/json', body: '{}' })
    return json({})
  })

  await page.goto('/register')
  await page.getByLabel('Name').fill(user.name)
  await page.getByLabel('WSU email').fill(user.email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('6-digit code').fill('123456')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)

  await page.goto('/sell')
  await page.getByLabel('Title').fill(listing.title)
  await page.getByLabel('Description').fill(listing.description)
  await page.getByLabel('Category').selectOption('textbooks')
  await page.getByLabel('Price (USD)').fill('25')
  await page.getByLabel('Condition').selectOption('good')
  await page.getByLabel('Course code').fill('CPTS 121')
  await page.getByLabel('Preferred meetup area').fill('CUB')
  await page.getByLabel('Open to offers').check()
  await page.getByRole('button', { name: 'Publish listing' }).click()

  await expect(page).toHaveURL(/\/listing\/1$/)
  await expect(page.getByRole('heading', { name: listing.title })).toBeVisible()
  await expect(page.locator('.listing-facts')).toContainText('CPTS 121')
})
