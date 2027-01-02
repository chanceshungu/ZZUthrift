import { ChevronLeftIcon, PlusIcon, XIcon } from '../icons'
import ListingImage from './ListingImage'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { CATEGORIES, CONDITION_LABEL, Price } from './shared'
import { Hanger } from './Rail'
import SelectMenu from './SelectMenu'
import useFieldErrors, { validateItem } from './useFieldErrors'
import { useAuth } from '../auth'

const STEPS = ['Photos', 'Item', 'Details', 'Preview']
const LISTING_TYPES = [['sell', 'Sell'], ['trade', 'Trade'], ['free', 'Give away']]
const EMPTY_FORM = {
  title: '', description: '', category: 'clothes', listing_type: 'sell', price: '',
  condition: '', size: '', course_code: '', isbn: '', brand: '', pickup_area: '', negotiable: false,
}

function savedDraft(key) {
  try { return JSON.parse(localStorage.getItem(key)) || null } catch { return null }
}

function suggestedCategory(title) {
  const value = title.toLowerCase()
  if (/book|textbook|calculus|chem|math|course|isbn/.test(value)) return 'textbooks'
  if (/laptop|monitor|calculator|phone|keyboard|tech|charger/.test(value)) return 'tech'
  if (/hoodie|shirt|jacket|parka|jeans|shoe|dress/.test(value)) return 'clothes'
  if (/\b(futon|couch|sofa|desk|chair|dresser|bookshelf|bed frame|table)s?\b/.test(value)) return 'furniture'
  if (/fridge|lamp|dorm|rug/.test(value)) return 'dorm'
  return ''
}

async function cropPhoto(file) {
  const bitmap = await createImageBitmap(file)
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.min(side, 1600)
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .9))
    if (!blob) throw new Error('Could not crop this photo. Try without cropping.')
    return new File([blob], 'cropped.webp', { type: blob.type })
  } finally {
    bitmap.close()
  }
}

export default function GuidedListingForm({ onSubmit, busy }) {
  const errors = useFieldErrors()
  const heading = useRef()
  const { user } = useAuth()
  const draftKey = `zzu_listing_draft_${user?.id || 'guest'}`
  const restored = useRef(savedDraft(draftKey))
  const [step, setStep] = useState(0)
  const [direction, setDirection] = useState()
  const [form, setForm] = useState(restored.current?.form || EMPTY_FORM)
  const [images, setImages] = useState(() =>
    (restored.current?.images || []).map(image => typeof image === 'string' ? { url: image } : image)
  )
  const [uploading, setUploading] = useState(false)
  const [squareCrop, setSquareCrop] = useState(false)
  const [error, setError] = useState('')
  const [draftStatus, setDraftStatus] = useState('')
  const [showRecovery, setShowRecovery] = useState(Boolean(restored.current))
  const fileRef = useRef()
  const previousStep = useRef(step)
  const suggestion = suggestedCategory(form.title)
  const set = key => event => setForm(value => ({ ...value, [key]: event.target.value }))

  useEffect(() => {
    if (previousStep.current === step) return
    previousStep.current = step
    heading.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [step])

  useEffect(() => {
    if (form === EMPTY_FORM && !images.length) return
    setDraftStatus('Saving draft…')
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ form, images, saved_at: new Date().toISOString() }))
        setDraftStatus('Draft saved on this device')
      } catch {
        setDraftStatus('Draft storage is unavailable on this device.')
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [draftKey, form, images])

  const removeDraft = () => {
    try { localStorage.removeItem(draftKey) } catch { /* Storage can be disabled. */ }
  }
  const clearDraft = () => {
    removeDraft()
    errors.clear()
    setError('')
    setForm(EMPTY_FORM)
    setImages([])
    setStep(0)
    setDraftStatus('')
    setShowRecovery(false)
  }

  const upload = async event => {
    const files = Array.from(event.target.files)
    event.target.value = ''
    if (!files.length || uploading) return
    setUploading(true)
    setError('')
    const failures = []
    let remaining = 8 - images.length
    for (const file of files) {
      if (!remaining) {
        failures.push('Eight photos added. Remove one to add another.')
        break
      }
      try {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          throw new Error('Choose a JPEG, PNG or WebP photo.')
        }
        if (file.size > 8 * 1024 * 1024) throw new Error('Choose a photo under 8 MB.')
        const body = new FormData()
        body.append('file', squareCrop ? await cropPhoto(file) : file)
        const result = await api('/listings/upload', { method: 'POST', form: body })
        setImages(current => [...current, result])
        remaining--
      } catch (err) {
        failures.push(`${file.name}: ${err.message}`)
      }
    }
    setError(failures.join(' '))
    setUploading(false)
  }

  const moveImage = (index, direction) => {
    const target = index + direction
    if (target < 0 || target >= images.length) return
    setImages(current => {
      const next = [...current]; [next[index], next[target]] = [next[target], next[index]]; return next
    })
  }

  const goTo = index => {
    setError('')
    setDirection(index > step ? 'forward' : 'back')
    setStep(index)
  }

  const next = () => {
    setError('')
    errors.clear()
    if (step === 1 && !validateItem(form, 'gl', errors)) return
    goTo(step + 1)
  }

  const submit = async event => {
    event.preventDefault()
    if (uploading || busy) return
    if (step < STEPS.length - 1) return next()
    setError('')
    try {
      await onSubmit({
        ...form,
        price: form.listing_type === 'sell' ? Number(form.price) : 0,
        condition: form.condition || null, size: form.size || null, course_code: form.course_code || null,
        isbn: form.isbn || null, brand: form.brand || null, pickup_area: form.pickup_area || null,
        image_urls: images.map(image => image.url),
      })
      removeDraft()
    } catch (err) { setError(err.message) }
  }

  const previewListing = { ...form, price: Number(form.price || 0), images }

  return (
    <form className="guided-form" data-direction={direction} noValidate onSubmit={submit}>
      <nav className="wizard-progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((label, index) => (
          <button key={label} type="button" className={index <= step ? 'on' : ''}
            aria-current={index === step ? 'step' : undefined}
            disabled={index >= step || busy || uploading}
            onClick={() => goTo(index)}>
            {label}
          </button>
        ))}
      </nav>
      {showRecovery && <div className="draft-recovery"><div><strong>Draft restored</strong><span>{restored.current?.saved_at ? `Saved ${new Date(restored.current.saved_at).toLocaleString()}` : 'Your unfinished listing is ready.'}</span></div><button type="button" className="link-button" onClick={() => setShowRecovery(false)}>Keep editing</button><button type="button" className="link-button danger-link" disabled={busy || uploading} onClick={clearDraft}>Start over</button></div>}
      {error && <div className="error-msg" role="alert">{error}</div>}

      {step === 0 && <section className="wizard-step">
        <h2 ref={heading} tabIndex={-1}>Start with photos</h2><p className="hint">Clear photos in daylight help an item sell. Add up to eight, 8 MB each. The first one is the cover, and you can reorder them with the arrows.</p>
        <div className="guided-photos">{images.map((image, index) => <div className="guided-photo" key={image.url}><ListingImage image={image} sizes="150px" alt={`Upload ${index + 1}`} /><span>{index === 0 ? 'Cover' : index + 1}</span><div><button type="button" onClick={() => moveImage(index, -1)} disabled={!index} aria-label="Move photo left"><ChevronLeftIcon size={20} /></button><button type="button" onClick={() => moveImage(index, 1)} disabled={index === images.length - 1} aria-label="Move photo right"><ChevronLeftIcon size={20} className="flip" /></button><button type="button" onClick={() => setImages(value => value.filter((_, i) => i !== index))} disabled={uploading} aria-label="Remove photo"><XIcon size={20} /></button></div></div>)}
          {images.length < 8 && <button className="guided-add-photo" type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? 'Uploading…' : <><PlusIcon size={20} /> Add photos</>}</button>}</div>
        <input ref={fileRef} type="file" multiple disabled={uploading} hidden accept="image/jpeg,image/png,image/webp" onChange={upload} />
        <label className="check-field crop-option"><input type="checkbox" disabled={uploading || typeof createImageBitmap !== 'function'} checked={squareCrop} onChange={event => setSquareCrop(event.target.checked)} />Center-crop new photos to a square</label>
      </section>}

      {step === 1 && <section className="wizard-step">
        <h2 ref={heading} tabIndex={-1}>What are you listing?</h2>
        <div className="field"><label htmlFor="gl-title">Title</label><input id="gl-title" value={form.title} onChange={set('title')} required minLength={3} maxLength={140} placeholder="Crimson hoodie, size M" {...errors.props('gl-title')} />
          {errors.message('gl-title')}
        </div>
        {suggestion && suggestion !== form.category && <button type="button" className="smart-suggestion" onClick={() => setForm(value => ({ ...value, category: suggestion }))}>Looks like {CATEGORIES.find(item => item.value === suggestion)?.label}. Use that category?</button>}
        <div className="field"><label htmlFor="gl-desc">Description</label><textarea id="gl-desc" maxLength={5000} value={form.description} onChange={set('description')} placeholder="Condition, what’s included, and anything another Coug should know." /></div>
        <div className="field-grid"><div className="field"><label htmlFor="gl-cat">Category</label><SelectMenu id="gl-cat" ariaLabel="Category" value={form.category} onChange={value => setForm(current => ({ ...current, category: value }))} options={CATEGORIES} /></div>
          <fieldset className="segmented"><legend>Listing type</legend><div>{LISTING_TYPES.map(([value, label]) => <label key={value}>
            <input type="radio" name="listing-type" className="sr-only" value={value} checked={form.listing_type === value} onChange={() => { errors.clear(); setForm(current => ({ ...current, listing_type: value })) }} /><span>{label}</span>
          </label>)}</div></fieldset></div>
        {form.listing_type === 'sell' && <div className="field-grid"><div className="field"><label htmlFor="gl-price">Price (USD)</label><input id="gl-price" required type="number" min="0" max="100000" step=".01" inputMode="decimal" value={form.price} onChange={set('price')} placeholder="0.00" {...errors.props('gl-price')} />
          {errors.message('gl-price')}</div>
          <label className="check-field"><input type="checkbox" checked={form.negotiable} onChange={event => setForm(value => ({ ...value, negotiable: event.target.checked }))} />Open to offers</label></div>}
      </section>}

      {step === 2 && <section className="wizard-step">
        <h2 ref={heading} tabIndex={-1}>Help buyers decide quickly</h2>
        <div className="field-grid"><div className="field"><label htmlFor="gl-condition">Condition</label><SelectMenu id="gl-condition" ariaLabel="Condition" value={form.condition} onChange={value => setForm(current => ({ ...current, condition: value }))} options={[{ value: '', label: 'Not specified' }, ...Object.entries(CONDITION_LABEL).map(([value, label]) => ({ value, label }))]} /></div>
          <div className="field"><label htmlFor="gl-pickup">Campus meetup area</label><input id="gl-pickup" maxLength={120} value={form.pickup_area} onChange={set('pickup_area')} placeholder="CUB, Chinook, Northside…" /></div>
          <div className="field"><label htmlFor="gl-brand">Brand or model</label><input id="gl-brand" maxLength={80} value={form.brand} onChange={set('brand')} /></div>
          <div className="field"><label htmlFor="gl-size">Size</label><input id="gl-size" maxLength={40} value={form.size} onChange={set('size')} /></div></div>
        {form.category === 'textbooks' && <div className="field-grid"><div className="field"><label htmlFor="gl-course">Course code</label><input id="gl-course" maxLength={40} value={form.course_code} onChange={set('course_code')} placeholder="CHEM 105" /></div><div className="field"><label htmlFor="gl-isbn">ISBN</label><input id="gl-isbn" maxLength={20} value={form.isbn} onChange={set('isbn')} /></div></div>}
        <div className="safety-note">Choose a busy meetup location. The CUB, Chinook, and library lobbies are easy public handoff spots.</div>
      </section>}

      {step === 3 && <section className="wizard-step">
        <h2 ref={heading} tabIndex={-1}>Ready for the marketplace?</h2>
        <div className="listing-preview"><div className="listing-preview-image">{images[0] ? <ListingImage image={images[0]} sizes="(max-width: 760px) 85vw, 540px" /> : <span>Add a photo to stand out</span>}</div><div><Price listing={previewListing} className="detail-price" /><h3>{form.title}</h3><p>{form.description || 'No description added.'}</p><div className="listing-facts">{form.condition && <span><strong>Condition</strong>{CONDITION_LABEL[form.condition]}</span>}{form.pickup_area && <span><strong>Meetup</strong>{form.pickup_area}</span>}{form.size && <span><strong>Size</strong>{form.size}</span>}</div></div></div>
      </section>}

      {step < 3 && <div className="sell-hang" aria-hidden="true">
        <div className="rail-bar" />
        <div className="hang" key={`${images[0]?.url}${form.listing_type}`}><Hanger listing={{ ...previewListing, title: form.title || 'Your item' }} /></div>
      </div>}

      <div className="wizard-actions">
        {step > 0 && (
          <button type="button" className="btn btn-ghost" disabled={busy || uploading}
            onClick={() => goTo(step - 1)}>Back</button>
        )}
        <button type="submit" className="btn btn-crimson" disabled={busy || uploading}>
          {busy ? 'Publishing…' : [images.length ? 'Continue to item' : 'Skip photos for now', 'Continue to details', 'Preview listing', 'Publish listing'][step]}
        </button>
      </div>
      {draftStatus && <p className="draft-status">{draftStatus}</p>}
    </form>
  )
}
