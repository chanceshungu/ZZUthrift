import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api'
import { useAuth } from '../auth'
import { ThemeProvider } from '../theme'
import Home from './Home'
import ListingDetail from './ListingDetail'
import CreateListing from './CreateListing'
import Inbox from './Inbox'
import Login from './Login'
import Profile from './Profile'
import Settings from './Settings'
import Activity from './Activity'
import Admin from './Admin'
import Dashboard from './Dashboard'

vi.mock('../auth', () => ({ useAuth: vi.fn() }))
vi.mock('../api', async importOriginal => ({ ...await importOriginal(), api: vi.fn() }))

const buyer = { id: 7, name: 'Jo Hale', email: 'jo@wsu.edu' }
const seller = {
  id: 8, name: 'Kai Lee', created_at: '2026-01-12T15:30:00Z', bio: 'Selling my old textbooks.',
  major: 'Biology', school_year: 'Senior', verified_wsu: true, rating_avg: 4.5, rating_count: 2,
}
const listing = {
  id: 12, owner_id: seller.id, owner: seller, title: 'Chemistry textbook', price: 22,
  description: 'Clean copy, no highlights.', category: 'textbooks', listing_type: 'sell',
  condition: 'good', pickup_area: 'CUB', status: 'available', created_at: '2026-04-17T10:00:00Z',
  images: [{ id: 1, url: '/uploads/front.webp' }, { id: 2, url: '/uploads/back.webp' }],
  is_favorited: false, negotiable: true,
}

function renderPage(url, user = null) {
  useAuth.mockReturnValue({ user, loading: false })
  const { container } = render(
    <MemoryRouter initialEntries={[url]}>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/listing/:id" element={<ListingDetail />} />
          <Route path="/profile/:id" element={<Profile />} />
          <Route path="/settings" element={<ThemeProvider><Settings /></ThemeProvider>} />
          <Route path="/sell" element={<CreateListing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/dashboard" element={<Dashboard />} />
        </Routes>
      </main>
    </MemoryRouter>,
  )
  return async () => expect(await axe(container)).toHaveNoViolations()
}

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  api.mockImplementation(async path => {
    if (path === '/listings/12') return listing
    if (path.startsWith('/listings?')) return /status=(sold|traded)/.test(path) ? [] : [listing]
    if (path === '/conversations') return [{
      id: 3, listing, buyer, seller, unread_count: 1, last_message: { body: 'Tomorrow works for me.' },
    }]
    if (path === '/users/8') return seller
    if (path === '/users/8/ratings') return []
    if (path === '/listings/mine' || path === '/offers' || path.startsWith('/admin/')) {
      if (path === '/admin/status') return { environment: 'production', open_reports: 0, last_cleanup: null, cleanup_overdue: true, last_backup: null, backup_overdue: true }
      if (path.startsWith('/admin/members')) return { total: 1, items: [{ ...buyer, created_at: '2026-01-12T15:30:00', email_verified_at: null, suspended_at: null, is_admin: false, listing_count: 1, wanted_count: 0 }] }
      return []
    }
    if (path === '/listings/deleted') return [{ id: 40, title: 'Desk lamp', restore_until: '2026-12-29T10:00:00' }]
    if (path === '/listings/40/restore') return { ...listing, id: 40, title: 'Desk lamp' }
    if (path === '/users/me/delete-code') return { ok: true }
    if (path === '/users/me/delete') return { deleted: false }
    if (path === '/events' || path === '/auth/request-code') return { ok: true }
    throw Error(`Unexpected request for ${path}`)
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('Marketplace page accessibility', () => {
  it('renders the home page with populated listings and filters', async () => {
    const check = renderPage('/')
    await screen.findByRole('button', { name: `Save ${listing.title}` })
    await check()
  })

  it('labels the search results and active filters', async () => {
    const check = renderPage('/?q=chemistry&condition=good', buyer)
    await screen.findByRole('button', { name: `Save ${listing.title}` })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('chemistry')
    await check()
  })

  it('shows listing photos and buyer actions', async () => {
    const check = renderPage('/listing/12', buyer)
    await screen.findByRole('heading', { name: listing.title })
    expect(screen.getByRole('button', { name: 'Make offer' })).toBeEnabled()
    await check()
  })

  it('does not ask for a price offer on a free item', async () => {
    const original = api.getMockImplementation()
    api.mockImplementation(async (path, ...rest) => path === '/listings/12'
      ? { ...listing, listing_type: 'free', price: null } : original(path, ...rest))
    renderPage('/listing/12', buyer)
    expect(await screen.findByRole('button', { name: 'Message' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Make offer' })).toBeNull()
  })

  it('announces the invalid field and exposes keyboard selection when creating a listing', async () => {
    const check = renderPage('/sell', seller)
    await check()
    fireEvent.click(screen.getByRole('button', { name: 'Skip photos for now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to details' }))
    const title = screen.getByLabelText('Title')
    expect(title).toHaveFocus()
    expect(title).toHaveAccessibleDescription(/at least 3 characters/)
    const category = screen.getByRole('combobox', { name: 'Category' })
    fireEvent.keyDown(category, { key: 'ArrowDown' })
    fireEvent.keyDown(category, { key: 'ArrowDown' })
    expect(category).toHaveAttribute('aria-expanded', 'true')
    await check()
    fireEvent.keyDown(category, { key: 'Enter' })
    expect(category).toHaveTextContent('Textbooks')
  })

  it('displays a populated inbox with an accessible link to a conversation', async () => {
    const check = renderPage('/inbox', buyer)
    const thread = await screen.findByRole('link', { name: /Kai Lee.*Tomorrow works/ })
    expect(thread).toHaveAttribute('href', '/inbox/3')
    await check()
  })

  it('labels both steps of sign-in', async () => {
    const check = renderPage('/login')
    await check()
    fireEvent.change(screen.getByLabelText('WSU email'), { target: { value: buyer.email } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
    expect(await screen.findByLabelText('6-digit code')).toHaveFocus()
    await check()
  })

  it('asks a returning student for the two checks only when the server does', async () => {
    const signIn = vi.fn()
    const check = renderPage('/login')
    useAuth.mockReturnValue({ user: null, loading: false, signIn })
    const sent = []
    const answer = api.getMockImplementation()
    api.mockImplementation(async (path, options) => {
      if (path !== '/auth/verify') return answer(path, options)
      sent.push(options.body)
      if (options.body.terms_version && options.body.age_confirmed) return { token: 't', user: buyer }
      throw Object.assign(Error('Confirm you are 18 or older and accept the current terms to continue.'), { status: 403 })
    })
    expect(screen.queryByLabelText(/I am 18 years/)).toBeNull()
    expect(screen.getByLabelText('Keep me signed in')).toBeChecked()
    fireEvent.click(screen.getByLabelText('Keep me signed in'))
    fireEvent.change(screen.getByLabelText('WSU email'), { target: { value: buyer.email } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
    fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    const age = await screen.findByLabelText(/I am 18 years/)
    expect(age).toHaveFocus()
    expect(sent).toEqual([{ email: buyer.email, code: '123456', terms_version: null, age_confirmed: false, remember: false }])
    await check()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(sent).toHaveLength(1)
    fireEvent.click(age)
    fireEvent.click(screen.getByLabelText(/I agree to the/))
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledWith('t', buyer))
  })

  it('labels the profile and its visibility controls when editing', async () => {
    const check = renderPage('/profile/8', seller)
    await screen.findByRole('heading', { name: seller.name })
    await check()
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    expect(screen.getByLabelText('Display name')).toHaveValue(seller.name)
    fireEvent.change(screen.getByLabelText('Major'), { target: { value: 'bio' } })
    expect(screen.getByRole('listbox', { name: 'WSU majors' })).toBeVisible()
    await check()
  })

  it('requires a code and typed confirmation before deleting an account', async () => {
    const check = renderPage('/settings', seller)
    fireEvent.click(await screen.findByRole('button', { name: /^Delete my account/ }))
    const code = await screen.findByLabelText('Code from the email')
    expect(code).toHaveFocus()
    await check()
    fireEvent.change(code, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }))
    expect(screen.getByLabelText('Type DELETE to confirm')).toHaveAccessibleDescription(/capital letters/)
    expect(api).not.toHaveBeenCalledWith('/users/me/delete', expect.anything())
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }))
    expect(await screen.findByText(/operator needs to review/)).toBeVisible()
    expect(api).toHaveBeenCalledWith('/users/me/delete', { method: 'POST', body: { code: '123456', confirm: 'DELETE' } })
  })

  it('explains blocked browser alerts beside the other notification settings', async () => {
    vi.stubGlobal('Notification', { permission: 'denied' })
    const check = renderPage('/settings', seller)
    await screen.findByRole('heading', { name: 'Notifications' })
    expect(screen.getByText(/blocked in your browser/i)).toBeVisible()
    const alerts = screen.getByRole('switch', { name: /Browser alerts/ })
    expect(alerts).not.toBeChecked()
    expect(alerts).toBeDisabled()
    expect(screen.getByRole('switch', { name: /Messages/ })).toBeChecked()
    await check()
  })

  it('shows a photo beside each listing on the dashboard', async () => {
    const original = api.getMockImplementation()
    api.mockImplementation(async path => path === '/listings/mine' ? [listing, { ...listing, id: 13, title: 'No photo yet', images: [] }] : original(path))
    const check = renderPage('/dashboard', seller)
    const row = (await screen.findByRole('link', { name: listing.title })).closest('.dashboard-listing')
    expect(row.querySelector('img').getAttribute('src')).toContain('/uploads/front.webp')
    expect(screen.getByRole('link', { name: 'No photo yet' })).toBeVisible()
    await check()
  })

  it('restores a recently deleted listing from the dashboard', async () => {
    const check = renderPage('/dashboard', seller)
    const restore = await screen.findByRole('button', { name: 'Restore Desk lamp' })
    await check()
    fireEvent.click(restore)
    expect(await screen.findByRole('link', { name: 'Desk lamp' })).toHaveAttribute('href', '/listing/40')
    expect(screen.queryByRole('button', { name: 'Restore Desk lamp' })).toBeNull()
  })

  it('warns operators that they are on the live system', async () => {
    const check = renderPage('/admin', seller)
    expect(await screen.findByText(/LIVE PRODUCTION/)).toBeVisible()
    const [cleanupWarning, backupWarning] = screen.getAllByRole('alert')
    expect(cleanupWarning).toHaveTextContent('cleanup has not succeeded')
    expect(backupWarning).toHaveTextContent('backup has not succeeded')
    await check()
  })

  it('labels the member list for operators', async () => {
    const check = renderPage('/admin?tab=members', seller)
    expect(await screen.findByRole('button', { name: 'Suspend Jo Hale' })).toBeEnabled()
    expect(screen.getByText('Email not confirmed')).toBeVisible()
    await check()
  })
})
