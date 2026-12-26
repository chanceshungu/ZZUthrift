const RECENT_KEY = 'zzu_recent_listings'
const FILTER_KEY = 'zzu_browse_filters'
const FILTER_KEYS = ['type', 'sort', 'condition', 'course_code']

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

export function rememberListing(listing) {
  if (!listing?.id) return
  const compact = {
    id: listing.id,
    owner_id: listing.owner_id,
    title: listing.title,
    description: listing.description,
    created_at: listing.created_at,
    category: listing.category,
    listing_type: listing.listing_type,
    status: listing.status,
    price: listing.price,
    condition: listing.condition,
    pickup_area: listing.pickup_area,
    images: listing.images?.slice(0, 1) || [],
    owner: listing.owner,
    is_favorited: listing.is_favorited,
  }
  const current = read(RECENT_KEY, []).filter(item => item.id !== compact.id)
  localStorage.setItem(RECENT_KEY, JSON.stringify([compact, ...current].slice(0, 8)))
}

export function getRecentListings() {
  return read(RECENT_KEY, []).filter(item => item?.id && item?.title)
}

export function saveBrowseFilters(params) {
  const saved = {}
  FILTER_KEYS.forEach(key => {
    const value = params.get(key)
    if (value && !(key === 'sort' && ['newest', 'relevance'].includes(value))) saved[key] = value
  })
  localStorage.setItem(FILTER_KEY, JSON.stringify(saved))
}

export function getBrowseFilters() {
  return read(FILTER_KEY, {})
}
