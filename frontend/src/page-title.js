import { CATEGORIES } from './components/shared'

const SITE = 'ZZU Thrift'
const TITLES = {
  marketplace: 'Marketplace', legal: 'Terms and privacy', wanted: 'Wanted board', sell: 'List an item', login: 'Log in', register: 'Join',
  saved: 'Saved listings', activity: 'Activity', dashboard: 'Your dashboard', admin: 'Operations', settings: 'Settings',
}

function pageName(pathname, query) {
  const [section, id, action, extra] = pathname.split('/').filter(Boolean)
  if (extra) return 'Page not found'
  if (!section || section === 'category' || (section === 'marketplace' && query && !id)) {
    if (query) return `Results for “${query}”`
    return section && (CATEGORIES.find(category => category.value === id)?.label || 'Browse')
  }
  // The listing page replaces its title once the item has loaded.
  if (section === 'listing' && id) return action ? 'Edit listing' : 'Listing'
  if (action) return 'Page not found'
  if (section === 'profile') return 'Profile'
  if (section === 'inbox') return id ? 'Conversation' : 'Inbox'
  return (!id && TITLES[section]) || 'Page not found'
}

export function pageTitle(pathname, query) {
  const name = pageName(pathname, query)
  return name ? `${name} | ${SITE}` : `${SITE} | Coug-to-Coug Marketplace`
}
