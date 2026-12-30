import { expect, test } from '@playwright/test'

const admin = { id: 7, name: 'Sam Lee', email: 'sam@wsu.edu', created_at: '2026-10-01T03:00:00', is_admin: true }
const seller = { id: 8, name: 'Kai Park', created_at: '2026-10-01T03:00:00' }
const owner = { owner_id: 8, owner_name: 'Kai Park', owner_email: 'kai@wsu.edu', created_at: '2026-10-01T03:00:00' }
const listing = { ...owner, id: 42, owner: seller, title: 'Winter coat', category: 'clothes', listing_type: 'sell', price: 30, status: 'available', images: [] }
const post = { ...owner, id: 5, user_id: 8, user: seller, title: 'Mini fridge', description: '', category: 'dorm', active: true, matches: [], match_count: 0 }
const member = (id, more) => ({ id, name: `Coug ${id}`, email: `coug${id}@wsu.edu`, created_at: '2026-10-01T03:00:00', email_verified_at: '2026-10-01T03:00:00', suspended_at: null, is_admin: false, listing_count: 1, wanted_count: 0, ...more })
const everyone = [member(7, { name: 'Sam Lee', is_admin: true }), ...Array.from({ length: 59 }, (_, n) => member(n + 8))]

// A small server that remembers what was removed, so the lists show the result.
const serve = async (page, user = admin) => {
  const sent = []
  const gone = new Set()
  await page.route('http://localhost:8000/**', route => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (pathname === '/users/8/block') { gone.add('unblocked'); return route.fulfill({ json: { blocked: false } }) }
    if (pathname === '/reports') { sent.push([pathname, request.postDataJSON()]); return route.fulfill({ status: 201, json: {} }) }
    if (request.method() === 'POST' && pathname.startsWith('/admin/')) {
      sent.push([pathname, request.postDataJSON()])
      gone.add(pathname)
      return route.fulfill({ json: { removed: true } })
    }
    const suspended = gone.has('/admin/users/8/suspend') && !gone.has('/admin/users/8/restore')
    const offset = Number(searchParams.get('offset') || 0)
    const people = everyone.filter(row => row.email.includes(searchParams.get('q') || ''))
      .map(row => row.id === 8 && suspended ? { ...row, suspended_at: '2026-12-01T03:00:00' } : row)
    const list = (path, item) => gone.has(path) ? { total: 0, items: [] } : { total: 1, items: [item] }
    return route.fulfill({ json: {
      '/auth/refresh': { token: 'access', user }, '/auth/ws-ticket': { ticket: 'sample' },
      '/listings/42': listing, '/users/8': { ...seller, bio: 'Rude words', avatar_url: gone.has('/admin/members/8/clear/photo') ? null : '/a.png' }, '/users/7': user,
      '/users/me/blocked': gone.has('unblocked') ? [] : [{ id: 8, name: 'Kai Park' }], '/wanted': gone.has('/admin/wanted/5/remove') ? [] : [post],
      '/admin/status': { environment: 'development', open_reports: 1, last_cleanup: null, cleanup_overdue: false },
      '/admin/events/summary': { visit: 3 },
      '/admin/reports': [{ id: 3, target_type: 'listing', target_id: 42, reason: 'scam', details: '', status: 'open' }],
      '/admin/members': { total: people.length, items: people.slice(offset, offset + 50) },
      '/admin/listings': list('/admin/listings/42/remove', listing), '/admin/wanted': list('/admin/wanted/5/remove', post),
    }[pathname] ?? [] })
  })
  return sent
}
const confirmWith = async (page, button) => {
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: button })).toBeDisabled()
  await dialog.getByLabel(/^Reason/).fill('Breaks the rules')
  await dialog.getByRole('button', { name: button }).click()
  await expect(dialog).toHaveCount(0)
}

test('a big admin action asks for a new code once', async ({ page }) => {
  const sent = await serve(page)
  let confirmed = false
  await page.route('http://localhost:8000/admin/**', route => {
    const { pathname } = new URL(route.request().url())
    if (route.request().method() !== 'POST') return route.fallback()
    if (pathname === '/admin/confirm-code') return route.fulfill({ json: { ok: true } })
    if (pathname === '/admin/confirm') {
      confirmed = route.request().postDataJSON().code === '123456'
      return confirmed ? route.fulfill({ json: { ok: true } }) : route.fulfill({ status: 400, json: { detail: 'That code is wrong or expired. Request a new one.' } })
    }
    return confirmed ? route.fallback() : route.fulfill({ status: 428, json: { detail: 'Enter a new code from your email to continue.' } })
  })
  await page.goto('/admin?tab=members')
  await page.getByRole('button', { name: 'Suspend Coug 8' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Reason/).fill('Breaks the rules')
  await dialog.getByRole('button', { name: 'Suspend account' }).click()
  const code = dialog.getByLabel('Code from your email')
  await expect(code).toBeFocused()
  await expect(dialog.getByRole('button', { name: 'Suspend account' })).toBeDisabled()
  await code.fill('111111')
  await dialog.getByRole('button', { name: 'Suspend account' }).click()
  await expect(dialog.getByRole('alert')).toContainText('wrong or expired')
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue('Breaks the rules')
  await code.fill('123456')
  await dialog.getByRole('button', { name: 'Suspend account' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore Coug 8' })).toBeVisible()
  expect(sent).toEqual([['/admin/users/8/suspend', { reason: 'Breaks the rules' }]])
})

test('an admin finds a member, then suspends and restores them', async ({ page }) => {
  const sent = await serve(page)
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Members' }).click()
  await expect(page).toHaveURL(/tab=members/)
  await expect(page.getByText('60 found')).toBeVisible()
  await expect(page.locator('.activity-row')).toHaveCount(50)
  await expect(page.locator('.activity-list')).toHaveCSS('padding-left', '20px')
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(page.locator('.activity-row')).toHaveCount(60)
  await expect(page.getByRole('button', { name: 'Suspend Sam Lee' })).toHaveCount(0)

  await page.getByRole('searchbox', { name: 'Search members' }).fill('coug8@')
  await expect(page.getByText('1 found')).toBeVisible()
  await page.getByRole('button', { name: 'Suspend Coug 8' }).click()
  await confirmWith(page, 'Suspend account')
  await page.getByRole('button', { name: 'Restore Coug 8' }).click()
  await confirmWith(page, 'Restore account')
  await expect(page.getByRole('button', { name: 'Suspend Coug 8' })).toBeVisible()
  expect(sent).toEqual([
    ['/admin/users/8/suspend', { reason: 'Breaks the rules' }], ['/admin/users/8/restore', { reason: 'Breaks the rules' }],
  ])
})

test('an admin takes down a listing and a wanted post from the lists', async ({ page }) => {
  const sent = await serve(page)
  await page.goto('/admin?tab=listings')
  await page.getByRole('button', { name: 'Remove Winter coat' }).click()
  await confirmWith(page, 'Remove listing')
  await expect(page.getByText('Nothing found')).toBeVisible()
  await page.getByRole('button', { name: 'Wanted posts' }).click()
  await page.getByRole('button', { name: 'Remove Mini fridge' }).click()
  await confirmWith(page, 'Remove post')
  await expect(page.getByText('Nothing found')).toBeVisible()
  expect(sent.map(([path]) => path)).toEqual(['/admin/listings/42/remove', '/admin/wanted/5/remove'])
})

test('a report leads straight to the action, with its number filled in', async ({ page }) => {
  const sent = await serve(page)
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Remove listing' }).click()
  await expect(page.getByLabel(/^Reason/)).toHaveValue('Report #3: scam')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove listing' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toEqual([['/admin/listings/42/remove', { reason: 'Report #3: scam', rule: 'scam' }]])
})

test('an admin removes things right where they see them', async ({ page }) => {
  await serve(page)
  await page.goto('/wanted')
  await page.getByRole('button', { name: 'Remove Mini fridge' }).click()
  await confirmWith(page, 'Remove post')
  await expect(page.getByText('Mini fridge')).toHaveCount(0)
  await page.goto('/listing/42')
  await page.getByRole('button', { name: 'Remove as admin' }).click()
  await confirmWith(page, 'Remove listing')
  await expect(page).not.toHaveURL(/listing/)
})

test('students never see admin buttons', async ({ page }) => {
  await serve(page, { ...admin, is_admin: false })
  await page.goto('/listing/42')
  await expect(page.getByRole('button', { name: 'More options' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove as admin' })).toHaveCount(0)
  await page.goto('/wanted')
  await expect(page.getByText('Mini fridge')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Mini fridge' })).toHaveCount(0)
})

test('a student reports a wanted post and unblocks someone', async ({ page }) => {
  const sent = await serve(page, { ...admin, is_admin: false })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/wanted')
  await page.getByRole('button', { name: 'More options for Mini fridge' }).click()
  const dots = await page.getByRole('button', { name: 'More options for Mini fridge' }).boundingBox()
  const menu = await page.getByRole('button', { name: 'Report post' }).boundingBox()
  expect(Math.abs(menu.x + menu.width - dots.x - dots.width)).toBeLessThan(24)
  await page.getByRole('button', { name: 'Report post' }).click()
  await page.getByLabel('Why are you reporting this?').selectOption('scam')
  await page.getByRole('button', { name: 'Send report' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toEqual([['/reports', { target_type: 'wanted', target_id: 5, reason: 'scam', details: '' }]])

  await page.goto('/settings')
  // Both are measured in the same frame, since the page may still be sliding in.
  const gap = await page.getByRole('button', { name: 'Unblock Kai Park' }).evaluate(button =>
    button.getBoundingClientRect().top - button.closest('li').querySelector('strong').getBoundingClientRect().bottom)
  expect(gap).toBeLessThan(0)
  await page.getByRole('button', { name: 'Unblock Kai Park' }).click()
  await expect(page.getByText('You unblocked Kai Park.')).toBeVisible()
  await expect(page.getByText('People you blocked')).toHaveCount(0)
})

test('an admin removes a profile photo and says why', async ({ page }) => {
  const sent = await serve(page)
  await page.goto('/profile/8')
  await page.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('button', { name: 'Remove photo as admin' }).click()
  await page.getByLabel('What we tell the owner').selectOption('harassment')
  await confirmWith(page, 'Remove photo')
  await page.getByRole('button', { name: 'More options' }).click()
  await expect(page.getByRole('button', { name: 'Remove bio as admin' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove photo as admin' })).toHaveCount(0)
  expect(sent).toEqual([['/admin/members/8/clear/photo', { reason: 'Breaks the rules', rule: 'harassment' }]])
})

for (const width of [320, 1366]) {
  test(`the admin lists fit a ${width}px screen`, async ({ page }) => {
    await serve(page)
    await page.setViewportSize({ width, height: 800 })
    for (const tab of ['reports', 'members', 'listings', 'wanted', 'history']) {
      await page.goto(`/admin?tab=${tab}`)
      await expect(page.locator('.admin-tabs .on')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    }
    await page.goto('/listing/42')
    const [back, more] = await Promise.all(['Back', 'More options'].map(name => page.getByRole('button', { name, exact: true }).boundingBox()))
    expect(Math.abs(back.y + back.height / 2 - more.y - more.height / 2)).toBeLessThan(4)
    expect(more.x + more.width).toBeLessThanOrEqual(width)
  })
}
