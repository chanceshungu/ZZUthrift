import { expect, test } from '@playwright/test'

const user = { id: 7, name: 'Sam Lee', email: 'student@wsu.edu', created_at: '2026-10-01T03:00:00', major: 'Biology' }
const seller = { id: 8, name: 'Kai Park' }
const listing = {
  id: 42, owner_id: 8, owner: seller, title: 'Blue two seat sofa', description: 'Good shape.', category: 'furniture', listing_type: 'sell',
  price: 60, status: 'available', images: [{ id: 1, url: 'http://127.0.0.1:4173/campus/7.webp' }], created_at: '2026-10-01T03:00:00', is_favorited: false,
}
const mock = (page, answers = {}) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  const found = {
    '/auth/refresh': { token: 'access', user }, '/auth/ws-ticket': { ticket: 'sample' }, '/listings': [listing], '/listings/42': listing, '/users/7': user,
    ...answers,
  }[pathname]
  return route.fulfill({ json: found ?? [] })
})

test('every page is centered beside the side bar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mock(page)
  for (const path of ['/inbox', '/activity', '/dashboard', '/settings', '/saved', '/wanted', '/sell', '/legal']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const [left, right] = await page.locator('main .container.page').evaluate(node => {
      const box = node.getBoundingClientRect(), room = node.parentElement.getBoundingClientRect()
      const spare = Math.max(...[...node.children].map(child => child.offsetLeft + child.offsetWidth))
      return [box.left - room.left, room.right - box.right + (box.right - parseFloat(getComputedStyle(node).paddingRight) - (box.left - node.offsetLeft) - spare)]
    })
    expect(Math.abs(left - right), path).toBeLessThanOrEqual(2)
  }
})

for (const [width, height] of [[1440, 800], [900, 700], [390, 664]]) {
  test(`messages never show above the item in a chat at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const messages = Array.from({ length: 30 }, (_, n) => ({ id: n + 1, sender_id: n % 2 ? 7 : 8, body: `Message ${n + 1}`, created_at: '2026-10-01T03:00:00', read: true }))
    await mock(page, { '/conversations/3': { id: 3, buyer: { ...seller, verified_wsu: true }, seller: user, listing }, '/conversations/3/messages': messages })
    await page.goto('/inbox/3')
    await expect(page.locator('.bubble').last()).toBeInViewport()
    // Going up brings the header back, and going down sends it away on a computer. The item stays against the top both ways.
    const gap = () => page.evaluate(() => {
      const top = node => document.querySelector(node).getBoundingClientRect()
      return Math.round(top('.conversation-pinned').top - Math.max(0, top('.masthead').bottom))
    })
    await page.mouse.move(width / 2, height / 2)
    for (const step of [-500, 300, -200]) {
      await page.mouse.wheel(0, step)
      await expect.poll(gap).toBe(0)
    }
    const button = page.getByRole('button', { name: 'Schedule' })
    if (width > 800) await expect(button).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })
}

test('Activity is centered, and offers waiting on you come first with their item', async ({ page }) => {
  const offer = { id: 5, listing_id: 42, title: 'Blue two seat sofa', cover: listing.images[0], buyer: seller, seller: user, buyer_id: 8, seller_id: 7, amount: 45,
    message: 'Would you take 45?', status: 'pending', last_offered_by: 'buyer', created_at: '2026-10-01T03:00:00' }
  const alert = id => ({ id, kind: 'message', title: `Alert ${id}`, body: 'About a sofa', url: '/inbox/3', read: id > 1, created_at: '2026-10-01T03:00:00' })
  await mock(page, {
    '/offers': [{ ...offer, id: 4, status: 'declined' }, offer], '/offers/5/accept': { ...offer, status: 'accepted' },
    '/notifications': [1, 2, 3, 4, 5, 6, 7].map(alert),
  })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/activity')
    await expect(page.locator('.activity-page h2')).toHaveText(['Your turn', 'Earlier', 'Other offers'])
    const [left, right] = await page.locator('.activity-page').evaluate(node => {
      const box = node.getBoundingClientRect(), room = node.parentElement.getBoundingClientRect()
      return [box.left - room.left, room.right - box.right]
    })
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
  const first = page.locator('.offer-row').first()
  await expect(first).toContainText('$45 for Blue two seat sofa')
  await expect(first).toContainText('Kai Park: Would you take 45?')
  await expect(page.getByText(/^New: Alert/)).toHaveCount(1)
  await expect(page.getByText('Alert 6')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show 2 more' }).click()
  await expect(page.getByText('Alert 7')).toBeVisible()
  await first.getByRole('button', { name: 'Counteroffer' }).click()
  await expect(first.getByLabel('Counteroffer amount')).toHaveValue('50')
  await first.getByRole('button', { name: 'Cancel' }).click()
  await first.getByRole('button', { name: 'Accept' }).click()
  await expect(first.getByRole('button', { name: 'Confirm handoff' })).toBeVisible()
})

test('with nothing in it, Activity says so once', async ({ page }) => {
  await mock(page)
  await page.goto('/activity')
  await expect(page.getByRole('heading', { name: 'You’re all caught up' })).toBeVisible()
  await expect(page.locator('.feed')).toHaveCount(0)
})

test('a sold item is stamped on its price tag, and says so in words', async ({ page }) => {
  await mock(page, { '/listings/42': { ...listing, status: 'sold' } })
  await page.goto('/listing/42')
  const stamp = page.locator('.paper-tag .stamp')
  await expect(stamp).toHaveText('Sold')
  // One line of letters, inside the tag, on a computer and a phone.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const [tall, wide, paper] = await stamp.evaluate(node => [node.offsetHeight, node.offsetWidth, node.previousElementSibling.offsetWidth])
    expect(tall).toBeLessThan(40)
    expect(wide).toBeLessThanOrEqual(paper)
  }
  await expect(page.locator('.paper-tag .detail-price')).toHaveText('$60')
  await expect(page.locator('.detail-status')).toHaveText('Sold')
})

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`saving sends a heart to Saved with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await mock(page)
    await page.goto('/listing/42')
    await page.evaluate(() => {
      window.hearts = 0
      new MutationObserver(changes => changes.forEach(change => change.addedNodes.forEach(node => {
        if (node.classList?.contains('flying-heart')) window.hearts++
      }))).observe(document.body, { childList: true })
    })
    await page.getByRole('button', { name: 'Save listing' }).click()
    await expect(page.getByRole('button', { name: 'Remove from saved' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.hearts)).toBe(reducedMotion === 'reduce' ? 0 : 1)
    await expect(page.locator('.flying-heart')).toHaveCount(0)
    // Taking it back sends nothing.
    await page.getByRole('button', { name: 'Remove from saved' }).click()
    await expect(page.getByRole('button', { name: 'Save listing' })).toBeVisible()
    expect(await page.evaluate(() => window.hearts)).toBe(reducedMotion === 'reduce' ? 0 : 1)
  })

  test(`the theme changes cleanly with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion, colorScheme: 'light' })
    await mock(page)
    await page.goto('/wanted')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => {
      window.kinds = []
      new MutationObserver(() => { const kind = document.documentElement.dataset.change; if (kind) window.kinds.push(kind) })
        .observe(document.documentElement, { attributeFilter: ['data-change'] })
    })
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('html')).not.toHaveAttribute('data-change')
    expect(await page.evaluate(() => window.kinds)).toEqual(reducedMotion === 'reduce' ? [] : ['theme'])
  })
}

test('a chat warns once about paying early or sharing a code', async ({ page }) => {
  const bodies = [[8, 'Still available!'], [8, 'Can you send a deposit on Zelle?'], [7, 'I only have Venmo'], [8, 'Then tell me your sign-in code'], [8, 'What is the course code?']]
  const messages = bodies.map(([sender_id, body], n) => ({ id: n + 1, sender_id, body, created_at: '2026-10-01T03:00:00', read: true }))
  await mock(page, { '/conversations/3': { id: 3, buyer: { ...seller, verified_wsu: true }, seller: user, listing }, '/conversations/3/messages': messages })
  await page.goto('/inbox/3')
  await expect(page.locator('.scam-tip')).toHaveCount(1)
  await expect(page.locator('.bubble', { has: page.locator('.scam-tip') })).toContainText('Then tell me your sign-in code')
})
