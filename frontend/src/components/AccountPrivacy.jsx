import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, expireSession, notify } from '../api'
import { ChevronDownIcon } from '../icons'
import useFieldErrors from './useFieldErrors'

export default function AccountPrivacy() {
  const errors = useFieldErrors()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [devCode, setDevCode] = useState('')
  const [code, setCode] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [blocked, setBlocked] = useState([])

  const perform = async action => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await action() } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  const download = () => perform(async () => {
    const data = await api('/users/me/export')
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'zzu-thrift-data.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice('Your data is ready in your downloads.')
  })

  const showBlocked = event => {
    if (event.currentTarget.open) api('/users/me/blocked').then(setBlocked).catch(err => setError(err.message))
  }

  const unblock = person => perform(async () => {
    await api(`/users/${person.id}/block`, { method: 'DELETE' })
    setBlocked(current => current.filter(item => item.id !== person.id))
    setNotice(`You unblocked ${person.name}.`)
  })

  const signOutEverywhere = () => perform(async () => {
    await api('/auth/logout-all', { method: 'POST' })
    expireSession()
    notify('Signed out on every device.')
    navigate('/')
  })

  const requestCode = () => perform(async () => {
    const result = await api('/users/me/delete-code', { method: 'POST' })
    setDevCode(result.debug_code || '')
    setCode('')
    setDeleting(true)
  })

  const cancel = () => {
    setDeleting(false); setCode(''); setConfirmText(''); setError(''); errors.clear()
  }

  const remove = event => {
    event.preventDefault()
    errors.clear()
    if (!/^\d{6}$/.test(code)) return errors.show('delete-code', 'Enter all six digits from the email.')
    if (confirmText.trim() !== 'DELETE') return errors.show('delete-confirm', 'Type DELETE in capital letters.')
    perform(async () => {
      const result = await api('/users/me/delete', { method: 'POST', body: { code, confirm: 'DELETE' } })
      if (!result.deleted) {
        cancel()
        setNotice('An operator needs to review this account first. We sent them your request, and we aim to answer within 30 days.')
        return
      }
      try { localStorage.clear() } catch { /* Storage may be disabled. */ }
      expireSession()
      notify('Your account was deleted.')
      navigate('/')
    })
  }

  return <details className="panel account-privacy" onToggle={showBlocked}>
    <summary><h2>Your data and account</h2><ChevronDownIcon size={20} /></summary>
    {error && <div className="error-msg" role="alert">{error}</div>}
    {notice && <div className="success-msg" role="status">{notice}</div>}
    {!deleting ? <div className="account-privacy-actions">
      <button className="btn btn-ghost" disabled={busy} onClick={download}>Download my data</button>
      <button className="btn btn-ghost" disabled={busy} onClick={signOutEverywhere}>Sign out everywhere</button>
      <button className="btn btn-danger" disabled={busy} onClick={requestCode}>Delete my account</button>
    </div> : <form className="form" noValidate onSubmit={remove}>
      <p>
        This permanently deletes your profile, listings, photos, wanted posts and saved items, and ends open offers.
        Ratings you left, and messages until they are 1 year old, stay visible to the other person under “Deleted account”. You can’t undo this.
      </p>
      <p className="hint">{devCode ? `Development code: ${devCode}` : 'We emailed you a six-digit code. It expires in 10 minutes.'}</p>
      <div className="field">
        <label htmlFor="delete-code">Code from the email</label>
        <input id="delete-code" value={code} onChange={event => setCode(event.target.value)} inputMode="numeric"
          autoComplete="one-time-code" maxLength={6} autoFocus {...errors.props('delete-code')} />
        {errors.message('delete-code')}
      </div>
      <div className="field">
        <label htmlFor="delete-confirm">Type DELETE to confirm</label>
        <input id="delete-confirm" value={confirmText} onChange={event => setConfirmText(event.target.value)}
          autoComplete="off" autoCapitalize="characters" {...errors.props('delete-confirm')} />
        {errors.message('delete-confirm')}
      </div>
      <div className="account-privacy-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={cancel}>Keep my account</button>
        <button className="btn btn-danger" disabled={busy}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
      </div>
    </form>}
    {!deleting && blocked.length > 0 && <section className="blocked-people">
      <h3>People you blocked</h3>
      {blocked.map(person => <div className="activity-row" key={person.id}>
        <span>{person.name}</span>
        <button className="btn btn-ghost" disabled={busy} aria-label={`Unblock ${person.name}`} onClick={() => unblock(person)}>Unblock</button>
      </div>)}
    </section>}
  </details>
}
