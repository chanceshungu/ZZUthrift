import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import GuidedListingForm from '../components/GuidedListingForm'
import { CheckIcon } from '../icons'
import { track } from '../telemetry'

export default function CreateListing() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [posted, setPosted] = useState(null)

  // Leave the check mark up for a moment, then open the new item.
  useEffect(() => {
    if (!posted) return
    const timer = setTimeout(() => navigate(`/listing/${posted}`, { replace: true }), 1300)
    return () => clearTimeout(timer)
  }, [posted, navigate])

  const submit = async (data) => {
    setBusy(true)
    try {
      const listing = await api('/listings', { method: 'POST', body: data })
      track('create_listing', { listing_id: listing.id, category: listing.category })
      setPosted(listing.id)
    } finally {
      setBusy(false)
    }
  }

  if (posted) return (
    <div className="container page">
      <div className="panel listing-form-panel posted" role="status">
        <span className="posted-check"><CheckIcon size={48} /></span>
        <h1 className="page-title">Your item is posted</h1>
      </div>
    </div>
  )

  return (
    <div className="container page listing-form-page">
      <header>
        <h1 className="page-title">List an item</h1>
        <p className="hint form-intro">
          Sell, trade, or give it away on campus.
        </p>
      </header>
      <div className="panel listing-form-panel">
        <GuidedListingForm onSubmit={submit} busy={busy} />
      </div>
    </div>
  )
}
