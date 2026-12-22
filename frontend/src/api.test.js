import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, endSession, imgUrl, notify, refreshSession, setSession } from './api'

const user = { id: 7 }
const unauthorized = () => Response.json({ detail: 'Session expired' }, { status: 401 })

afterEach(() => {
  setSession(null, null)
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('API client', () => {
  it('uses the in-memory token and a JSON body, never the legacy browser value', async () => {
    localStorage.setItem('zzu_token', 'obsolete')
    setSession('campus-token', user)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }))
    await api('/events', { method: 'POST', body: { name: 'visit' } })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/events',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer campus-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'visit' }),
      }),
    )
  })

  it('rotates once for concurrent unauthorized requests and retries with the new credential', async () => {
    setSession('old', user)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, { headers }) => {
      if (url.endsWith('/auth/refresh')) return Response.json({ token: 'next', user })
      return headers.Authorization === 'Bearer next' ? Response.json({ ok: true }) : unauthorized()
    })
    expect(await Promise.all([api('/a'), api('/b')])).toEqual([{ ok: true }, { ok: true }])
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(1)
    expect(localStorage.getItem('zzu_token')).toBeNull()
  })

  it('announces expiry once if the refresh cookie has also expired', async () => {
    setSession('old', user)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => unauthorized())
    const listener = vi.fn()
    window.addEventListener('zzu:auth-expired', listener, { once: true })
    await expect(api('/auth/me')).rejects.toThrow('Session expired')
    expect(listener).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await expect(api('/auth/me')).rejects.toThrow()
    expect(fetchMock.mock.calls.at(-1)[1].headers).not.toHaveProperty('Authorization')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('does not replay a write after another account signs in', async () => {
    setSession('old', user)
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => unauthorized())
      .mockResolvedValueOnce(Response.json({ user: { id: 8 }, token: 'different-user' }))
    await expect(api('/messages', { method: 'POST', body: { text: 'Hi' } })).rejects.toThrow('Session changed')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores a stale refresh when a new account signs in', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ user, token: 'old' }))
      .mockResolvedValueOnce(Response.json({}))
    const restoring = refreshSession()
    setSession('new', { id: 8 })
    expect(await restoring).toBeNull()
    await api('/listings')
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer new')
  })

  it('waits for a pending refresh before revoking the session during logout', async () => {
    setSession('old', user)
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ user, token: 'new' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json([]))
    await Promise.all([refreshSession(), endSession()])
    expect(fetchMock.mock.calls[1]).toEqual([
      'http://localhost:8000/auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'include', headers: { Authorization: 'Bearer new' } }),
    ])
    await api('/listings')
    expect(fetchMock.mock.calls[2][1].headers).not.toHaveProperty('Authorization')
  })

  it('resolves image URLs and emits toast messages', () => {
    expect(imgUrl('/uploads/item.webp')).toBe('http://localhost:8000/uploads/item.webp')
    const listener = vi.fn()
    window.addEventListener('zzu:toast', listener, { once: true })
    notify('Saved')
    expect(listener.mock.calls[0][0].detail.message).toBe('Saved')
  })

  it('gives up on a silent server with a message the student can act on', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'))
    await expect(api('/listings')).rejects.toThrow('took too long')
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })

  it('reports an interrupted answer instead of returning empty data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"account":'))
    await expect(api('/users/me/export')).rejects.toThrow('cut off')
  })
})
