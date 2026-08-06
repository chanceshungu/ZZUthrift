import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { useAuth } from '../auth'
import { EmptyState, ListingCard, Stars } from '../components/shared'
import MajorPicker from '../components/MajorPicker'
import SelectMenu from '../components/SelectMenu'
import { CheckIcon, UserIcon, XIcon } from '../icons'
import { SCHOOL_YEARS, WSU_MAJORS } from '../profile-options'

function RateForm({ userId, listings, onRated }) {
  const [listingId, setListingId] = useState('')
  const [stars, setStars] = useState(5)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  if (done) return <p className="hint">Thanks. Your rating is posted.</p>
  if (!listings.length) return null

  const submit = async event => {
    event.preventDefault()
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
        <SelectMenu id="rl" ariaLabel="Which listing was this about?" value={listingId} onChange={setListingId} required
          options={[{ value: '', label: 'Choose a listing...' }, ...listings.map(listing => ({ value: listing.id, label: listing.title }))]} />
        <p className="hint">You can rate a seller after messaging them about a listing.</p>
      </div>
      <div className="field">
        <label htmlFor="rs">Stars</label>
        <SelectMenu id="rs" ariaLabel="Stars" value={stars} onChange={value => setStars(Number(value))}
          options={[5, 4, 3, 2, 1].map(value => ({ value, label: `${value} star${value === 1 ? '' : 's'}` }))} />
      </div>
      <div className="field">
        <label htmlFor="rc">Comment (optional)</label>
        <input id="rc" value={comment} onChange={event => setComment(event.target.value)}
          placeholder="Fast reply, item as described..." maxLength={300} />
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
  const [form, setForm] = useState({ name: '', bio: '', major: '', school_year: '' })
  const [avatarFile, setAvatarFile] = useState(null)
  const [avatarPreview, setAvatarPreview] = useState('')
  const [removeAvatar, setRemoveAvatar] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [trustNotice, setTrustNotice] = useState('')
  const fileRef = useRef(null)

  const load = () => {
    api(`/users/${id}`).then(item => {
      setProfile(item)
      setForm({
        name: item.name,
        bio: item.bio || '',
        major: item.major || '',
        school_year: item.school_year || '',
      })
    })
    api(`/listings?owner_id=${id}&status=available`).then(setListings)
    api(`/listings?owner_id=${id}&status=`).then(setAllListings).catch(() => {})
    api(`/users/${id}/ratings`).then(setRatings)
  }

  useEffect(load, [id])
  useEffect(() => () => {
    if (avatarPreview) URL.revokeObjectURL(avatarPreview)
  }, [avatarPreview])

  if (!profile) return <div className="container page"><div className="empty">Loading...</div></div>

  const saveProfile = async event => {
    event.preventDefault()
    setSaveError('')
    setSaving(true)
    try {
      let updated = await api('/users/me', {
        method: 'PATCH',
        body: { ...form, ...(removeAvatar ? { avatar_url: '' } : {}) },
      })
      if (avatarFile) {
        const body = new FormData()
        body.append('file', avatarFile)
        updated = await api('/users/me/avatar', { method: 'POST', form: body })
      }
      setUser(updated)
      setEditing(false)
      setAvatarFile(null)
      setAvatarPreview('')
      setRemoveAvatar(false)
      setTrustNotice('Profile updated.')
      load()
    } catch (error) {
      setSaveError(error.message)
    } finally {
      setSaving(false)
    }
  }

  const chooseAvatar = event => {
    const file = event.target.files?.[0]
    if (!file) return
    setSaveError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setSaveError('Choose a jpg, png, or webp image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setSaveError('Choose an image smaller than 5 MB.')
      return
    }
    setAvatarFile(file)
    setAvatarPreview(URL.createObjectURL(file))
    setRemoveAvatar(false)
  }

  const startEditing = () => {
    setForm({ name: profile.name, bio: profile.bio || '', major: profile.major || '', school_year: profile.school_year || '' })
    setSaveError('')
    setRemoveAvatar(false)
    setEditing(true)
    requestAnimationFrame(() => document.querySelector('.profile-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const cancelEditing = () => {
    setEditing(false)
    setAvatarFile(null)
    setAvatarPreview('')
    setRemoveAvatar(false)
    setSaveError('')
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

  const shownAvatar = avatarPreview || (!removeAvatar && profile.avatar_url ? imgUrl(profile.avatar_url) : '')

  return (
    <div className="container page profile-page">
      <section className={'profile-card' + (editing ? ' editing' : '')}>
        {editing ? (
          <form className="profile-editor" onSubmit={saveProfile}>
            <div className="profile-editor-head">
              <div>
                <span className="eyebrow">Make it yours</span>
                <h1>Edit your profile</h1>
                <p>Help other students know who they are meeting.</p>
              </div>
              <button type="button" className="profile-close" onClick={cancelEditing} aria-label="Close profile editor"><XIcon /></button>
            </div>

            <div className="profile-editor-layout">
              <div className="avatar-editor">
                <span className="profile-avatar profile-avatar-edit">
                  {shownAvatar ? <img src={shownAvatar} alt="Profile preview" /> : <UserIcon size={42} />}
                </span>
                <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={chooseAvatar} />
                <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()}>Choose photo</button>
                {(profile.avatar_url || avatarFile) && <button type="button" className="link-button danger-link" onClick={() => {
                  setAvatarFile(null)
                  setAvatarPreview('')
                  setRemoveAvatar(true)
                }}>Remove photo</button>}
                <p>Optional. Square photos work best. 5 MB maximum.</p>
              </div>

              <div className="profile-fields">
                {saveError && <div className="error-msg" role="alert">{saveError}</div>}
                <div className="field">
                  <label htmlFor="pn">Display name</label>
                  <input id="pn" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} maxLength={120} required />
                </div>
                <div className="profile-field-grid">
                  <div className="field">
                    <label htmlFor="pm">Major</label>
                    <MajorPicker id="pm" value={form.major} options={WSU_MAJORS}
                      onChange={major => setForm(current => ({ ...current, major }))} />
                  </div>
                  <div className="field">
                    <label htmlFor="py">School year</label>
                    <SelectMenu id="py" ariaLabel="School year" value={form.school_year} onChange={value => setForm(current => ({ ...current, school_year: value }))}
                      options={[{ value: '', label: 'Not listed' }, ...SCHOOL_YEARS.map(year => ({ value: year, label: year }))]} />
                  </div>
                </div>
                <div className="field">
                  <div className="field-label-row"><label htmlFor="pb">Bio</label><span>{form.bio.length}/300</span></div>
                  <textarea id="pb" value={form.bio} maxLength={300} onChange={event => setForm(current => ({ ...current, bio: event.target.value }))}
                    placeholder="Share what you study, what you usually list, or where you like to meet." />
                </div>
                <div className="profile-editor-actions">
                  <button className="btn btn-crimson" disabled={saving}>{saving ? 'Saving...' : 'Save profile'}</button>
                  <button type="button" className="btn btn-ghost" onClick={cancelEditing}>Cancel</button>
                </div>
              </div>
            </div>
          </form>
        ) : (
          <div className="profile-overview">
            <div className="profile-identity">
              <span className="profile-avatar">
                {profile.avatar_url ? <img src={imgUrl(profile.avatar_url)} alt={`${profile.name}'s profile`} /> : <span>{profile.name[0]}</span>}
              </span>
              <div>
                <span className="eyebrow">Student profile</span>
                <h1>{profile.name}</h1>
                <div className="profile-badges">
                  {profile.verified_wsu && <span className="verified-badge"><CheckIcon size={13} /> Verified WSU email</span>}
                  {profile.major && <span>{profile.major}</span>}
                  {profile.school_year && <span>{profile.school_year}</span>}
                </div>
              </div>
            </div>
            <div className="profile-main">
              <div className="profile-about">
                <span className="profile-label">About</span>
                <p>{profile.bio || (isMe ? 'Add a short bio so other students know a little about you.' : 'This student has not added a bio yet.')}</p>
                <span className="profile-member-since">Member since {new Date(profile.created_at).toLocaleDateString([], { month: 'long', year: 'numeric' })}</span>
              </div>
              <div className="profile-trust-grid">
                <div><strong>{profile.completed_sales || 0}</strong><span>Completed</span></div>
                <div><strong>{profile.rating_count || 0}</strong><span>Ratings</span></div>
                <div><strong>{profile.response_time_label || 'New seller'}</strong><span>Response</span></div>
              </div>
            </div>
            <div className="profile-actions-row">
              <Stars avg={profile.rating_avg} count={profile.rating_count} />
              {isMe && <button className="btn btn-ghost" onClick={startEditing}>Customize profile</button>}
              {user && !isMe && <div className="trust-actions">
                <button className="link-button" onClick={reportUser}>Report user</button>
                <button className="link-button danger-link" onClick={blockUser}>Block user</button>
              </div>}
            </div>
            {trustNotice && <p className="success-msg" role="status">{trustNotice}</p>}
          </div>
        )}
      </section>

      <h2 className="section-label">{isMe ? 'Your active listings' : `${profile.name.split(' ')[0]}'s active listings`}</h2>
      {listings.length === 0 ? (
        <EmptyState compact eyebrow="Nothing listed" title={isMe ? 'Your storefront is ready' : 'No active listings'}
          description={isMe ? 'Post an item when you are ready to sell, trade, or give it away.' : 'Check back later for new items.'}
          actionLabel={isMe ? 'List an item' : undefined} actionTo={isMe ? '/sell' : undefined} />
      ) : (
        <div className="grid">{listings.map(listing => <ListingCard key={listing.id} listing={listing} />)}</div>
      )}

      <h2 className="section-label">Ratings</h2>
      <div className="panel">
        {ratings.length === 0 && <EmptyState compact eyebrow="New seller" title="No ratings yet" description="Ratings appear after completed exchanges." />}
        {ratings.map(rating => (
          <div className="rating-row" key={rating.id}>
            <span className="stars">{'★'.repeat(rating.stars)}{'☆'.repeat(5 - rating.stars)}</span>
            {' '}<strong>{rating.rater_name}</strong>
            {rating.comment && <p style={{ margin: '4px 0 0' }}>{rating.comment}</p>}
          </div>
        ))}
        {user && !isMe && <RateForm userId={Number(id)} listings={allListings} onRated={load} />}
      </div>
    </div>
  )
}
