// One smooth screen change at a time: a photo grows, or a theme spreads.
let current = null

export const canChange = () => Boolean(document.startViewTransition) && !current &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function change(kind, update) {
  const root = document.documentElement
  const transition = document.startViewTransition(update)
  current = transition
  root.dataset.change = kind
  transition.ready.catch(() => {}) // The browser may skip the animation, but it still makes the change.
  transition.finished.catch(() => {}).then(() => {
    if (current !== transition) return
    current = null
    delete root.dataset.change
  })
  return transition
}
