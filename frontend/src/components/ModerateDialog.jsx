import { useState } from 'react'
import { api, notify } from '../api'
import ActionDialog from './ActionDialog'

// The owner is told the rule. Keep these in step with RULES in backend/app/routers/admin.py.
const RULES = {
  prohibited: 'Not allowed on ZZU Thrift',
  scam: 'Looks like a scam',
  misleading: 'Misleading or counterfeit',
  harassment: 'Harassment',
  copyright: 'Uses someone else’s work',
  other: 'Breaks the terms of use',
}

const ACTIONS = {
  listing: {
    label: 'Remove listing', done: 'Listing removed', path: id => `/admin/listings/${id}/remove`,
    note: 'This hides the listing, ends its offers and takes down its photos. You can’t undo it.',
  },
  wanted: {
    label: 'Remove post', done: 'Wanted post removed', path: id => `/admin/wanted/${id}/remove`,
    note: 'This takes the post off the Wanted board. You can’t undo it.',
  },
  photo: {
    label: 'Remove photo', done: 'Photo removed', path: id => `/admin/members/${id}/clear/photo`,
    note: 'This takes down their profile photo. They can add a new one.',
  },
  bio: {
    label: 'Remove bio', done: 'Bio removed', path: id => `/admin/members/${id}/clear/bio`,
    note: 'This clears their bio. They can write a new one.',
  },
  suspend: {
    label: 'Suspend account', done: 'Account suspended', path: id => `/admin/users/${id}/suspend`,
    note: 'This signs them out, hides their active listings and closes their wanted posts. You can restore the account later.',
  },
  restore: {
    label: 'Restore account', done: 'Account restored', path: id => `/admin/users/${id}/restore`,
    note: 'They can sign in again. They need to renew their old listings themselves.',
  },
}

export const actionLabel = kind => ACTIONS[kind].label

// target: { kind, id, name, reason, rule }
export default function ModerateDialog({ target, onClose, onDone }) {
  const { label, note, path, done } = ACTIONS[target.kind]
  const [reason, setReason] = useState(target.reason || '')
  const [rule, setRule] = useState(RULES[target.rule] ? target.rule : 'other')
  const tellsOwner = !['suspend', 'restore'].includes(target.kind)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api(path(target.id), { method: 'POST', body: { reason: reason.trim(), ...(tellsOwner && { rule }) } })
    } catch (err) {
      setError(err.message)
      setBusy(false)
      return
    }
    notify(done)
    onDone()
  }

  return (
    <ActionDialog title={label} busy={busy} error={error} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {target.name && <strong>{target.name}</strong>}
        <p className="hint">{note}</p>
        {tellsOwner && <div className="field">
          <label htmlFor="moderation-rule">What we tell the owner</label>
          <select id="moderation-rule" value={rule} onChange={event => setRule(event.target.value)} disabled={busy}>
            {Object.entries(RULES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>}
        <div className="field">
          <label htmlFor="moderation-reason">Reason (only admins see this)</label>
          <textarea id="moderation-reason" required minLength={3} maxLength={1000} value={reason}
            onChange={event => setReason(event.target.value)} disabled={busy} />
        </div>
        <button className="btn btn-crimson" disabled={busy || reason.trim().length < 3}>{busy ? 'Saving…' : label}</button>
      </form>
    </ActionDialog>
  )
}
