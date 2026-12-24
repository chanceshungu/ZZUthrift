import Handoff from '../components/Handoff'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { serverDate } from '../dates'
import { useAuth } from '../auth'
import { EmptyState } from '../components/shared'

const BROWSER_ALERTS = {
  granted: 'Show alerts when ZZU Thrift is in the background',
  default: 'Show alerts when ZZU Thrift is in the background. Your browser will ask you first.',
  denied: 'Blocked in your browser. Allow notifications for this site in your browser settings to use them.',
  unsupported: 'This browser doesn’t support alerts.',
}

export default function Activity() {
  const { user, setUser } = useAuth()
  const [notifications, setNotifications] = useState(null)
  const [searches, setSearches] = useState([])
  const [offers, setOffers] = useState([])
  const [error, setError] = useState('')
  const [counter, setCounter] = useState(null)
  const [offerBusy, setOfferBusy] = useState(null)
  const [browserAlerts, setBrowserAlerts] = useState(() => window.Notification?.permission || 'unsupported')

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
  const setPreference = async (key, value) => {
    // The switch moves at once, and goes back if it could not be saved.
    const show = on => setUser(current => current && { ...current, [key]: on })
    show(value)
    try {
      if (key === 'notify_browser' && value && window.Notification?.permission === 'default') {
        const permission = await window.Notification.requestPermission()
        setBrowserAlerts(permission)
        if (permission !== 'granted') value = false
      }
      const updated = await api('/users/me', { method: 'PATCH', body: { [key]: value } })
      show(updated[key])
    } catch (err) {
      show(user[key])
      setError(err.message)
    }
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
  return (
    <div className="container page">
      <h1 className="page-title">Activity</h1>
      {error && <div className="error-msg" role="alert">{error} <button className="link-button" onClick={load}>Retry</button></div>}

      <div className="section-label-row"><h2 className="section-label">Alerts</h2>{notifications.some(item => !item.read) && <button className="link-button" onClick={markAllRead}>Mark all read</button>}</div>
      <div className="panel activity-list">
        {notifications.length === 0 && <EmptyState compact title="No new alerts" description="Updates about your listings and messages will appear here." />}
        {notifications.map(item => (
          <Link key={item.id} to={item.url || '#'} className={'activity-row' + (item.read ? '' : ' unread')}
            onClick={() => markRead(item)}>
            <span><strong>{item.title}</strong><small>{item.body}</small></span>
            <time>{serverDate(item.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</time>
          </Link>
        ))}
      </div>

      <h2 className="section-label">Offers</h2>
      <div className="panel activity-list">
        {offers.length === 0 && <EmptyState compact title="No offers yet" description="Offers you send or receive will appear here." />}
        {offers.map(item => {
          const lastOffererId = (item.last_offered_by || 'buyer') === 'buyer' ? item.buyer_id : item.seller_id
          const canRespond = item.status === 'pending' && user.id !== lastOffererId
          return <div className="activity-row offer-activity-row" key={item.id}>
            <span><strong>{item.amount == null ? 'Trade / free offer' : `$${item.amount}`}</strong><small>{item.message || `Status: ${item.status}`}{Number(item.counter_count || 0) > 0 ? ' · Counteroffer' : ''}{item.status === 'pending' && item.expires_at ? ` · Expires ${serverDate(item.expires_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}</small></span>
            <span className="activity-actions">
              {canRespond && <><button className="btn btn-crimson" disabled={offerBusy === item.id} onClick={() => offerAction(item.id, 'accept')}>Accept</button><button className="btn btn-ghost" disabled={offerBusy === item.id} onClick={() => startCounter(item)}>Counteroffer</button><button className="btn btn-ghost" disabled={offerBusy === item.id} onClick={() => offerAction(item.id, 'decline')}>Decline</button></>}
              {item.status === 'pending' && user.id === lastOffererId && <button className="btn btn-ghost" disabled={offerBusy === item.id} onClick={() => offerAction(item.id, 'withdraw')}>Withdraw</button>}
              <Handoff offer={item} userId={user.id} busy={offerBusy === item.id}
                onConfirm={() => offerAction(item.id, 'confirm')} />
              <span className="pennant status">{item.status}</span>
            </span>
            {counter?.offerId === item.id && <form className="counter-offer-form activity-counter" onSubmit={submitCounter}><div className="counter-amount"><span>$</span><input type="number" min="1" max="100000" step="0.01" required value={counter.amount} onChange={event => setCounter(value => ({ ...value, amount: event.target.value }))} aria-label="Counteroffer amount" /></div><input className="counter-note" maxLength="1000" value={counter.message} onChange={event => setCounter(value => ({ ...value, message: event.target.value }))} placeholder="Add a short note (optional)" aria-label="Counteroffer note" /><div className="counter-form-actions"><button type="button" className="btn btn-ghost" onClick={() => setCounter(null)}>Cancel</button><button className="btn btn-crimson" disabled={offerBusy === item.id || !counter.amount}>Send counter</button></div></form>}
          </div>
        })}
      </div>

      <h2 className="section-label">Saved searches</h2>
      <div className="panel activity-list">
        {searches.length === 0 && <EmptyState compact title="No saved searches" description="Save a marketplace search to hear about new matches." actionLabel="Browse listings" actionTo="/" />}
        {searches.map(item => (
          <div className="activity-row" key={item.id}>
            <Link to={`/?q=${encodeURIComponent(item.query)}${item.category ? `&category=${item.category}` : ''}${item.max_price != null ? `&max_price=${item.max_price}` : ''}`}>
              <strong>{item.name}</strong><small>{item.query || item.category || 'All listings'}</small>
            </Link>
            <button className="btn btn-ghost" onClick={() => removeSearch(item.id)}>Remove</button>
          </div>
        ))}
      </div>

      <section className="notification-preferences panel"><div className="notification-preferences-head"><div><h2>Notification settings</h2><p>Important account and safety notices always stay on.</p></div></div><div className="preference-grid">
        {[['notify_messages', 'Messages', 'New replies in your conversations'], ['notify_offers', 'Offers', 'New offers and counteroffers'], ['notify_reviews', 'Reviews', 'New feedback after a handoff'], ['notify_saved_searches', 'Saved searches', 'Fresh listings that match your searches'], ['notify_browser', 'Browser alerts', BROWSER_ALERTS[browserAlerts]]].map(([key, title, description]) => <label className="preference-switch" key={key}><span><strong>{title}</strong><small>{description}</small></span><input type="checkbox" role="switch" checked={user[key] !== false} onChange={event => setPreference(key, event.target.checked)} /></label>)}
      </div></section>
    </div>
  )
}
