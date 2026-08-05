import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { ListingCard } from '../components/shared'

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
        <div className="empty">
          <div className="big">Nothing saved yet</div>
          <p>Tap the heart on any listing to keep it here. <Link to="/">Start browsing</Link></p>
        </div>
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
