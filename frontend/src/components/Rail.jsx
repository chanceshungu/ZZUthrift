import { useLayoutEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeftIcon } from '../icons'
import { openListing } from '../open-listing'
import { setDeck } from '../deck'
import ListingImage from './ListingImage'
import { Price } from './shared'

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

export function Hanger({ listing, priority }) {
  const cover = listing.images?.[0]
  return <>
    <svg className="hook" viewBox="0 0 200 74" aria-hidden="true">
      <path d="M100 46V34c0-6 12-7 12-18a12 12 0 0 0-24-2M14 48H186" /><path className="clip" d="M12 42h20v28H12zM168 42h20v28h-20z" />
    </svg>
    <span className="pic">
      <span className="string" />
      <Price listing={listing} className="label" />
      <span className="pic-img">{cover ? <ListingImage image={cover} priority={priority} height={1000} sizes="300px" /> : <span className="noimg">No photo yet</span>}</span>
      <span className="cap">{listing.title}</span>
    </span>
  </>
}

// Items hang from a bar. Drag it, use the arrows, or tab through. The page still scrolls as usual.
export default function Rail({ items, word, label, small = false }) {
  const navigate = useNavigate()
  const line = useRef(null)
  const wordRef = useRef(null)
  const controls = useRef({})
  const back = useRef(null)
  const forward = useRef(null)

  useLayoutEffect(() => {
    const node = line.current
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const cards = [...node.children].map((el, i) => ({
      el, tag: el.querySelector('.label'), i, angle: 0, turn: 0, tagAngle: 0, tagTurn: 0, speed: 0, last: null, loose: .8 + (i * 7 % 5) / 10,
    }))
    let width, pad, step, x, goal, last, frame = 0, seen = false, entering = true, before, stretch = 78, drawn = 78, drag = null, moved = false

    const range = () => {
      const total = cards.length * step - (step - cards[0].el.offsetWidth)
      if (total < width - 2 * pad) return [(width - total) / 2, (width - total) / 2]
      return [width - total - pad, pad]
    }
    const aim = value => {
      const [low, high] = range()
      goal = clamp(value, low, high)
      back.current.setAttribute('aria-disabled', goal >= high - 1)
      forward.current.setAttribute('aria-disabled', goal <= low + 1)
      wake()
    }
    const fit = () => {
      const text = wordRef.current
      if (!text) return
      text.style.fontStretch = '78%'
      text.style.fontSize = '200px'
      const phone = innerWidth <= 760
      text.style.fontSize = `${Math.min(200 * width * (phone ? .92 : .84) / text.scrollWidth, node.clientHeight * (phone ? .42 : .74))}px`
    }
    const measure = () => {
      width = node.clientWidth
      pad = parseFloat(getComputedStyle(node).paddingLeft)
      step = cards[0].el.offsetWidth + parseFloat(getComputedStyle(node).columnGap)
      fit()
    }
    const draw = now => {
      const dt = Math.min((now - last) / 16.67, 2.4)
      last = now
      x += (goal - x) * (still ? 1 : 1 - Math.pow(drag && moved ? .55 : entering ? .93 : .885, dt))
      const speed = (x - before) / dt
      before = x
      let busy = Math.abs(goal - x) > .2 || Boolean(drag)
      if (!busy) entering = false
      if (!still && wordRef.current) {
        stretch += (78 + clamp(Math.abs(speed) * 1.5, 0, 62) - stretch) * .16 * dt
        // Redrawing giant letters is the slow part, so skip changes nobody can see.
        if (Math.abs(stretch - drawn) > 1) { drawn = stretch; wordRef.current.style.fontStretch = `${stretch.toFixed(0)}%` }
        if (stretch > 79) busy = true
      }
      for (const card of cards) {
        const at = x + card.i * step
        if (!still) {
          const now = card.last == null ? 0 : (at - card.last) / dt
          card.turn += (clamp(now - card.speed, -45, 45) * .2 * card.loose - card.angle * .034 - card.turn * .05) * dt
          card.speed = now
          card.last = at
          card.angle = clamp(card.angle + card.turn * dt, -20, 20)
          card.tagTurn += (-card.turn * .7 - card.tagAngle * .06 - card.tagTurn * .07) * dt
          card.tagAngle = clamp(card.tagAngle + card.tagTurn * dt, -40, 40)
          if (Math.abs(card.angle) + Math.abs(card.turn) * 9 + Math.abs(card.tagAngle) + Math.abs(card.tagTurn) * 9 > .15) busy = true
        }
        if (at > -2 * step && at < width + step) {
          card.el.style.transform = `translate3d(${at.toFixed(1)}px,0,0) rotate(${card.angle.toFixed(2)}deg)`
          card.tag.style.rotate = `${(5 + card.tagAngle).toFixed(1)}deg`
        } else card.el.style.transform = `translate3d(${at < 0 ? -2 * step : width + step}px,0,0)`
      }
      frame = busy && seen ? requestAnimationFrame(draw) : 0
    }
    // Nothing runs while the rail is still or off screen.
    const wake = () => { if (!frame && seen) { last = performance.now(); frame = requestAnimationFrame(draw) } }
    if (!cards.length) return

    measure()
    goal = range()[1]
    x = before = still ? goal : goal - width * .8
    aim(goal)
    controls.current.move = way => aim(goal - way * step * Math.max(1, Math.floor((width - 2 * pad) / step) - 1))
    const watch = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; wake() }, { rootMargin: '80px' })
    watch.observe(node)
    const resize = new ResizeObserver(() => { if (node.clientWidth !== width) { measure(); aim(goal) } else fit() })
    resize.observe(node)
    document.fonts?.ready.then(() => wordRef.current && fit())

    const down = event => { moved = false; if (!event.button) { drag = { x: event.clientX, goal, last: event.clientX, speed: 0 } } }
    const move = event => {
      if (!drag) return
      const by = event.clientX - drag.x
      if (!moved && Math.abs(by) > 6) { moved = true; entering = false; node.classList.add('dragging') }
      if (!moved) return
      drag.speed = drag.speed * .6 + (event.clientX - drag.last) * .4
      drag.last = event.clientX
      const [low, high] = range()
      const to = drag.goal + by
      goal = to > high ? high + (to - high) * .3 : to < low ? low + (to - low) * .3 : to
      wake()
    }
    const up = () => {
      if (!drag) return
      const speed = drag.speed
      drag = null
      node.classList.remove('dragging')
      if (moved) aim(goal + speed * 13)
    }
    const click = event => { if (moved) { event.preventDefault(); event.stopPropagation(); moved = false } }
    const wheel = event => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      entering = false
      aim(goal - event.deltaX * 1.25)
    }
    const focus = event => {
      const card = cards.find(item => item.el === event.target)
      if (!card || !card.el.matches(':focus-visible')) return
      const at = goal + card.i * step
      if (at < pad || at + step > width - pad) aim(width / 2 - step / 2 - card.i * step)
    }
    node.addEventListener('pointerdown', down)
    node.addEventListener('click', click, true)
    node.addEventListener('wheel', wheel, { passive: false })
    node.addEventListener('focusin', focus)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      resize.disconnect()
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('click', click, true)
      node.removeEventListener('wheel', wheel)
      node.removeEventListener('focusin', focus)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
    }
  }, [items])

  return (
    <div className={`rail${small ? ' small' : ''}`} role="group" aria-label={label}>
      {word && <div className="rail-word" aria-hidden="true"><span ref={wordRef} key={word}>
        {[...word].map((letter, i) => <span key={i} style={{ '--i': i }}>{letter === ' ' ? '\u00a0' : letter}</span>)}
      </span></div>}
      <div className="rail-line" ref={line}>
        {items.map((listing, i) => (
          <Link key={listing.id} to={`/listing/${listing.id}`} className="hang" draggable={false}
            onClick={event => { setDeck(items); openListing(event, listing, navigate) }}>
            <Hanger listing={listing} priority={!small && i < 5} />
          </Link>
        ))}
      </div>
      <div className="rail-bar" aria-hidden="true" />
      <button type="button" className="rail-move back" ref={back} aria-label={`Move ${label} back`} onClick={() => controls.current.move?.(-1)}><ChevronLeftIcon /></button>
      <button type="button" className="rail-move" ref={forward} aria-label={`Move ${label} forward`} onClick={() => controls.current.move?.(1)}><ChevronLeftIcon /></button>
    </div>
  )
}
