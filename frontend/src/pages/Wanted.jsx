import { PlusIcon } from '../icons'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { CATEGORIES, EmptyState, ListingCard, MoreMenu, Stars } from '../components/shared'
import SelectMenu from '../components/SelectMenu'
import ModerateDialog from '../components/ModerateDialog'
import ReportDialog from '../components/ReportDialog'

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
  const [reporting, setReporting] = useState(null)
  const [removing, setRemoving] = useState(null)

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
    <div className="container page wanted-page">
      <div className="wanted-header">
        <div>
          <h1>The Wanted board</h1>
          <p className="hint">
            Post what you're looking for, and we'll show you listings that match.
          </p>
        </div>
        <button className="btn btn-crimson" onClick={() => user ? setShowForm(s => !s) : navigate('/login')}>
          {showForm ? 'Never mind' : <><PlusIcon size={20} /> Post a wanted ad</>}
        </button>
      </div>

      {showForm && (
        <form className="form wanted-form" onSubmit={create}>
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

      {!posts && <div className="empty wanted-loading">Loading…</div>}
      {posts && posts.length === 0 && (
        <EmptyState title="What are you looking for?"
          description="Post what you need and let other students come to you." actionLabel="Post a wanted ad"
          onAction={() => user ? setShowForm(true) : navigate('/login')} />
      )}

      <div className="wanted-list">
        {posts?.map(p => {
          const mine = user && p.user_id === user.id
          return (
            <div key={p.id} className="wanted-post">
              <div className="wanted-post-header">
                <div>
                  <strong>{p.title}</strong>
                  <div className="hint">
                    {CATEGORIES.find(c => c.value === p.category)?.label}
                    {' · '}
                    <Link to={`/profile/${p.user_id}`}>{p.user?.name}</Link>
                    {p.user?.rating_count > 0 && <> · <Stars avg={p.user.rating_avg} count={p.user.rating_count} /></>}
                  </div>
                  {p.description && <p className="wanted-description">{p.description}</p>}
                </div>
                {user?.is_admin && !mine && <button className="btn btn-ghost" aria-label={`Remove ${p.title}`}
                  onClick={() => setRemoving({ kind: 'wanted', id: p.id, name: p.title })}>Remove</button>}
                {mine
                  ? <button className="btn btn-ghost" onClick={() => close(p.id)}>Close post</button>
                  : <Link to="/sell" className="btn btn-ghost">I've got one. List it</Link>}
                {user && !mine && <MoreMenu label={`More options for ${p.title}`} items={[['Report post', () => setReporting(p.id)]]} />}
              </div>
              {mine && p.matches.length > 0 && (
                <>
                  <p className="hint wanted-matches">
                    <strong>{p.match_count} possible match{p.match_count === 1 ? '' : 'es'}</strong> on the marketplace right now:
                  </p>
                  <div className="grid">
                    {p.matches.map(l => <ListingCard key={l.id} listing={l} />)}
                  </div>
                </>
              )}
              {mine && p.matches.length === 0 && (
                <p className="hint wanted-summary">
                  No matches yet. We check every new listing automatically.
                </p>
              )}
              {!mine && p.match_count > 0 && (
                <p className="hint wanted-summary">
                  {p.match_count} possible match{p.match_count === 1 ? '' : 'es'} already listed.
                </p>
              )}
            </div>
          )
        })}
      </div>
      {reporting && <ReportDialog type="wanted" id={reporting} onClose={() => setReporting(null)} />}
      {removing && <ModerateDialog target={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); load() }} />}
    </div>
  )
}
