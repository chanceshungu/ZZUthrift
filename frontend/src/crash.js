import { API_BASE } from './api'

const seen = new Set()
// Bugs in our code throw these. Refusals and lost connections already show their own message.
const BUGS = ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'Error']

// Says what broke and where in our code. It never says who was signed in or which item they had open.
export function reportCrash(error) {
  if (!BUGS.includes(error?.name) || !error.stack?.includes(window.location.origin)) return
  const places = [...error.stack.matchAll(/([\w.-]+\.jsx?)(?:\?[^:\s]*)?:(\d+):(\d+)/g)]
    .slice(0, 20).map(([, file, line, column]) => `${file}:${line}:${column}`)
  const key = `${error.message} ${places[0]}`
  if (!places.length || seen.has(key)) return
  seen.add(key)
  const page = window.location.pathname.toLowerCase().replace(/\/[^/]*[^a-z/-][^/]*/g, '/:id').slice(0, 60)
  fetch(`${API_BASE}/crashes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', keepalive: true,
    body: JSON.stringify({ name: error.name, message: error.message.slice(0, 300), page, places }),
  }).catch(() => {})
}

window.addEventListener('error', event => reportCrash(event.error))
window.addEventListener('unhandledrejection', ({ reason }) => {
  if (reason?.name !== 'Error' && !reason?.offline) reportCrash(reason)
})
