import { useLayoutEffect, useRef } from 'react'

const TIMING = { duration: 650, easing: 'cubic-bezier(.32, .72, 0, 1)', fill: 'backwards' }

// Slides items to their new spots. Call remember() just before the list changes.
export default function useGlide(items) {
  const grid = useRef(null)
  const before = useRef(null)
  const running = useRef([])

  const remember = () => {
    if (!grid.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const origin = grid.current.getBoundingClientRect()
    before.current = new Map([...grid.current.children].map(node => {
      const box = node.getBoundingClientRect()
      return [node, { left: box.left - origin.left, top: box.top - origin.top }]
    }))
  }

  useLayoutEffect(() => {
    const old = before.current
    before.current = null
    if (!old || !grid.current) return
    running.current.forEach(animation => animation.cancel())
    const { offsetLeft, offsetTop } = grid.current
    const origin = grid.current.getBoundingClientRect().top
    const near = top => top + origin > -innerHeight && top + origin < 2 * innerHeight
    // Read every position first, because writing between reads is slow.
    const moves = [...grid.current.children].map(node => ({
      node, from: old.get(node), left: node.offsetLeft - offsetLeft, top: node.offsetTop - offsetTop,
    })).filter(({ from, left, top }) => from && (near(from.top) || near(top)) &&
      (Math.abs(from.left - left) > 1 || Math.abs(from.top - top) > 1))
    running.current = moves.map(({ node, from, left, top }, index) => node.animate([
      { transform: `translate(${from.left - left}px, ${from.top - top}px)` },
      { transform: 'none' },
    ], { ...TIMING, delay: Math.min(index, 8) * 25 }))
  }, [items])

  return [grid, remember]
}
