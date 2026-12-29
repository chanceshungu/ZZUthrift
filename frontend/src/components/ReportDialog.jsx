import { useState } from 'react'
import { api, notify } from '../api'
import ActionDialog from './ActionDialog'

const LABEL = { listing: 'listing', wanted: 'post' }

export default function ReportDialog({ type, id, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async event => {
    event.preventDefault()
    const reason = new FormData(event.currentTarget).get('reason')
    setBusy(true)
    setError('')
    try {
      await api('/reports', { method: 'POST', body: { target_type: type, target_id: id, reason, details: '' } })
    } catch (err) {
      setError(err.message)
      setBusy(false)
      return
    }
    notify(`Thanks. The ${LABEL[type]} was sent for review.`)
    onClose()
  }

  return (
    <ActionDialog title={`Report ${LABEL[type]}`} busy={busy} error={error} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="report-reason">Why are you reporting this?</label>
          <select id="report-reason" name="reason">
            <option value="misleading">Misleading or counterfeit</option>
            <option value="prohibited">Prohibited item</option>
            <option value="scam">Suspected scam</option>
            <option value="harassment">Harassment</option>
          </select>
        </div>
        <button className="btn btn-crimson" disabled={busy}>Send report</button>
      </form>
    </ActionDialog>
  )
}
