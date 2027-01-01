import { expect, test } from '@playwright/test'

const user = { id: 7, name: 'Sam Lee', email: 'student@wsu.edu', notify_messages: true, notify_offers: false }
const seller = { id: 8, name: 'Kai Park' }
const listing = {
  id: 42, owner_id: 8, owner: seller, title: 'Winter coat, size L', category: 'clothes', condition: 'like_new', size: 'L',
  pickup_area: 'Chinook Student Center', listing_type: 'sell', price: 30, status: 'available', images: [], created_at: '2026-10-01T03:00:00',
}
const messages = Array.from({ length: 14 }, (_, index) => ({
  id: index + 1, sender_id: index % 2 ? 7 : 8, body: `Message ${index + 1}`, created_at: '2026-10-01T03:00:00', read: true,
}))
const mock = (page, answer = () => undefined) => page.route('http://localhost:8000/**', async route => {
  const { pathname } = new URL(route.request().url())
  const custom = await answer(route.request(), pathname)
  if (custom) return route.fulfill(custom)
  return route.fulfill({ json: {
    '/auth/refresh': { token: 'access', user }, '/auth/ws-ticket': { ticket: 'sample' }, '/listings': [listing],
    '/conversations/3': { id: 3, buyer: user, seller, listing }, '/conversations/3/messages': messages,
  }[pathname] ?? [] })
})

test('an item card says only its price and name', async ({ page }) => {
  await mock(page)
  await page.goto('/')
  await expect(page.locator('.grid .card-body')).toHaveText('$30Winter coat, size L')
})

test('reporting a message asks why before anything is sent', async ({ page }) => {
  const sent = []
  await mock(page, (request, path) => {
    if (path !== '/reports') return
    sent.push(request.postDataJSON())
    return sent.length === 1 ? { status: 503, json: { detail: 'Try later' } } : { status: 201, json: {} }
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/inbox/3')
  await page.getByRole('button', { name: 'Report', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Report message' })
  await expect(dialog.locator('.report-reasons button')).toHaveCount(7)
  await page.setViewportSize({ width: 1280, height: 551 })  // A laptop with the browser's bars showing.
  expect(await dialog.evaluate(node => node.scrollHeight - node.clientHeight)).toBe(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await dialog.getByRole('button', { name: 'Scam, fraud or spam' }).click()
  await dialog.getByRole('button', { name: 'Back' }).click()
  await expect(dialog.getByRole('heading', { name: 'Why are you reporting this message?' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Threats or violence' }).click()
  await expect(dialog.getByRole('heading', { name: 'Threats or violence' })).toBeFocused()
  await expect(dialog.getByText('call 911')).toBeVisible()
  await dialog.getByLabel(/^Anything we should know/).pressSequentially('He keeps writing')
  expect(sent).toEqual([])
  await dialog.getByRole('button', { name: 'Send report' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Try later')
  await expect(dialog.getByLabel(/^Anything we should know/)).toHaveValue('He keeps writing')
  await dialog.getByRole('button', { name: 'Send report' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Thanks. The message was sent for review.')).toBeVisible()
  expect(sent[1]).toEqual({ target_type: 'message', target_id: 1, reason: 'threats', details: 'He keeps writing' })
})

test('a notification switch slides at once and goes back if saving fails', async ({ page }) => {
  let finish
  await mock(page, async (request, path) => {
    if (path !== '/users/me' || request.method() !== 'PATCH') return
    await new Promise(done => { finish = done })
    return { status: 503, json: { detail: 'Try later' } }
  })
  await page.goto('/settings')
  const offers = page.getByRole('switch', { name: /^Offers/ })
  await expect(page.getByRole('switch', { name: /^Messages/ })).toBeChecked()
  await expect(offers).not.toBeChecked()
  const knob = () => offers.evaluate(node => new DOMMatrix(getComputedStyle(node, '::after').transform).e + (parseFloat(getComputedStyle(node, '::after').translate) || 0))
  await offers.click()
  await expect(offers).toBeChecked()
  await expect.poll(knob).toBe(20)
  await expect.poll(() => typeof finish).toBe('function')
  finish()
  await expect(offers).not.toBeChecked()
  await expect(page.getByText('Try later')).toBeVisible()
  await expect.poll(knob).toBe(0)
})

for (const reducedMotion of ['no-preference', 'reduce']) {
  test.describe(`motion set to ${reducedMotion}`, () => {
    test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion }))

    test('the heart fills up when an item is saved and empties when it is not', async ({ page }) => {
      await mock(page)
      await page.goto('/')
      const heart = page.getByRole('button', { name: /^(Save|Unsave) Winter coat/ })
      const fill = () => heart.locator('.heart-fill').evaluate(node => getComputedStyle(node).clipPath)
      expect(await fill()).toBe('inset(100% 0px 0px)')
      await heart.evaluate(node => {
        window.filled = false
        node.addEventListener('transitionrun', event => { if (event.propertyName === 'clip-path') window.filled = true })
      })
      await heart.click()
      await expect(heart).toHaveAttribute('aria-pressed', 'true')
      await expect.poll(fill).toBe('inset(0px)')
      expect(await page.evaluate(() => window.filled)).toBe(reducedMotion === 'no-preference')
      await heart.click()
      await expect.poll(fill).toBe('inset(100% 0px 0px)')
    })

    test('a sent message slides up from the message box and ends in view', async ({ page }) => {
      await mock(page, (request, path) => path === '/conversations/3/messages' && request.method() === 'POST'
        ? { json: { id: 90, sender_id: 7, body: 'See you there', created_at: '2026-10-02T03:00:00' } } : undefined)
      await page.goto('/inbox/3')
      await expect(page.locator('.bubble')).toHaveCount(14)
      await expect(page.locator('.bubble.sent')).toHaveCount(0)
      const last = page.locator('.bubble').last()
      const gap = async () => {
        const [bubble, dock] = await Promise.all([last.boundingBox(), page.locator('.message-dock').boundingBox()])
        return dock.y - bubble.y - bubble.height
      }
      await expect.poll(gap).toBeGreaterThanOrEqual(0)
      await page.evaluate(() => {
        window.started = []
        document.addEventListener('animationstart', event => window.started.push(event.animationName), true)
      })
      await page.getByRole('textbox', { name: 'Message' }).fill('See you there')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(last).toContainText('See you there')
      await expect.poll(gap).toBeGreaterThanOrEqual(0)
      expect((await page.evaluate(() => window.started)).includes('message-sent')).toBe(reducedMotion === 'no-preference')
    })
  })
}
