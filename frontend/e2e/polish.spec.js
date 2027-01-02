import { expect, test } from '@playwright/test'

const owner = { id: 7, name: 'Test Coug', email: 'student@wsu.edu', created_at: '2026-10-01T03:00:00' }
// 03:00 UTC on October 1 is still the evening of September 30 in Pullman.
const listings = Array.from({ length: 12 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`,
  description: 'Good shape.', category: 'textbooks', listing_type: 'sell', status: 'available',
  price: 25, images: [], created_at: '2026-10-01T03:00:00', expires_at: '2027-01-29T03:00:00',
}))

const mock = (page, responses = {}) => page.route('http://localhost:8000/**', route => {
  const { pathname } = new URL(route.request().url())
  const item = listings.find(entry => pathname === `/listings/${entry.id}`)
  return route.fulfill({ json: responses[pathname] ?? item ?? (pathname === '/listings' ? listings : []) })
})
const signedIn = { '/auth/refresh': { token: 'access', user: owner }, '/auth/ws-ticket': { ticket: 'sample' }, '/users/7': owner }

for (const start of ['/', '/#marketplace', '/marketplace']) {
  test(`Back returns to the same place in the listings from ${start}`, async ({ page }) => {
    await mock(page)
    await page.goto(start)
    const card = page.locator('.grid .card').nth(9)
    await card.evaluate(node => scrollTo({ top: node.getBoundingClientRect().top + scrollY - 200, behavior: 'instant' }))
    await page.waitForTimeout(200)
    // Measured at the click, ignoring entrance animations, because the page may still be moving before it.
    const top = () => card.evaluate(node => { let y = -scrollY; for (; node; node = node.offsetParent) y += node.offsetTop; return y })
    await card.evaluate(node => node.addEventListener('click', () => {
      let y = -scrollY
      for (let part = node; part; part = part.offsetParent) y += part.offsetTop
      sessionStorage.setItem('clicked', y)
    }, true))
    // A plain mouse click, because locator clicks can scroll the page themselves.
    const box = await card.locator('.card-body').boundingBox()
    await page.mouse.click(box.x + 40, box.y + 12)
    await expect(page.getByRole('heading', { level: 1, name: 'Item 10' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
    await page.goBack()
    // A recently viewed row now sits above the list, but the item stays where it was on screen.
    if (start !== '/marketplace') await expect(page.getByRole('heading', { name: 'Recently viewed' })).toBeAttached()
    const before = await page.evaluate(() => Number(sessionStorage.getItem('clicked')))
    await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(8)
    await page.getByRole('button', { name: 'Open menu' }).click()
    await page.getByRole('link', { name: 'Wanted', exact: true }).first().click()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  })
}

test('an item counts as recently viewed even if you go back before the server answers', async ({ page }) => {
  await mock(page)
  await page.route('http://localhost:8000/listings/49', () => {})
  await page.goto('/')
  await page.locator('.grid .card').nth(9).locator('.card-body').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Item 10' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Recently viewed' })).toBeAttached()
})

test('same-page links still jump to their section', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Browse the shop' }).click()
  await expect.poll(() => page.locator('.coug-band').evaluate(node => Math.abs(node.getBoundingClientRect().top))).toBeLessThan(2)
  await page.getByRole('link', { name: 'See what’s for sale' }).click()
  await expect.poll(() => page.locator('#marketplace').evaluate(node => Math.abs(node.getBoundingClientRect().top))).toBeLessThan(2)
})

test('the photos are only pictures, and the menu picks a category', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Pause moving photos' }).click()
  const photo = page.locator('.photo.open img')
  const shown = await photo.getAttribute('src')
  const box = await photo.boundingBox()
  const middle = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.click(...middle)
  await expect(photo).toHaveAttribute('src', shown)
  // The cropped photos at the sides do nothing either.
  const side = await page.locator('.photo').nth(1).boundingBox()
  await page.mouse.click(side.x + side.width / 2, side.y + side.height / 2)
  await expect(photo).toHaveAttribute('src', shown)
  await expect(page).toHaveURL(/\/$/)
  await page.mouse.move(...middle)
  await page.mouse.down()
  await page.mouse.move(middle[0] - 120, middle[1], { steps: 4 })
  await page.mouse.up()
  await expect(photo).not.toHaveAttribute('src', shown)
  await page.getByRole('combobox', { name: 'Category' }).click()
  await page.getByRole('option', { name: 'Clothes' }).click()
  await expect(page).toHaveURL(/\/category\/clothes$/)
  await expect(page.getByRole('group', { name: 'Categories' }).getByRole('button', { name: 'Clothes' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.photo-row')).toHaveCount(0)
})

test('photos never fly across each other when they change quickly', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Pause moving photos' }).click()
  // Two quick moves, then every photo is checked in each frame.
  const crossed = await page.evaluate(async () => {
    const next = document.querySelector('[aria-label="Next photo"]')
    const photos = [...document.querySelectorAll('.photo')]
    next.click()
    await new Promise(done => setTimeout(done, 300))
    next.click()
    let crossed = false
    for (const end = performance.now() + 900; performance.now() < end;) {
      await new Promise(requestAnimationFrame)
      const shown = photos.filter(node => Number(getComputedStyle(node).opacity) > .05).map(node => node.getBoundingClientRect()).sort((a, b) => a.x - b.x)
      if (shown.some((box, index) => index && box.x < shown[index - 1].right - 2)) crossed = true
    }
    return crossed
  })
  expect(crossed).toBe(false)
})

test('choosing a type underlines it without pushing the page down', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  const trades = page.getByRole('button', { name: 'Trades' })
  const line = () => trades.evaluate(node => new DOMMatrix(getComputedStyle(node, '::after').transform).a * parseFloat(getComputedStyle(node, '::after').scale))
  expect(await line()).toBe(0)
  await trades.click()
  await expect(trades).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(line).toBe(1)
  await expect(page.getByRole('group', { name: 'Applied filters' })).toBeHidden()
  await trades.click()
  await expect(trades).toHaveAttribute('aria-pressed', 'false')
})

test('extra filters stay out of the computer row, and one from a link can still be removed', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/?max_price=50')
  await expect(page.getByRole('combobox', { name: 'Sort' })).toBeVisible()
  await expect(page.getByRole('button', { name: /filters/i })).toHaveCount(0)
  await expect(page.getByLabel('Maximum price')).toHaveCount(0)
  await page.getByRole('button', { name: 'Up to $50' }).click()
  await expect(page).not.toHaveURL(/max_price/)
})

test('the theme follows the device until someone picks one', async ({ page }) => {
  await mock(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await page.locator('.nav-actions').getByRole('button', { name: /light|theme/i }).click()
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'light')
})

test('sections that were never scrolled to still print', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await expect(page.locator('#trust')).toHaveClass(/waiting/)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#trust p')).toHaveCSS('opacity', '1')
})

test.describe('in Pullman', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })
  test('dates use local time', async ({ page }) => {
    await mock(page, { ...signedIn, '/notifications': [{ id: 1, title: 'New offer', body: 'Hi', created_at: '2026-10-01T03:00:00' }] })
    await page.goto('/listing/40')
    await expect(page.locator('.detail-meta')).toContainText('Sep 30, 2026')
    await page.goto('/activity')
    await expect(page.locator('.feed-row time')).toHaveText('Sep 30')
    await page.goto('/profile')
    await expect(page.locator('.profile-member-since')).toHaveText('Member since September 2026')
  })
})

test('the download message is on screen even from the end of a phone page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await mock(page, signedIn)
  await page.goto('/settings')
  await page.getByRole('button', { name: /^Download my data/ }).click()
  await expect(page.getByText('Your data is ready in your downloads.')).toBeInViewport({ ratio: 1 })
})

for (const [width, height] of [[320, 568], [390, 664], [1280, 800]]) {
  test(`the major box is clear to read and its list opens in view at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    // The test tool glides the page to reach the box, and that glide would carry on after the click.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mock(page, { ...signedIn, '/users/7': { ...owner, major: 'Computer Science' } })
    await page.goto('/profile')
    await page.getByRole('button', { name: 'Edit profile' }).click()
    const major = page.getByRole('combobox', { name: 'Major', exact: true })
    await expect(major).toBeVisible()
    // Nothing sits on the words, which start where the other boxes' words start and stop before the arrow.
    const [left, right] = await major.evaluate(node => [getComputedStyle(node).paddingLeft, parseFloat(getComputedStyle(node).paddingRight)])
    expect(left).toBe(await page.getByLabel('Display name').evaluate(node => getComputedStyle(node).paddingLeft))
    expect(right).toBeGreaterThanOrEqual(48)
    await expect(page.locator('.major-picker > svg')).toHaveCount(0)
    await major.click()
    const list = page.locator('.major-picker-menu')
    await expect(list.getByRole('option', { name: 'Computer Science', exact: true })).toBeVisible()
    await expect.poll(() => list.evaluate(node => {
      const box = node.getBoundingClientRect()
      return [box.top + 2, box.bottom - 2].every(y => node.contains(document.elementFromPoint(box.left + 20, y)))
    })).toBe(true)
    // The page may move under a still mouse, which must not change the choice.
    await page.waitForTimeout(300)
    await expect(list.locator('.highlighted')).toHaveText('Computer Science')
    const next = await list.getByRole('option', { name: 'Accounting', exact: true }).boundingBox()
    await page.mouse.move(next.x + 30, next.y + 20, { steps: 3 })
    await page.mouse.move(next.x + 40, next.y + 22)
    await expect(list.locator('.highlighted')).toHaveText('Accounting')
    await list.getByRole('option', { name: 'Accounting', exact: true }).click()
    await expect(major).toHaveValue('Accounting')
    await expect(list).toHaveCount(0)
  })
}

test('profile sections are evenly spaced and its buttons share one line on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mock(page, { ...signedIn, '/users/7': { ...owner, rating_count: 1, rating_avg: 5 } })
  await page.goto('/profile')
  const edit = await page.getByRole('button', { name: 'Edit profile' }).boundingBox()
  const settings = await page.locator('.profile-actions-row').getByRole('link', { name: 'Settings' }).boundingBox()
  expect(settings.y).toBe(edit.y)
  const gaps = await page.locator('.section-label').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top - node.previousElementSibling.getBoundingClientRect().bottom))
  expect(gaps).toHaveLength(2)
  for (const gap of gaps) expect(Math.abs(gap - 48)).toBeLessThan(2)
})
