import { expect, test } from '@playwright/test'

const kinds = ['clothes', 'tech', 'other', 'dorm', 'textbooks', 'furniture']
const listings = Array.from({ length: 12 }, (_, index) => ({
  id: 40 + index, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' }, title: `Item ${index + 1}`, description: 'Good shape.',
  category: kinds[index % 6], listing_type: index % 3 === 2 ? 'free' : 'sell', status: 'available', price: 10, images: [], created_at: '2026-10-01T03:00:00',
}))
test.beforeEach(({ page }) => page.route('http://localhost:8000/**', route => {
  const url = new URL(route.request().url())
  const one = url.pathname.match(/^\/listings\/(\d+)$/)
  if (url.pathname === '/auth/refresh') return route.fulfill({ status: 401, json: {} })
  if (one) return route.fulfill({ json: listings.find(item => item.id === Number(one[1])) })
  const category = url.searchParams.get('category')
  const type = url.searchParams.get('type')
  return route.fulfill({ json: url.pathname === '/listings' ? listings.filter(item => (!category || item.category === category) && (!type || item.listing_type === type)) : [] })
}))
const front = page => page.locator('.front-rail')
const left = locator => locator.evaluate(node => node.getBoundingClientRect().left)

test('dragging moves the rail without opening an item, and a click opens it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const item = front(page).locator('.hang').nth(2)
  const before = await left(item)
  const box = await item.boundingBox()
  await page.mouse.move(box.x + 60, box.y + 120)
  await page.mouse.down()
  await page.mouse.move(box.x - 200, box.y + 120, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => left(item)).toBeLessThan(before - 100)
  await expect(page).toHaveURL(/\/$/)
  await front(page).locator('.hang').nth(3).click()
  await expect(page).toHaveURL(/\/listing\/43$/)
})

test('the page scrolls past the rail, and arrows and Tab move the rail', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const first = front(page).locator('.hang').first()
  await expect(first).toBeVisible()
  const back = front(page).getByRole('button', { name: 'Move newest items back' })
  await expect(back).toHaveAttribute('aria-disabled', 'true')
  const before = await left(first)
  await front(page).getByRole('button', { name: 'Move newest items forward' }).click()
  await expect.poll(() => left(first)).toBeLessThan(before - 100)
  await expect(back).toHaveAttribute('aria-disabled', 'false')
  for (let i = 0; i < 12; i++) await front(page).locator('.hang').nth(i).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(front(page).locator('.hang').nth(10)).toBeInViewport({ ratio: .9 })
  await front(page).hover()
  await page.mouse.wheel(0, 500)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300)
})

test('the rail shows no categories, and the marketplace page has them', async ({ page }) => {
  await page.goto('/')
  await expect(front(page).locator('.hang')).toHaveCount(12)
  await expect(front(page).getByRole('button', { name: 'Tech' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Open the full marketplace' }).click()
  await expect(page).toHaveURL(/\/marketplace$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Marketplace' })).toBeVisible()
  await expect(front(page)).toHaveCount(0)
  await expect(page.locator('.grid .card')).toHaveCount(12)
  const tabs = page.getByRole('group', { name: 'Categories' })
  await tabs.getByRole('button', { name: 'Tech' }).click()
  await expect(page).toHaveURL(/\/category\/tech$/)
  await expect(page.locator('.grid .card')).toHaveCount(2)
  await expect(tabs.getByRole('button', { name: 'Tech' })).toHaveAttribute('aria-pressed', 'true')
  await tabs.getByRole('button', { name: 'Everything' }).click()
  await expect(page).toHaveURL(/\/marketplace$/)
  await expect(page.locator('.grid .card')).toHaveCount(12)
})

test('flipping items keeps the keyboard, stays at the top, and Back returns to the shop', async ({ page }) => {
  await page.goto('/')
  await front(page).locator('.hang').nth(1).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/41$/)
  const next = page.getByRole('button', { name: 'Next item' })
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Item 3' })).toBeVisible()
  await expect(next).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/43$/)
  await page.keyboard.press('ArrowLeft')
  await expect(page).toHaveURL(/42$/)
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(front(page)).toBeVisible()
})

for (const [width, height] of [[1280, 495], [320, 568], [390, 844]]) {
  test(`the rail leads to the cougar and the whole shop at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(front(page).locator('.hang')).toHaveCount(12)
    await expect(front(page).getByRole('link', { name: 'Browse the shop' })).toBeInViewport({ ratio: 1 })
    const order = []
    for (const part of ['.front-rail', '.coug-band', '#how-it-works', '#marketplace', '#safety', '#campus-map', '#trust']) {
      await expect(page.locator(part)).toHaveCount(1)
      order.push((await page.locator(part).boundingBox()).y)
    }
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await expect(page.locator('#marketplace .grid .card')).toHaveCount(12)
  })
}

test('free items join the one rail, even when they are older than the newest items', async ({ page }) => {
  const sale = listings.map(item => ({ ...item, listing_type: 'sell' }))
  const free = [90, 91].map(id => ({ ...listings[0], id, title: `Gift ${id}`, listing_type: 'free', price: null }))
  await page.route(/localhost:8000\/listings\?/, route => route.fulfill({ json: route.request().url().includes('type=free') ? free : sale }))
  await page.goto('/')
  const names = front(page).locator('.hang .cap')
  await expect(names).toHaveCount(12)
  expect((await names.allTextContents()).slice(0, 6)).toEqual(['Item 1', 'Item 2', 'Gift 90', 'Item 3', 'Item 4', 'Gift 91'])
  await expect(page.locator('.rail')).toHaveCount(1)
})

test('the rail still shows when the free items fail to load', async ({ page }) => {
  await page.route(/type=free/, route => route.fulfill({ status: 500, json: {} }))
  await page.goto('/')
  await expect(front(page).locator('.hang')).toHaveCount(12)
})

test('a button fills with colour from where the mouse comes in, and the words stay readable', async ({ page }) => {
  await page.goto('/')
  const button = page.locator('.masthead').getByRole('link', { name: 'Create account' })
  const box = await button.boundingBox()
  await page.mouse.move(box.x + 12, box.y + 10)
  await expect.poll(() => button.evaluate(node => getComputedStyle(node).getPropertyValue('--fill'))).toBe('101%')
  expect(parseFloat(await button.evaluate(node => node.style.getPropertyValue('--px')))).toBeLessThan(box.width / 2)
  await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)')
  await page.mouse.move(box.x - 200, box.y - 200)
  await expect.poll(() => button.evaluate(node => getComputedStyle(node).getPropertyValue('--fill'))).toBe('-2%')
})

test('nothing has a visible border, unless the device asks for more contrast', async ({ page }) => {
  const lines = () => page.evaluate(() => [...document.querySelectorAll('body *')].filter(node => {
    const style = getComputedStyle(node)
    return ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(style[`border${side}Width`]) && style[`border${side}Style`] !== 'none' && !/, 0\)$/.test(style[`border${side}Color`]))
  }).map(node => node.className || node.tagName))
  for (const path of ['/', '/login', '/listing/41', '/wanted']) {
    await page.goto(path)
    await page.waitForTimeout(600)
    expect(await lines(), path).toEqual([])
  }
  await page.emulateMedia({ contrast: 'more' })
  expect((await lines()).length).toBeGreaterThan(0)
})

for (const [width, height] of [[1280, 495], [1440, 860], [390, 844]]) {
  test(`scrolling past the rail lands on the next part, and the shop scrolls freely, at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.locator('#marketplace .grid .card')).toHaveCount(12)
    const top = part => page.locator(part).evaluate(node => Math.round(Math.abs(node.getBoundingClientRect().top)))
    await page.mouse.move(width / 2, height / 2)
    for (const part of ['.coug-band', '#how-it-works', '#marketplace']) {
      await page.mouse.wheel(0, 120)
      await expect.poll(() => top(part)).toBeLessThan(2)
      await page.waitForTimeout(250)
    }
    const shop = await page.evaluate(() => scrollY)
    await page.mouse.wheel(0, 150)
    await page.waitForTimeout(700)
    expect(Math.abs(await page.evaluate(() => scrollY) - shop - 150)).toBeLessThan(3)
    await page.mouse.wheel(0, -250)
    await expect.poll(() => top('#how-it-works')).toBeLessThan(2)
  })
}

test('turning back part way goes back up, not on to the next part', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#marketplace .grid .card')).toHaveCount(12)
  await page.evaluate(() => {
    dispatchEvent(new Event('wheel'))
    addEventListener('scroll', () => scrollTo({ top: 300, behavior: 'instant' }), { once: true })
    scrollTo({ top: 400, behavior: 'instant' })
  })
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
})

test('a link down the page is not stopped half way by the snap', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#marketplace .grid .card')).toHaveCount(12)
  // A slow computer can pause in the middle of the glide.
  await page.evaluate(() => addEventListener('click', event => { event.preventDefault(); scrollTo({ top: 300, behavior: 'instant' }) }, { once: true }))
  await front(page).getByRole('link', { name: 'Browse the shop' }).click()
  await page.waitForTimeout(700)
  expect(await page.evaluate(() => scrollY)).toBe(300)
})

test('the full marketplace opens with everything, even after filtering', async ({ page }) => {
  await page.goto('/marketplace')
  await page.getByRole('button', { name: 'Free', exact: true }).click()
  await expect(page).toHaveURL(/type=free/)
  await page.goto('/marketplace')
  await expect(page.locator('.grid .card')).toHaveCount(12)
  await expect(page).toHaveURL(/\/marketplace$/)
})

test('the page never moves by itself for people who ask for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('#marketplace .grid .card')).toHaveCount(12)
  await front(page).hover()
  await page.mouse.wheel(0, 120)
  await page.waitForTimeout(700)
  expect(await page.evaluate(() => scrollY)).toBe(120)
})

for (const [width, height] of [[1440, 860], [390, 844]]) {
  test(`every slide has the same space above and below, and the footer says who made it, at ${width}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.locator('#marketplace .grid .card')).toHaveCount(12)
    const bands = await page.evaluate(() => ['how-it-works', 'safety', 'campus-map', 'trust'].map(id => {
      const band = document.getElementById(id), box = band.getBoundingClientRect(), inside = band.querySelector('.container')
      const parts = [...inside.querySelectorAll('*')].map(node => node.getBoundingClientRect()).filter(part => part.height > 2)
      return { id, colour: getComputedStyle(band).backgroundColor, uneven: Math.abs(Math.min(...parts.map(part => part.top)) - box.top - (box.bottom - Math.max(...parts.map(part => part.bottom)))) }
    }))
    for (const band of bands) expect(band.uneven, band.id).toBeLessThan(3)
    const shop = await page.locator('#marketplace').evaluate(node => getComputedStyle(node).backgroundColor)
    const colours = [bands[0].colour, shop, ...bands.slice(1).map(band => band.colour)]
    for (let i = 1; i < colours.length; i++) expect(colours[i]).not.toBe(colours[i - 1])
    await expect(page.locator('.footer')).toContainText('Made by Chance Shungu')
  })
}
