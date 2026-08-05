import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, imgUrl, notify } from './api'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('API client', () => {
  it('sends the bearer token and JSON body', async () => {
    localStorage.setItem('zzu_token', 'campus-token')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await api('/events', { method: 'POST', body: { name: 'visit' } })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/events',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer campus-token',
          'Content-Type': 'application/json',
        }),
      }),
    )
  })

  it('announces an expired session on 401', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Session expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const listener = vi.fn()
    window.addEventListener('zzu:auth-expired', listener, { once: true })
    await expect(api('/auth/me')).rejects.toThrow('Session expired')
    expect(listener).toHaveBeenCalledOnce()
  })

  it('resolves image URLs and emits toast messages', () => {
    expect(imgUrl('/uploads/item.webp')).toBe('http://localhost:8000/uploads/item.webp')
    const listener = vi.fn()
    window.addEventListener('zzu:toast', listener, { once: true })
    notify('Saved')
    expect(listener.mock.calls[0][0].detail.message).toBe('Saved')
  })
})
