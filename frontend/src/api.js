export const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000'

// Access credentials live in this tab's memory. Changing accounts invalidates
// outstanding requests so a retry can never perform work as another student.
let accessToken = null
let userId = null
let sessionVersion = 0
let refreshPromise = null

export function setSession(token, user) {
  sessionVersion++
  accessToken = token
  userId = user?.id ?? null
  refreshPromise = null
}

export function expireSession() {
  setSession(null, null)
  window.dispatchEvent(new Event('zzu:auth-expired'))
}

export function imgUrl(url) {
  if (!url) return null
  return url.startsWith('http') ? url : API_BASE + url
}

// Free hosting can be slow to answer. Photos also need time on a weak connection.
const TIMEOUT = 30000
const UPLOAD_TIMEOUT = 120000

async function send(url, options) {
  try {
    return await fetch(url, options)
  } catch (err) {
    if (err.name === 'TimeoutError') throw new Error('The server took too long to answer. Check whether your change was saved before trying again.')
    throw Object.assign(new TypeError('Check your connection and try again.'), { offline: true })
  }
}

async function request(path, { method = 'GET', body, form }, token) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  let payload
  if (form) {
    payload = form
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const res = await send(API_BASE + path, {
    method, headers, body: payload, credentials: 'include',
    signal: AbortSignal.timeout(form ? UPLOAD_TIMEOUT : TIMEOUT),
  })
  if (res.status === 204) return null
  const data = await res.json().catch(() => {
    if (res.ok) throw new Error('The answer was cut off. Check your connection and try again.')
    return {} // The error status is enough.
  })
  if (!res.ok) {
    const err = new Error(typeof data.detail === 'string' ? data.detail : 'Something went wrong')
    err.status = res.status
    throw err
  }
  return data
}

// Refresh rotates the HttpOnly cookie. Share one request across React StrictMode
// mounts and concurrent 401 responses. No access token is needed for this POST.
export function refreshSession() {
  if (refreshPromise) return refreshPromise
  const version = sessionVersion
  refreshPromise = request('/auth/refresh', { method: 'POST' }, null)
    .then(({ token, user }) => {
      if (version !== sessionVersion) return null
      if (!token || !user?.id || (userId !== null && user.id !== userId)) {
        throw Object.assign(new Error('Session changed. Sign in again.'), { status: 401 })
      }
      accessToken = token
      userId = user.id
      return user
    })
    .catch(err => {
      if (version === sessionVersion && accessToken && [401, 403].includes(err.status)) expireSession()
      throw err
    })
    .finally(() => {
      if (version === sessionVersion) refreshPromise = null
    })
  return refreshPromise
}

export async function api(path, options = {}) {
  const version = sessionVersion
  // Start rendering immediately, but let the initial cookie check finish
  // before making requests that can include personalized listings or messages.
  if (refreshPromise) {
    try { await refreshPromise } catch (err) {
      if (accessToken || version !== sessionVersion) throw err
    }
  }
  if (version !== sessionVersion) throw new Error('Session changed. Please try again.')
  if (path === '/auth/verify' || path === '/auth/request-code') return request(path, options, null)
  const token = accessToken
  try {
    return await request(path, options, token)
  } catch (err) {
    if (err.status !== 401 || !token || version !== sessionVersion) throw err
    // Another request may already have refreshed while this one was in flight.
    if (token === accessToken) await refreshSession()
    if (version !== sessionVersion) throw err
    const retryToken = accessToken
    try {
      return await request(path, options, retryToken)
    } catch (retryError) {
      if (retryError.status === 401 && version === sessionVersion && retryToken === accessToken) expireSession()
      throw retryError
    }
  }
}

export async function endSession() {
  const version = sessionVersion
  // Revoke the session before dropping the only in-memory credential. A failed
  // network call leaves the user signed in so they can retry signing out.
  await api('/auth/logout', { method: 'POST' })
  if (version === sessionVersion) expireSession()
}

export function notify(message, kind = 'info') {
  window.dispatchEvent(new CustomEvent('zzu:toast', { detail: { message, kind } }))
}
