import { Component, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, imgUrl } from './api'
import { AuthProvider, useAuth } from './auth'
import { ThemeProvider, useTheme } from './theme'
import { connectRealtime, disconnectRealtime, onRealtime } from './realtime'
import { EmptyState } from './components/shared'
import {
  ArrowUpIcon, BookmarkIcon, CompassIcon, HomeIcon, MessageIcon, MoonIcon,
  PlusCircleIcon, SearchIcon, SunIcon, UserIcon,
} from './icons'
import Home from './pages/Home'
import ListingDetail from './pages/ListingDetail'
import CreateListing from './pages/CreateListing'
import EditListing from './pages/EditListing'
import Login from './pages/Login'
import Register from './pages/Register'
import Profile from './pages/Profile'
import Saved from './pages/Saved'
import Inbox from './pages/Inbox'
import Conversation from './pages/Conversation'
import Wanted from './pages/Wanted'
import Legal from './pages/Legal'
import Activity from './pages/Activity'
import Admin from './pages/Admin'
import Dashboard from './pages/Dashboard'

function useUnread() {
  const { user } = useAuth()
  const [unread, setUnread] = useState(0)
  const location = useLocation()

  useEffect(() => {
    if (!user) { setUnread(0); disconnectRealtime(); return }
    connectRealtime(localStorage.getItem('zzu_token'))
  }, [user])

  useEffect(() => onRealtime(evt => {
    if (typeof evt.unread === 'number') setUnread(evt.unread)
    if (evt.type === 'message' && user?.notify_browser !== false && user?.notify_messages !== false && window.Notification?.permission === 'granted' && document.visibilityState !== 'visible') {
      new window.Notification('New ZZU Thrift message', { body: 'A Coug replied about a listing.', icon: '/brand/zzu-thrift-mark.png' })
    }
  }), [user])

  useEffect(() => {
    const refreshSocket = (event) => connectRealtime(event.detail)
    window.addEventListener('zzu:token-refreshed', refreshSocket)
    return () => window.removeEventListener('zzu:token-refreshed', refreshSocket)
  }, [])

  useEffect(() => {
    if (!user) return
    const load = () => api('/conversations/unread-count').then(d => setUnread(d.unread)).catch(() => {})
    load()
    const timer = setInterval(load, 60000)
    return () => clearInterval(timer)
  }, [user, location])

  return unread
}

function ProfileMenu({ unread }) {
  const { user, signOut } = useAuth()
  const { theme, toggle } = useTheme()
  const [open, setOpen] = useState(false)
  const ref = useRef()
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onEsc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  if (!user) {
    return (
      <div className="nav-actions">
        <button className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
          {theme === 'dark' ? <SunIcon size={19} /> : <MoonIcon size={19} />}
        </button>
        <NavLink to="/login" className="nav-link nav-link-desktop">Log in</NavLink>
        <Link to="/register" className="nav-cta">{import.meta.env.VITE_DEMO === 'true' ? 'Try registration' : 'Join with your WSU email'}</Link>
      </div>
    )
  }

  return (
    <div className="nav-actions" ref={ref}>
      <button className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
        {theme === 'dark' ? <SunIcon size={19} /> : <MoonIcon size={19} />}
      </button>
      <Link to="/inbox" className="icon-btn nav-link-desktop" aria-label="Inbox" style={{ position: 'relative' }}>
        <MessageIcon size={20} />
        {unread > 0 && <span className="unread-dot">{unread}</span>}
      </Link>
      <Link to="/sell" className="nav-cta nav-link-desktop">List an item</Link>
      <div style={{ position: 'relative' }}>
        <button className="avatar-btn" onClick={() => setOpen(o => !o)}
          aria-haspopup="dialog" aria-expanded={open} aria-label="Account menu">
          <span className="avatar avatar-sm">{user.avatar_url ? <img src={imgUrl(user.avatar_url)} alt="" /> : (user.name?.[0] || 'U')}</span>
        </button>
        {open && (
          <>
          <button className="menu-backdrop" aria-label="Close account menu" onClick={() => setOpen(false)} />
          <aside className="menu-pop" role="dialog" aria-modal="true" aria-label="Account navigation">
            <div className="menu-header">
              <div><span className="menu-kicker">Your account</span><strong>{user.name}</strong><span className="hint">{user.email}</span></div>
              <button className="menu-close" onClick={() => setOpen(false)}>Close</button>
            </div>
            <nav className="menu-links" aria-label="Account pages">
              <Link to="/dashboard" onClick={() => setOpen(false)}><span>01</span>Seller dashboard</Link>
              <Link to={`/profile/${user.id}`} onClick={() => setOpen(false)}><span>02</span>Profile</Link>
              <Link to="/saved" onClick={() => setOpen(false)}><span>03</span>Saved items</Link>
              <Link to="/inbox" onClick={() => setOpen(false)}><span>04</span>Inbox {unread > 0 && <b className="menu-badge">{unread}</b>}</Link>
              <Link to="/wanted" onClick={() => setOpen(false)}><span>05</span>Wanted board</Link>
              <Link to="/activity" onClick={() => setOpen(false)}><span>06</span>Activity &amp; offers</Link>
              {user.is_admin && <Link to="/admin" onClick={() => setOpen(false)}><span>07</span>Operations</Link>}
            </nav>
            <div className="menu-footer">
              <Link to="/legal" onClick={() => setOpen(false)}>Terms &amp; Privacy</Link>
              <button onClick={() => { setOpen(false); signOut(); navigate('/') }}>Sign out</button>
            </div>
          </aside>
          </>
        )}
      </div>
    </div>
  )
}

function DemoLogin() {
  const { user } = useAuth()
  return user ? <span>{user.name}</span> : <Link to="/login">Try a demo account →</Link>
}

function TopNav() {
  const unread = useUnread()
  const [params] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [suggestions, setSuggestions] = useState([])
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const isLanding = location.pathname === '/' && !params.get('q')

  useEffect(() => {
    setQ(location.pathname === '/' ? (params.get('q') || '') : '')
    setSuggestionsOpen(false)
  }, [location.pathname, params.get('q')])

  useEffect(() => {
    const term = q.trim()
    if (!suggestionsOpen || term.length < 2) { setSuggestions([]); return }
    let current = true
    const timer = setTimeout(() => {
      api(`/listings?q=${encodeURIComponent(term)}&limit=5`)
        .then(items => { if (current) setSuggestions(items) })
        .catch(() => { if (current) setSuggestions([]) })
    }, 220)
    return () => { current = false; clearTimeout(timer) }
  }, [q, suggestionsOpen])

  const submitSearch = (e) => {
    e.preventDefault()
    setSuggestionsOpen(false)
    navigate(q ? `/?q=${encodeURIComponent(q)}` : '/')
  }

  const chooseSuggestion = (listing) => {
    setQ(listing.title)
    setSuggestionsOpen(false)
    navigate(`/listing/${listing.id}`)
  }

  return (
    <header className={'masthead' + (isLanding ? ' masthead-landing' : '')}>
      <div className="masthead-inner">
        {isLanding && <nav className="landing-nav" aria-label="Landing page">
          <a href="#marketplace">Browse</a>
          <a href="#how-it-works">How it works</a>
        </nav>}
        <Link to="/" className="wordmark">
          <img src="/brand/zzu-thrift-wordmark.png" alt="ZZU Thrift" />
        </Link>

        {!isLanding && <form className="nav-search" onSubmit={submitSearch} role="search"
          onFocus={() => setSuggestionsOpen(true)}
          onBlur={() => setTimeout(() => setSuggestionsOpen(false), 120)}>
          <SearchIcon size={17} className="nav-search-icon" />
          <input
            value={q}
            onChange={e => { setQ(e.target.value); setSuggestionsOpen(true) }}
            placeholder="Search ZZU Thrift"
            aria-label="Search listings"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={suggestionsOpen && suggestions.length > 0}
            aria-controls="search-suggestions"
            onKeyDown={event => { if (event.key === 'Escape') setSuggestionsOpen(false) }}
          />
          {suggestionsOpen && suggestions.length > 0 && (
            <div className="search-suggestions" id="search-suggestions" role="listbox">
              <span className="suggestion-label">Suggested listings</span>
              {suggestions.map(listing => (
                <button key={listing.id} type="button" role="option" onMouseDown={event => event.preventDefault()}
                  onClick={() => chooseSuggestion(listing)}>
                  <span>{listing.title}</span>
                  <small>{listing.pickup_area || 'Campus meetup'} · {listing.listing_type === 'sell'
                    ? `$${Number(listing.price).toFixed(Number(listing.price) % 1 ? 2 : 0)}`
                    : listing.listing_type}</small>
                </button>
              ))}
              <button type="submit" className="suggestion-all">See all results for “{q.trim()}”</button>
            </div>
          )}
        </form>}

        <ProfileMenu unread={unread} />
      </div>
    </header>
  )
}

function BottomNav() {
  const { user } = useAuth()
  const location = useLocation()
  const is = (p) => location.pathname === p

  const item = (to, label, Icon, needsAuth = false) => (
    <Link
      to={needsAuth && !user ? '/login' : to}
      className={'bottom-nav-item' + (is(to) ? ' on' : '')}
      aria-current={is(to) ? 'page' : undefined}
    >
      <Icon size={23} />
      <span>{label}</span>
    </Link>
  )

  return (
    <nav className="bottom-nav" aria-label="Primary">
      {item('/', 'Home', HomeIcon)}
      {item('/wanted', 'Explore', CompassIcon)}
      {item('/saved', 'Saved', BookmarkIcon, true)}
      {item(user ? `/profile/${user.id}` : '/login', 'Profile', UserIcon)}
    </nav>
  )
}

function FloatingSell() {
  const { user } = useAuth()
  const location = useLocation()
  if (['/sell', '/login', '/register'].includes(location.pathname)) return null
  return <Link className="floating-sell" to={user ? '/sell' : '/login'}><PlusCircleIcon size={22} /> Sell</Link>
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

function BrandIntro() {
  const [visible, setVisible] = useState(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
    try { return sessionStorage.getItem('zzu_intro_seen') !== '1' } catch { return true }
  })

  useEffect(() => {
    if (!visible) return
    try { sessionStorage.setItem('zzu_intro_seen', '1') } catch { /* storage can be unavailable */ }
    const timer = setTimeout(() => setVisible(false), 3050)
    return () => clearTimeout(timer)
  }, [visible])

  if (!visible) return null
  return <div className="brand-intro" aria-hidden="true"><img src="/brand/zzu-thrift-wordmark.png" alt="" /></div>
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

function AnimatedRoutes() {
  const location = useLocation()
  const [displayLocation, setDisplayLocation] = useState(location)
  const [phase, setPhase] = useState('route-in')

  useEffect(() => {
    if (location.pathname === displayLocation.pathname) {
      setDisplayLocation(location)
      return
    }
    setPhase('route-out')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = setTimeout(() => {
      setDisplayLocation(location)
      setPhase('route-in')
      window.scrollTo(0, 0)
    }, reducedMotion ? 0 : 140)
    return () => clearTimeout(timer)
  }, [location, displayLocation.pathname])

  return (
    <div className={`route-stage ${phase}`}>
      <Routes location={displayLocation}>
        <Route path="/" element={<Marketplace />} />
        <Route path="/create" element={<Navigate to="/sell" replace />} />
        <Route path="/profile" element={<RequireAuth><MyProfile /></RequireAuth>} />
        <Route path="/edit/:id" element={<LegacyEdit />} />
        <Route path="/conversation/:listingId/:otherUserId" element={<Navigate to="/inbox" replace />} />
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
        <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
        <Route path="*" element={<div className="container page"><EmptyState eyebrow="Wrong turn" title="This page does not exist" description="The listing may have moved or the address may be incorrect." actionLabel="Back to the marketplace" actionTo="/" /></div>} />
      </Routes>
    </div>
  )
}

class ErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (this.state.failed) return <div className="container page"><div className="empty">
      <div className="big">Something went wrong</div><p>Your data is safe. Reload the page to try again.</p>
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
          <BrandIntro />
          <a href="#main" className="skip-link">Skip to content</a>
          {import.meta.env.VITE_DEMO === 'true' && (
            <aside className="demo-banner">
              <span>Private demo · Sample data only</span><DemoLogin />
            </aside>
          )}
          <TopNav />
          <main id="main">
            <AnimatedRoutes />
          </main>
          <footer className="footer">
            <div className="container">
              <span><strong>ZZU Thrift.</strong> Coug to Coug, closet to closet.</span>
              <span className="footer-links">
                <Link to="/legal">Terms &amp; Privacy</Link>
                <span>Made on the Palouse. Go Cougs.</span>
                <InstallAppButton />
                <button className="back-to-top" onClick={() => window.scrollTo({
                  top: 0,
                  behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                })}>Back to top <ArrowUpIcon size={16} /></button>
              </span>
            </div>
          </footer>
          <BottomNav />
          <FloatingSell />
          <ToastHost />
          </ErrorBoundary>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  )
}
