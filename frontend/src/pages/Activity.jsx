import Handoff from '../components/Handoff'
import ListingImage from '../components/ListingImage'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { isToday, sentAt, serverDate } from '../dates'
import { useAuth } from '../auth'
import { EmptyState } from '../components/shared'
import { BellIcon, MessageIcon, SearchIcon, ShieldCheckIcon, StarIcon, TagIcon } from '../icons'

const ICONS = { message: MessageIcon, offer: TagIcon, counteroffer: TagIcon, price_drop: TagIcon, review: StarIcon, moderation: ShieldCheckIcon, report: ShieldCheckIcon }
const FEW = 5

export default function Activity() {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState(null)
  const [searches, setSearches] = useState([])
  const [offers, setOffers] = useState([])
  const [error, setError] = useState('')
  const [counter, setCounter] = useState(null)
  const [offerBusy, setOfferBusy] = useState(null)
  const [showAll, setShowAll] = useState(false)

  const load = () => {
    setError('')
    Promise.all([api('/notifications'), api('/saved-searches'), api('/offers')])
      .then(([nextNotifications, nextSearches, nextOffers]) => {
        setNotifications(nextNotifications); setSearches(nextSearches); setOffers(nextOffers)
      })
      .catch(err => { setNotifications([]); setError(err.message) })
  }
  useEffect(load, [])

  const markRead = async (item) => {
    if (!item.read) await api(`/notifications/${item.id}/read`, { method: 'POST' })
    setNotifications(current => current.map(value => value.id === item.id ? { ...value, read: true } : value))
  }
  const removeSearch = async (id) => {
    await api(`/saved-searches/${id}`, { method: 'DELETE' })
    setSearches(current => current.filter(item => item.id !== id))
  }
  const offerAction = async (id, action) => {
    setOfferBusy(id); setError('')
    try {
      const updated = await api(`/offers/${id}/${action}`, { method: 'POST' })
      setOffers(current => current.map(item => item.id === id ? updated : item))
    } catch (err) { setError(err.message) }
    finally { setOfferBusy(null) }
  }
  const markAllRead = async () => {
    await api('/notifications/read-all', { method: 'POST' })
    setNotifications(current => current.map(item => ({ ...item, read: true })))
  }
  const startCounter = item => {
    const current = Number(item.amount || 0)
    const suggested = user.id === item.seller_id ? current + 5 : Math.max(1, current - 5)
    setCounter({ offerId: item.id, amount: String(suggested), message: '' })
  }
  const submitCounter = async event => {
    event.preventDefault()
    const offerId = counter.offerId
    setOfferBusy(offerId); setError('')
    try {
      const updated = await api(`/offers/${offerId}/counter`, { method: 'POST', body: { amount: Number(counter.amount), message: counter.message.trim() } })
      setOffers(current => current.map(item => item.id === offerId ? updated : item)); setCounter(null)
    } catch (err) { setError(err.message) }
    finally { setOfferBusy(null) }
  }

  if (!notifications) return <div className="container page"><div className="empty">Loading activity…</div></div>

  const madeLast = item => user.id === ((item.last_offered_by || 'buyer') === 'buyer' ? item.buyer_id : item.seller_id)
  const isMyTurn = item => item.status === 'pending' ? !madeLast(item)
    : item.status === 'accepted' && !(user.id === item.buyer_id ? item.buyer_confirmed : item.seller_confirmed)
  const myTurn = offers.filter(isMyTurn)
  const otherOffers = offers.filter(item => !isMyTurn(item))
  const today = notifications.filter(item => isToday(item.created_at))
  const earlier = notifications.filter(item => !isToday(item.created_at))
  const unread = notifications.some(item => !item.read)

  const alerts = (title, list, first) => list.length > 0 && <section>
    <div className="feed-head">
      <h2>{title}</h2>
      {first && unread && <button className="btn btn-link" onClick={markAllRead}>Mark all read</button>}
    </div>
    <ul className="feed">
      {list.map(item => {
        const Icon = ICONS[item.kind] || BellIcon
        return <li key={item.id}><Link to={item.url || '#'} className={'feed-row' + (item.read ? '' : ' unread')} onClick={() => markRead(item)}>
          <span className="feed-icon"><Icon size={20} /></span>
          <span className="feed-text">
            <strong>{!item.read && <span className="sr-only">New: </span>}{item.title}</strong>
            <small>{item.body}</small>
          </span>
          <time dateTime={serverDate(item.created_at).toISOString()}>{sentAt(item.created_at)}</time>
        </Link></li>
      })}
    </ul>
  </section>

  const offerRow = item => {
    const other = user.id === item.buyer_id ? item.seller : item.buyer
    const busy = offerBusy === item.id
    return <li key={item.id} className="feed-row offer-row">
      <span className="feed-photo">{item.cover ? <ListingImage image={item.cover} width={64} height={64} sizes="64px" /> : <TagIcon size={20} />}</span>
      <span className="feed-text">
        <strong>{item.amount == null ? 'Offer' : `$${item.amount}`} for <Link to={`/listing/${item.listing_id}`}>{item.title}</Link></strong>
        <small>{other.name}{item.message && `: ${item.message}`}</small>
        {item.status === 'pending' && item.expires_at && <small>Open until {serverDate(item.expires_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small>}
      </span>
      {counter?.offerId === item.id ? (
        <form className="counter-offer-form" onSubmit={submitCounter}>
          <div className="counter-amount"><span>$</span><input type="number" min="1" max="100000" step="0.01" required value={counter.amount} onChange={event => setCounter(value => ({ ...value, amount: event.target.value }))} aria-label="Counteroffer amount" /></div>
          <input className="counter-note" maxLength="1000" value={counter.message} onChange={event => setCounter(value => ({ ...value, message: event.target.value }))} placeholder="Add a short note (optional)" aria-label="Counteroffer note" />
          <div className="counter-form-actions"><button type="button" className="btn btn-ghost" onClick={() => setCounter(null)}>Cancel</button><button className="btn btn-crimson" disabled={busy || !counter.amount}>Send counter</button></div>
        </form>
      ) : <span className="feed-actions">
        {item.status === 'pending' ? madeLast(item)
          ? <button className="btn btn-ghost" disabled={busy} onClick={() => offerAction(item.id, 'withdraw')}>Withdraw</button>
          : <>
              <button className="btn btn-crimson" disabled={busy} onClick={() => offerAction(item.id, 'accept')}>Accept</button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => startCounter(item)}>Counteroffer</button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => offerAction(item.id, 'decline')}>Decline</button>
            </>
          : item.status === 'accepted'
            ? <Handoff offer={item} userId={user.id} busy={busy} onConfirm={() => offerAction(item.id, 'confirm')} />
            : <span className="feed-status">{item.status}</span>}
      </span>}
    </li>
  }

  return (
    <div className="container page activity-page">
      <div className="activity-head"><h1 className="page-title">Activity</h1><Link to="/settings">Notification settings</Link></div>
      {error && <div className="error-msg" role="alert">{error} <button className="link-button" onClick={load}>Retry</button></div>}

      {!error && notifications.length + offers.length + searches.length === 0 && <EmptyState title="You’re all caught up"
        description="Offers, messages and new matches show up here." actionLabel="Browse listings" actionTo="/#marketplace" />}

      {myTurn.length > 0 && <section>
        <div className="feed-head"><h2>Your turn</h2></div>
        <ul className="feed">{myTurn.map(offerRow)}</ul>
      </section>}

      {alerts('Today', today, true)}
      {alerts('Earlier', showAll ? earlier : earlier.slice(0, FEW), today.length === 0)}
      {!showAll && earlier.length > FEW && <button className="btn btn-link feed-more" onClick={() => setShowAll(true)}>Show {earlier.length - FEW} more</button>}

      {otherOffers.length > 0 && <section>
        <div className="feed-head"><h2>{myTurn.length ? 'Other offers' : 'Offers'}</h2></div>
        <ul className="feed">{otherOffers.map(offerRow)}</ul>
      </section>}

      {searches.length > 0 && <section>
        <div className="feed-head"><h2>Saved searches</h2></div>
        <ul className="feed">
          {searches.map(item => <li className="feed-row" key={item.id}>
            <span className="feed-icon"><SearchIcon size={20} /></span>
            <Link className="feed-text" to={`/?q=${encodeURIComponent(item.query)}${item.category ? `&category=${item.category}` : ''}${item.max_price != null ? `&max_price=${item.max_price}` : ''}`}>
              <strong>{item.name}</strong><small>{item.query || item.category || 'All listings'}</small>
            </Link>
            <button className="btn btn-link" aria-label={`Remove saved search ${item.name}`} onClick={() => removeSearch(item.id)}>Remove</button>
          </li>)}
        </ul>
      </section>}
    </div>
  )
}
