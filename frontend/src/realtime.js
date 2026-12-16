// Live connection to the API. One socket per tab; components subscribe to
// events. Reconnects with backoff; pages keep a slow polling fallback so a
// dead socket degrades to "slightly delayed" instead of "silent".
import { API_BASE } from './api'

const subscribers = new Set()
let socket = null
let currentToken = null
let retryTimer = null
let retryDelay = 2000

function wsUrl(token) {
  const url = new URL(API_BASE + '/ws', window.location.origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('token', token)
  return url.href
}

export function connectRealtime(token) {
  if (!token || token === currentToken) return
  disconnectRealtime()
  currentToken = token
  open()
}

function open() {
  if (!currentToken) return
  try {
    socket = new WebSocket(wsUrl(currentToken))
  } catch {
    scheduleRetry()
    return
  }
  socket.onopen = () => { retryDelay = 2000 }
  socket.onmessage = (e) => {
    let evt
    try { evt = JSON.parse(e.data) } catch { return }
    subscribers.forEach(fn => fn(evt))
  }
  socket.onclose = () => { socket = null; scheduleRetry() }
  socket.onerror = () => { try { socket?.close() } catch {} }
}

function scheduleRetry() {
  if (!currentToken || retryTimer) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    retryDelay = Math.min(retryDelay * 2, 30000)
    open()
  }, retryDelay)
}

export function disconnectRealtime() {
  currentToken = null
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  if (socket) { try { socket.close() } catch {} socket = null }
}

// Returns an unsubscribe function for use inside useEffect.
export function onRealtime(fn) {
  subscribers.add(fn)
  return () => subscribers.delete(fn)
}

export function sendRealtime(payload) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload))
}
