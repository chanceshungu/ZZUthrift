import ListingImage from './ListingImage'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, notify } from '../api'
import { useAuth } from '../auth'
import { ChevronDownIcon, HeartIcon, MoreIcon, PlusIcon, StarIcon, XIcon } from '../icons'
import { flyHeart } from '../fly-heart'
import { openListing } from '../open-listing'
import SelectMenu from './SelectMenu'
import useFieldErrors, { validateItem } from './useFieldErrors'

export const CATEGORIES = [
  { value: 'clothes', label: 'Clothes' },
  { value: 'textbooks', label: 'Textbooks' },
  { value: 'tech', label: 'Tech' },
  { value: 'dorm', label: 'Dorm essentials' },
  { value: 'furniture', label: 'Furniture' },
  { value: 'other', label: 'Other' },
]

export const TYPE_LABEL = { sell: 'Sell', trade: 'Trade', free: 'Free' }
export const STATUS_LABEL = { available: 'Available', sold: 'Sold', traded: 'Traded', archived: 'Archived' }
export const CONDITION_LABEL = { new: 'New', like_new: 'Like new', good: 'Good', fair: 'Fair', poor: 'Poor' }

export function EmptyState({ title, description, actionLabel, actionTo, onAction, secondaryLabel, secondaryTo, compact = false }) {
  return (
    <section className={`empty-state${compact ? ' compact' : ''}`}>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {(actionLabel || secondaryLabel) && <div className="empty-state-actions">
        {actionLabel && (actionTo
          ? <Link className="btn btn-crimson" to={actionTo}>{actionLabel}</Link>
          : <button className="btn btn-crimson" type="button" onClick={onAction}>{actionLabel}</button>)}
        {secondaryLabel && <Link className="btn btn-ghost" to={secondaryTo}>{secondaryLabel}</Link>}
      </div>}
    </section>
  )
}

// Less common actions, kept out of the way behind three dots.
export function MoreMenu({ items, disabled, label = 'More options' }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef(null)
  return (
    <div className="more-menu"
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onKeyDown={event => { if (event.key === 'Escape' && open) { setOpen(false); trigger.current.focus() } }}>
      <button type="button" ref={trigger} className="icon-btn" aria-label={label} aria-expanded={open}
        onClick={() => { trigger.current.focus(); setOpen(!open) }}><MoreIcon size={20} /></button>
      {open && <div className="more-menu-list" onMouseDown={event => event.preventDefault()}>
        {items.map(([label, action]) => (
          <button key={label} type="button" disabled={disabled}
            onClick={() => { trigger.current.focus(); setOpen(false); action() }}>{label}</button>
        ))}
      </div>}
    </div>
  )
}

export function Pennant({ type }) {
  return <span className={`pennant ${type}`}>{TYPE_LABEL[type]}</span>
}

export function Price({ listing, className = 'card-price' }) {
  if (listing.listing_type === 'free') return <span className={className}>Free</span>
  if (listing.listing_type === 'trade') return <span className={className}>Trade</span>
  return <span className={className}>${Number(listing.price).toFixed(listing.price % 1 ? 2 : 0)}</span>
}

export function StarRow({ value }) {
  return <span className="stars" aria-hidden="true">{[1, 2, 3, 4, 5].map(star => <StarIcon key={star} size={16} filled={star <= value} />)}</span>
}

export function Stars({ avg, count }) {
  if (!count) return <span className="hint">No ratings yet</span>
  const full = Math.round(avg)
  return (
    <span>
      <StarRow value={full} />
      {' '}<span className="hint">{avg} · {count} rating{count === 1 ? '' : 's'}</span>
    </span>
  )
}

export function ListingSkeleton() {
  return (
    <div className="grid" role="status">
      <span className="sr-only">Loading listings…</span>
      {Array.from({ length: 8 }, (_, index) => <div key={index} className="skeleton-card" />)}
    </div>
  )
}

export function ListingCard({ listing, onFavoriteChange }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [fav, setFav] = useState(listing.is_favorited)
  useEffect(() => setFav(listing.is_favorited), [listing.is_favorited])
  const [preview, setPreview] = useState(false)
  const hoverTimer = useRef()
  const closePreview = () => {
    clearTimeout(hoverTimer.current)
    setPreview(false)
  }
  useEffect(() => () => clearTimeout(hoverTimer.current), [])
  const cover = listing.images?.[0]
  const open = event => openListing(event, { ...listing, is_favorited: fav }, navigate)

  const toggleFav = async (e) => {
    e.preventDefault()
    if (!user) return navigate('/login')
    const button = e.currentTarget
    try {
      if (fav) await api(`/listings/${listing.id}/favorite`, { method: 'DELETE' })
      else await api(`/listings/${listing.id}/favorite`, { method: 'POST' })
      setFav(!fav)
      if (!fav) flyHeart(button)
      onFavoriteChange?.(listing.id, !fav)
    } catch (err) { notify(err.message, 'error') }
  }

  return (
    <div className="card">
      <div className="card-media">
        <Link to={`/listing/${listing.id}`} aria-label={listing.title} onClick={open}>
          <div className="card-img">
            {cover ? <ListingImage image={cover} alt={listing.title} height={1000}
              sizes="(max-width: 720px) 45vw, (max-width: 960px) 30vw, (max-width: 1280px) 22vw, 272px" />
                   : <span className="noimg">No photo yet</span>}
          </div>

          {listing.status !== 'available' && <span className="pennant status">{STATUS_LABEL[listing.status]}</span>}
        </Link>
        {listing.description && (
          <div className="card-description"
            onPointerEnter={event => {
              if (event.pointerType === 'mouse') hoverTimer.current = setTimeout(() => setPreview(true), 250)
            }}
            onPointerLeave={event => { if (event.pointerType === 'mouse') closePreview() }}
            onKeyDown={event => { if (event.key === 'Escape') closePreview() }}>
            <button type="button" aria-label={`Preview ${listing.title}`}
              aria-expanded={preview} onClick={() => { clearTimeout(hoverTimer.current); setPreview(value => !value) }}
              onBlur={closePreview}>
              <ChevronDownIcon size={16} />
            </button>
            {preview && <p>{listing.description}</p>}
          </div>
        )}
        <button type="button" className="fav-btn" onClick={toggleFav}
          aria-label={`${fav ? 'Unsave' : 'Save'} ${listing.title}`} aria-pressed={!!fav}>
          <HeartIcon size={20} filled={fav} />
        </button>
      </div>

      <Link to={`/listing/${listing.id}`} className="card-body" onClick={open}>
        <Price listing={listing} />
        <span className="card-title">{listing.title}</span>
      </Link>
    </div>
  )
}

export function ListingForm({ initial, onSubmit, submitLabel, busy }) {
  const errors = useFieldErrors()
  const [form, setForm] = useState({
    title: initial?.title || '',
    description: initial?.description || '',
    category: initial?.category || 'clothes',
    listing_type: initial?.listing_type || 'sell',
    price: initial?.price ?? '',
    status: initial?.status || 'available',
    condition: initial?.condition || '',
    size: initial?.size || '',
    course_code: initial?.course_code || '',
    isbn: initial?.isbn || '',
    brand: initial?.brand || '',
    pickup_area: initial?.pickup_area || '',
    negotiable: initial?.negotiable || false,
  })
  const [images, setImages] = useState(initial?.images || [])
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef()
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))
  const setCheck = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.checked }))

  const upload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await api('/listings/upload', { method: 'POST', form: fd })
      setImages(imgs => [...imgs, res])
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    errors.clear()
    if (!validateItem(form, 'lf', errors)) return
    try {
      await onSubmit({
        ...form,
        condition: form.condition || null,
        size: form.size || null,
        course_code: form.course_code || null,
        isbn: form.isbn || null,
        brand: form.brand || null,
        pickup_area: form.pickup_area || null,
        price: form.listing_type === 'sell' ? Number(form.price) : 0,
        image_urls: images.map(image => image.url),
      })
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <form className="form" noValidate onSubmit={submit}>
      {error && <div className="error-msg" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="lf-title">Title</label>
        <input id="lf-title" value={form.title} onChange={set('title')} required
          minLength={3} maxLength={140} placeholder="WSU crimson hoodie, size M" {...errors.props('lf-title')} />
        {errors.message('lf-title')}
      </div>
      <div className="field">
        <label htmlFor="lf-desc">Description</label>
        <textarea id="lf-desc" maxLength={5000} value={form.description} onChange={set('description')}
          placeholder="Condition, pickup spot (CUB? Chinook? Your dorm lobby?), anything a fellow Coug should know." />
      </div>
      <div className="field-grid">
        <div className="field">
          <label htmlFor="lf-cat">Category</label>
          <SelectMenu id="lf-cat" ariaLabel="Category" value={form.category} onChange={value => setForm(current => ({ ...current, category: value }))} options={CATEGORIES} />
        </div>
        <div className="field">
          <label htmlFor="lf-type">Listing type</label>
          <SelectMenu id="lf-type" ariaLabel="Listing type" value={form.listing_type} onChange={value => { errors.clear(); setForm(current => ({ ...current, listing_type: value })) }}
            options={[{ value: 'sell', label: 'Sell' }, { value: 'trade', label: 'Trade' }, { value: 'free', label: 'Free' }]} />
        </div>
      </div>
      {form.listing_type === 'sell' && (
        <div className="field-grid">
          <div className="field">
            <label htmlFor="lf-price">Price (USD)</label>
            <input id="lf-price" type="number" required min="0" max="100000" step="0.01" inputMode="decimal" value={form.price}
              onChange={set('price')} placeholder="0.00" {...errors.props('lf-price')} />
            {errors.message('lf-price')}
          </div>
          <label className="check-field">
            <input type="checkbox" checked={form.negotiable} onChange={setCheck('negotiable')} />
            Open to offers
          </label>
        </div>
      )}
      <div className="field-grid">
        <div className="field">
          <label htmlFor="lf-condition">Condition</label>
          <SelectMenu id="lf-condition" ariaLabel="Condition" value={form.condition} onChange={value => setForm(current => ({ ...current, condition: value }))}
            options={[{ value: '', label: 'Not specified' }, ...Object.entries(CONDITION_LABEL).map(([value, label]) => ({ value, label }))]} />
        </div>
        <div className="field">
          <label htmlFor="lf-pickup">Preferred meetup area</label>
          <input id="lf-pickup" value={form.pickup_area} onChange={set('pickup_area')}
            placeholder="CUB, Chinook, dorm lobby…" maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="lf-brand">Brand or model</label>
          <input id="lf-brand" value={form.brand} onChange={set('brand')} maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor="lf-size">Size</label>
          <input id="lf-size" value={form.size} onChange={set('size')} maxLength={40} />
        </div>
      </div>
      {form.category === 'textbooks' && (
        <div className="field-grid">
          <div className="field">
            <label htmlFor="lf-course">Course code</label>
            <input id="lf-course" value={form.course_code} onChange={set('course_code')}
              placeholder="CHEM 105" maxLength={40} />
          </div>
          <div className="field">
            <label htmlFor="lf-isbn">ISBN</label>
            <input id="lf-isbn" value={form.isbn} onChange={set('isbn')} inputMode="numeric" maxLength={20} />
          </div>
        </div>
      )}
      {initial?.id && (
        <div className="field">
          <label htmlFor="lf-status">Status</label>
          <SelectMenu id="lf-status" ariaLabel="Status" value={form.status} onChange={value => setForm(current => ({ ...current, status: value }))}
            options={[{ value: 'available', label: 'Available' }, { value: 'sold', label: 'Sold' }, { value: 'traded', label: 'Traded' }]} />
        </div>
      )}
      <div className="field">
        <label htmlFor="lf-photos">Photos</label>
        <div className="upload-row">
          {images.map((image, i) => (
            <div className="upload-thumb" key={image.url}>
              <ListingImage image={image} sizes="96px" alt={`Photo ${i + 1}`} />
              <button type="button" aria-label="Remove photo"
                onClick={() => setImages(imgs => imgs.filter((_, j) => j !== i))}><XIcon size={16} /></button>
            </div>
          ))}
          {images.length < 8 && (
            <button type="button" className="upload-add" onClick={() => fileRef.current?.click()}
              disabled={uploading} aria-label="Add photo">
              {uploading ? '…' : <PlusIcon />}
            </button>
          )}
        </div>
        <p className="hint">Up to 8 photos, 8 MB each. The first one is the cover.</p>
        <input id="lf-photos" ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={upload} />
      </div>
      <button className="btn btn-crimson" disabled={busy || uploading}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  )
}
