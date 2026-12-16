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

  // Model the server's session across full page loads. Only the access token
  // is returned in JSON. The refresh cookie is never readable by the client.
  let signedIn = false
  let restored = false
  let ticketCount = 0
  const sockets = []
  await page.routeWebSocket('ws://localhost:8000/ws**', socket => {
    sockets.push(new URL(socket.url()))
  })
  await page.route('http://localhost:8000/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const json = value => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) })
    if (url.pathname === '/auth/request-code') return json({ ok: true, debug_code: '123456' })
    if (url.pathname === '/auth/verify') {
      signedIn = true
      return json({ token: 'access', user })
    }
    if (url.pathname === '/auth/refresh') {
      expect(request.method()).toBe('POST')
      expect(request.headers().authorization).toBeUndefined()
      if (!signedIn) return route.fulfill({ status: 401, json: { detail: 'Session expired' } })
      restored = true
      return json({ token: 'restored', user })
    }
    if (url.pathname === '/auth/ws-ticket') {
      expect(request.method()).toBe('POST')
      expect(request.headers().authorization).toBe(restored ? 'Bearer restored' : 'Bearer access')
      return json({ ticket: `once-${++ticketCount}`, expires_in: 30 })
    }
    if (url.pathname === '/auth/logout') {
      expect(request.headers().authorization).toBe('Bearer restored')
      signedIn = false
      return route.fulfill({ status: 204 })
    }
    if (url.pathname === '/conversations/unread-count') return json({ unread: 0 })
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

  await expect.poll(() => sockets.length).toBeGreaterThan(0)
  expect(sockets[0].search).toMatch(/^\?ticket=once-\d+$/)
  expect(await page.evaluate(() => localStorage.getItem('zzu_token'))).toBeNull()
  await page.goto('/sell')
  await page.getByLabel('Title').fill(listing.title)
  expect(restored).toBe(true)
  await page.getByLabel('Description').fill(listing.description)
  await page.getByLabel('Category').click()
  await page.getByRole('option', { name: 'Textbooks' }).click()
  await page.getByLabel('Price (USD)').fill('25')
  await page.getByRole('button', { name: 'Continue to details' }).click()
  await page.getByLabel('Condition').click()
  await page.getByRole('option', { name: 'Good', exact: true }).click()
  await page.getByLabel('Course code').fill('CPTS 121')
  await page.getByLabel('Campus meetup area').fill('CUB')
  await page.getByRole('button', { name: 'Continue to photos' }).click()
  await page.getByRole('button', { name: 'Preview listing' }).click()
  await expect(page.getByRole('heading', { name: 'Ready for the marketplace?' })).toBeVisible()
  await page.getByRole('button', { name: 'Publish listing' }).click()

  await expect(page).toHaveURL(/\/listing\/1$/)
  await expect(page.getByRole('heading', { name: listing.title })).toBeVisible()
  await expect(page.locator('.listing-facts')).toContainText('CPTS 121')
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(signedIn).toBe(false)
  await page.goto('/sell')
  await expect(page).toHaveURL(/\/login$/)
})

test('mobile browsing supports suggestions, category routes, and marketplace filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const listing = {
    id: 11, owner_id: 2, title: 'Crimson game day hoodie', description: 'Like new',
    category: 'clothes', listing_type: 'sell', status: 'available', price: 22,
    created_at: new Date().toISOString(), expires_at: null, sold_to_user_id: null,
    images: [], owner: { id: 2, name: 'Avery Chen', bio: '', avatar_url: null, created_at: new Date().toISOString() },
    is_favorited: false, condition: 'like_new', course_code: null, isbn: null,
    brand: null, size: 'M', pickup_area: 'Chinook Student Center', negotiable: true,
  }

  await page.route('http://localhost:8000/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/auth/refresh') return route.fulfill({ status: 401, json: {} })
    const body = url.pathname === '/listings' ? [listing] : listing
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Open search' }).click()
  await page.getByLabel('Search the marketplace').fill('hoodie')
  await page.getByLabel('Search the marketplace').press('Enter')
  await expect(page).toHaveURL(/q=hoodie/)
  await expect(page.getByRole('heading', { name: /Results for/ })).toBeVisible()

  await page.getByRole('button', { name: 'Clothes' }).click()
  await expect(page).toHaveURL(/\/category\/clothes/)
  await page.getByRole('button', { name: 'Filters' }).click()
  await expect(page.getByRole('heading', { name: 'Filters' })).toBeVisible()
  await page.getByLabel('Condition').click()
  await page.getByRole('option', { name: 'Like new', exact: true }).click()
  await expect(page).toHaveURL(/condition=like_new/)
  await page.getByRole('button', { name: /Show 1 listing/ }).click()
  await expect(page.getByRole('heading', { name: 'Filters' })).not.toBeVisible()
  await expect(page.locator('.floating-sell')).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: 'Filters' }).click()
  await expect(page.getByLabel('Condition')).toHaveText('Like new')
})

test.describe('V1 features in the unified marketplace', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } })

  test('campus photos, furniture, description drawer and old bookmarks', async ({ page }) => {
    const listing = {
      id: 42, title: 'Blue sofa', description: 'Small tear on the back.',
      category: 'furniture', listing_type: 'free', condition: 'poor',
      images: [], created_at: new Date().toISOString(), status: 'available',
      owner: { id: 2, name: 'Alex' },
    }
    await page.route('http://localhost:8000/**', route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/auth/refresh') return route.fulfill({ status: 401, json: {} })
      return route.fulfill({ json: path === '/listings' ? [listing] : {} })
    })
    await page.goto('/')
    const photo = page.locator('.campus-photo img')
    await expect(page.getByRole('button', { name: 'Play slideshow' })).toHaveCount(0)
    await expect(page.locator('#safety .campus-photo')).toBeVisible()
    const firstPhoto = await photo.getAttribute('src')
    await page.locator('#safety').getByRole('button', { name: 'Next campus photo' }).tap()
    await expect(photo).not.toHaveAttribute('src', firstPhoto)
    await expect.poll(() => photo.evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Furniture', exact: true }).tap()
    await expect(page).toHaveURL(/\/category\/furniture/)
    const preview = page.getByRole('button', { name: 'Preview Blue sofa' })
    await preview.tap()
    await expect(page.getByText(listing.description)).toBeVisible()
    await expect(page.getByText('Furniture · Poor')).toBeVisible()
    await preview.tap()
    await expect(page.getByText(listing.description)).not.toBeVisible()
    await page.goto('/?search=blue+sofa')
    await expect(page).toHaveURL(/\?q=blue\+sofa/)
    await expect(page.getByRole('heading', { name: /Results for.*blue sofa/ })).toBeVisible()
    await page.goto('/create')
    await expect(page).toHaveURL(/\/login$/)
  })
})

test('keyboard search lets students select a suggestion or dismiss and return focus', async ({ page }) => {
  const listing = {
    id: 13, title: 'Campus sweatshirt', owner: { id: 2, name: 'Test' },
    category: 'clothes', images: [], listing_type: 'free', status: 'available',
    created_at: new Date().toISOString(),
  }
  await page.route('http://localhost:8000/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/auth/refresh') return route.fulfill({ status: 401, json: {} })
    return route.fulfill({ json: path === '/listings' ? [listing] : path === '/listings/13' ? listing : {} })
  })
  await page.goto('/')
  const open = page.getByRole('button', { name: 'Open search' })
  await open.click()
  const input = page.getByRole('combobox', { name: 'Search the marketplace' })
  await expect(input).toBeFocused()
  await input.press('Escape')
  await expect(open).toBeFocused()
  await open.press('Enter')
  await input.fill('sweat')
  await expect(page.getByRole('option', { name: /Campus sweatshirt/ })).toBeVisible()
  await input.press('ArrowDown')
  await input.press('Enter')
  await expect(page).toHaveURL(/listing\/13$/)
  await expect(page.getByRole('heading', { name: 'Campus sweatshirt' })).toBeVisible()
})

test('invalid student email shows a focused, inline error', async ({ page }) => {
  await page.route('http://localhost:8000/auth/refresh', route => route.fulfill({ status: 401, json: {} }))
  await page.goto('/login')
  const email = page.getByLabel('WSU email')
  await email.fill('someone@example.org')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(email).toBeFocused()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toContainText('valid WSU email')
})
