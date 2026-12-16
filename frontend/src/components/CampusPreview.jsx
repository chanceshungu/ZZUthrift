import ListingImage from './ListingImage'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeftIcon } from '../icons'
import { Price } from './shared'

// A manual gallery keeps a student's place while they read or use a keyboard.
const campus = [
  [5, 'Students on a tree-lined path in Pullman'],
  [3, 'The WSU sign on campus'],
  [6, 'Campus banners among the trees'],
  [2, 'Shopping for secondhand clothing'],
  [10, 'Students studying around a shared table'],
  [1, 'Crimson siding on a campus building'],
  [4, 'The university sign outside a campus building'],
  [7, 'A bronze cougar on campus'],
  [8, 'Students in crimson and white jerseys'],
  [9, 'Students gathering on campus in the evening'],
]

export default function CampusPreview({ listings, pending = false }) {
  const [index, setIndex] = useState(0)
  const photos = listings?.filter(item => item.images?.length) || []
  const lead = photos.find(item => item.category === 'clothes' && /WSU/i.test(item.title)) || photos[0]
  const picks = lead ? [lead, ...photos.filter(item => item !== lead)] : photos
  const items = picks.length ? picks : campus
  const slide = index % items.length
  const item = items[slide]
  const isFeatured = listings !== undefined
  const label = picks.length ? 'featured listing' : 'campus photo'

  return (
    <div className={isFeatured ? 'featured-photo' : 'campus-photo'} role="group"
      aria-label={picks.length ? 'Featured listings' : 'Around campus'}>
      {pending ? <div className="photo-placeholder" aria-hidden="true" /> : <>
        {picks.length ? (
          <Link to={`/listing/${item.id}`} className="feature-link" key={item.id}>
            <ListingImage image={item.images[0]} priority sizes="(max-width: 760px) 90vw, (max-width: 1280px) 46vw, 588px" />
            <span className="feature-caption"><strong><Price listing={item} className="feature-price" /></strong>
              <span>{item.title}</span>
            </span>
          </Link>
        ) : <img src={`/campus/${item[0]}.webp`} alt={item[1]} width="1200" height="800"
          loading={isFeatured ? 'eager' : 'lazy'} fetchpriority={isFeatured ? 'high' : undefined} />}
        {items.length > 1 && <div className="photo-controls">
          <button type="button" aria-label={`Previous ${label}`} onClick={() => setIndex((slide + items.length - 1) % items.length)}>
            <ChevronLeftIcon size={20} />
          </button>
          <button type="button" aria-label={`Next ${label}`} onClick={() => setIndex((slide + 1) % items.length)}>
            <ChevronLeftIcon size={20} />
          </button>
        </div>}
        <span className="sr-only" aria-live="polite">{picks.length ? item.title : item[1]}, {slide + 1} of {items.length}</span>
      </>}
    </div>
  )
}
