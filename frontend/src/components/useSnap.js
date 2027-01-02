import { useEffect } from 'react'

// When you stop scrolling between two [data-snap] parts, the page glides on to the next one in the direction you were going.
// Below the last one the page scrolls freely.
export default function useSnap(on) {
  useEffect(() => {
    if (!on || !window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let from = scrollY, last = from, way = 1, timer, held = false, byHand = false
    const settle = () => {
      // Links that travel down the page, and Back, finish on their own.
      if (!byHand || held || document.querySelector('dialog[open]')) return
      const y = scrollY
      const stops = [...document.querySelectorAll('[data-snap]')].map((node, i) => i && Math.round(node.getBoundingClientRect().top + y))
      const i = stops.findLastIndex(stop => stop <= y + 2)
      // A part taller than the screen has to scroll freely, or its end could not be read.
      if (i < 0 || i === stops.length - 1 || y - stops[i] < 3 || stops[i + 1] - stops[i] > innerHeight + 8) { from = y; return }
      // A tiny nudge goes back to where you were.
      scrollTo({ top: Math.abs(y - from) < 30 ? from : way > 0 ? stops[i + 1] : stops[i], behavior: 'smooth' })
    }
    const wait = () => { clearTimeout(timer); timer = setTimeout(settle, 110) }
    const scrolled = () => { if (scrollY !== last) { way = scrollY - last; last = scrollY } wait() }
    const hand = () => { byHand = true }
    const hold = () => { held = byHand = true }
    const release = () => { if (held) { held = false; wait() } }
    const move = event => { if (!event.buttons) release() }
    const events = { scroll: scrolled, wheel: hand, keydown: hand, click: () => { byHand = false }, touchstart: hold, touchend: release, touchcancel: release, mousedown: hold, mouseup: release, mousemove: move }
    for (const [name, run] of Object.entries(events)) addEventListener(name, run, { passive: true })
    return () => {
      clearTimeout(timer)
      for (const [name, run] of Object.entries(events)) removeEventListener(name, run)
    }
  }, [on])
}
