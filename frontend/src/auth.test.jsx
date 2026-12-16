import { StrictMode, useEffect } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { api, setSession } from './api'
import { AuthProvider, useAuth } from './auth'

function Student() {
  const { user, loading, signOut } = useAuth()
  useEffect(() => { api('/listings') }, [])
  if (loading) return <span>Checking</span>
  return user ? <button onClick={signOut}>Sign out {user.name}</button> : <span>Guest</span>
}

afterEach(() => {
  cleanup()
  setSession(null, null)
  localStorage.clear()
  vi.restoreAllMocks()
})

it('restores through one cookie-only POST under StrictMode before loading personalized data', async () => {
  localStorage.setItem('zzu_token', 'obsolete')
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (url.endsWith('/auth/refresh')) return Response.json({ token: 'access', user: { id: 7, name: 'Lee' } })
    if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 })
    return Response.json([])
  })
  render(<StrictMode><AuthProvider><Student /></AuthProvider></StrictMode>)
  const logout = await screen.findByRole('button', { name: 'Sign out Lee' })
  const calls = fetchMock.mock.calls
  expect(calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(1)
  expect(calls[0]).toEqual([
    'http://localhost:8000/auth/refresh',
    expect.objectContaining({ method: 'POST', credentials: 'include', headers: {} }),
  ])
  const listings = calls.filter(([url]) => url.endsWith('/listings'))
  expect(listings.length).toBeGreaterThan(0)
  for (const [, config] of listings) expect(config.headers.Authorization).toBe('Bearer access')
  expect(localStorage.getItem('zzu_token')).toBeNull()
  fireEvent.click(logout)
  expect(await screen.findByText('Guest')).toBeInTheDocument()
})

it('continues loading public listings as a guest when there is no cookie', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json([]))
  render(<AuthProvider><Student /></AuthProvider>)
  expect(await screen.findByText('Guest')).toBeInTheDocument()
  expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty('Authorization')
})
