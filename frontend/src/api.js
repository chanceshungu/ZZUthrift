export const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000'
let refreshPromise = null

export function imgUrl(url) {
  if (!url) return null
  return url.startsWith('http') ? url : API_BASE + url
}

function token() {
  return localStorage.getItem('zzu_token')
}

export async function api(path, { method = 'GET', body, form } = {}, retry = true) {
  const headers = {}
  if (token()) headers.Authorization = `Bearer ${token()}`
  let payload
  if (form) {
    payload = form
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const res = await fetch(API_BASE + path, { method, headers, body: payload, credentials: 'include' })
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const noRefresh = ['/auth/refresh', '/auth/verify', '/auth/request-code', '/auth/logout']
    if (res.status === 401 && retry && !noRefresh.includes(path)) {
      try {
        if (!refreshPromise) {
          refreshPromise = api('/auth/refresh', { method: 'POST' }, false)
            .finally(() => { refreshPromise = null })
        }
        const refreshed = await refreshPromise
        localStorage.setItem('zzu_token', refreshed.token)
        window.dispatchEvent(new CustomEvent('zzu:token-refreshed', { detail: refreshed.token }))
        return api(path, { method, body, form }, false)
      } catch { /* fall through to session expiry */ }
    }
    const msg = typeof data.detail === 'string' ? data.detail : 'Something went wrong'
    const err = new Error(msg)
    err.status = res.status
    if (res.status === 401) {
      localStorage.removeItem('zzu_token')
      window.dispatchEvent(new CustomEvent('zzu:auth-expired'))
    }
    throw err
  }
  return data
}

export function notify(message, kind = 'info') {
  window.dispatchEvent(new CustomEvent('zzu:toast', { detail: { message, kind } }))
}
