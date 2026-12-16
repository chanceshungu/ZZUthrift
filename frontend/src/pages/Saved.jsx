import { useEffect, useState } from 'react'
import { api } from '../api'
import { EmptyState, ListingCard, ListingSkeleton } from '../components/shared'

export default function Saved() {
  const [listings, setListings] = useState(null)

  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setError(false)
    api('/favorites').then(setListings).catch(() => setError(true))
  }, [retry])

  const onFavoriteChange = (id, fav) => {
    if (!fav) setListings(ls => ls.filter(l => l.id !== id))
  }

  if (error) return <div className="container page" role="alert">
    <EmptyState title="We couldn’t load your saved listings" description="Check your connection and try again."
      actionLabel="Try again" onAction={() => setRetry(value => value + 1)} />
  </div>
  if (!listings) return <div className="container page"><ListingSkeleton /></div>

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
