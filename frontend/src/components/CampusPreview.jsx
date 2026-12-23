import { useState } from 'react'
import { ChevronLeftIcon } from '../icons'

// A manual gallery keeps a student's place while they read or use a keyboard.
const campus = [
  [5, 'Two students walking along a tree-lined campus path'],
  [3, 'Students playing cards around a table in a lounge'],
  [6, 'Crimson cougar banners among spring blossoms'],
  [10, 'A shopper holding up a Washington State sweatshirt'],
  [1, 'The WSU cougar logo on a crimson building'],
  [4, 'Large concrete WSU letters outside a campus building'],
  [7, 'A bronze cougar statue on campus'],
  [8, 'Students in matching pinstripe jerseys'],
  [9, 'Three friends with glow sticks on campus at night'],
]

export default function CampusPreview() {
  const [index, setIndex] = useState(0)
  const [photo, description] = campus[index]
  const step = delta => setIndex((index + delta + campus.length) % campus.length)

  return (
    <div className="campus-photo" role="group" aria-label="Around campus">
      <img src={`/campus/${photo}.webp`} alt={description} width="1120" height="747" loading="lazy" />
      <div className="photo-controls">
        <button type="button" aria-label="Previous campus photo" onClick={() => step(-1)}><ChevronLeftIcon size={20} /></button>
        <button type="button" aria-label="Next campus photo" onClick={() => step(1)}><ChevronLeftIcon size={20} /></button>
      </div>
      <span className="sr-only" aria-live="polite">{description}, {index + 1} of {campus.length}</span>
    </div>
  )
}
