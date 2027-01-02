import { canChange, change } from './transition'

// What the card already knows, so the item page can open without waiting for the server.
let opened = null

export function holdListing(listing) {
  opened = listing.owner_id ? listing : null
}

export function openedListing(id) {
  return opened?.id === Number(id) ? opened : null
}

export function forgetOpened() {
  opened = null
}

// The photo grows into the item page. Elsewhere the link opens the page as usual.
export function openListing(event, listing, navigate) {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  opened = listing.owner_id ? listing : null
  if (!canChange()) return
  event.preventDefault()

  const card = event.currentTarget.closest('.card, .hang, .one').querySelector('.card-img, .pic-img, .one-photo')
  const small = card.querySelector('img')?.currentSrc
  let photo
  card.style.viewTransitionName = 'listing-photo'
  const transition = change('photo', async () => {
    navigate(`/listing/${listing.id}`)
    // The page is held still here, so give up soon if the item page is slow to load.
    for (let wait = 0; wait < 30 && !(photo && scrollY === 0); wait++) {
      await new Promise(done => setTimeout(done, 16))
      photo = document.querySelector(`[data-listing="${listing.id}"] .detail-photo`)
    }
    card.style.viewTransitionName = ''
    if (!photo) return
    photo.style.viewTransitionName = 'listing-photo'
    photo.style.animation = 'none'
    const full = photo.querySelector('img')
    if (small && full && !full.complete) {
      // Show the card's photo until the larger one arrives.
      photo.style.background = `var(--surface-2) url("${small}") center / contain no-repeat`
      full.addEventListener('load', () => { photo.style.background = '' }, { once: true })
    }
  })
  transition.finished.catch(() => {}).then(() => { if (photo) photo.style.viewTransitionName = '' })
}
