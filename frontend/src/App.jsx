import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom'
import { api, imgUrl } from './api'
import { AuthProvider, useAuth } from './auth'
import { reportCrash } from './crash'
import { ThemeProvider, useTheme } from './theme'
import { connectRealtime, disconnectRealtime, onRealtime } from './realtime'
import { EmptyState, Price } from './components/shared'
import ListingImage from './components/ListingImage'
import { pageTitle } from './page-title'
import {
  ArrowRightIcon, ArrowUpIcon, BellIcon, BookmarkIcon, ChartIcon, CompassIcon, HelpIcon, HomeIcon, MenuIcon, MessageIcon,
  PlusCircleIcon, SearchIcon, SlidersIcon, TagIcon, ThemeIcon, UserIcon, XIcon,
} from './icons'

const Home = lazy(() => import('./pages/Home'))
const ListingDetail = lazy(() => import('./pages/ListingDetail'))
const CreateListing = lazy(() => import('./pages/CreateListing'))
const EditListing = lazy(() => import('./pages/EditListing'))
const Login = lazy(() => import('./pages/Login'))
const Register = lazy(() => import('./pages/Register'))
const Profile = lazy(() => import('./pages/Profile'))
const Settings = lazy(() => import('./pages/Settings'))
const Saved = lazy(() => import('./pages/Saved'))
const Inbox = lazy(() => import('./pages/Inbox'))
const Conversation = lazy(() => import('./pages/Conversation'))
const Wanted = lazy(() => import('./pages/Wanted'))
const Legal = lazy(() => import('./pages/Legal'))
const Activity = lazy(() => import('./pages/Activity'))
const Admin = lazy(() => import('./pages/Admin'))
const Dashboard = lazy(() => import('./pages/Dashboard'))

function useUnread() {
  const { user } = useAuth()
  const [unread, setUnread] = useState(0)
  const location = useLocation()

  useEffect(() => {
    if (!user) { setUnread(0); return }
    connectRealtime()
    return disconnectRealtime
  }, [user?.id])

  useEffect(() => onRealtime(evt => {
    if (typeof evt.unread === 'number') setUnread(evt.unread)
    if (evt.type === 'message' && user?.notify_browser !== false && user?.notify_messages !== false && window.Notification?.permission === 'granted' && document.visibilityState !== 'visible') {
      new window.Notification('New ZZU Thrift message', { body: 'A Coug replied about a listing.', icon: '/brand/zzu-thrift-mark.png' })
    }
  }), [user])

  useEffect(() => {
    if (!user) return
    let current = true
    const load = () => api('/conversations/unread-count').then(d => {
      if (current) setUnread(d.unread)
    }).catch(() => {})
    load()
    const timer = setInterval(load, 60000)
    return () => { current = false; clearInterval(timer) }
  }, [user, location])

  return unread
}

function NavDialog({ label, className, onDismiss, children }) {
  const ref = useRef(null)

  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={ref} className={`nav-dialog ${className}`} aria-label={label}
      onCancel={onDismiss} onClick={event => {
        if (event.target === event.currentTarget || event.target.closest('a')) onDismiss()
      }}>
      {children}
    </dialog>
  )
}

function AccountMenu({ unread, onDismiss }) {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()

  return (
    <NavDialog label="Account navigation" className="account-dialog" onDismiss={onDismiss}>
      <div className="account-inner">
        <div className="account-heading">
          <div><strong>{user.name}</strong><small>{user.email}</small></div>
          <button className="icon-btn" aria-label="Close account menu" onClick={onDismiss}><XIcon /></button>
        </div>
        <nav className="account-links" aria-label="Account pages">
          <Link to={`/profile/${user.id}`}>Profile</Link>
          <Link to="/dashboard">Seller dashboard</Link>
          <Link to="/saved">Saved items</Link>
          <Link to="/inbox">Inbox {unread > 0 && <span>({unread} unread)</span>}</Link>
          <Link to="/wanted">Wanted board</Link>
          <Link to="/activity">Activity &amp; offers</Link>
          <Link to="/settings">Settings</Link>
          {user.is_admin && <Link to="/admin">Operations</Link>}
        </nav>
        <Link to="/legal">Terms &amp; Privacy</Link>
        <button className="btn btn-ghost" onClick={async () => { onDismiss(); if (await signOut()) navigate('/') }}>Sign out</button>
      </div>
    </NavDialog>
  )
}

function SearchDialog({ onDismiss }) {
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') || '')
  const [items, setItems] = useState([])
  const [active, setActive] = useState(-1)
  const navigate = useNavigate()
  const term = query.trim()

  useEffect(() => {
    if (term.length < 2) return
    let current = true
    const timer = setTimeout(() => {
      api(`/listings?q=${encodeURIComponent(term)}&limit=5`)
        .then(results => { if (current) setItems(results) })
        .catch(() => {}) // The complete search remains available if suggestions fail.
    }, 220)
    return () => { current = false; clearTimeout(timer) }
  }, [term])

  function select(listing) {
    onDismiss()
    navigate(listing ? `/listing/${listing.id}` : `/?q=${encodeURIComponent(term)}`)
  }

  function handleKey(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && items[active]) {
      event.preventDefault()
      select(items[active])
      return
    }
    if (!items.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'ArrowDown'
      ? (active + 1) % items.length
      : active <= 0 ? items.length - 1 : active - 1
    setActive(next)
    document.getElementById(`suggestion-${next}`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <NavDialog label="Search listings" className="search-dialog" onDismiss={onDismiss}>
      <form className="nav-search" role="search" onSubmit={event => {
        event.preventDefault()
        if (term) select()
      }}>
        <div className="search-input-row">
          <SearchIcon size={20} />
          <input role="combobox" aria-label="Search the marketplace" placeholder="Search the marketplace"
            aria-autocomplete="list" aria-expanded={items.length > 0} aria-controls="search-suggestions"
            aria-activedescendant={active >= 0 ? `suggestion-${active}` : undefined}
            autoComplete="off" enterKeyHint="search" value={query} onKeyDown={handleKey}
            onChange={event => {
              if (event.target.value.trim() !== term) { setItems([]); setActive(-1) }
              setQuery(event.target.value)
            }} />
          <button className="icon-btn" type="button" aria-label="Close search" onClick={onDismiss}><XIcon /></button>
        </div>
        <ul role="listbox" aria-label="Suggested listings" id="search-suggestions" hidden={!items.length}>
          {items.map((listing, i) => (
            <li key={listing.id} id={`suggestion-${i}`} role="option" aria-selected={active === i}
              onMouseDown={event => event.preventDefault()} onClick={() => select(listing)}>
              <span className="suggestion-photo">{listing.images?.[0] && <ListingImage image={listing.images[0]} width={44} height={44} sizes="44px" />}</span>
              <span className="suggestion-name">{listing.title}</span>
              <Price listing={listing} className="suggestion-price" />
            </li>
          ))}
        </ul>
        {term ? <button className="search-submit" type="submit">See all results for “{term}” <ArrowRightIcon size={16} /></button> :
          <nav className="search-shortcuts" aria-label="Popular categories">
            <Link to="/category/clothes">Clothes</Link>
            <Link to="/category/textbooks">Textbooks</Link>
            <Link to="/category/dorm">Dorm essentials</Link>
            <Link to="/category/tech">Tech</Link>
          </nav>}
      </form>
    </NavDialog>
  )
}

function DemoLogin() {
  const { user } = useAuth()
  return user ? <span>{user.name}</span> : <Link to="/login">Try a demo account</Link>
}

// The header steps aside while the page moves down and returns as soon as it moves up.
function useHeaderAway(pathname) {
  useEffect(() => {
    const root = document.documentElement
    let away = false
    let last = window.scrollY
    let turn = last
    const show = value => { away = value; root.classList.toggle('header-away', value) }
    const onScroll = () => {
      // Phones can bounce past either end of the page.
      const y = Math.max(0, Math.min(window.scrollY, root.scrollHeight - window.innerHeight))
      // A jump, such as going Back to a saved place, is not someone scrolling.
      if (Math.abs(y - last) > window.innerHeight / 2) turn = y
      last = y
      turn = away ? Math.max(turn, y) : Math.min(turn, y)
      // A chat keeps the header, because its item is pinned right below it.
      if (!away && document.querySelector('.conversation-pinned')) return
      if (away ? turn - y > 12 || y < 120 : y - turn > 60 && y >= 120) {
        show(!away)
        turn = y
      }
    }
    show(false)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [pathname])
}

function TopNav() {
  const { user } = useAuth()
  const { theme, toggle } = useTheme()
  const unread = useUnread()
  const [dialog, setDialog] = useState(null)
  const close = () => setDialog(null)
  const location = useLocation()
  useHeaderAway(location.pathname)

  useEffect(() => { setDialog(null) }, [location.key])

  return (
    <header className="masthead">
      <div className="masthead-inner">
        <div className="nav-actions">
          <button className="icon-btn menu-btn" aria-label="Open menu" aria-haspopup="dialog" onClick={() => setDialog('menu')}>
            <MenuIcon />
          </button>
          <button className="icon-btn" aria-label="Open search" aria-haspopup="dialog" onClick={() => setDialog('search')}>
            <SearchIcon />
          </button>
          <button className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            <ThemeIcon moon={theme !== 'dark'} />
          </button>
        </div>
        <Link to="/" className="wordmark">ZZU Thrift</Link>
        <div className="nav-actions">
          {user ? <>
            <Link to="/inbox" className="icon-btn nav-inbox" aria-label={unread ? `Inbox, ${unread} unread` : 'Inbox'}>
              <MessageIcon />
              {unread > 0 && <span className="unread-dot">{unread}</span>}
            </Link>
            <button className="icon-btn" onClick={() => setDialog('account')} aria-haspopup="dialog" aria-label="Account menu">
              <span className="avatar avatar-sm">{user.avatar_url
                ? <img width="32" height="32" src={imgUrl(user.avatar_url)} alt="" /> : (user.name?.[0] || 'U')}</span>
            </button>
          </> : <>
            <Link className="nav-login" to="/login">Log in</Link>
            <Link className="btn btn-crimson nav-join" to="/register"><span>Create account</span><span>Sign up</span></Link>
          </>}
        </div>
      </div>
      {dialog === 'menu' && <SideMenu onDismiss={close} />}
      {dialog === 'search' && <SearchDialog onDismiss={close} />}
      {dialog === 'account' && user && <AccountMenu unread={unread} onDismiss={close} />}
    </header>
  )
}

// Wide screens: the menu button brings these out from the left.
function SideMenu({ onDismiss }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const links = [
    ['/', 'Home', HomeIcon],
    ['/marketplace', 'Marketplace', TagIcon],
    ['/wanted', 'Wanted', CompassIcon],
    ['/sell', 'Sell', PlusCircleIcon],
    ['/saved', 'Saved', BookmarkIcon],
    ...(user ? [['/dashboard', 'Dashboard', ChartIcon], ['/activity', 'Activity', BellIcon]] : []),
    ['/#how-it-works', 'How it works', HelpIcon],
    ...(user ? [['/settings', 'Settings', SlidersIcon]] : []),
  ]

  return (
    <NavDialog label="Menu" className="side-dialog" onDismiss={onDismiss}>
      <button className="icon-btn" aria-label="Close menu" onClick={onDismiss}><XIcon /></button>
      <nav className="side-nav" aria-label="Site">
        {links.map(([to, label, Icon], index) => (
          <Link key={to} to={to} style={{ '--i': index }}
            aria-current={pathname === to || (to === '/marketplace' && pathname.startsWith('/category/')) ? 'page' : undefined}>
            <Icon />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </NavDialog>
  )
}

function BottomNav() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const tabs = [
    ['/', 'Home', HomeIcon],
    ['/marketplace', 'Shop', TagIcon],
    ['/wanted', 'Wanted', CompassIcon],
    ['/sell', 'Sell', PlusCircleIcon],
    ['/saved', 'Saved', BookmarkIcon],
    [user ? `/profile/${user.id}` : '/login', 'Profile', UserIcon],
  ]

  return (
    <nav className="bottom-nav" aria-label="Primary">
      {tabs.map(([to, label, Icon]) => (
        <Link key={to} to={to} aria-current={pathname === to ? 'page' : undefined}>
          <Icon />
          {label}
        </Link>
      ))}
    </nav>
  )
}

// Preserve V1 bookmarks while keeping authentication and data in the current app.
function Marketplace() {
  const [params] = useSearchParams()
  if (!params.has('search')) return <Home />
  const next = new URLSearchParams(params)
  if (!next.has('q')) next.set('q', next.get('search'))
  next.delete('search')
  return <Navigate to={{ pathname: '/', search: next.toString() }} replace />
}

function MyProfile() {
  const { user } = useAuth()
  return <Navigate to={`/profile/${user.id}`} replace />
}

function LegacyEdit() {
  const { id } = useParams()
  // V1 Mongo IDs have no safe one-to-one equivalent in SQL.
  return <Navigate to={/^\d+$/.test(id) ? `/listing/${id}/edit` : '/dashboard'} replace />
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  if (loading) return null
  if (!user) return <Navigate to="/login" replace />
  return children
}

function ToastHost() {
  const [toast, setToast] = useState(null)
  useEffect(() => {
    let timer
    const show = (event) => {
      setToast(event.detail)
      clearTimeout(timer)
      timer = setTimeout(() => setToast(null), 3000)
    }
    window.addEventListener('zzu:toast', show)
    return () => { window.removeEventListener('zzu:toast', show); clearTimeout(timer) }
  }, [])
  return toast ? <div className={`app-toast ${toast.kind}`} role="status">{toast.message}</div> : null
}

function InstallAppButton() {
  const [prompt, setPrompt] = useState(null)
  useEffect(() => {
    const ready = event => { event.preventDefault(); setPrompt(event) }
    const installed = () => setPrompt(null)
    window.addEventListener('beforeinstallprompt', ready)
    window.addEventListener('appinstalled', installed)
    return () => { window.removeEventListener('beforeinstallprompt', ready); window.removeEventListener('appinstalled', installed) }
  }, [])
  if (!prompt) return null
  return <button className="back-to-top" onClick={async () => { await prompt.prompt(); setPrompt(null) }}>Install app</button>
}

// Position on the page, ignoring any animation that is still moving it.
function pageTop(node) {
  let top = 0
  for (; node; node = node.offsetParent) top += node.offsetTop
  return top
}

const linksTo = href => [...document.querySelectorAll('main a[href]')].filter(node => node.getAttribute('href') === href)

// Going Back returns to the link you followed, even while the page is still loading or has new rows above it.
function useScrollMemory() {
  const { pathname, search, key } = useLocation()
  const type = useNavigationType()
  const places = useRef(new Map())
  const page = useRef({})
  const restoring = useRef(false)

  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    const save = () => {
      if (restoring.current) return
      // Keep the followed link. The page can still be gliding while the next one loads.
      const place = places.current.get(page.current.id)
      const top = window.scrollY
      places.current.set(page.current.id, place?.href ? { ...place, top, offset: place.offset + place.top - top } : { top })
    }
    const follow = event => {
      const link = event.target.closest?.('main a[href]')
      if (!link) return
      const href = link.getAttribute('href')
      const matches = linksTo(href)
      // Count from the end, because rows added above can repeat the same item.
      places.current.set(page.current.id, {
        top: window.scrollY, href, fromEnd: matches.indexOf(link) - matches.length, offset: pageTop(link) - window.scrollY,
      })
    }
    window.addEventListener('scroll', save, { passive: true })
    window.addEventListener('click', follow, true)
    return () => {
      window.removeEventListener('scroll', save)
      window.removeEventListener('click', follow, true)
    }
  }, [])

  useLayoutEffect(() => {
    const id = key + pathname + search
    const samePage = page.current.pathname === pathname
    page.current = { id, pathname }
    if (samePage) places.current.set(id, { top: window.scrollY })
    else restoring.current = type === 'POP' && places.current.has(id)
  }, [key, pathname, search])

  useEffect(() => {
    if (!restoring.current) return
    const place = places.current.get(page.current.id)
    const go = () => {
      const link = place.href && linksTo(place.href).at(place.fromEnd)
      window.scrollTo({ top: link ? pageTop(link) - place.offset : place.top, behavior: 'instant' })
    }
    const observer = new ResizeObserver(go)
    const inputs = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    const release = () => {
      clearTimeout(timer)
      observer.disconnect()
      inputs.forEach(name => window.removeEventListener(name, stop))
    }
    const stop = () => {
      restoring.current = false
      places.current.set(page.current.id, { top: window.scrollY })
      release()
    }
    const timer = setTimeout(stop, 3000)
    inputs.forEach(name => window.addEventListener(name, stop, { passive: true }))
    observer.observe(document.body)
    return release
  }, [pathname])

  return restoring
}

function AppRoutes() {
  const { pathname, search, hash, key } = useLocation()
  const query = new URLSearchParams(search).get('q')

  const restoring = useScrollMemory()

  useEffect(() => { document.title = pageTitle(pathname, query) }, [pathname, query])

  useEffect(() => {
    if (!hash && !restoring.current) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname, query, hash])

  useEffect(() => {
    if (!hash || restoring.current) return
    const jump = () => {
      const target = document.getElementById(hash.slice(1))
      if (!target) return false
      target.scrollIntoView()
      return true
    }
    if (jump()) return
    // A deep link can load before its page content has mounted.
    const observer = new MutationObserver(() => { if (jump()) observer.disconnect() })
    observer.observe(document.querySelector('main'), { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [hash, key])

  return (
    <Routes>
      <Route path="/" element={<Marketplace />} />
      <Route path="/create" element={<Navigate to="/sell" replace />} />
      <Route path="/profile" element={<RequireAuth><MyProfile /></RequireAuth>} />
      <Route path="/edit/:id" element={<LegacyEdit />} />
      <Route path="/conversation/:listingId/:otherUserId" element={<Navigate to="/inbox" replace />} />
      <Route path="/marketplace" element={<Home />} />
      <Route path="/category/:category" element={<Home />} />
      <Route path="/wanted" element={<Wanted />} />
      <Route path="/legal" element={<Legal />} />
      <Route path="/listing/:id" element={<ListingDetail />} />
      <Route path="/sell" element={<RequireAuth><CreateListing /></RequireAuth>} />
      <Route path="/listing/:id/edit" element={<RequireAuth><EditListing /></RequireAuth>} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/profile/:id" element={<Profile />} />
      <Route path="/saved" element={<RequireAuth><Saved /></RequireAuth>} />
      <Route path="/inbox" element={<RequireAuth><Inbox /></RequireAuth>} />
      <Route path="/inbox/:id" element={<RequireAuth><Conversation /></RequireAuth>} />
      <Route path="/activity" element={<RequireAuth><Activity /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
      <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
      <Route path="*" element={<div className="container page"><EmptyState title="This page does not exist" description="The listing may have moved or the address may be incorrect." actionLabel="Back to the marketplace" actionTo="/" /></div>} />
    </Routes>
  )
}

function Footer() {
  const { user } = useAuth()
  return (
    <footer className="footer">
      <div className="container">
        <nav className="footer-links" aria-label="Footer">
          <div>
            <h2>Marketplace</h2>
            <Link to="/marketplace">Browse listings</Link>
            <Link to="/wanted">Wanted board</Link>
            <Link to="/sell">List an item</Link>
          </div>
          <div>
            <h2>Account</h2>
            {user ? <Link to="/profile">My profile</Link> : <Link to="/login">Log in</Link>}
            {user ? <Link to="/dashboard">Seller dashboard</Link> : <Link to="/register">Create account</Link>}
            <Link to="/saved">Saved items</Link>
            <Link to="/inbox">Inbox</Link>
          </div>
          <div>
            <h2>Help</h2>
            <Link to="/#how-it-works">How it works</Link>
            <Link to="/#safety">Safe meetups</Link>
            <Link to="/#trust">Community trust</Link>
            <Link to="/legal#contact">Contact</Link>
          </div>
          <div>
            <h2>Legal</h2>
            <Link to="/legal#terms">Terms of use</Link>
            <Link to="/legal#privacy">Privacy</Link>
            <Link to="/legal#items">Prohibited items</Link>
            <Link to="/legal#copyright">Copyright notices</Link>
            <a href="/licenses.txt">Open-source licenses</a>
          </div>
        </nav>
        <div className="footer-note">
          <p><strong>Made by Chance Shungu</strong>© {new Date().getFullYear()} ZZU Thrift. Student-run and independent of Washington State University.</p>
          <InstallAppButton />
          <button className="back-to-top" onClick={() => window.scrollTo({ top: 0 })}>
            Back to top <ArrowUpIcon size={16} />
          </button>
        </div>
      </div>
    </footer>
  )
}

class ErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { reportCrash(error) }
  render() {
    if (this.state.failed) return <div className="container page"><div className="empty">
      <div className="big">Something went wrong</div><p>Reload the page to try again.</p>
      <button className="btn btn-crimson" onClick={() => window.location.reload()}>Reload</button>
    </div></div>
    return this.props.children
  }
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <ErrorBoundary>
          <a href="#main" className="skip-link">Skip to content</a>
          {import.meta.env.VITE_DEMO === 'true' && (
            <aside className="demo-banner">
              <span>Private demo · Sample data only</span><DemoLogin />
            </aside>
          )}
          <TopNav />
          <div className="scroll-progress" aria-hidden="true" />
          <main id="main" tabIndex={-1}>
            <Suspense fallback={<div className="route-loading" role="status"><span className="sr-only">Loading page…</span></div>}>
              <AppRoutes />
            </Suspense>
          </main>
          <Footer />
          <BottomNav />
          <ToastHost />
          </ErrorBoundary>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  )
}
