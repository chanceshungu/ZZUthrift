import ListingImage from '../components/ListingImage'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, imgUrl, notify } from '../api'
import { serverDate } from '../dates'
import { useAuth } from '../auth'
import ActionDialog from '../components/ActionDialog'
import ModerateDialog from '../components/ModerateDialog'
import PaperTag from '../components/PaperTag'
import ReportDialog from '../components/ReportDialog'
import useRetryId from '../components/useRetryId'
import { ChevronLeftIcon, HeartIcon, ShareIcon, ShieldCheckIcon } from '../icons'
import { CATEGORIES, CONDITION_LABEL, ListingCard, MoreMenu, Price, STATUS_LABEL, Stars } from '../components/shared'
import { CampusMapButton } from '../components/CampusMap'
import { findSpot } from '../campus-spots'
import { track } from '../telemetry'
import { rememberListing } from '../discovery'
import { flyHeart } from '../fly-heart'
import { forgetOpened, holdListing, openedListing } from '../open-listing'
import { getDeck, setDeck } from '../deck'
import HugePrice from '../components/HugePrice'

function Gallery({ images, title }) {
  const [index, setIndex] = useState(0)
  const cover = images[index]
  const step = delta => setIndex(i => (i + delta + images.length) % images.length)

  return (
    <section aria-label="Listing photos" className="detail-gallery">
      <div className="detail-photo" aria-live="polite">
        {cover
          ? <ListingImage key={cover.url} image={cover} priority sizes="(max-width: 760px) 90vw, (max-width: 1280px) 55vw, 680px" alt={`${title}, photo ${index + 1} of ${images.length}`} />
          : <span>No photo provided</span>}
        {images.length > 1 && <>
          <button type="button" aria-label="Previous photo" onClick={() => step(-1)}><ChevronLeftIcon /></button>
          <button type="button" aria-label="Next photo" onClick={() => step(1)}><ChevronLeftIcon /></button>
        </>}
      </div>
      {images.length > 1 && (
        <div className="gallery-thumbs">
          {images.map((image, i) => (
            <button key={image.id ?? i} type="button" aria-pressed={index === i}
              aria-label={`Photo ${i + 1} of ${images.length}`} onClick={() => setIndex(i)}>
              <ListingImage image={image} width={48} height={48} sizes="48px" />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function Facts({ listing }) {
  const facts = [
    ['Condition', CONDITION_LABEL[listing.condition]],
    ['Brand / model', listing.brand],
    ['Size', listing.size],
    ['Course', listing.course_code],
    ['ISBN', listing.isbn],
    ['Meetup', listing.pickup_area],
    ['Price', listing.negotiable && 'Open to offers'],
  ].filter(([, value]) => value)

  return (
    <div className="detail-info">
      {(facts.length > 0 || listing.description) && <h2>About this item</h2>}
      {listing.description && <p className="detail-desc">{listing.description}</p>}
      {facts.length > 0 && (
        <dl className="listing-facts">
          {facts.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      <div className="safe-meetup">
        <ShieldCheckIcon />
        <div>
          <h2>Safe meetup</h2>
          <p>Keep messages here. Meet in a busy spot like the CUB or Chinook, and see the item before you pay. Never send a deposit first, even by Zelle or Venmo.</p>
          <CampusMapButton spot={findSpot(listing.pickup_area)} />
        </div>
      </div>
    </div>
  )
}

// The floor colour of the item before this one, so the new colour can wipe over it.
let lastPaint = null

// Flip to the next or previous item from the list you came from, without going back.
function Flip({ id, items }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const box = useRef(null)
  const at = items.findIndex(item => item.id === Number(id))
  const go = (item, way) => {
    if (!item || `/listing/${item.id}` === window.location.pathname) return
    holdListing(item)
    setDeck(items)
    navigate(`/listing/${item.id}`, { replace: true, state: { way } })
  }
  const step = way => {
    // Quick presses can arrive before the next item is drawn, so count from the address.
    const now = items.findIndex(item => `/listing/${item.id}` === window.location.pathname)
    if (now >= 0) go(items[(now + way + items.length) % items.length], way)
  }
  const latest = useRef(step)
  latest.current = step

  useEffect(() => {
    // Only the strip moves. scrollIntoView would move the page as well.
    const reel = box.current.querySelector('.reel')
    const here = reel.querySelector('[aria-current]')
    if (here) reel.scrollLeft = here.offsetLeft - reel.offsetLeft - (reel.clientWidth - here.offsetWidth) / 2
    // The page is new, so give the keyboard its place back.
    if (state?.way && document.activeElement === document.body) box.current?.querySelector(state.way > 0 ? '.next' : '.prev')?.focus({ preventScroll: true })
    const onKey = event => {
      if (event.target.closest('input, textarea, select, dialog, [role=listbox], .gallery-thumbs') || document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'ArrowRight') latest.current(1)
      if (event.key === 'ArrowLeft') latest.current(-1)
    }
    const photo = document.querySelector('.detail-photo')
    let start = null
    const down = event => { start = event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY } : null }
    const up = event => {
      if (!start) return
      const x = event.clientX - start.x
      if (Math.abs(x) > 50 && Math.abs(x) > 1.5 * Math.abs(event.clientY - start.y)) latest.current(x < 0 ? 1 : -1)
      start = null
    }
    window.addEventListener('keydown', onKey)
    photo?.addEventListener('pointerdown', down)
    photo?.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('keydown', onKey)
      photo?.removeEventListener('pointerdown', down)
      photo?.removeEventListener('pointerup', up)
    }
  }, [])

  return (
    <nav className="flip" aria-label="More items" ref={box}>
      <button type="button" className="prev" aria-label="Previous item" onClick={() => step(-1)}><ChevronLeftIcon /></button>
      <div className="reel">
        {items.map((item, i) => (
          <button key={item.id} type="button" aria-label={item.title} aria-current={i === at ? 'true' : undefined} onClick={() => go(item, i > at ? 1 : -1)}>
            {item.images?.[0] && <ListingImage image={item.images[0]} width={48} height={60} sizes="48px" />}
          </button>
        ))}
      </div>
      <button type="button" className="next" aria-label="Next item" onClick={() => step(1)}><ChevronLeftIcon /></button>
    </nav>
  )
}

// Start with fresh form and gallery state when following a related listing.
export default function ListingDetail() {
  const { id } = useParams()
  return <Listing key={id} id={id} />
}

function Listing({ id }) {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [was] = useState(lastPaint)
  const deck = getDeck(id)
  const [listing, setListing] = useState(() => openedListing(id))
  const [related, setRelated] = useState([])
  const [loadError, setLoadError] = useState('')
  const [dialog, setDialog] = useState('')
  const [msg, setMsg] = useState('')
  const [offerAmount, setOfferAmount] = useState('')
  const [offerMessage, setOfferMessage] = useState('')
  const [buyers, setBuyers] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const retryId = useRetryId()

  // Opened from a card, the item counts as viewed even if they go back before the server answers.
  useEffect(() => { rememberListing(listing); forgetOpened() }, [])
  useEffect(() => { if (listing) lastPaint = listing.category }, [listing?.category])
  useEffect(() => {
    if (loading) return
    let current = true
    const description = document.querySelector('meta[name="description"]')
    const originalTitle = document.title
    const originalDescription = description?.content
    api(`/listings/${id}`)
      .then(item => {
        if (!current) return
        setListing(item)
        rememberListing(item)
        document.title = `${item.title} | ZZU Thrift`
        if (description) description.content = item.description?.slice(0, 155) || document.title
        track('view_listing', { listing_id: item.id, category: item.category })
        api(`/listings?category=${item.category}&sort=newest`)
          .then(items => { if (current) setRelated(items.filter(other => other.id !== item.id).slice(0, 6)) })
          .catch(() => {})
      })
      .catch(err => {
        if (current) setLoadError(err.status === 404 ? 'This listing is no longer available.' : 'We couldn’t load this listing. Please try again.')
      })
    return () => {
      current = false
      document.title = originalTitle
      if (description) description.content = originalDescription
    }
  }, [id, loading])

  if (loadError) return (
    <div className="container page empty">
      <h1>{loadError}</h1>
      <Link className="btn btn-link" to="/marketplace">Back to browsing</Link>
    </div>
  )
  if (!listing) return (
    <div className="container detail-page" role="status" data-listing={id}>
      <div className="detail-toolbar"><span className="sr-only">Loading listing…</span></div>
      <div className="detail-layout detail-placeholder" aria-hidden="true">
        <div className="detail-photo" /><div className="detail-panel" />
      </div>
    </div>
  )

  const flip = deck.length > 1 ? deck : related.length ? [listing, ...related] : []
  const seller = listing.owner
  const isOwner = user && user.id === listing.owner_id
  const available = listing.status === 'available'
  const trading = listing.listing_type === 'trade'
  const closeLabel = trading ? 'traded' : 'sold'
  const category = CATEGORIES.find(item => item.value === listing.category)?.label
  const listed = serverDate(listing.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

  function open(action) {
    if (!user) return navigate('/login')
    setError('')
    setDialog(action)
  }

  async function perform(action) {
    setError('')
    setBusy(true)
    try {
      await action()
      setDialog('')
    } catch (err) {
      if (dialog) setError(err.message)
      else notify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function chooseBuyer() {
    setBuyers(null)
    open('close')
    try { setBuyers(await api(`/listings/${id}/buyers`)) }
    catch (err) { setError(err.message) }
  }

  function changeStatus(status, buyerId) {
    const body = buyerId ? { status, sold_to_user_id: buyerId } : { status }
    perform(async () => setListing(await api(`/listings/${id}`, { method: 'PATCH', body })))
  }

  function toggleFav(event) {
    if (!user) return navigate('/login')
    const button = event.currentTarget
    perform(async () => {
      await api(`/listings/${id}/favorite`, { method: listing.is_favorited ? 'DELETE' : 'POST' })
      setListing(item => ({ ...item, is_favorited: !item.is_favorited }))
      if (!listing.is_favorited) flyHeart(button)
    })
  }

  async function share() {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ title: listing.title, url })
      else {
        await navigator.clipboard.writeText(url)
        notify('Link copied')
      }
    } catch (err) {
      if (err.name !== 'AbortError') notify('Copy the listing link from the address bar.', 'error')
    }
  }

  function sendMessage(event) {
    event.preventDefault()
    perform(async () => {
      const convo = await api('/conversations', {
        method: 'POST', body: { listing_id: listing.id, body: msg.trim(), client_id: retryId(msg.trim()) },
      })
      track('message', { listing_id: listing.id })
      navigate(`/inbox/${convo.id}`)
    })
  }

  function makeOffer(event) {
    event.preventDefault()
    perform(async () => {
      await api('/offers', { method: 'POST', body: {
        listing_id: listing.id,
        amount: offerAmount === '' ? null : Number(offerAmount),
        message: offerMessage.trim(),
      } })
      setOfferMessage('')
      setOfferAmount('')
      notify('Offer sent. Track it in Activity.')
    })
  }

  function blockSeller() {
    if (!confirm(`Block ${seller.name}? Their listings and messages will be hidden. You can unblock them from your profile.`)) return
    perform(async () => {
      await api(`/users/${seller.id}/block`, { method: 'POST' })
      navigate('/')
    })
  }

  function removeListing() {
    if (!confirm('Delete this listing? Open offers on it will end. You can restore the listing from your dashboard for 7 days.')) return
    perform(async () => {
      await api(`/listings/${id}`, { method: 'DELETE' })
      navigate('/')
    })
  }

  return (
    <div className="container detail-page" data-listing={id}>
      <div className="stage" data-paint={listing.category} data-was={was || listing.category} data-way={state?.way < 0 ? 'back' : 'on'}>
      <div className="detail-toolbar">
        <button type="button" onClick={() => window.history.state?.idx > 0 ? navigate(-1) : navigate('/marketplace')}>
          <ChevronLeftIcon size={16} /> Back
        </button>
        <div className="detail-tools">
          <button type="button" onClick={share} aria-label="Share listing"><ShareIcon size={16} /> Share</button>
          {user?.is_admin && !isOwner && <button type="button" onClick={() => setDialog('moderate')}><ShieldCheckIcon size={16} /> Remove as admin</button>}
          {user && <MoreMenu disabled={busy} items={isOwner ? [['Delete listing', removeListing]] : [
            ['Report listing', () => open('report')],
            ...(seller ? [['Block seller', blockSeller]] : []),
          ]} />}
        </div>
      </div>

      <div className="detail-layout">
        <Gallery images={listing.images || []} title={listing.title} />
        <HugePrice listing={listing} stamp={['sold', 'traded'].includes(listing.status) && STATUS_LABEL[listing.status]} />
        <div className="detail-panel">
          <p className="detail-meta">{category} · Listed {listed}</p>
          <h1>{listing.title}</h1>
          {!available && <p className="detail-status">{STATUS_LABEL[listing.status]}</p>}
          <div className="tag-rail">
            <PaperTag stamp={['sold', 'traded'].includes(listing.status) && STATUS_LABEL[listing.status]}>
              <Price listing={listing} className="detail-price" />
            </PaperTag>
          </div>
          <div className="detail-actions" role="group" aria-label="Listing actions">
            {isOwner ? (
              <>
                {available ? (
                  <button className="btn btn-crimson" disabled={busy} onClick={chooseBuyer}>Mark as {closeLabel}</button>
                ) : listing.status === 'archived' ? (
                  <button className="btn btn-crimson" disabled={busy}
                    onClick={() => perform(async () => setListing(await api(`/listings/${id}/renew`, { method: 'POST' })))}>
                    Renew listing
                  </button>
                ) : (
                  <button className="btn btn-crimson" disabled={busy} onClick={() => changeStatus('available')}>Relist</button>
                )}
                <Link to={`/listing/${id}/edit`} className="btn btn-ghost">Edit listing</Link>
              </>
            ) : (
              <>
                {available && <>
                  <button className="btn btn-crimson" onClick={() => open('message')}>Message</button>
                  {listing.listing_type !== 'free' && <button className="btn btn-ghost" aria-label="Make offer" onClick={() => open('offer')}>
                    <span><span className="offer-verb">Make </span>offer</span>
                  </button>}
                </>}
                <button className="btn btn-ghost detail-save" onClick={toggleFav} disabled={busy}
                  aria-pressed={listing.is_favorited} aria-label={listing.is_favorited ? 'Remove from saved' : 'Save listing'}>
                  <HeartIcon size={20} filled={listing.is_favorited} />
                  <span>{listing.is_favorited ? 'Saved' : 'Save'}</span>
                </button>
              </>
            )}
          </div>
          {isOwner && listing.expires_at && available && (
            <p className="hint">Listing expires {serverDate(listing.expires_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}.</p>
          )}

          {seller && (
            <Link to={`/profile/${seller.id}`} className="seller-card">
              <span className="avatar">
                {seller.avatar_url ? <img width="44" height="44" loading="lazy" src={imgUrl(seller.avatar_url)} alt="" /> : seller.name[0]}
              </span>
              <span>
                <strong>{seller.name}</strong>
                {seller.verified_wsu && <span className="seller-verified">Verified WSU email <span className="hint">(mailbox access)</span></span>}
                {seller.rating_count > 0 && <Stars avg={seller.rating_avg} count={seller.rating_count} />}
                <span className="seller-stats">{seller.response_time_label || 'New seller'} · {seller.completed_sales || 0} completed{seller.rating_count ? '' : ' · No ratings'}</span>
              </span>
              <ChevronLeftIcon size={16} />
            </Link>
          )}
        </div>
      </div>
      {flip.length > 1 && <Flip id={id} items={flip} />}
      </div>
      <Facts listing={listing} />

      {related.length > 0 && (
        <section className="detail-related">
          <h2 className="section-label">More like this</h2>
          <div className="grid" onClickCapture={() => setDeck(related)}>
            {related.map(item => <ListingCard key={item.id} listing={item} />)}
          </div>
        </section>
      )}

      {dialog === 'moderate' && <ModerateDialog target={{ kind: 'listing', id: listing.id, name: listing.title }}
        onClose={() => setDialog('')} onDone={() => navigate('/')} />}
      {dialog === 'report' && <ReportDialog type="listing" id={listing.id} onClose={() => setDialog('')} />}
      {dialog && !['moderate', 'report'].includes(dialog) && (
        <ActionDialog title={{
          message: `Message ${seller?.name.split(' ')[0] || 'the seller'}`,
          offer: 'Make an offer',
          close: trading ? 'Who traded for it?' : 'Who bought it?',
        }[dialog]} busy={busy} error={error} onClose={() => setDialog('')}>
          {dialog === 'message' && (
            <form onSubmit={sendMessage} className="form">
              <div className="field">
                <label htmlFor="msg">Your message</label>
                <textarea id="msg" value={msg} onChange={e => setMsg(e.target.value)} required maxLength={4000}
                  placeholder={trading ? 'What would you like to trade for?' : 'Is this still available? I can meet at the CUB.'} />
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setMsg('Hi! Is this still available?')}>Ask “Still available?”</button>
              <button className="btn btn-crimson" disabled={busy || !msg.trim()}>{busy ? 'Sending…' : 'Send message'}</button>
            </form>
          )}
          {dialog === 'offer' && (
            <form className="form" onSubmit={makeOffer}>
              {listing.listing_type === 'sell' && <div className="field">
                <label htmlFor="offer-amount">Offer amount (USD)</label>
                <input id="offer-amount" type="number" min="0" max="100000" step="0.01" value={offerAmount}
                  onChange={e => setOfferAmount(e.target.value)} required />
              </div>}
              <div className="field">
                <label htmlFor="offer-message">{trading ? 'What can you trade?' : 'Note'}</label>
                <textarea id="offer-message" value={offerMessage} onChange={e => setOfferMessage(e.target.value)} maxLength={1000} />
              </div>
              <button className="btn btn-crimson" disabled={busy}>Send offer</button>
            </form>
          )}
          {dialog === 'close' && (
            <div className="form">
              <p className="hint">Choose the buyer so they can rate the exchange.</p>
              {!buyers && !error && <span role="status">Looking up buyers…</span>}
              {buyers?.map(buyer => (
                <button key={buyer.id} className="btn btn-ghost" disabled={busy}
                  onClick={() => changeStatus(closeLabel, buyer.id)}>{buyer.name}</button>
              ))}
              {buyers?.length === 0 && <p className="hint">No one has messaged about this yet.</p>}
              <button className="btn btn-crimson" disabled={busy} onClick={() => changeStatus(closeLabel)}>Someone else / skip</button>
              <button className="btn btn-link" disabled={busy} onClick={() => setDialog('')}>Cancel</button>
            </div>
          )}
        </ActionDialog>
      )}
    </div>
  )
}
