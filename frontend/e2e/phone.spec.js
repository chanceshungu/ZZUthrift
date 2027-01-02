import { expect, test } from '@playwright/test'

const buyer = { id: 7, name: 'Sam Lee', email: 'student@wsu.edu' }
const seller = { id: 8, name: 'Kai Park' }
const photo = id => ({ id, url: 'http://127.0.0.1:4173/campus/7.webp' })
const listing = {
  id: 42, owner_id: 8, owner: seller, title: 'Blue two seat sofa', description: 'Good shape.', category: 'furniture',
  listing_type: 'sell', price: 60, status: 'available', images: [photo(1)], created_at: '2026-10-01T03:00:00',
}
const messages = Array.from({ length: 14 }, (_, index) => ({
  id: index + 1, sender_id: index % 2 ? 7 : 8, body: `Message ${index + 1}`, created_at: '2026-10-01T03:00:00', read: true,
}))
const mock = (page, item = listing) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  return route.fulfill({ json: {
    '/auth/refresh': { token: 'access', user: buyer }, '/auth/ws-ticket': { ticket: 'sample' }, '/listings/42': item,
    '/conversations/3': { id: 3, buyer, seller, listing: item }, '/conversations/3/messages': messages,
  }[pathname] ?? [] })
})
// How far the bottom of one thing is above the top of another. Negative means it is covered.
const room = async (upper, lower) => {
  const [a, b] = await Promise.all([upper.boundingBox(), lower.boundingBox()])
  return b.y - (a.y + a.height)
}

test.use({ hasTouch: true, contextOptions: { reducedMotion: 'reduce' } })

for (const [width, height] of [[320, 568], [375, 667], [390, 664], [390, 844]]) {
  test.describe(`${width} by ${height} phone`, () => {
    test.use({ viewport: { width, height } })

    test('the first home button is above the bottom bar', async ({ page }) => {
      await mock(page)
      await page.goto('/')
      const button = page.getByRole('link', { name: 'Browse the shop' })
      await expect.poll(() => room(button, page.locator('.bottom-nav'))).toBeGreaterThanOrEqual(8)
    })

    test('signing in needs no scrolling, and the code has its own screen', async ({ page }) => {
      await page.route('http://localhost:8000/**', route =>
        route.fulfill(route.request().url().endsWith('/auth/request-code') ? { json: { ok: true } } : { status: 401, json: {} }))
      await page.goto('/login')
      const nav = page.locator('.bottom-nav')
      const send = page.getByRole('button', { name: 'Email me a code' })
      await expect.poll(() => room(send, nav)).toBeGreaterThanOrEqual(0)
      await page.getByLabel('WSU email').fill('student@wsu.edu')
      await send.tap()
      await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible()
      await expect.poll(() => room(page.getByRole('button', { name: 'Use another email' }), nav)).toBeGreaterThanOrEqual(0)
    })

    test('the item in a chat sits right under the header, with no messages showing around it', async ({ page }) => {
      await mock(page)
      await page.goto('/inbox/3')
      await expect(page.locator('.bubble')).toHaveCount(14)
      await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }))
      const [header, pinned] = await Promise.all(['.masthead', '.conversation-pinned'].map(name => page.locator(name).boundingBox()))
      expect(Math.abs(pinned.y - header.y - header.height)).toBeLessThanOrEqual(1)
      expect([Math.round(pinned.x), Math.round(pinned.width)]).toEqual([0, width])
    })

    test('chat keeps the last message and the meeting spots above the message box', async ({ page }) => {
      await mock(page)
      await page.goto('/inbox/3')
      const spot = page.getByRole('button', { name: 'the CUB (main floor)' })
      const box = page.locator('.composer')
      await expect.poll(() => room(spot, box)).toBeGreaterThanOrEqual(0)
      await expect.poll(() => room(page.locator('.bubble').last(), spot)).toBeGreaterThanOrEqual(0)
      await page.evaluate(() => scrollTo(0, 0))
      await expect(spot).toBeInViewport({ ratio: 1 })
      expect(await room(spot, box)).toBeGreaterThanOrEqual(0)
      await spot.tap()
      await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Want to meet at the CUB (main floor)?')
      await page.getByRole('button', { name: 'Schedule' }).tap()
      // A tap only lands if nothing covers the button.
      await page.getByRole('button', { name: 'Add proposal to message' }).tap()
      await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue(/^Meetup proposal/)
    })

    for (const count of [1, 3]) {
      test(`an item with ${count} photos shows its name without scrolling, and Sell stays`, async ({ page }) => {
        await mock(page, { ...listing, images: Array.from({ length: count }, (_, index) => photo(index + 1)) })
        await page.goto('/listing/42')
        const name = page.getByRole('heading', { level: 1, name: listing.title })
        await expect.poll(() => room(name, page.getByRole('group', { name: 'Listing actions' }))).toBeGreaterThanOrEqual(0)
        await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link')).toHaveText(['Home', 'Shop', 'Wanted', 'Sell', 'Saved', 'Profile'])
      })
    }
  })
}

for (const width of [320, 390, 1280]) {
  test(`the name in a chat opens that person's profile, and the rest opens the item, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mock(page)
    await page.goto('/inbox/3')
    const pinned = page.locator('.conversation-pinned')
    const name = pinned.getByRole('link', { name: seller.name })
    await expect(name).toHaveAttribute('href', `/profile/${seller.id}`)
    await expect(pinned.locator('a a')).toHaveCount(0)
    // A finger that lands just off the name still opens the profile.
    const box = await name.boundingBox()
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href'), [box.x + 10, box.y + box.height + 8])
    expect(hit).toBe(`/profile/${seller.id}`)
    await name.click()
    await expect(page).toHaveURL(`/profile/${seller.id}`)
    await page.goBack()
    await expect(name).toBeVisible()
    // The item's link covers the photo, so force skips the check that nothing is on top.
    await pinned.locator('.convo-thumb').click({ position: { x: 20, y: 20 }, force: true })
    await expect(page).toHaveURL(`/listing/${listing.id}`)
  })
}

test('a deleted account in a chat is not a link', async ({ page }) => {
  await mock(page)
  await page.route('http://localhost:8000/conversations/3', route =>
    route.fulfill({ json: { id: 3, buyer, seller: { ...seller, name: 'Deleted account' }, listing } }))
  await page.goto('/inbox/3')
  await expect(page.locator('.conversation-pinned')).toContainText('with Deleted account')
  await expect(page.locator('.conversation-pinned').getByRole('link', { name: 'Deleted account' })).toHaveCount(0)
})

test('on its side, a phone keeps each item button on one line', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const item = { id: 3, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: 'Red headphones', category: 'tech', listing_type: 'sell', status: 'available', price: 25, images: [], created_at: '2026-10-01T03:00:00' }
  await page.route('http://localhost:8000/**', route => {
    const { pathname } = new URL(route.request().url())
    return pathname === '/auth/refresh' ? route.fulfill({ status: 401, json: {} }) : route.fulfill({ json: pathname === '/listings/3' ? item : [] })
  })
  await page.goto('http://127.0.0.1:4173/listing/3')
  await expect(page.getByRole('button', { name: 'Make offer' })).toBeVisible()
  const lines = await page.locator('.detail-actions .btn').evaluateAll(nodes => nodes.map(node => {
    const range = document.createRange(); range.selectNodeContents(node)
    return new Set([...range.getClientRects()].filter(box => box.width && box.height < 30).map(box => Math.round(box.bottom / 12))).size
  }))
  expect(Math.max(...lines)).toBe(1)
  expect(await page.locator('.detail-actions .btn').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth))).toBe(true)
  await context.close()
})
