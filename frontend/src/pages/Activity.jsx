import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { EmptyState } from '../components/shared'

export default function Activity() {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState(null)
  const [searches, setSearches] = useState([])
  const [offers, setOffers] = useState([])
  const [error, setError] = useState('')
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
    try {
      const updated = await api(`/offers/${id}/${action}`, { method: 'POST' })
      setOffers(current => current.map(item => item.id === id ? updated : item))
    } catch (err) { setError(err.message) }
  }

  if (!notifications) return <div className="container page"><div className="empty">Loading activity…</div></div>
  return (
    <div className="container page">
      <h1 className="page-title">Activity</h1>
      <div className="notification-setting panel"><div><strong>Browser message alerts</strong><p className="hint">Email alerts remain active for saved searches and important account events.</p></div>{browserAlerts === 'granted' ? <span className="verified-badge">✓ Enabled</span> : browserAlerts !== 'unsupported' && <button className="btn btn-ghost" onClick={async () => setBrowserAlerts(await window.Notification.requestPermission())}>Enable alerts</button>}</div>
      {error && <div className="error-msg" role="alert">{error} <button className="link-button" onClick={load}>Retry</button></div>}

      <h2 className="section-label">Alerts</h2>
      <div className="panel activity-list">
        {notifications.length === 0 && <EmptyState compact eyebrow="All caught up" title="No new alerts" description="Updates about your listings and messages will appear here." />}
        {notifications.map(item => (
          <Link key={item.id} to={item.url || '#'} className={'activity-row' + (item.read ? '' : ' unread')}
            onClick={() => markRead(item)}>
            <span><strong>{item.title}</strong><small>{item.body}</small></span>
            <time>{new Date(item.created_at).toLocaleDateString()}</time>
          </Link>
        ))}
      </div>

      <h2 className="section-label">Offers</h2>
      <div className="panel activity-list">
        {offers.length === 0 && <EmptyState compact eyebrow="Nothing pending" title="No offers yet" description="Offers you send or receive will appear here." />}
        {offers.map(item => (
          <div className="activity-row" key={item.id}>
            <span><strong>{item.amount == null ? 'Trade / free offer' : `$${item.amount}`}</strong><small>{item.message || `Status: ${item.status}`}</small></span>
            <span className="activity-actions">
              {item.status === 'pending' && <>
                {item.seller_id === user.id && <>
                  <button className="btn btn-ghost" onClick={() => offerAction(item.id, 'accept')}>Accept</button>
                  <button className="btn btn-ghost" onClick={() => offerAction(item.id, 'decline')}>Decline</button>
                </>}
                {item.buyer_id === user.id && <button className="btn btn-ghost" onClick={() => offerAction(item.id, 'withdraw')}>Withdraw</button>}
              </>}
              {item.status === 'accepted' && <button className="btn btn-crimson" onClick={() => offerAction(item.id, 'confirm')}>Confirm handoff</button>}
              <span className="pennant status">{item.status}</span>
            </span>
          </div>
        ))}
      </div>

      <h2 className="section-label">Saved searches</h2>
      <div className="panel activity-list">
        {searches.length === 0 && <EmptyState compact eyebrow="Stay in the loop" title="No saved searches" description="Save a marketplace search to hear about new matches." actionLabel="Browse listings" actionTo="/" />}
        {searches.map(item => (
          <div className="activity-row" key={item.id}>
            <Link to={`/?q=${encodeURIComponent(item.query)}${item.category ? `&category=${item.category}` : ''}`}>
              <strong>{item.name}</strong><small>{item.query || item.category || 'All listings'}</small>
            </Link>
            <button className="btn btn-ghost" onClick={() => removeSearch(item.id)}>Remove</button>
          </div>
        ))}
      </div>
    </div>
  )
}
