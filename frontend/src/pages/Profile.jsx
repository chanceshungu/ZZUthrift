import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { serverDate } from '../dates'
import { useAuth } from '../auth'
import { EmptyState, ListingCard, MoreMenu, StarRow, Stars } from '../components/shared'
import ModerateDialog from '../components/ModerateDialog'
import MajorPicker from '../components/MajorPicker'
import SelectMenu from '../components/SelectMenu'
import useFieldErrors from '../components/useFieldErrors'
import { CheckIcon, UserIcon, XIcon } from '../icons'
import { SCHOOL_YEARS, WSU_MAJORS } from '../profile-options'

function RateForm({ userId, listings, onRated }) {
  const errors = useFieldErrors()
  const [listingId, setListingId] = useState('')
  const [stars, setStars] = useState(5)
  const [communication, setCommunication] = useState(5)
  const [accuracy, setAccuracy] = useState(5)
  const [reliability, setReliability] = useState(5)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  if (done) return <p className="hint">Thanks. Your rating is posted.</p>
  if (!listings.length) return null

  const submit = async event => {
    event.preventDefault()
    setError('')
    if (!listingId) return errors.show('rl', 'Choose the listing you want to review.')
    try {
      await api(`/users/${userId}/ratings`, {
        method: 'POST',
        body: { listing_id: Number(listingId), stars, communication, accuracy, reliability, comment },
      })
      setDone(true)
      onRated()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <form className="form rating-form" onSubmit={submit}>
      {error && <div className="error-msg" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="rl">Which listing was this about?</label>
        <SelectMenu id="rl" ariaLabel="Which listing was this about?" value={listingId} onChange={value => { errors.clear(); setListingId(value) }} required {...errors.props('rl')}
          options={[{ value: '', label: 'Choose a listing...' }, ...listings.map(listing => ({ value: listing.id, label: listing.title }))]} />
        {errors.message('rl')}
        <p className="hint">Reviews open after the seller confirms your completed exchange.</p>
      </div>
      <div className="review-score-grid">
        {[['Overall', stars, setStars], ['Communication', communication, setCommunication], ['Accuracy', accuracy, setAccuracy], ['Reliability', reliability, setReliability]].map(([label, value, setter]) => <div className="field" key={label}><label htmlFor={`rating-${label}`}>{label}</label><SelectMenu id={`rating-${label}`} ariaLabel={`${label} score`} value={value} onChange={next => setter(Number(next))} options={[5, 4, 3, 2, 1].map(score => ({ value: score, label: `${score} / 5` }))} /></div>)}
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

// Older profiles say "public", which now also means signed-in members.
const shownTo = choice => choice === 'hidden' ? 'hidden' : 'wsu'

export default function Profile() {
  const errors = useFieldErrors()
  const { id } = useParams()
  const { user, setUser } = useAuth()
  const navigate = useNavigate()
  const [target, setTarget] = useState(null)
  const isMe = user && user.id === Number(id)
  const [profile, setProfile] = useState(null)
  const [listings, setListings] = useState([])
  const [allListings, setAllListings] = useState([])
  const [ratings, setRatings] = useState([])
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ name: '', bio: '', major: '', school_year: '', avatar_visibility: 'wsu', bio_visibility: 'wsu', major_visibility: 'wsu', school_year_visibility: 'wsu' })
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
        avatar_visibility: shownTo(item.avatar_visibility),
        bio_visibility: shownTo(item.bio_visibility),
        major_visibility: shownTo(item.major_visibility),
        school_year_visibility: shownTo(item.school_year_visibility),
      })
    })
    api(`/listings?owner_id=${id}&status=available`).then(setListings)
    Promise.all([
      api(`/listings?owner_id=${id}&status=sold`),
      api(`/listings?owner_id=${id}&status=traded`),
    ]).then(([sold, traded]) => setAllListings([...sold, ...traded])).catch(() => {})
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
    if (!form.name.trim()) return errors.show('pn', 'Enter the name other students will see.')
    setSaving(true)
    try {
      let updated = await api('/users/me', {
        method: 'PATCH',
        body: { ...form, name: form.name.trim(), ...(removeAvatar ? { avatar_url: '' } : {}) },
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
    errors.clear()
    event.target.value = ''
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      errors.show('choose-avatar', 'Choose a JPG, PNG, or WebP image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      errors.show('choose-avatar', 'Choose an image up to 5 MB.')
      return
    }
    setAvatarFile(file)
    setAvatarPreview(URL.createObjectURL(file))
    setRemoveAvatar(false)
  }

  const startEditing = () => {
    setForm({ name: profile.name, bio: profile.bio || '', major: profile.major || '', school_year: profile.school_year || '', avatar_visibility: shownTo(profile.avatar_visibility), bio_visibility: shownTo(profile.bio_visibility), major_visibility: shownTo(profile.major_visibility), school_year_visibility: shownTo(profile.school_year_visibility) })
    setSaveError('')
    setRemoveAvatar(false)
    errors.clear()
    setEditing(true)
    requestAnimationFrame(() => document.getElementById('editor-heading')?.focus())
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
    setTrustNotice('User blocked. Their listings and messages are now hidden. To undo this, open Settings.')
  }

  const moderate = kind => setTarget({ kind, id: profile.id, name: profile.name })

  const shownAvatar = avatarPreview || (!removeAvatar && profile.avatar_url ? imgUrl(profile.avatar_url) : '')
  const visibilityOptions = [{ value: 'wsu', label: 'Signed-in members' }, { value: 'hidden', label: 'Hidden' }]
  const completionItems = [
    ['photo', Boolean(profile.avatar_url)],
    ['bio', Boolean(profile.bio?.trim())],
    ['major', Boolean(profile.major)],
    ['school year', Boolean(profile.school_year)],
  ]
  const completion = Math.round(completionItems.filter(([, complete]) => complete).length / completionItems.length * 100)
  const reviewableListings = allListings.filter(listing => ['sold', 'traded'].includes(listing.status) && listing.sold_to_user_id === user?.id)
  const reviewAverage = key => ratings.length ? (ratings.reduce((sum, rating) => sum + Number(rating[key] || rating.stars), 0) / ratings.length).toFixed(1) : null

  return (
    <div className="container page profile-page">
      <section className={'profile-card' + (editing ? ' editing' : '')}>
        {editing ? (
          <form className="profile-editor" noValidate onSubmit={saveProfile}>
            <div className="profile-editor-head">
              <div>
                <h1 id="editor-heading" tabIndex={-1}>Edit your profile</h1>
                <p>Help other students know who they are meeting.</p>
              </div>
              <button type="button" className="profile-close" onClick={cancelEditing} aria-label="Close profile editor"><XIcon /></button>
            </div>

            <div className="profile-editor-layout">
              <div className="avatar-editor">
                <span className="profile-avatar profile-avatar-edit">
                  {shownAvatar ? <img width="120" height="120" src={shownAvatar} alt="Profile preview" /> : <UserIcon size={40} />}
                </span>
                <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={chooseAvatar} />
                <button type="button" className="btn btn-ghost" id="choose-avatar" {...errors.props('choose-avatar')} onClick={() => fileRef.current?.click()}>Choose photo</button>
                {errors.message('choose-avatar')}
                {(profile.avatar_url || avatarFile) && <button type="button" className="link-button danger-link" onClick={() => {
                  setAvatarFile(null)
                  setAvatarPreview('')
                  setRemoveAvatar(true)
                }}>Remove photo</button>}
                <p className="hint">Optional. Square photos work best. 5 MB maximum.</p>
                <div className="field privacy-field"><label htmlFor="photo-visibility">Photo visibility</label><SelectMenu id="photo-visibility" ariaLabel="Photo visibility" value={form.avatar_visibility} onChange={value => setForm(current => ({ ...current, avatar_visibility: value }))} options={visibilityOptions} /></div>
              </div>

              <div className="profile-fields">
                {saveError && <div className="error-msg" role="alert">{saveError}</div>}
                <div className="field">
                  <label htmlFor="pn">Display name</label>
                  <input id="pn" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} autoComplete="name" maxLength={120} required {...errors.props('pn')} />
                  {errors.message('pn')}
                </div>
                <div className="profile-field-grid">
                  <div className="field">
                    <label htmlFor="pm">Major</label>
                    <MajorPicker id="pm" value={form.major} options={WSU_MAJORS}
                      onChange={major => setForm(current => ({ ...current, major }))} />
                    <label className="privacy-label" htmlFor="major-visibility">Major visibility</label>
                    <SelectMenu id="major-visibility" ariaLabel="Major visibility" value={form.major_visibility} onChange={value => setForm(current => ({ ...current, major_visibility: value }))} options={visibilityOptions} />
                  </div>
                  <div className="field">
                    <label htmlFor="py">School year</label>
                    <SelectMenu id="py" ariaLabel="School year" value={form.school_year} onChange={value => setForm(current => ({ ...current, school_year: value }))}
                      options={[{ value: '', label: 'Not listed' }, ...SCHOOL_YEARS.map(year => ({ value: year, label: year }))]} />
                    <label className="privacy-label" htmlFor="year-visibility">School year visibility</label>
                    <SelectMenu id="year-visibility" ariaLabel="School year visibility" value={form.school_year_visibility} onChange={value => setForm(current => ({ ...current, school_year_visibility: value }))} options={visibilityOptions} />
                  </div>
                </div>
                <div className="field">
                  <div className="field-label-row"><label htmlFor="pb">Bio</label><span>{form.bio.length}/300</span></div>
                  <textarea id="pb" value={form.bio} maxLength={300} onChange={event => setForm(current => ({ ...current, bio: event.target.value }))}
                    placeholder="Share what you study, what you usually list, or where you like to meet." />
                  <label className="privacy-label" htmlFor="bio-visibility">Bio visibility</label>
                  <SelectMenu id="bio-visibility" ariaLabel="Bio visibility" value={form.bio_visibility} onChange={value => setForm(current => ({ ...current, bio_visibility: value }))} options={visibilityOptions} />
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
                {profile.avatar_url ? <img width="120" height="120" src={imgUrl(profile.avatar_url)} alt={`${profile.name}'s profile`} /> : <span>{profile.name[0]}</span>}
              </span>
              <div>
                <h1>{profile.name}</h1>
                <div className="profile-badges">
                  {profile.verified_wsu && <span className="verified-badge"><CheckIcon size={16} /> Verified WSU email</span>}
                  {(profile.major || profile.school_year) && <span>{[profile.major, profile.school_year].filter(Boolean).join(' · ')}</span>}
                </div>
                {profile.verified_wsu && <p className="hint">Email access verified. Enrollment and identity are self-reported.</p>}
              </div>
            </div>
            <div className="profile-main">
              <div className="profile-about">
                <span className="profile-label">About</span>
                <p>{profile.bio || (isMe ? 'You haven’t added a bio yet.' : user ? 'This student has not added a bio yet.' : 'Sign in to see more about this student.')}</p>
                <span className="profile-member-since">Member since {serverDate(profile.created_at).toLocaleDateString([], { month: 'long', year: 'numeric' })}</span>
              </div>
              <div className="profile-trust-grid">
                <div><strong>{profile.completed_sales || 0}</strong><span>Completed</span></div>
                <div><strong>{profile.rating_count || 0}</strong><span>Ratings</span></div>
                {profile.response_time_label === 'Active responder' && <div><strong>Active</strong><span>Responder</span></div>}
              </div>
            </div>
            <div className="profile-actions-row">
              {profile.rating_count > 0 && <Stars avg={profile.rating_avg} count={profile.rating_count} />}
              {isMe && <button className="btn btn-ghost" onClick={startEditing}>Edit profile</button>}
              {isMe && <Link className="btn btn-ghost" to="/settings">Settings</Link>}
              {user && !isMe && <MoreMenu items={[['Report user', reportUser], ['Block user', blockUser],
                ...(user.is_admin ? [
                  ...(profile.avatar_url ? [['Remove photo as admin', () => moderate('photo')]] : []),
                  ...(profile.bio ? [['Remove bio as admin', () => moderate('bio')]] : []),
                  ['Suspend as admin', () => moderate('suspend')],
                ] : [])]} />}
            </div>
            {trustNotice && <p className="success-msg" role="status">{trustNotice}</p>}
          </div>
        )}
      </section>

      {isMe && !editing && completion < 100 && <section className="profile-completion panel">
        <div className="completion-copy"><h2>{completion ? `Your profile is ${completion}% complete` : 'Set up your profile'}</h2><p>Still to add: {completionItems.filter(([, complete]) => !complete).map(([label]) => label).join(', ')}.</p></div>
        <progress className="completion-progress" aria-label="Profile completion" value={completion} max={100} />
      </section>}

      <h2 className="section-label">{isMe ? 'Your active listings' : `${profile.name.split(' ')[0]}'s active listings`}</h2>
      {listings.length === 0 ? (
        <EmptyState compact title={isMe ? 'You haven’t listed anything yet' : 'No active listings'}
          description={isMe ? 'Post an item when you are ready to sell, trade, or give it away.' : 'Check back later for new items.'}
          actionLabel={isMe ? 'List an item' : undefined} actionTo={isMe ? '/sell' : undefined} />
      ) : (
        <div className="grid">{listings.map(listing => <ListingCard key={listing.id} listing={listing} />)}</div>
      )}

      <h2 className="section-label">Ratings</h2>
      {ratings.length === 0 && <p className="hint">No ratings yet. They appear after completed exchanges.</p>}
      {(ratings.length > 0 || (user && !isMe && reviewableListings.length > 0)) && <div className="panel">
        {ratings.length > 0 && <div className="review-summary"><div><strong>{reviewAverage('communication')}</strong><span>Communication</span></div><div><strong>{reviewAverage('accuracy')}</strong><span>Accuracy</span></div><div><strong>{reviewAverage('reliability')}</strong><span>Reliability</span></div></div>}
        {ratings.map(rating => (
          <div className="rating-row" key={rating.id}>
            <StarRow value={rating.stars} /><span className="sr-only">{rating.stars} out of 5 stars from </span>
            {' '}<strong>{rating.rater_name}</strong>
            <div className="review-breakdown"><span>Communication {rating.communication || rating.stars}/5</span><span>Accuracy {rating.accuracy || rating.stars}/5</span><span>Reliability {rating.reliability || rating.stars}/5</span></div>
            {rating.comment && <p>{rating.comment}</p>}
          </div>
        ))}
        {user && !isMe && <RateForm userId={Number(id)} listings={reviewableListings} onRated={load} />}
      </div>}
      {target && <ModerateDialog target={target} onClose={() => setTarget(null)} onDone={() => {
        setTarget(null)
        if (target.kind === 'suspend') navigate('/admin?tab=members')
        else load()
      }} />}
    </div>
  )
}
