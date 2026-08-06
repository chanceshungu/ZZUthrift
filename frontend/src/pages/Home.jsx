import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { useAuth } from '../auth'
import { CATEGORIES, CONDITION_LABEL, EmptyState, ListingCard } from '../components/shared'
import SelectMenu from '../components/SelectMenu'
import { getBrowseFilters, getRecentListings, saveBrowseFilters } from '../discovery'
import { ArrowRightIcon, CheckIcon, GiftIcon, MapPinIcon, MessageIcon, SearchIcon, ShieldCheckIcon, SlidersIcon, SwapIcon, TagIcon } from '../icons'
import { track } from '../telemetry'

const TYPES = [
  { value: 'sell', label: 'For sale', icon: TagIcon },
  { value: 'trade', label: 'Trades', icon: SwapIcon },
  { value: 'free', label: 'Free', icon: GiftIcon },
]
const PICKUP_AREAS = [
  { value: 'CUB', label: 'CUB' },
  { value: 'Chinook', label: 'Chinook' },
  { value: 'Terrell', label: 'Terrell Library' },
  { value: 'Northside', label: 'Northside' },
  { value: 'Southside', label: 'Southside' },
]
const PAGE_SIZE = 30

function DiscoveryRail({ eyebrow, title, items }) {
  if (!items.length) return null
  return (
    <section className="discovery-section" aria-label={title}>
      <div className="discovery-heading">
        <div><span className="eyebrow">{eyebrow}</span><h3>{title}</h3></div>
        <span className="swipe-hint">Swipe to explore <span aria-hidden="true">→</span></span>
      </div>
      <div className="discovery-rail">
        {items.map(listing => <ListingCard key={listing.id} listing={listing} />)}
      </div>
    </section>
  )
}

export default function Home() {
  const { user } = useAuth()
  const { category: routeCategory = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const validRouteCategory = CATEGORIES.some(item => item.value === routeCategory) ? routeCategory : ''
  const activeQ = params.get('q') || ''
  const category = validRouteCategory || params.get('category') || ''
  const type = params.get('type') || ''
  const sort = params.get('sort') || 'newest'
  const condition = params.get('condition') || ''
  const courseCode = params.get('course_code') || ''
  const pickupArea = params.get('pickup_area') || ''
  const categoryLabel = CATEGORIES.find(item => item.value === category)?.label

  const [listings, setListings] = useState([])
  const [loading, setLoading] = useState(true)
  const [collage, setCollage] = useState([])
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [saved, setSaved] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [showMoreFilters, setShowMoreFilters] = useState(false)
  const [heroQuery, setHeroQuery] = useState('')
  const [recent, setRecent] = useState([])
  const [recommendations, setRecommendations] = useState([])
  const filtersReady = useRef(false)

  useEffect(() => {
    if (params.has('max_price')) {
      const cleaned = new URLSearchParams(params)
      cleaned.delete('max_price')
      setParams(cleaned, { replace: true })
      return
    }
    if (!validRouteCategory && !params.toString()) {
      const remembered = getBrowseFilters()
      if (Object.keys(remembered).length) {
        setParams(remembered, { replace: true })
        return
      }
    }
    filtersReady.current = true
  }, [])

  useEffect(() => {
    if (!filtersReady.current) { filtersReady.current = true; return }
    saveBrowseFilters(params)
  }, [type, sort, condition, courseCode, pickupArea])

  useEffect(() => {
    api('/listings?limit=7')
      .then(items => setCollage(items.filter(item => item.images.length > 0)))
      .catch(() => {})
    track('visit', { page: validRouteCategory ? `category:${validRouteCategory}` : 'home' })
  }, [validRouteCategory])

  useEffect(() => {
    const viewed = getRecentListings()
    setRecent(viewed.slice(0, 6))
    if (!viewed.length) { setRecommendations([]); return }
    const seen = new Set(viewed.map(item => item.id))
    const query = new URLSearchParams({ limit: '12', sort: 'newest' })
    if (viewed[0]?.category) query.set('category', viewed[0].category)
    api(`/listings?${query}`)
      .then(items => setRecommendations(items.filter(item => !seen.has(item.id)).slice(0, 6)))
      .catch(() => {})
  }, [location.key])

  useEffect(() => {
    setLoading(true)
    setError('')
    setSaved(false)
    const query = new URLSearchParams(params)
    query.delete('max_price')
    if (validRouteCategory) query.set('category', validRouteCategory)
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
  }, [activeQ, category, type, sort, condition, courseCode, pickupArea, params.get('refresh')])

  useEffect(() => {
    if (!showFilters) return
    const close = event => { if (event.key === 'Escape') setShowFilters(false) }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [showFilters])

  const patch = (next) => {
    const updated = new URLSearchParams(params)
    Object.entries(next).forEach(([key, value]) => (value ? updated.set(key, value) : updated.delete(key)))
    updated.delete('offset')
    setParams(updated, { replace: true })
  }

  const chooseCategory = (value) => {
    const next = new URLSearchParams(params)
    next.delete('category')
    const pathname = value && value !== category ? `/category/${value}` : '/'
    navigate({ pathname, search: next.toString() ? `?${next}` : '' })
  }

  const loadMore = async () => {
    setLoading(true)
    setError('')
    const query = new URLSearchParams(params)
    query.delete('max_price')
    if (validRouteCategory) query.set('category', validRouteCategory)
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
        name: activeQ || categoryLabel || 'Marketplace search',
        query: activeQ,
        category: category || null,
      } })
      setSaved(true)
    } catch (err) { setError(err.message) }
  }

  const hasDiscoveryFilters = activeQ || category || type || condition || courseCode || pickupArea
  const advancedFilterCount = [condition, pickupArea, courseCode].filter(Boolean).length
  const showAdvancedFilters = showMoreFilters || advancedFilterCount > 0
  const isLanding = !validRouteCategory && !activeQ
  const appliedFilters = [
    type && { key: 'type', label: TYPES.find(item => item.value === type)?.label },
    condition && { key: 'condition', label: CONDITION_LABEL[condition] },
    pickupArea && { key: 'pickup_area', label: pickupArea === 'Terrell' ? 'Terrell Library' : pickupArea },
    courseCode && { key: 'course_code', label: courseCode },
  ].filter(Boolean)

  const submitHeroSearch = (event) => {
    event.preventDefault()
    const query = heroQuery.trim()
    if (query) patch({ q: query })
  }

  return (
    <>
      {isLanding && (
        <section className="market-hero">
          <div className="container hero-layout">
            <div className="hero-copy">
              <span className="eyebrow"><span aria-hidden="true">●</span> Made for the WSU community</span>
              <h1 aria-label="Find textbooks, trade dorm gear, and give things away on campus">
                Find it on campus.<br />
                <span className="rotating-lines" aria-hidden="true">
                  <span>Find textbooks.</span><span>Trade dorm gear.</span><span>Give things away.</span>
                </span>
              </h1>
              <p>Buy, sell, and trade with WSU students.</p>
              <form className="hero-search" onSubmit={submitHeroSearch} role="search">
                <SearchIcon size={21} />
                <label className="sr-only" htmlFor="hero-market-search">Search the marketplace</label>
                <input id="hero-market-search" value={heroQuery} onChange={event => setHeroQuery(event.target.value)} placeholder="Search textbooks, furniture, tech..." />
                <button type="submit" aria-label="Search"><ArrowRightIcon size={19} /></button>
              </form>
              <div className="hero-actions">
                <a className="btn btn-dark" href="#marketplace">Browse listings <ArrowRightIcon size={16} /></a>
                <Link className="hero-sell-link" to={user ? '/sell' : '/register'}>List an item</Link>
              </div>
              <div className="hero-trust" aria-label="Marketplace benefits">
                <span><CheckIcon size={14} /> WSU email access</span><span><CheckIcon size={14} /> Campus pickup</span><span><CheckIcon size={14} /> Zero seller fees</span><span><CheckIcon size={14} /> Direct messaging</span>
              </div>
            </div>

            <div className="market-preview" aria-label="Recently listed items">
              <div className="preview-topline">
                <span>Just dropped</span><span className="live-label"><i /> Live on the Palouse</span>
              </div>
              {collage.length > 2 ? (
                <div className="preview-grid">
                  {collage.slice(0, 4).map((listing, index) => (
                    <Link key={listing.id} to={`/listing/${listing.id}`} className={`preview-tile preview-tile-${index + 1}`} style={{ '--tile-index': index }}>
                      <img src={imgUrl(listing.images[0].url)} alt={listing.title} />
                      <span>{listing.title}</span>
                    </Link>
                  ))}
                </div>
              ) : <div className="preview-placeholder">Fresh finds are loading…</div>}
            </div>
          </div>
        </section>
      )}

      {isLanding && (
        <section className="how-it-works container" aria-labelledby="how-title">
          <div className="section-intro"><span className="eyebrow">Simple by design</span><h2 id="how-title">From discovery to meetup.</h2></div>
          <div className="how-grid">
            <article><span className="step-number">01</span><SearchIcon /><h3>Discover</h3><p>Browse useful finds from students right here at WSU.</p></article>
            <article><span className="step-number">02</span><MessageIcon /><h3>Message</h3><p>Ask questions, make an offer, or arrange a trade directly.</p></article>
            <article><span className="step-number">03</span><MapPinIcon /><h3>Meet</h3><p>Choose a familiar campus spot and complete the exchange.</p></article>
          </div>
        </section>
      )}

      <div className="container marketplace" id="marketplace">
        <div className="market-heading">
          <div>
            <span className="eyebrow">{categoryLabel ? `Browse ${categoryLabel}` : 'Explore the marketplace'}</span>
            <h2>{activeQ ? `Results for “${activeQ}”` : categoryLabel ? `${categoryLabel} at WSU` : 'Fresh on the Palouse'}</h2>
          </div>
          <div className="market-heading-tools">
            {!loading && !error && <span className="listing-count">{listings.length}{hasMore ? '+' : ''} listings</span>}
            <button className="mobile-filter-toggle" onClick={() => setShowFilters(true)}
              aria-expanded={showFilters} aria-controls="market-filters">Filters</button>
          </div>
        </div>

        <div className="pill-scroller" role="navigation" aria-label="Browse by category">
          <button className={'pill-cat' + (!category ? ' on' : '')} onClick={() => chooseCategory('')}>All</button>
          {CATEGORIES.map(item => (
            <button key={item.value} className={'pill-cat' + (category === item.value ? ' on' : '')}
              aria-pressed={category === item.value} onClick={() => chooseCategory(item.value)}>
              {item.label}
            </button>
          ))}
        </div>

        {showFilters && <button className="filters-backdrop" aria-label="Close filters" onClick={() => setShowFilters(false)} />}
        <div className={'filters-shell' + (showFilters ? ' open' : '')} id="market-filters">
          <div className="mobile-filter-head">
            <div><span className="eyebrow">Refine your search</span><h3>Filters</h3></div>
            <button onClick={() => setShowFilters(false)} aria-label="Close filters">×</button>
          </div>
          <div className="filters">
            <div className="filter-primary-row">
              <div className={`type-filters selected-${type || 'none'}`} aria-label="Listing type">
              <span className="type-filter-indicator" aria-hidden="true" />
              {TYPES.map(item => (
                <button key={item.value} className={'chip' + (type === item.value ? ' on' : '')}
                  aria-pressed={type === item.value} onClick={() => patch({ type: type === item.value ? '' : item.value })}>
                  <item.icon size={17} />{item.label}
                </button>
              ))}
              </div>
              <div className="filter-utilities">
                <div className="sort-control"><span>Sort</span><SelectMenu id="market-sort" ariaLabel="Sort" value={sort} onChange={value => patch({ sort: value })}
                  options={[{ value: 'newest', label: 'Newest first' }, { value: 'price_asc', label: 'Price: low to high' }, { value: 'price_desc', label: 'Price: high to low' }]} /></div>
                <button className={'more-filters-btn' + (showAdvancedFilters ? ' on' : '')} onClick={() => setShowMoreFilters(value => !value)} aria-expanded={showAdvancedFilters}>
                  <SlidersIcon size={17} /> More filters {advancedFilterCount > 0 && <b>{advancedFilterCount}</b>}
                </button>
              </div>
            </div>
            <div className={'select-filters advanced-filters' + (showAdvancedFilters ? ' visible' : '')}>
              <div className="filter-field"><span>Condition</span><SelectMenu id="market-condition" ariaLabel="Condition" value={condition} onChange={value => patch({ condition: value })}
                options={[{ value: '', label: 'Any condition' }, ...Object.entries(CONDITION_LABEL).map(([value, label]) => ({ value, label }))]} /></div>
              <div className="filter-field"><span>Campus pickup</span><SelectMenu id="market-pickup" ariaLabel="Campus pickup" value={pickupArea} onChange={value => patch({ pickup_area: value })}
                options={[{ value: '', label: 'Anywhere on campus' }, ...PICKUP_AREAS]} /></div>
              {category === 'textbooks' && <label><span>Course code</span><input className="filter-input" value={courseCode}
                onChange={event => patch({ course_code: event.target.value })} placeholder="CHEM 105" /></label>}
            </div>
          </div>
          {appliedFilters.length > 0 && <div className="applied-filters" aria-label="Applied filters">
            <span>Active</span>
            {appliedFilters.map(filter => <button key={filter.key} onClick={() => patch({ [filter.key]: '' })}>{filter.label}<span aria-hidden="true">×</span></button>)}
            <button className="clear-filter-chips" onClick={() => patch({ type: '', condition: '', pickup_area: '', course_code: '' })}>Clear all</button>
          </div>}
          <button className="btn btn-crimson mobile-apply-filters" onClick={() => setShowFilters(false)}>Show {listings.length || ''} listings</button>
        </div>

        {activeQ && <p className="hint search-summary"><button className="link-button" onClick={() => patch({ q: '' })}>Clear search</button></p>}
        {user && hasDiscoveryFilters && (
          <button className="btn btn-ghost save-search-btn" onClick={saveSearch} disabled={saved}>
            {saved ? 'Search saved. Alerts are on.' : 'Save this search & get alerts'}
          </button>
        )}

        {!hasDiscoveryFilters && <>
          <DiscoveryRail eyebrow="Pick up where you left off" title="Recently viewed" items={recent} />
          <DiscoveryRail eyebrow="Based on your browsing" title="Recommended for you" items={recommendations} />
        </>}

        {error ? (
          <div className="empty" role="alert"><div className="big">We couldn’t load the marketplace</div><p>{error}</p>
            <button className="btn btn-ghost" onClick={() => patch({ refresh: String(Date.now()) })}>Try again</button></div>
        ) : loading && listings.length === 0 ? (
          <div className="skeleton-grid" aria-label="Loading listings">{Array.from({ length: 8 }, (_, i) => <div className="skeleton-card" key={i} />)}</div>
        ) : listings.length === 0 ? (
          <EmptyState eyebrow={activeQ ? 'No search results' : 'Open spot'}
            title={activeQ ? `Nothing matched “${activeQ}”` : 'No listings here yet'}
            description={hasDiscoveryFilters ? 'Try clearing your filters or browse everything currently available.' : 'This category is ready for its first listing.'}
            actionLabel={hasDiscoveryFilters ? 'Clear filters' : 'List the first item'}
            actionTo={hasDiscoveryFilters ? undefined : (user ? '/sell' : '/register')}
            onAction={hasDiscoveryFilters ? () => navigate('/') : undefined}
            secondaryLabel={hasDiscoveryFilters ? 'List an item' : undefined}
            secondaryTo={user ? '/sell' : '/register'} />
        ) : (
          <div className="grid">{listings.map(listing => <ListingCard key={listing.id} listing={listing} />)}</div>
        )}
        {!error && listings.length > 0 && hasMore && (
          <div className="load-more"><button className="btn btn-ghost" onClick={loadMore} disabled={loading}>{loading ? 'Loading…' : 'Load more'}</button></div>
        )}
      </div>

      {isLanding && (
        <section className="seller-callout container">
          <div>
            <span className="eyebrow">Make space. Make a connection.</span>
            <h2>Your next listing could be someone else’s best find.</h2>
            <p>Post in a few minutes, choose your meetup spot, and keep useful things moving around campus.</p>
          </div>
          <div className="seller-callout-actions">
            <Link className="btn btn-crimson" to={user ? '/sell' : '/register'}>List an item <ArrowRightIcon size={17} /></Link>
            <span><ShieldCheckIcon size={18} /> WSU community access</span>
          </div>
        </section>
      )}
    </>
  )
}
