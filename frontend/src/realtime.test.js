import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setSession } from './api'
import { connectRealtime, disconnectRealtime, onRealtime } from './realtime'

const sockets = []
class FakeSocket {
  constructor(url) {
    this.url = new URL(url)
    sockets.push(this)
  }
  close() { this.onclose() }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeSocket)
  setSession('access-only', { id: 7 })
})

afterEach(() => {
  disconnectRealtime()
  setSession(null, null)
  sockets.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('exchanges a bearer credential for a fresh URL-encoded ticket on every connection', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ticket: 'ticket-1+/', expires_in: 30 }))
    .mockResolvedValueOnce(Response.json({ ticket: 'ticket-2', expires_in: 30 }))
  connectRealtime()
  await vi.advanceTimersByTimeAsync(0)
  expect(fetchMock.mock.calls[0]).toEqual([
    'http://localhost:8000/auth/ws-ticket',
    expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer access-only' } }),
  ])
  expect(sockets[0].url.href).toBe('ws://localhost:8000/ws?ticket=ticket-1%2B%2F')
  sockets[0].close()
  await vi.advanceTimersByTimeAsync(2000)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(sockets[1].url.href).toBe('ws://localhost:8000/ws?ticket=ticket-2')
  const receive = vi.fn()
  const unsubscribe = onRealtime(receive)
  sockets[1].onmessage({ data: '{"unread":1}' })
  expect(receive).toHaveBeenCalledWith({ unread: 1 })
  unsubscribe()
  disconnectRealtime()
  await vi.advanceTimersByTimeAsync(60000)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('ignores a ticket arriving after logout', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ticket: 'late', expires_in: 30 }))
  connectRealtime()
  disconnectRealtime()
  await vi.advanceTimersByTimeAsync(0)
  expect(sockets).toHaveLength(0)
})
