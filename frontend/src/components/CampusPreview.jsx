import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { imgUrl } from '../api'
import { ChevronLeftIcon, PauseIcon, PlayIcon } from '../icons'

// V1 campus photos, in web-sized copies. Only request the active slide.
const photos = [5, 2, 7, 3, 6, 10, 1, 9, 8, 4]

export default function CampusPreview({ listings }) {
  const [slide, setSlide] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setSlide(i => (i + 1) % photos.length), 6000)
    return () => clearInterval(timer)
  }, [playing])

  function step(delta) {
    setPlaying(false)
    setSlide(i => (i + delta + photos.length) % photos.length)
  }

  return (
    <section className="market-preview" aria-label="Around campus">
      <div className="campus-photo">
        <img src={`/campus/${photos[slide]}.webp`} alt="" />
        <div className="campus-controls">
          <span>WSU · Pullman</span>
          <button type="button" aria-label="Previous campus photo" onClick={() => step(-1)}><ChevronLeftIcon size={18} /></button>
          <button type="button" aria-label={playing ? 'Pause slideshow' : 'Play slideshow'} onClick={() => setPlaying(p => !p)}>
            {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
          </button>
          <button type="button" aria-label="Next campus photo" onClick={() => step(1)}><ChevronLeftIcon className="next-photo" size={18} /></button>
        </div>
      </div>
      {listings.length > 0 && (
        <div className="campus-latest">
          <span>Just listed</span>
          {listings.slice(0, 4).map(listing => (
            <Link key={listing.id} to={`/listing/${listing.id}`} title={listing.title}>
              <img src={imgUrl(listing.images[0].url)} alt={listing.title} />
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
