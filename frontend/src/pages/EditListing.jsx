import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { ListingForm } from '../components/shared'

export default function EditListing() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [listing, setListing] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api(`/listings/${id}`).then(setListing).catch(() => navigate('/'))
  }, [id])

  if (!listing) return <div className="container page"><div className="empty">Loading…</div></div>
  if (user && listing.owner_id !== user.id) {
    navigate(`/listing/${id}`)
    return null
  }

  const submit = async (data) => {
    setBusy(true)
    try {
      await api(`/listings/${id}`, { method: 'PATCH', body: data })
      navigate(`/listing/${id}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container page">
      <div className="panel" style={{ maxWidth: 640, margin: '0 auto' }}>
        <h1 className="page-title">Edit listing</h1>
        <ListingForm initial={listing} onSubmit={submit} submitLabel="Save changes" busy={busy} />
      </div>
    </div>
  )
}
