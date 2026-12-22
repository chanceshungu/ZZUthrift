// Each connection, including retries, consumes a new 30-second ticket.
import { api, API_BASE } from './api'

const subscribers = new Set()
const INITIAL_RETRY = 2000
const MAX_RETRY = 30000
let connection = null

function wsUrl(ticket) {
  const url = new URL(API_BASE + '/ws', window.location.origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('ticket', ticket)
  return url.href
}

export function connectRealtime() {
  if (connection) return
  connection = { socket: null, timer: null, delay: INITIAL_RETRY }
  open(connection)
}

async function open(client) {
  try {
    const { ticket } = await api('/auth/ws-ticket', { method: 'POST' })
    if (connection !== client) return
    if (!ticket) throw new Error('Missing WebSocket ticket')
    const socket = new WebSocket(wsUrl(ticket))
    client.socket = socket
    socket.onopen = () => { client.delay = INITIAL_RETRY }
    socket.onmessage = event => {
      if (connection !== client || client.socket !== socket) return
      let data
      try { data = JSON.parse(event.data) } catch { return }
      subscribers.forEach(fn => fn(data))
    }
    socket.onclose = () => {
      client.socket = null
      scheduleRetry(client)
    }
    socket.onerror = () => socket.close()
  } catch (err) {
    if (err.status !== 401) scheduleRetry(client)
  }
}

function scheduleRetry(client) {
  if (client !== connection || client.timer) return
  client.timer = setTimeout(() => {
    client.timer = null
    client.delay = Math.min(client.delay * 2, MAX_RETRY)
    open(client)
  }, client.delay * (0.5 + Math.random() / 2)) // Spread reconnections out after a restart.
}

export function disconnectRealtime() {
  const previous = connection
  connection = null
  clearTimeout(previous?.timer)
  previous?.socket?.close()
}

export function onRealtime(fn) {
  subscribers.add(fn)
  return () => subscribers.delete(fn)
}

export function sendRealtime(payload) {
  const socket = connection?.socket
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload))
}
