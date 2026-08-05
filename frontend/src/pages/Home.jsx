import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { useAuth } from '../auth'
import { CATEGORIES, CONDITION_LABEL, ListingCard } from '../components/shared'
import { track } from '../telemetry'

const TYPES = [
  { value: 'sell', label: 'For sale' },
  { value: 'trade', label: 'Trades' },
  { value: 'free', label: 'Free' },
]
const PAGE_SIZE = 30

export default function Home() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const activeQ = params.get('q') || ''
  const category = params.get('category') || ''
  const type = params.get('type') || ''
  const sort = params.get('sort') || 'newest'
  const condition = params.get('condition') || ''
  const maxPrice = params.get('max_price') || ''
  const courseCode = params.get('course_code') || ''

  const [listings, setListings] = useState([])
  const [loading, setLoading] = useState(true)
  const [collage, setCollage] = useState([])
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    api('/listings?limit=7')
      .then(items => setCollage(items.filter(item => item.images.length > 0)))
      .catch(() => {})
    track('visit', { page: 'home' })
  }, [])

  useEffect(() => {
    setLoading(true)
    setError('')
    setSaved(false)
    const query = new URLSearchParams(params)
    query.set('limit', String(PAGE_SIZE))
    query.delete('refresh')
    api(`/listings?${query}`)
      .then(items => {
        setListings(items)
        setHasMore(items.length === PAGE_SIZE)
        if (activeQ && items.length === 0) track('search_no_results', { query: activeQ })
      })
      .catch(err => { setListings([]); setError(err.message) })
      .finally(() => setLoading(false))
  }, [activeQ, category, type, sort, condition, maxPrice, courseCode, params.get('refresh')])

  const patch = (next) => {
    const updated = new URLSearchParams(params)
    Object.entries(next).forEach(([key, value]) => (value ? updated.set(key, value) : updated.delete(key)))
    updated.delete('offset')
    setParams(updated, { replace: true })
  }

  const loadMore = async () => {
    setLoading(true)
    setError('')
    const query = new URLSearchParams(params)
    query.set('limit', String(PAGE_SIZE))
    query.set('offset', String(listings.length))
    try {
      const items = await api(`/listings?${query}`)
      setListings(current => [...current, ...items])
      setHasMore(items.length === PAGE_SIZE)
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }

  const saveSearch = async () => {
    setError('')
    try {
      await api('/saved-searches', { method: 'POST', body: {
        name: activeQ || CATEGORIES.find(item => item.value === category)?.label || 'Marketplace search',
        query: activeQ,
        category: category || null,
        max_price: maxPrice ? Number(maxPrice) : null,
      } })
      setSaved(true)
    } catch (err) { setError(err.message) }
  }

  return (
    <>
      <section className="hero">
        <div className="container">
          <h1>Coug to Coug,<br /><em>closet to closet.</em></h1>
          <p>Buy, sell, trade, and give away with fellow WSU students. No shipping, no strangers — just a meetup on campus.</p>
          {collage.length > 2 && (
            <div className="hero-collage" aria-hidden="true">
              {collage.map((listing, index) => (
                <Link key={listing.id} to={`/listing/${listing.id}`} className="collage-tile"
                  style={{ '--i': index }} tabIndex={-1}>
                  <img src={imgUrl(listing.images[0].url)} alt="" loading="lazy" />
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="container">
        <div className="pill-scroller" role="group" aria-label="Browse by category">
          <button className={'pill-cat' + (!category ? ' on' : '')} onClick={() => patch({ category: '' })}>All</button>
          {CATEGORIES.map(item => (
            <button key={item.value} className={'pill-cat' + (category === item.value ? ' on' : '')}
              aria-pressed={category === item.value} onClick={() => patch({ category: category === item.value ? '' : item.value })}>
              <img src={`/cats/${item.value}.svg`} alt="" />{item.label}
            </button>
          ))}
        </div>

        <div className="filters">
          {TYPES.map(item => (
            <button key={item.value} className={'chip' + (type === item.value ? ' on' : '')}
              aria-pressed={type === item.value} onClick={() => patch({ type: type === item.value ? '' : item.value })}>
              {item.label}
            </button>
          ))}
          <select value={sort} onChange={event => patch({ sort: event.target.value })} aria-label="Sort listings">
            <option value="newest">Newest first</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </select>
          <select value={condition} onChange={event => patch({ condition: event.target.value })} aria-label="Condition">
            <option value="">Any condition</option>
            {Object.entries(CONDITION_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <input className="filter-input" type="number" min="0" inputMode="decimal" value={maxPrice}
            onChange={event => patch({ max_price: event.target.value })} placeholder="Max price" aria-label="Maximum price" />
          {category === 'textbooks' && <input className="filter-input" value={courseCode}
            onChange={event => patch({ course_code: event.target.value })} placeholder="Course code" aria-label="Course code" />}
        </div>

        {activeQ && <p className="hint search-summary">Results for “{activeQ}” — <button className="link-button" onClick={() => patch({ q: '' })}>clear</button></p>}
        {user && (activeQ || category || condition || maxPrice) && (
          <button className="btn btn-ghost save-search-btn" onClick={saveSearch} disabled={saved}>
            {saved ? 'Search saved — alerts are on' : 'Save this search & get alerts'}
          </button>
        )}

        {error ? (
          <div className="empty" role="alert">
            <div className="big">We couldn’t load the marketplace</div>
            <p>{error}</p>
            <button className="btn btn-ghost" onClick={() => patch({ refresh: String(Date.now()) })}>Try again</button>
          </div>
        ) : loading && listings.length === 0 ? (
          <div className="skeleton-grid" aria-label="Loading listings">{Array.from({ length: 8 }, (_, i) => <div className="skeleton-card" key={i} />)}</div>
        ) : listings.length === 0 ? (
          <div className="empty"><div className="big">Nothing here yet</div><p>Try a broader search, or be the first Coug to list one.</p></div>
        ) : (
          <div className="grid">{listings.map(listing => <ListingCard key={listing.id} listing={listing} />)}</div>
        )}
        {!error && listings.length > 0 && hasMore && (
          <div className="load-more"><button className="btn btn-ghost" onClick={loadMore} disabled={loading}>
            {loading ? 'Loading…' : 'Load more'}
          </button></div>
        )}
      </div>
    </>
  )
}
