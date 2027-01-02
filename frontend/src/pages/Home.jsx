import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import CampusMap from '../components/CampusMap'
import PhotoCarousel from '../components/PhotoCarousel'
import FrontRail from '../components/FrontRail'
import CampusPreview from '../components/CampusPreview'
import { setDeck } from '../deck'
import { api } from '../api'
import { useAuth } from '../auth'
import { CATEGORIES, CONDITION_LABEL, EmptyState, ListingCard, ListingSkeleton } from '../components/shared'
import SelectMenu from '../components/SelectMenu'
import useGlide from '../components/useGlide'
import useSnap from '../components/useSnap'
import { getBrowseFilters, getRecentListings, saveBrowseFilters } from '../discovery'
import { ArrowRightIcon, ShieldCheckIcon, SlidersIcon, XIcon } from '../icons'
import { track } from '../telemetry'

const TYPES = [
  { value: 'sell', label: 'For sale' },
  { value: 'trade', label: 'Trades' },
  { value: 'free', label: 'Free' },
]
const PAGE_SIZE = 30

function DiscoveryRail({ title, items }) {
  if (!items.length) return null
  return (
    <section className="discovery-section" aria-label={title}>
      <h3>{title}</h3>
      <div className="discovery-rail" onClickCapture={() => setDeck(items)}>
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
  const [urlParams, setParams] = useSearchParams()
  // Router navigation can lag behind typing. Merge fast edits before the URL catches up.
  const [pendingFilters, setPendingFilters] = useState(null)
  const params = pendingFilters?.key === location.key ? pendingFilters.params : urlParams
  const validRouteCategory = CATEGORIES.some(item => item.value === routeCategory) ? routeCategory : ''
  const activeQ = params.get('q') || ''
  const category = validRouteCategory || params.get('category') || ''
  const type = params.get('type') || ''
  const sort = params.get('sort') || (activeQ ? 'relevance' : 'newest')
  const condition = params.get('condition') || ''
  const courseCode = params.get('course_code') || ''
  const priceParam = params.get('max_price') || ''
  const maxPrice = Number.isFinite(Number(priceParam)) && Number(priceParam) >= 0 ? priceParam : ''
  const pickup = params.get('pickup_area') || ''
  const categoryLabel = CATEGORIES.find(item => item.value === category)?.label

  const [listings, setListings] = useState([])
  const [grid, rememberPlaces] = useGlide(listings)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const filterDialog = useRef(null)
  const [recent, setRecent] = useState([])
  const [recommendations, setRecommendations] = useState([])
  const filtersReady = useRef(false)

  useEffect(() => {
    // The full marketplace always opens with everything.
    if (location.pathname === '/' && !params.toString()) {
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
  }, [type, sort, condition, courseCode, maxPrice, pickup])

  useEffect(() => {
    track('visit', { page: validRouteCategory ? `category:${validRouteCategory}` : location.pathname === '/marketplace' ? 'marketplace' : 'home' })
  }, [validRouteCategory])

  const hasDiscoveryFilters = Boolean(activeQ || category || type || condition || courseCode || maxPrice || pickup)
  useEffect(() => {
    if (hasDiscoveryFilters) return
    const viewed = getRecentListings()
    setRecent(viewed.slice(0, 6))
    if (!viewed.length) { setRecommendations([]); return }
    const seen = new Set(viewed.map(item => item.id))
    const query = new URLSearchParams({ limit: '12', sort: 'newest' })
    if (viewed[0]?.category) query.set('category', viewed[0].category)
    api(`/listings?${query}`)
      .then(items => setRecommendations(items.filter(item => !seen.has(item.id)).slice(0, 6)))
      .catch(() => {})
  }, [location.key, hasDiscoveryFilters])

  const pageVersion = useRef(0)
  const listingQuery = () => {
    const query = new URLSearchParams(params)
    if (validRouteCategory) query.set('category', validRouteCategory)
    query.set('limit', String(PAGE_SIZE))
    query.delete('refresh')
    query.delete('offset')
    if (!maxPrice) query.delete('max_price')
    return query
  }

  useEffect(() => {
    pageVersion.current++
    let active = true
    setLoading(true)
    setError('')
    setSaved(false)
    setSaveError('')
    const query = listingQuery()
    const fetchListings = () => api(`/listings?${query}`)
      .then(items => {
        if (!active) return
        rememberPlaces()
        setListings(items)
        setHasMore(items.length === PAGE_SIZE)
        if (activeQ && items.length === 0) track('search_no_results', { query: activeQ })
      })
      .catch(err => { if (active) { setListings([]); setError(err.message) } })
      .finally(() => { if (active) setLoading(false) })
    let timer
    if (pickup || maxPrice || courseCode) timer = setTimeout(fetchListings, 250)
    else fetchListings()
    return () => { active = false; clearTimeout(timer) }
  }, [activeQ, category, type, sort, condition, courseCode, maxPrice, pickup, params.get('refresh')])

  useEffect(() => {
    const dialog = filterDialog.current
    if (showFilters) dialog.showModal()
  }, [showFilters])

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)')
    const update = () => { if (!mobile.matches) setShowFilters(false) }
    mobile.addEventListener('change', update)
    return () => mobile.removeEventListener('change', update)
  }, [])

  const patch = (next) => {
    const updated = new URLSearchParams(params)
    Object.entries(next).forEach(([key, value]) => (value ? updated.set(key, value) : updated.delete(key)))
    updated.delete('offset')
    setPendingFilters({ key: location.key, params: updated })
    setParams(updated, { replace: true })
  }

  const chooseCategory = (value) => {
    const next = new URLSearchParams(params)
    if (value !== 'textbooks') next.delete('course_code')
    next.delete('category')
    const pathname = value && value !== category ? `/category/${value}` : isLanding ? '/' : '/marketplace'
    navigate({ pathname, search: next.toString() ? `?${next}` : '' })
  }

  const loadMore = async () => {
    setLoading(true)
    setError('')
    const version = pageVersion.current
    const query = listingQuery()
    query.set('offset', String(listings.length))
    try {
      const items = await api(`/listings?${query}`)
      if (version !== pageVersion.current) return
      setListings(current => [...current, ...items])
      setHasMore(items.length === PAGE_SIZE)
    } catch (err) { if (version === pageVersion.current) setError(err.message) }
    finally { if (version === pageVersion.current) setLoading(false) }
  }

  const saveSearch = async () => {
    setSaveError('')
    try {
      await api('/saved-searches', { method: 'POST', body: {
        name: activeQ || categoryLabel || 'Marketplace search',
        query: activeQ,
        category: category || null,
        max_price: maxPrice ? Number(maxPrice) : null,
      } })
      setSaved(true)
    } catch (err) { setSaveError(err.message) }
  }

  const isLanding = location.pathname === '/' && !activeQ
  useSnap(isLanding)
  const appliedFilters = [
    type && { key: 'type', label: TYPES.find(item => item.value === type)?.label },
    condition && { key: 'condition', label: CONDITION_LABEL[condition] },
    maxPrice && { key: 'max_price', label: `Up to $${maxPrice}` },
    pickup && { key: 'pickup_area', label: `Pickup near ${pickup}` },
    courseCode && { key: 'course_code', label: courseCode },
  ].filter(Boolean)

  const filterChips = appliedFilters.length > 0 && <div className={'applied-filters' + (appliedFilters.every(filter => filter.key === 'type') ? ' only-type' : '')} role="group" aria-label="Applied filters">
    <span>Active</span>
    {appliedFilters.map(filter => <button key={filter.key} onClick={() => patch({ [filter.key]: '' })}>{filter.label}<XIcon size={16} /></button>)}
    <button className="clear-filter-chips" onClick={() => patch({ type: '', condition: '', course_code: '', max_price: '', pickup_area: '' })}>Clear all</button>
  </div>

  const Heading = isLanding ? 'h2' : 'h1'
  const FilterHeading = isLanding ? 'h3' : 'h2'
  const sellPath = user ? '/sell' : '/register'
  const FilterContainer = showFilters ? 'dialog' : 'div'
  return (
    <>
      {isLanding && <>
        <FrontRail />
        <section className="coug-band" id="one-coug-away" data-snap aria-labelledby="coug-title">
          <img src="/campus/7.webp" alt="A bronze cougar statue on campus" width="1120" height="747" loading="lazy" />
          <div>
            <h2 id="coug-title">Your next find is one Coug away</h2>
            <p>No shipping and no strangers. Just a WSU student across campus.</p>
            <a className="btn btn-light" href="#marketplace">See what’s for sale <ArrowRightIcon size={16} /></a>
          </div>
        </section>
        <Band id="how-it-works" title="How it works" snap>
          <ol className="steps">
            <li><h3>Find your item</h3><p>Browse nearby listings or save a search for a textbook, a bike, or your next desk.</p></li>
            <li><h3>Talk it over</h3><p>Ask about the condition, offer a price, or suggest a trade in messages.</p></li>
            <li><h3>Meet on campus</h3><p>Pick a public spot, check the item together, and pay or trade in person.</p></li>
          </ol>
        </Band>
      </>}

      <section className={isLanding ? 'market-band' : 'full-market'} id="marketplace" data-snap aria-labelledby="market-title">
        <div className="container marketplace">
        <div className="market-heading">
          <Heading id="market-title">{activeQ ? `Results for “${activeQ}”` : categoryLabel || (isLanding ? 'The whole shop' : 'Marketplace')}</Heading>
          <div className="market-heading-tools">
            {!loading && !error && <span className="listing-count">{listings.length}{hasMore ? '+' : ''} {listings.length === 1 ? 'listing' : 'listings'}</span>}
            <button className="mobile-filter-toggle" onClick={() => setShowFilters(true)}
              aria-expanded={showFilters} aria-haspopup="dialog" aria-controls="market-filters"><SlidersIcon size={16} /> Filters{appliedFilters.length > 0 && <b> ({appliedFilters.length})</b>}</button>
          </div>
        </div>

        {isLanding ? <PhotoCarousel /> : <div className="front-picks" role="group" aria-label="Categories">
          {[{ value: '', label: 'Everything' }, ...CATEGORIES].map(item => (
            <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => { if (item.value !== category) chooseCategory(item.value) }}>{item.label}</button>
          ))}
        </div>}

        <FilterContainer className="filters-shell" id="market-filters"
          {...(showFilters ? { ref: filterDialog, 'aria-label': 'Filters', onClose: () => setShowFilters(false),
            onClick: event => { if (event.target === event.currentTarget && !event.currentTarget.matches(':hover')) setShowFilters(false) },
          } : {})}>
          <div className="mobile-filter-head">
            <div><FilterHeading>Filters</FilterHeading></div>
            <button onClick={() => setShowFilters(false)} aria-label="Close filters"><XIcon /></button>
          </div>
          <div className="filters">
            <div className="filter-primary-row">
              <div className="type-filters" role="group" aria-label="Listing type">
              {TYPES.map(item => (
                <button key={item.value} className={'chip' + (type === item.value ? ' on' : '')}
                  aria-pressed={type === item.value} onClick={() => patch({ type: type === item.value ? '' : item.value })}>
                  {item.label}
                </button>
              ))}
              </div>
              <div className="filter-utilities">
                <div className="sort-control category-control"><span>Category</span><SelectMenu id="market-category" ariaLabel="Category" value={category}
                  onChange={value => { if (value !== category) chooseCategory(value) }} options={[{ value: '', label: 'All categories' }, ...CATEGORIES]} /></div>
                <div className="sort-control"><span>Sort</span><SelectMenu id="market-sort" ariaLabel="Sort" value={sort} onChange={value => patch({ sort: value })}
                  options={[...(activeQ ? [{ value: 'relevance', label: 'Best match' }] : []), { value: 'newest', label: 'Newest first' }, { value: 'price_asc', label: 'Price: low to high' }, { value: 'price_desc', label: 'Price: high to low' }]} /></div>
              </div>
            </div>
            {showFilters && <div className="select-filters advanced-filters">
              <div className="filter-field"><span>Condition</span><SelectMenu id="market-condition" ariaLabel="Condition" value={condition} onChange={value => patch({ condition: value })}
                options={[{ value: '', label: 'Any condition' }, ...Object.entries(CONDITION_LABEL).map(([value, label]) => ({ value, label }))]} /></div>
              <label><span>Maximum price ($)</span><input className="filter-input" type="number" min="0" step="0.01"
                inputMode="decimal" placeholder="Any price" value={maxPrice}
                onChange={event => patch({ max_price: event.target.value })} /></label>
              <label><span>Pickup area</span><input className="filter-input" placeholder="CUB, Chinook…" maxLength={80}
                value={pickup} onChange={event => patch({ pickup_area: event.target.value })} /></label>
              {category === 'textbooks' && <label><span>Course code</span><input className="filter-input" value={courseCode}
                onChange={event => patch({ course_code: event.target.value })} placeholder="CHEM 105" /></label>}
            </div>}
          </div>
          {showFilters && filterChips}
          <button className="btn btn-crimson mobile-apply-filters" onClick={() => setShowFilters(false)}>
            {loading || error ? 'View results' : `Show ${listings.length}${hasMore ? '+' : ''} ${listings.length === 1 ? 'listing' : 'listings'}`}
          </button>
        </FilterContainer>
        {!showFilters && filterChips}

        {activeQ && <p className="hint search-summary"><button className="link-button" onClick={() => patch({ q: '' })}>Clear search</button></p>}
        {user && hasDiscoveryFilters && (
          <div>
            {saveError && <p role="alert">{saveError}</p>}
            {(pickup || type || condition || courseCode) && <p className="hint">Alerts use keywords, category and maximum price only.</p>}
            <button className="btn btn-ghost save-search-btn" onClick={saveSearch} disabled={saved || loading}>
              {saved ? 'Search saved. Alerts are on.' : 'Save this search & get alerts'}
            </button>
          </div>
        )}

        {isLanding && !hasDiscoveryFilters && <div className={'discovery' + (recent.length + recommendations.length <= 4 ? ' together' : '')}>
          <DiscoveryRail title="Recently viewed" items={recent} />
          <DiscoveryRail title="Recommended" items={recommendations} />
        </div>}

        {error ? (
          <div className="empty" role="alert"><div className="big">We couldn’t load the marketplace</div><p>{error}</p>
            <button className="btn btn-ghost" onClick={() => patch({ refresh: String(Date.now()) })}>Try again</button></div>
        ) : loading && listings.length === 0 ? (
          <ListingSkeleton />
        ) : listings.length === 0 ? (
          <EmptyState
            title={activeQ ? `Nothing matched “${activeQ}”` : 'No listings here yet'}
            description={hasDiscoveryFilters ? 'Try clearing your filters or browse everything currently available.' : 'This category is ready for its first listing.'}
            actionLabel={hasDiscoveryFilters ? 'Clear filters' : 'List the first item'}
            actionTo={hasDiscoveryFilters ? undefined : (user ? '/sell' : '/register')}
            onAction={hasDiscoveryFilters ? () => navigate(isLanding ? '/' : '/marketplace') : undefined}
            secondaryLabel={hasDiscoveryFilters ? 'List an item' : undefined}
            secondaryTo={user ? '/sell' : '/register'} />
        ) : (
          <div className="grid" ref={grid} onClickCapture={() => setDeck(listings)}>{listings.map(listing => <ListingCard key={listing.id} listing={listing} />)}</div>
        )}
        {isLanding && !loading && !error && <div className="to-market"><Link className="btn btn-crimson" to="/marketplace">Open the full marketplace <ArrowRightIcon size={16} /></Link></div>}
        {!error && listings.length > 0 && hasMore && (
          <div className="load-more"><button className="btn btn-ghost" onClick={loadMore} disabled={loading}>{loading ? 'Loading…' : 'Load more'}</button></div>
        )}
        </div>
      </section>

      {isLanding && <>
        <Band id="safety" title="A safer meetup">
          <p>Choose a busy place like the CUB during the day. Tell a friend where you’re going and hold off on payment until you’ve seen the item.</p>
          <Link className="btn btn-link" to="/legal#terms">Community guidelines <ArrowRightIcon size={16} /></Link>
          <CampusPreview />
        </Band>
        <Band id="campus-map" title="Find your meetup spot">
          <p>Pick a busy place you both know, then see exactly where it is.</p>
          <CampusMap />
        </Band>
        <Band id="trust" title="From one student to another">
          <ShieldCheckIcon size={40} />
          <p>Members sign in with a WSU email. You can keep conversations in your inbox, report a listing, or block a user at any time.</p>
          <Link className="btn btn-light" to={user ? '/profile' : '/register'}>{user ? 'Your profile' : 'Join the marketplace'} <ArrowRightIcon size={16} /></Link>
        </Band>
      </>}
    </>
  )
}

function Band({ id, title, snap, children }) {
  const section = useRef(null)
  useEffect(() => {
    const node = section.current
    if (!window.IntersectionObserver || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const reveal = () => {
      node.classList.remove('waiting')
      observer.disconnect()
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) reveal()
    }, { rootMargin: '0px 0px -15% 0px' })
    node.classList.add('waiting')
    observer.observe(node)
    node.addEventListener('focusin', reveal)
    return () => {
      reveal()
      node.removeEventListener('focusin', reveal)
    }
  }, [])
  return (
    <section id={id} data-snap={snap} className="info-band" aria-labelledby={id + '-heading'} ref={section}>
      <div className="container">
        <h2 id={id + '-heading'}>{title.split(' ').map((word, i, words) => (
          <Fragment key={i}>{i > 0 && ' '}<span className="lit-word" style={{ '--at': i / words.length }}>{word}</span></Fragment>
        ))}</h2>
        {children}
      </div>
    </section>
  )
}
