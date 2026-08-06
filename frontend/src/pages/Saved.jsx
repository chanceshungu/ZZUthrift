import { useEffect, useState } from 'react'
import { api } from '../api'
import { EmptyState, ListingCard } from '../components/shared'

export default function Saved() {
  const [listings, setListings] = useState(null)

  useEffect(() => {
    api('/favorites').then(setListings).catch(() => setListings([]))
  }, [])

  const onFavoriteChange = (id, fav) => {
    if (!fav) setListings(ls => ls.filter(l => l.id !== id))
  }

  if (!listings) return <div className="container page"><div className="empty">Loading…</div></div>

  return (
    <div className="container page">
      <h1 className="page-title">Saved listings</h1>
      {listings.length === 0 ? (
        <EmptyState eyebrow="Your shortlist" title="Save something worth coming back to"
          description="Save any listing and it will stay organized here." actionLabel="Browse listings" actionTo="/" />
      ) : (
        <div className="grid">
          {listings.map(l => (
            <ListingCard key={l.id} listing={l} onFavoriteChange={onFavoriteChange} />
          ))}
        </div>
      )}
    </div>
  )
}
