import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { ListingForm } from '../components/shared'

export default function EditListing() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [listing, setListing] = useState(null)
  const [busy, setBusy] = useState(false)

  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    setListing(null)
    setError('')
    api(`/listings/${id}`).then(data => { if (current) setListing(data) })
      .catch(() => { if (current) setError('This listing could not be opened. Check the link and try again.') })
    return () => { current = false }
  }, [id])

  if (error) return <div className="container page"><p className="error-msg" role="alert">{error}</p></div>
  if (!listing) return <div className="container page"><div className="empty">Loading…</div></div>
  if (user && listing.owner_id !== user.id) {
    return <Navigate to={`/listing/${id}`} replace />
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
    <div className="container page listing-form-page">
      <h1 className="page-title">Edit listing</h1>
      <div className="panel listing-form-panel">
        <ListingForm initial={listing} onSubmit={submit} submitLabel="Save changes" busy={busy} />
      </div>
    </div>
  )
}
