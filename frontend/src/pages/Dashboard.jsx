import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { serverDate } from '../dates'
import ListingImage from '../components/ListingImage'
import { EmptyState, Price } from '../components/shared'

const STATUS_LABEL = { available: 'Active', sold: 'Sold', traded: 'Traded', archived: 'Archived' }

export default function Dashboard() {
  const [listings, setListings] = useState(null)
  const [offers, setOffers] = useState([])
  const [conversations, setConversations] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const [deleted, setDeleted] = useState([])

  const load = () => Promise.all([api('/listings/mine'), api('/offers'), api('/conversations')])
    .then(([nextListings, nextOffers, nextConversations]) => {
      setListings(nextListings); setOffers(nextOffers); setConversations(nextConversations)
    })
    .catch(err => { setListings([]); setError(err.message) })
  const loadDeleted = () => api('/listings/deleted').then(setDeleted).catch(err => setError(err.message))

  useEffect(() => { load(); loadDeleted() }, [])

  const stats = useMemo(() => {
    const mine = listings || []
    return {
      active: mine.filter(item => item.status === 'available').length,
      completed: mine.filter(item => ['sold', 'traded'].includes(item.status)).length,
      offers: offers.filter(item => item.status === 'pending').length,
      saves: mine.reduce((sum, item) => sum + Number(item.favorite_count || 0), 0),
    }
  }, [listings, offers])

  const renew = async listing => {
    setBusy(listing.id); setError('')
    try {
      const updated = await api(`/listings/${listing.id}/renew`, { method: 'POST' })
      setListings(current => current.map(item => item.id === listing.id ? updated : item))
    } catch (err) { setError(err.message) }
    finally { setBusy(null) }
  }

  const restore = async item => {
    setBusy(item.id); setError('')
    try {
      const listing = await api(`/listings/${item.id}/restore`, { method: 'POST' })
      setListings(current => [listing, ...current])
      setDeleted(current => current.filter(value => value.id !== item.id))
    } catch (err) { setError(err.message) }
    finally { setBusy(null) }
  }

  if (!listings) return <div className="container page"><div className="empty">Loading dashboard...</div></div>

  return <div className="container page dashboard-page">
    <div className="dashboard-head"><div><h1 className="page-title">Your dashboard</h1><p>Manage listings, offers, and conversations in one place.</p></div><Link className="btn btn-crimson" to="/sell">List an item</Link></div>
    {error && <div className="error-msg" role="alert">{error}</div>}

    <section className="dashboard-stats" aria-label="Seller overview">
      <div><strong>{stats.active}</strong><span>Active listings</span></div>
      <div><strong>{stats.offers}</strong><span>Pending offers</span></div>
      <div><strong>{conversations.length}</strong><span>Conversations</span></div>
      <div><strong>{stats.saves}</strong><span>Total saves</span></div>
    </section>

    <div className="dashboard-columns">
      <section><div className="dashboard-section-head"><div><h2>Your listings</h2></div><span>{stats.completed} completed</span></div>
        <div className="panel dashboard-list">
          {listings.length === 0 && <EmptyState compact title="No listings yet" description="Your listings will be managed here." actionLabel="List an item" actionTo="/sell" />}
          {listings.map(listing => <div className="dashboard-listing" key={listing.id}><span className="dashboard-thumb">{listing.images?.[0] && <ListingImage image={listing.images[0]} sizes="56px" />}</span><div><Link to={`/listing/${listing.id}`}><strong>{listing.title}</strong></Link><span><Price listing={listing} className="" /> · {STATUS_LABEL[listing.status] || listing.status} · {listing.favorite_count || 0} {listing.favorite_count === 1 ? 'save' : 'saves'}</span></div><div className="dashboard-row-actions"><Link className="btn btn-ghost" to={`/listing/${listing.id}/edit`} aria-label={`Edit ${listing.title}`}>Edit</Link>{listing.status === 'archived' && <button className="btn btn-ghost" disabled={busy === listing.id} onClick={() => renew(listing)}>Renew</button>}</div></div>)}
        </div>
        {deleted.length > 0 && <>
          <h2 className="section-label">Recently deleted</h2>
          <div className="panel dashboard-list">{deleted.map(item => <div className="dashboard-listing" key={item.id}>
            <div><strong>{item.title}</strong><span>Restore by {serverDate(item.restore_until).toLocaleString([], { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>
            <div className="dashboard-row-actions"><button className="btn btn-ghost" disabled={busy === item.id} aria-label={`Restore ${item.title}`} onClick={() => restore(item)}>Restore</button></div>
          </div>)}</div>
        </>}
      </section>

      <aside><div className="dashboard-section-head"><div><h2>Recent offers</h2></div><Link to="/activity">View all</Link></div>
        <div className="panel dashboard-list compact">
          {offers.filter(item => item.status === 'pending').length === 0 && <p className="hint">No offers are waiting on you.</p>}
          {offers.filter(item => item.status === 'pending').slice(0, 5).map(offer => { const listing = listings.find(item => item.id === offer.listing_id); return <Link className="dashboard-offer" to="/activity" key={offer.id}><span><strong>{offer.amount == null ? 'Trade offer' : `$${offer.amount}`}</strong><small>{listing?.title || 'Listing offer'}</small></span><span>Review</span></Link> })}
        </div>
        <div className="dashboard-section-head dashboard-messages-head"><div><h2>Recent chats</h2></div><Link to="/inbox">View all</Link></div>
        <div className="panel dashboard-list compact">{conversations.length === 0 ? <p className="hint">No conversations yet.</p> : conversations.slice(0, 4).map(item => <Link className="dashboard-offer" to={`/inbox/${item.id}`} key={item.id}><span><strong>{item.listing.title}</strong><small>{item.last_message?.body || 'Open conversation'}</small></span>{item.unread_count > 0 && <b>{item.unread_count}</b>}</Link>)}</div>
      </aside>
    </div>
  </div>
}
