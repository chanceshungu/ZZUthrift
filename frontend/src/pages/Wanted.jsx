import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { CATEGORIES, EmptyState, ListingCard, Stars } from '../components/shared'
import SelectMenu from '../components/SelectMenu'

export default function Wanted() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [posts, setPosts] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('textbooks')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => api('/wanted').then(setPosts).catch(() => setPosts([]))
  useEffect(() => { load() }, [])

  const create = async (e) => {
    e.preventDefault()
    if (!user) return navigate('/login')
    setBusy(true)
    setError('')
    try {
      await api('/wanted', { method: 'POST', body: { title, description, category } })
      setTitle(''); setDescription(''); setShowForm(false)
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const close = async (id) => {
    if (!confirm('Close this wanted post?')) return
    await api(`/wanted/${id}`, { method: 'DELETE' })
    load()
  }

  return (
    <div className="container page">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0 }}>The Wanted board</h1>
          <p className="hint" style={{ marginTop: 4 }}>
            Flip the marketplace: post what you're hunting for, and matching listings find you.
          </p>
        </div>
        <button className="btn btn-crimson" onClick={() => user ? setShowForm(s => !s) : navigate('/login')}>
          {showForm ? 'Never mind' : '+ Post a wanted ad'}
        </button>
      </div>

      {showForm && (
        <form className="panel form" style={{ marginTop: 16, maxWidth: 560 }} onSubmit={create}>
          {error && <div className="error-msg">{error}</div>}
          <div className="field">
            <label htmlFor="w-title">What are you looking for?</label>
            <input id="w-title" value={title} onChange={e => setTitle(e.target.value)}
              required minLength={3} maxLength={140}
              placeholder="e.g. Chem 105 textbook, mini fridge, winter jacket (M)" />
          </div>
          <div className="field">
            <label htmlFor="w-cat">Category</label>
            <SelectMenu id="w-cat" ariaLabel="Category" value={category} onChange={setCategory} options={CATEGORIES} />
          </div>
          <div className="field">
            <label htmlFor="w-desc">Details <span className="hint">(budget, condition, timing)</span></label>
            <textarea id="w-desc" value={description} onChange={e => setDescription(e.target.value)}
              placeholder="Anything sellers should know." />
          </div>
          <button className="btn btn-crimson" disabled={busy}>{busy ? 'Posting…' : 'Post it'}</button>
        </form>
      )}

      {!posts && <div className="empty" style={{ marginTop: 24 }}>Loading…</div>}
      {posts && posts.length === 0 && (
        <EmptyState eyebrow="The board is open" title="What are you looking for?"
          description="Post what you need and let other students come to you." actionLabel="Post a wanted ad"
          onAction={() => user ? setShowForm(true) : navigate('/login')} />
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 20 }}>
        {posts?.map(p => {
          const mine = user && p.user_id === user.id
          return (
            <div key={p.id} className="panel" style={{ padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: 16 }}>{p.title}</strong>
                  <div className="hint">
                    {CATEGORIES.find(c => c.value === p.category)?.label}
                    {' · '}
                    <Link to={`/profile/${p.user_id}`}>{p.user?.name}</Link>
                    {p.user?.rating_count > 0 && <> · <Stars avg={p.user.rating_avg} count={p.user.rating_count} /></>}
                  </div>
                </div>
                {mine
                  ? <button className="btn btn-ghost" onClick={() => close(p.id)}>Close post</button>
                  : <Link to="/sell" className="btn btn-ghost">I've got one. List it</Link>}
              </div>
              {p.description && <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{p.description}</p>}

              {mine && p.matches.length > 0 && (
                <>
                  <p className="hint" style={{ margin: '14px 0 8px' }}>
                    <strong style={{ color: 'var(--crimson)' }}>{p.match_count} possible match{p.match_count === 1 ? '' : 'es'}</strong> on the marketplace right now:
                  </p>
                  <div className="grid">
                    {p.matches.map(l => <ListingCard key={l.id} listing={l} />)}
                  </div>
                </>
              )}
              {mine && p.matches.length === 0 && (
                <p className="hint" style={{ margin: '12px 0 0' }}>
                  No matches yet. We check every new listing automatically.
                </p>
              )}
              {!mine && p.match_count > 0 && (
                <p className="hint" style={{ margin: '10px 0 0' }}>
                  {p.match_count} possible match{p.match_count === 1 ? '' : 'es'} already listed.
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
