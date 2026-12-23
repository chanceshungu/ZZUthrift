import { useEffect, useRef, useState } from 'react'
import { PauseIcon, PlayIcon } from '../icons'
import { CATEGORIES } from './shared'

const PANELS = [{ value: '', label: 'All' }, ...CATEGORIES]

// The open photo only previews a category. Listings change when one is chosen.
export default function CategoryPanels({ category, onChoose, rotate }) {
  const bar = useRef(null)
  const chosen = Math.max(0, PANELS.findIndex(item => item.value === category))
  const [preview, setPreview] = useState(null)
  const [playing, setPlaying] = useState(true)
  const open = preview ?? chosen
  const openRef = useRef(open)
  openRef.current = open
  const canRotate = rotate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const moving = canRotate && playing

  // Narrow screens scroll sideways. Use final sizes because the photos are still resizing.
  const center = (index, behavior) => {
    const style = getComputedStyle(bar.current)
    const size = name => parseFloat(style.getPropertyValue(name)) || 0
    bar.current.scrollTo({
      left: index * (size('--closed') + size('--panel-gap')) - (bar.current.clientWidth - size('--open')) / 2,
      behavior,
    })
  }

  useEffect(() => {
    setPreview(null)
    center(chosen, 'instant')
  }, [chosen])

  useEffect(() => {
    if (!moving) return
    const timer = setInterval(() => {
      if (document.hidden || bar.current.matches(':hover') || bar.current.contains(document.activeElement)) return
      const next = (openRef.current + 1) % PANELS.length
      setPreview(next)
      center(next, 'smooth')
    }, 3000)
    return () => clearInterval(timer)
  }, [moving])

  return (
    <div className="category-carousel">
      <div className="category-panels" role="navigation" aria-label="Browse by category" ref={bar}
        onPointerDown={event => { if (event.pointerType !== 'mouse') setPlaying(false) }}
        onPointerLeave={() => { if (!moving) setPreview(null) }}>
        {PANELS.map((item, index) => (
          <button key={item.value} className={'category-panel' + (index === open ? ' open' : '')}
            aria-pressed={index === chosen} onClick={() => onChoose(item.value)} onFocus={() => setPreview(index)}
            onPointerEnter={event => { if (event.pointerType === 'mouse') setPreview(index) }}>
            {/* Only the face lifts, so the button never slides out from under the mouse. */}
            <span className="category-face">
              <img src={`/categories/${item.value || 'all'}.webp`} alt="" width="720" height="560" />
              <span>{item.label}</span>
            </span>
          </button>
        ))}
      </div>
      {canRotate && <button type="button" className="carousel-toggle" onClick={() => setPlaying(value => !value)}
        aria-label={playing ? 'Pause moving photos' : 'Play moving photos'}>
        {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
      </button>}
    </div>
  )
}
