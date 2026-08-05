import { api } from './api'

export function track(name, properties = {}) {
  api('/events', { method: 'POST', body: { name, properties } }).catch(() => {})
}
