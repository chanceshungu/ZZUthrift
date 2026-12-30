import { createContext, useContext, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { canChange, change } from './transition'

const ThemeContext = createContext(null)

function initialTheme() {
  const saved = localStorage.getItem('zzu_theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(initialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // Follow the system unless the person has picked explicitly.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setTheme(initialTheme())
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // The new theme spreads out from the button that was pressed.
  const toggle = event => {
    const next = theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('zzu_theme', next)
    if (!canChange()) return setTheme(next)
    const box = event.currentTarget.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    const root = document.documentElement
    change('theme', () => {
      root.dataset.theme = next
      flushSync(() => setTheme(next))
    }).ready.then(() => root.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
      { duration: 700, easing: 'cubic-bezier(.32, .72, 0, 1)', pseudoElement: '::view-transition-new(root)' },
    )).catch(() => {})
  }

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>
}

export const useTheme = () => useContext(ThemeContext)
