import { useEffect, useRef, useState } from 'react'
import { api, imgUrl } from '../api'
import { CATEGORIES, CONDITION_LABEL, Price } from './shared'
import SelectMenu from './SelectMenu'
import { useAuth } from '../auth'

const STEPS = ['Item', 'Details', 'Photos', 'Preview']
const PRICE_GUIDE = { clothes: '$12 to $35', textbooks: '$20 to $60', tech: '$40 to $150', dorm: '$15 to $75', other: '$10 to $50' }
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

export default function GuidedListingForm({ onSubmit, busy }) {
  const { user } = useAuth()
  const draftKey = `zzu_listing_draft_${user?.id || 'guest'}`
  const restored = useRef(savedDraft(draftKey))
  const [step, setStep] = useState(0)
  const [form, setForm] = useState(restored.current?.form || EMPTY_FORM)
  const [images, setImages] = useState(restored.current?.images || [])
  const [uploading, setUploading] = useState(false)
  const [squareCrop, setSquareCrop] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(Boolean(restored.current))
  const [showRecovery, setShowRecovery] = useState(Boolean(restored.current))
  const fileRef = useRef()
  const skipNextSave = useRef(false)
  const suggestion = suggestedCategory(form.title)
  const set = key => event => setForm(value => ({ ...value, [key]: event.target.value }))

  useEffect(() => {
    if (skipNextSave.current) { skipNextSave.current = false; return }
    const timer = setTimeout(() => {
      localStorage.setItem(draftKey, JSON.stringify({ form, images, saved_at: new Date().toISOString() }))
      setSaved(true)
    }, 350)
    return () => clearTimeout(timer)
  }, [draftKey, form, images])

  const clearDraft = () => {
    skipNextSave.current = true
    localStorage.removeItem(draftKey)
    setForm(EMPTY_FORM); setImages([]); setStep(0); setSaved(false); setShowRecovery(false)
  }

  const upload = async event => {
    let file = event.target.files?.[0]
    if (!file) return
    setUploading(true); setError('')
    try {
      if (squareCrop && 'createImageBitmap' in window) {
        const bitmap = await createImageBitmap(file)
        const side = Math.min(bitmap.width, bitmap.height)
        const canvas = document.createElement('canvas'); canvas.width = side; canvas.height = side
        canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, side, side)
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .9))
        if (blob) file = new File([blob], `${file.name.replace(/\.[^.]+$/, '')}-cropped.webp`, { type: 'image/webp' })
        bitmap.close()
      }
      const body = new FormData(); body.append('file', file)
      const result = await api('/listings/upload', { method: 'POST', form: body })
      setImages(current => [...current, result.url])
    } catch (err) { setError(err.message) }
    finally { setUploading(false); event.target.value = '' }
  }

  const moveImage = (index, direction) => {
    const target = index + direction
    if (target < 0 || target >= images.length) return
    setImages(current => {
      const next = [...current]; [next[index], next[target]] = [next[target], next[index]]; return next
    })
  }

  const next = () => {
    setError('')
    if (step === 0 && form.title.trim().length < 3) return setError('Give your item a clear title first.')
    if (step === 0 && form.listing_type === 'sell' && (form.price === '' || Number(form.price) < 0)) return setError('Add a price or choose Trade or Free.')
    setStep(value => Math.min(3, value + 1)); window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const publish = async event => {
    event.preventDefault(); setError('')
    try {
      await onSubmit({
        ...form,
        price: form.listing_type === 'sell' ? Number(form.price) : 0,
        condition: form.condition || null, size: form.size || null, course_code: form.course_code || null,
        isbn: form.isbn || null, brand: form.brand || null, pickup_area: form.pickup_area || null,
        image_urls: images,
      })
      localStorage.removeItem(draftKey)
    } catch (err) { setError(err.message) }
  }

  const previewListing = { ...form, price: Number(form.price || 0), images: images.map((url, id) => ({ id, url })) }

  return (
    <form className="guided-form" onSubmit={event => event.preventDefault()}>
      <div className="wizard-progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((label, index) => <button type="button" key={label} className={index <= step ? 'on' : ''}
          onClick={() => index < step && setStep(index)}><i>{index + 1}</i><span>{label}</span></button>)}
      </div>
      <div className="draft-status">{saved ? 'Draft saved on this device' : 'Saving draft…'}</div>
      {showRecovery && <div className="draft-recovery"><div><strong>Draft restored</strong><span>{restored.current?.saved_at ? `Saved ${new Date(restored.current.saved_at).toLocaleString()}` : 'Your unfinished listing is ready.'}</span></div><button type="button" className="link-button" onClick={() => setShowRecovery(false)}>Keep editing</button><button type="button" className="link-button danger-link" onClick={clearDraft}>Start over</button></div>}
      {error && <div className="error-msg" role="alert">{error}</div>}

      {step === 0 && <section className="wizard-step">
        <span className="eyebrow">Step 1 · The item</span><h2>What are you listing?</h2>
        <div className="field"><label htmlFor="gl-title">Title</label><input id="gl-title" value={form.title} onChange={set('title')} maxLength={140} placeholder="Crimson hoodie, size M" autoFocus /></div>
        {suggestion && suggestion !== form.category && <button type="button" className="smart-suggestion" onClick={() => setForm(value => ({ ...value, category: suggestion }))}>Looks like {CATEGORIES.find(item => item.value === suggestion)?.label}. Use that category?</button>}
        <div className="field"><label htmlFor="gl-desc">Description</label><textarea id="gl-desc" value={form.description} onChange={set('description')} placeholder="Condition, what’s included, and anything another Coug should know." /></div>
        <div className="field-grid"><div className="field"><label htmlFor="gl-cat">Category</label><SelectMenu id="gl-cat" ariaLabel="Category" value={form.category} onChange={value => setForm(current => ({ ...current, category: value }))} options={CATEGORIES} /></div>
          <div className="field"><label htmlFor="gl-type">Listing type</label><SelectMenu id="gl-type" ariaLabel="Listing type" value={form.listing_type} onChange={value => setForm(current => ({ ...current, listing_type: value }))} options={[{ value: 'sell', label: 'Sell' }, { value: 'trade', label: 'Trade' }, { value: 'free', label: 'Free' }]} /></div></div>
        {form.listing_type === 'sell' && <div className="field-grid"><div className="field"><label htmlFor="gl-price">Price (USD)</label><input id="gl-price" type="number" min="0" step=".01" value={form.price} onChange={set('price')} placeholder="0.00" />{PRICE_GUIDE[form.category] && <p className="hint">Typical campus range: {PRICE_GUIDE[form.category]}</p>}</div>
          <label className="check-field"><input type="checkbox" checked={form.negotiable} onChange={event => setForm(value => ({ ...value, negotiable: event.target.checked }))} />Open to offers</label></div>}
      </section>}

      {step === 1 && <section className="wizard-step">
        <span className="eyebrow">Step 2 · Helpful details</span><h2>Help buyers decide quickly</h2>
        <div className="field-grid"><div className="field"><label htmlFor="gl-condition">Condition</label><SelectMenu id="gl-condition" ariaLabel="Condition" value={form.condition} onChange={value => setForm(current => ({ ...current, condition: value }))} options={[{ value: '', label: 'Not specified' }, ...Object.entries(CONDITION_LABEL).map(([value, label]) => ({ value, label }))]} /></div>
          <div className="field"><label htmlFor="gl-pickup">Campus meetup area</label><input id="gl-pickup" value={form.pickup_area} onChange={set('pickup_area')} placeholder="CUB, Chinook, Northside…" /></div>
          <div className="field"><label htmlFor="gl-brand">Brand or model</label><input id="gl-brand" value={form.brand} onChange={set('brand')} /></div>
          <div className="field"><label htmlFor="gl-size">Size</label><input id="gl-size" value={form.size} onChange={set('size')} /></div></div>
        {form.category === 'textbooks' && <div className="field-grid"><div className="field"><label htmlFor="gl-course">Course code</label><input id="gl-course" value={form.course_code} onChange={set('course_code')} placeholder="CHEM 105" /></div><div className="field"><label htmlFor="gl-isbn">ISBN</label><input id="gl-isbn" value={form.isbn} onChange={set('isbn')} /></div></div>}
        <div className="safety-note">Choose a busy meetup location. The CUB, Chinook, and library lobbies are easy public handoff spots.</div>
      </section>}

      {step === 2 && <section className="wizard-step">
        <span className="eyebrow">Step 3 · Photos</span><h2>Show the real condition</h2><p className="hint">The first photo is the cover. Use the arrows to reorder it.</p>
        <label className="check-field crop-option"><input type="checkbox" checked={squareCrop} onChange={event => setSquareCrop(event.target.checked)} />Center-crop new photos to a square</label>
        <div className="guided-photos">{images.map((url, index) => <div className="guided-photo" key={url}><img src={imgUrl(url)} alt={`Upload ${index + 1}`} /><span>{index === 0 ? 'Cover' : index + 1}</span><div><button type="button" onClick={() => moveImage(index, -1)} disabled={!index} aria-label="Move photo left">←</button><button type="button" onClick={() => moveImage(index, 1)} disabled={index === images.length - 1} aria-label="Move photo right">→</button><button type="button" onClick={() => setImages(value => value.filter((_, i) => i !== index))} aria-label="Remove photo">×</button></div></div>)}
          {images.length < 8 && <button className="guided-add-photo" type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? 'Uploading…' : '+ Add photo'}</button>}</div>
        <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={upload} />
      </section>}

      {step === 3 && <section className="wizard-step">
        <span className="eyebrow">Step 4 · Preview</span><h2>Ready for the marketplace?</h2>
        <div className="listing-preview"><div className="listing-preview-image">{images[0] ? <img src={imgUrl(images[0])} alt="" /> : <span>Add a photo to stand out</span>}</div><div><Price listing={previewListing} className="detail-price" /><h3>{form.title}</h3><p>{form.description || 'No description added.'}</p><div className="listing-facts">{form.condition && <span><strong>Condition</strong>{CONDITION_LABEL[form.condition]}</span>}{form.pickup_area && <span><strong>Meetup</strong>{form.pickup_area}</span>}{form.size && <span><strong>Size</strong>{form.size}</span>}</div></div></div>
      </section>}

      <div className="wizard-actions">{step > 0 && <button type="button" className="btn btn-ghost" onClick={() => setStep(value => value - 1)}>Back</button>}<span />{step < 3 ? <button type="button" className="btn btn-crimson" onClick={next}>{['Continue to details', 'Continue to photos', 'Preview listing'][step]}</button> : <button type="button" className="btn btn-crimson" disabled={busy} onClick={publish}>{busy ? 'Publishing…' : 'Publish listing'}</button>}</div>
    </form>
  )
}
