import { useEffect, useRef, useState } from 'react'
import { ArrowRightIcon, PauseIcon, PlayIcon } from '../icons'
import { CATEGORIES } from './shared'

const PHOTOS = [{ value: 'all' }, ...CATEGORIES]
const COUNT = PHOTOS.length

// Pictures only. The menu beside Sort picks a category.
export default function PhotoCarousel() {
  const row = useRef(null)
  const start = useRef(null)
  // Keeps counting past the last photo, and the styles loop it around.
  const [position, setPosition] = useState(0)
  const open = (position % COUNT + COUNT) % COUNT
  const [playing, setPlaying] = useState(true)
  const canRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // Starts over after every move, so a photo picked by hand also gets its full time.
  useEffect(() => {
    if (!canRotate || !playing) return
    const timer = setInterval(() => {
      if (!document.hidden && start.current === null && !row.current.matches(':hover')) setPosition(value => value + 1)
    }, 3000)
    return () => clearInterval(timer)
  }, [canRotate, playing, position])

  const startDrag = event => {
    start.current = event.clientX
    row.current.setPointerCapture(event.pointerId)
  }
  const moveDrag = event => {
    if (start.current === null) return
    row.current.classList.add('dragging')
    row.current.style.setProperty('--drag', `${event.clientX - start.current}px`)
  }
  const endDrag = event => {
    if (start.current === null) return
    const moved = event.type === 'pointercancel' ? 0 : event.clientX - start.current
    start.current = null
    row.current.classList.remove('dragging')
    row.current.style.removeProperty('--drag')
    if (Math.abs(moved) < 40) return
    const steps = Math.min(2, Math.max(1, Math.round(Math.abs(moved) / row.current.firstChild.offsetWidth)))
    setPosition(value => value - Math.sign(moved) * steps)
  }

  return (
    <div role="group" aria-label="Photos from the marketplace">
      <div className="photo-row" ref={row} style={{ '--pos': position }} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
        {PHOTOS.map((photo, index) => (
          <div key={photo.value} className={'photo' + (index === open ? ' open' : '')} style={{ '--i': index }}>
            <img src={`/categories/${photo.value}.webp`} alt="" width="720" height="560" draggable="false" />
            {photo.label && <span>{photo.label}</span>}
          </div>
        ))}
      </div>
      <div className="carousel-controls">
        <button type="button" className="carousel-btn back" aria-label="Previous photo" onClick={() => setPosition(position - 1)}><ArrowRightIcon size={18} /></button>
        <div className="carousel-dots" aria-hidden="true">{PHOTOS.map((photo, index) => <i key={photo.value} className={index === open ? 'on' : undefined} />)}</div>
        <button type="button" className="carousel-btn" aria-label="Next photo" onClick={() => setPosition(position + 1)}><ArrowRightIcon size={18} /></button>
        {canRotate && <button type="button" className="carousel-btn" onClick={() => setPlaying(value => !value)}
          aria-label={playing ? 'Pause moving photos' : 'Play moving photos'}>
          {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </button>}
      </div>
    </div>
  )
}
