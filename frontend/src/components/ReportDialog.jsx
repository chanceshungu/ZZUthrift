import { useEffect, useRef, useState } from 'react'
import { api, notify } from '../api'
import { ChevronLeftIcon, ChevronRightIcon } from '../icons'
import { REASONS, TARGETS } from '../report-reasons'
import ActionDialog from './ActionDialog'

const DANGER = ['threats', 'self_harm']

export default function ReportDialog({ type, id, onClose }) {
  const { name, reasons } = TARGETS[type]
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = useRef(null)
  const moved = useRef(false)

  const choose = next => { setReason(next); setError(''); moved.current = true }
  // Each step replaces the button that was pressed, so the keyboard moves to the new title.
  useEffect(() => { if (moved.current) title.current.focus() }, [reason])

  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/reports', { method: 'POST', body: { target_type: type, target_id: id, reason, details: details.trim() } })
    } catch (err) {
      setError(err.message)
      setBusy(false)
      return
    }
    notify(`Thanks. The ${name} was sent for review.`)
    onClose()
  }

  return (
    <ActionDialog title={`Report ${name}`} busy={busy} error={error} onClose={onClose}>
      {!reason ? <div className="report-step" key="choose">
        <h3 tabIndex={-1} ref={title}>Why are you reporting this {name}?</h3>
        <p className="hint">We won’t tell them it was you. If someone is in danger right now, call 911.</p>
        <ul className="report-reasons">
          {reasons.map(key => <li key={key}>
            <button type="button" onClick={() => choose(key)}>{REASONS[key]}<ChevronRightIcon size={18} /></button>
          </li>)}
        </ul>
      </div> : <form className="form report-step" key="send" onSubmit={submit}>
        <button type="button" className="report-back" disabled={busy} onClick={() => choose('')}><ChevronLeftIcon size={18} />Back</button>
        <h3 tabIndex={-1} ref={title}>{REASONS[reason]}</h3>
        {DANGER.includes(reason) && <p className="hint">In an emergency, call 911. You can call or text 988 any time for crisis support.</p>}
        <div className="field">
          <label htmlFor="report-details">Anything we should know? (optional)</label>
          <textarea id="report-details" maxLength={2000} value={details} disabled={busy}
            onChange={event => setDetails(event.target.value)} />
        </div>
        <button className="btn btn-crimson" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
      </form>}
    </ActionDialog>
  )
}
