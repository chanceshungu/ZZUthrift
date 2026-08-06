import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import GuidedListingForm from '../components/GuidedListingForm'
import { track } from '../telemetry'

export default function CreateListing() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)

  const submit = async (data) => {
    setBusy(true)
    try {
      const listing = await api('/listings', { method: 'POST', body: data })
      track('create_listing', { listing_id: listing.id, category: listing.category })
      navigate(`/listing/${listing.id}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container page">
      <div className="panel" style={{ maxWidth: 640, margin: '0 auto' }}>
        <h1 className="page-title">List an item</h1>
        <p className="hint" style={{ marginTop: -10, marginBottom: 18 }}>
          Selling, trading, or giving it away — every listing goes straight to fellow Cougs.
        </p>
        <GuidedListingForm onSubmit={submit} busy={busy} />
      </div>
    </div>
  )
}
