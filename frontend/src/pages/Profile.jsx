import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { useAuth } from '../auth'
import { ListingCard, Stars } from '../components/shared'

function RateForm({ userId, listings, onRated }) {
  const [listingId, setListingId] = useState('')
  const [stars, setStars] = useState(5)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  if (done) return <p className="hint">Thanks — your rating is posted.</p>
  if (!listings.length) return null

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api(`/users/${userId}/ratings`, {
        method: 'POST',
        body: { listing_id: Number(listingId), stars, comment },
      })
      setDone(true)
      onRated()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <form className="form" onSubmit={submit} style={{ marginTop: 12 }}>
      {error && <div className="error-msg">{error}</div>}
      <div className="field">
        <label htmlFor="rl">Which listing was this about?</label>
        <select id="rl" value={listingId} onChange={e => setListingId(e.target.value)} required>
          <option value="">Choose a listing…</option>
          {listings.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
        </select>
        <p className="hint">You can rate a seller after messaging them about a listing.</p>
      </div>
      <div className="field">
        <label htmlFor="rs">Stars</label>
        <select id="rs" value={stars} onChange={e => setStars(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{'★'.repeat(n)}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="rc">Comment (optional)</label>
        <input id="rc" value={comment} onChange={e => setComment(e.target.value)}
          placeholder="Fast reply, item as described…" maxLength={300} />
      </div>
      <button className="btn btn-ghost">Post rating</button>
    </form>
  )
}

export default function Profile() {
  const { id } = useParams()
  const { user, setUser } = useAuth()
  const isMe = user && user.id === Number(id)
  const [profile, setProfile] = useState(null)
  const [listings, setListings] = useState([])
  const [allListings, setAllListings] = useState([])
  const [ratings, setRatings] = useState([])
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ name: '', bio: '' })
  const [trustNotice, setTrustNotice] = useState('')

  const load = () => {
    api(`/users/${id}`).then(p => {
      setProfile(p)
      setForm({ name: p.name, bio: p.bio })
    })
    api(`/listings?owner_id=${id}&status=available`).then(setListings)
    api(`/listings?owner_id=${id}&status=`).then(setAllListings).catch(() => {})
    api(`/users/${id}/ratings`).then(setRatings)
  }
  useEffect(load, [id])

  if (!profile) return <div className="container page"><div className="empty">Loading…</div></div>

  const saveProfile = async (e) => {
    e.preventDefault()
    const updated = await api('/users/me', { method: 'PATCH', body: form })
    setUser(updated)
    setEditing(false)
    load()
  }

  const reportUser = async () => {
    await api('/reports', { method: 'POST', body: {
      target_type: 'user', target_id: Number(id), reason: 'profile or conduct', details: '',
    } })
    setTrustNotice('Thanks. This profile was sent for review.')
  }

  const blockUser = async () => {
    if (!confirm(`Block ${profile.name}?`)) return
    await api(`/users/${id}/block`, { method: 'POST' })
    setTrustNotice('User blocked. Their listings and messages are now hidden.')
  }

  return (
    <div className="container page">
      <div className="panel" style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <span className="avatar" style={{ width: 72, height: 72, fontSize: 32 }}>
          {profile.avatar_url ? <img src={imgUrl(profile.avatar_url)} alt="" /> : profile.name[0]}
        </span>
        <div style={{ flex: 1, minWidth: 240 }}>
          {editing ? (
            <form className="form" onSubmit={saveProfile}>
              <div className="field">
                <label htmlFor="pn">Name</label>
                <input id="pn" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required />
              </div>
              <div className="field">
                <label htmlFor="pb">Bio</label>
                <textarea id="pb" value={form.bio} onChange={e => setForm(f => ({ ...f, bio: e.target.value }))}
                  placeholder="Major, year, where you like to meet up…" />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-crimson">Save profile</button>
                <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            <>
              <h1 style={{ margin: '4px 0 4px', fontSize: 26 }}>{profile.name}</h1>
              {profile.verified_wsu && <span className="verified-badge">✓ Verified WSU email</span>}
              <Stars avg={profile.rating_avg} count={profile.rating_count} />
              <p className="seller-stats">{profile.response_time_label || 'New seller'} · {profile.completed_sales || 0} completed transactions</p>
              <p style={{ marginBottom: 0 }}>{profile.bio || <span className="hint">No bio yet.</span>}</p>
              <p className="hint">Coug since {new Date(profile.created_at).toLocaleDateString()}</p>
              {isMe && <button className="btn btn-ghost" onClick={() => setEditing(true)}>Edit profile</button>}
              {user && !isMe && <div className="trust-actions">
                <button className="link-button" onClick={reportUser}>Report user</button>
                <button className="link-button danger-link" onClick={blockUser}>Block user</button>
              </div>}
              {trustNotice && <p className="success-msg" role="status">{trustNotice}</p>}
            </>
          )}
        </div>
      </div>

      <h2 className="section-label">{isMe ? 'Your active listings' : `${profile.name.split(' ')[0]}'s active listings`}</h2>
      {listings.length === 0 ? (
        <div className="empty"><p>No active listings right now.</p></div>
      ) : (
        <div className="grid">{listings.map(l => <ListingCard key={l.id} listing={l} />)}</div>
      )}

      <h2 className="section-label">Ratings</h2>
      <div className="panel">
        {ratings.length === 0 && <p className="hint">No ratings yet.</p>}
        {ratings.map(r => (
          <div className="rating-row" key={r.id}>
            <span className="stars">{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</span>
            {' '}<strong>{r.rater_name}</strong>
            {r.comment && <p style={{ margin: '4px 0 0' }}>{r.comment}</p>}
          </div>
        ))}
        {user && !isMe && (
          <RateForm userId={Number(id)} listings={allListings} onRated={load} />
        )}
      </div>
    </div>
  )
}
