import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, imgUrl, notify } from '../api'
import { useAuth } from '../auth'
import { ChevronLeftIcon, HeartIcon, ShareIcon } from '../icons'
import { CATEGORIES, CONDITION_LABEL, ListingCard, Pennant, Price, STATUS_LABEL, Stars } from '../components/shared'
import { track } from '../telemetry'
import { rememberListing } from '../discovery'

export default function ListingDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [listing, setListing] = useState(null)
  const [seller, setSeller] = useState(null)
  const [related, setRelated] = useState([])
  const [imgIdx, setImgIdx] = useState(0)
  const [msg, setMsg] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [closing, setClosing] = useState(false)      // mark-sold picker open?
  const [buyers, setBuyers] = useState([])
  const [busy, setBusy] = useState(false)
  const [shared, setShared] = useState(false)
  const [offerOpen, setOfferOpen] = useState(false)
  const [offerAmount, setOfferAmount] = useState('')
  const [offerMessage, setOfferMessage] = useState('')
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState('misleading')
  const [actionDone, setActionDone] = useState('')

  useEffect(() => {
    setImgIdx(0)
    setClosing(false)
    window.scrollTo(0, 0)
    api(`/listings/${id}`)
      .then(l => {
        setListing(l)
        rememberListing(l)
        document.title = `${l.title} — ZZU Thrift`
        const description = document.querySelector('meta[name="description"]')
        if (description) description.content = l.description?.slice(0, 155) || `${l.title} on ZZU Thrift`
        track('view_listing', { listing_id: l.id, category: l.category })
        if (l.owner) setSeller(l.owner)
        api(`/listings?category=${l.category}&sort=newest`)
          .then(ls => setRelated(ls.filter(x => x.id !== l.id).slice(0, 6)))
          .catch(() => {})
      })
      .catch(() => setNotFound(true))
    return () => {
      document.title = 'ZZU Thrift — Coug-to-Coug Marketplace'
      const description = document.querySelector('meta[name="description"]')
      if (description) description.content = 'Buy, sell, trade, and give away with fellow WSU students.'
    }
  }, [id])

  const openClose = async () => {
    setClosing(true)
    try { setBuyers(await api(`/listings/${id}/buyers`)) } catch { setBuyers([]) }
  }

  const markClosed = async (buyerId) => {
    setBusy(true)
    try {
      const status = listing.listing_type === 'trade' ? 'traded' : 'sold'
      const body = buyerId ? { status, sold_to_user_id: buyerId } : { status }
      setListing(await api(`/listings/${id}`, { method: 'PATCH', body }))
      setClosing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const renew = async () => {
    setBusy(true)
    try { setListing(await api(`/listings/${id}/renew`, { method: 'POST' })) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  if (notFound) return (
    <div className="container page"><div className="empty">
      <div className="big">Listing not found</div>
      <p>It may have been deleted. <Link to="/">Back to browsing</Link></p>
    </div></div>
  )
  if (!listing) return <div className="container page"><div className="empty">Loading…</div></div>

  const isOwner = user && user.id === listing.owner_id
  const images = listing.images || []
  const cover = images[imgIdx]

  const toggleFav = async () => {
    if (!user) return navigate('/login')
    try {
      if (listing.is_favorited) await api(`/listings/${id}/favorite`, { method: 'DELETE' })
      else await api(`/listings/${id}/favorite`, { method: 'POST' })
      setListing(l => ({ ...l, is_favorited: !l.is_favorited }))
    } catch (err) { notify(err.message, 'error') }
  }

  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ title: listing.title, url })
      else { await navigator.clipboard.writeText(url); setShared(true); setTimeout(() => setShared(false), 1600) }
    } catch { /* cancelled */ }
  }

  const sendMessage = async (e) => {
    e.preventDefault()
    if (!user) return navigate('/login')
    setSending(true)
    setError('')
    try {
      const convo = await api('/conversations', {
        method: 'POST',
        body: { listing_id: listing.id, body: msg },
      })
      navigate(`/inbox/${convo.id}`)
      track('message', { listing_id: listing.id })
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  const del = async () => {
    if (!confirm('Remove this listing from the marketplace?')) return
    try {
      await api(`/listings/${id}`, { method: 'DELETE' })
      navigate('/')
    } catch (err) { notify(err.message, 'error') }
  }

  const makeOffer = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await api('/offers', { method: 'POST', body: {
        listing_id: listing.id,
        amount: offerAmount === '' ? null : Number(offerAmount),
        message: offerMessage,
      } })
      setOfferOpen(false); setActionDone('Offer sent. You can track it under Activity.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  const reportListing = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await api('/reports', { method: 'POST', body: {
        target_type: 'listing', target_id: listing.id, reason: reportReason, details: '',
      } })
      setReportOpen(false); setActionDone('Thanks. The listing was sent for review.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  const blockSeller = async () => {
    if (!confirm(`Block ${seller.name}? Their listings and messages will be hidden.`)) return
    try {
      await api(`/users/${seller.id}/block`, { method: 'POST' })
      navigate('/')
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="detail-page">
      <div className="detail-hero">
        {cover ? <img src={imgUrl(cover.url)} alt={listing.title} key={cover.id} />
               : <div className="detail-hero-empty"><span>Cougs</span></div>}

        <button className="glass-round detail-back" onClick={() => navigate(-1)} aria-label="Go back">
          <ChevronLeftIcon size={20} />
        </button>
        <div className="detail-hero-actions">
          <button className="glass-round" onClick={toggleFav} aria-pressed={listing.is_favorited}
            aria-label={listing.is_favorited ? 'Remove from saved' : 'Save listing'}>
            <HeartIcon size={19} filled={listing.is_favorited} />
          </button>
          <button className="glass-round" onClick={share} aria-label="Share listing">
            <ShareIcon size={19} />
          </button>
        </div>
        {shared && <span className="toast">Link copied</span>}

        {images.length > 1 && (
          <div className="detail-hero-dots">
            {images.map((im, i) => (
              <button key={im.id} className={i === imgIdx ? 'on' : ''}
                onClick={() => setImgIdx(i)} aria-label={`Photo ${i + 1} of ${images.length}`} />
            ))}
          </div>
        )}
      </div>

      {images.length > 1 && (
        <div className="container">
          <div className="gallery-thumbs">
            {images.map((im, i) => (
              <button key={im.id} className={i === imgIdx ? 'on' : ''} onClick={() => setImgIdx(i)}
                aria-label={`Photo ${i + 1}`}>
                <img src={imgUrl(im.url)} alt="" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="container detail-body">
        <div className="detail-main">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <Pennant type={listing.listing_type} />
            {listing.status !== 'available' && <span className="pennant status">{STATUS_LABEL[listing.status]}</span>}
          </div>
          <h1 className="detail-title">{listing.title}</h1>
          <Price listing={listing} className="detail-price" />
          <p className="hint" style={{ marginTop: 6 }}>
            {CATEGORIES.find(c => c.value === listing.category)?.label} · listed {new Date(listing.created_at).toLocaleDateString()}
          </p>
          <div className="listing-facts">
            {listing.condition && <span><strong>Condition</strong>{CONDITION_LABEL[listing.condition]}</span>}
            {listing.brand && <span><strong>Brand / model</strong>{listing.brand}</span>}
            {listing.size && <span><strong>Size</strong>{listing.size}</span>}
            {listing.course_code && <span><strong>Course</strong>{listing.course_code}</span>}
            {listing.isbn && <span><strong>ISBN</strong>{listing.isbn}</span>}
            {listing.pickup_area && <span><strong>Meetup</strong>{listing.pickup_area}</span>}
            {listing.negotiable && <span><strong>Price</strong>Open to offers</span>}
          </div>
          {listing.description && <p className="detail-desc">{listing.description}</p>}

          {seller && (
            <Link to={`/profile/${seller.id}`} className="seller-card">
              <span className="avatar">
                {seller.avatar_url ? <img src={imgUrl(seller.avatar_url)} alt="" /> : seller.name[0]}
              </span>
              <span>
                <strong>{seller.name}</strong>{seller.verified_wsu && <span className="verified-badge">✓ Verified Coug</span>}<br />
                <Stars avg={seller.rating_avg} count={seller.rating_count} />
                <span className="seller-stats">{seller.response_time_label || 'New seller'} · {seller.completed_sales || 0} completed</span>
              </span>
            </Link>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 20 }}>
            {isOwner ? (
              <>
                {error && <div className="error-msg">{error}</div>}
                {listing.status === 'available' && !closing && (
                  <button className="btn btn-crimson" onClick={openClose} disabled={busy}>
                    Mark as {listing.listing_type === 'trade' ? 'traded' : 'sold'}
                  </button>
                )}
                {closing && (
                  <div className="panel" style={{ padding: 14 }}>
                    <strong>Who {listing.listing_type === 'trade' ? 'traded for' : 'bought'} it?</strong>
                    <p className="hint" style={{ margin: '4px 0 10px' }}>
                      Linking the buyer lets them rate the deal — and keeps ratings honest.
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {buyers.map(b => (
                        <button key={b.id} className="btn btn-ghost" disabled={busy}
                          onClick={() => markClosed(b.id)}>{b.name}</button>
                      ))}
                      {buyers.length === 0 && <p className="hint">No one has messaged about this yet.</p>}
                      <button className="btn btn-ghost" disabled={busy} onClick={() => markClosed(null)}>
                        Someone else / skip
                      </button>
                      <button className="btn btn-ghost" onClick={() => setClosing(false)}>Cancel</button>
                    </div>
                  </div>
                )}
                {listing.status === 'archived' && (
                  <button className="btn btn-crimson" onClick={renew} disabled={busy}>
                    {busy ? 'Renewing…' : 'Renew for another term'}
                  </button>
                )}
                {listing.status !== 'available' && listing.status !== 'archived' && (
                  <button className="btn btn-ghost" disabled={busy}
                    onClick={async () => {
                      setBusy(true)
                      try { setListing(await api(`/listings/${id}`, { method: 'PATCH', body: { status: 'available' } })) }
                      catch (err) { setError(err.message) }
                      finally { setBusy(false) }
                    }}>
                    Relist as available
                  </button>
                )}
                {listing.expires_at && listing.status === 'available' && (
                  <p className="hint" style={{ margin: 0 }}>
                    Listing expires {new Date(listing.expires_at + 'Z').toLocaleDateString([], { month: 'long', day: 'numeric' })} — renewable anytime.
                  </p>
                )}
                <Link to={`/listing/${id}/edit`} className="btn btn-ghost">Edit listing</Link>
                <button className="btn btn-danger" onClick={del}>Delete listing</button>
              </>
            ) : listing.status === 'available' ? (
              <>
              {actionDone && <div className="success-msg" role="status">{actionDone}</div>}
              <form onSubmit={sendMessage} className="form">
                {error && <div className="error-msg">{error}</div>}
                <div className="field">
                  <label htmlFor="msg">Message {seller ? seller.name.split(' ')[0] : 'the seller'}</label>
                  <textarea id="msg" value={msg} onChange={e => setMsg(e.target.value)} required
                    placeholder={listing.listing_type === 'trade'
                      ? 'Hey! I have something to trade — interested?'
                      : 'Hey! Is this still available? I can meet at the CUB.'} />
                </div>
                <button className="btn btn-crimson btn-block" disabled={sending}>
                  {sending ? 'Sending…' : 'Send message'}
                </button>
              </form>
              <button className="btn btn-ghost" onClick={() => setMsg('Hi! Is this still available?')}>Ask “Still available?”</button>
              <button className="btn btn-ghost" onClick={() => setOfferOpen(value => !value)}>Make an offer</button>
              {offerOpen && <form className="panel form compact-form" onSubmit={makeOffer}>
                {listing.listing_type === 'sell' && <div className="field"><label htmlFor="offer-amount">Offer amount</label>
                  <input id="offer-amount" type="number" min="0" step="0.01" value={offerAmount}
                    onChange={e => setOfferAmount(e.target.value)} required /></div>}
                <div className="field"><label htmlFor="offer-message">Note</label>
                  <input id="offer-message" value={offerMessage} onChange={e => setOfferMessage(e.target.value)} maxLength={1000} /></div>
                <button className="btn btn-crimson" disabled={busy}>Send offer</button>
              </form>}
              </>
            ) : (
              <p className="hint">This one's already {STATUS_LABEL[listing.status].toLowerCase()} — but there's more where it came from.</p>
            )}
          </div>

          {!isOwner && (
            <><div className="safety-note">
              Meet in a busy campus spot — the CUB, Chinook, or a dorm lobby — and
              keep the conversation on ZZU Thrift until you've met.
            </div>
            {user && <div className="trust-actions">
              <button className="link-button" onClick={() => setReportOpen(value => !value)}>Report listing</button>
              <button className="link-button danger-link" onClick={blockSeller}>Block seller</button>
            </div>}
            {reportOpen && <form className="panel form compact-form" onSubmit={reportListing}>
              <div className="field"><label htmlFor="report-reason">Why are you reporting this?</label>
                <select id="report-reason" value={reportReason} onChange={e => setReportReason(e.target.value)}>
                  <option value="misleading">Misleading or counterfeit</option>
                  <option value="prohibited">Prohibited item</option>
                  <option value="scam">Suspected scam</option>
                  <option value="harassment">Harassment</option>
                </select></div>
              <button className="btn btn-danger" disabled={busy}>Send report</button>
            </form>}
            </>
          )}
        </div>
      </div>

      {related.length > 0 && (
        <div className="container">
          <h2 className="section-label" style={{ marginTop: 44 }}>More like this</h2>
          <div className="grid">
            {related.map(l => <ListingCard key={l.id} listing={l} />)}
          </div>
        </div>
      )}
    </div>
  )
}
