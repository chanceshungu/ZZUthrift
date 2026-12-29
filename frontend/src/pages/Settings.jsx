import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, expireSession, imgUrl, notify } from '../api'
import { useAuth } from '../auth'
import { ArrowRightIcon } from '../icons'
import { useTheme } from '../theme'
import useFieldErrors from '../components/useFieldErrors'

const BROWSER_ALERTS = {
  granted: 'Show alerts when ZZU Thrift is in the background',
  default: 'Show alerts when ZZU Thrift is in the background. Your browser will ask you first.',
  denied: 'Blocked in your browser. Allow notifications for this site in your browser settings to use them.',
  unsupported: 'This browser doesn’t support alerts.',
}

const NOTIFICATIONS = [
  ['notify_messages', 'Messages', 'New replies in your conversations'],
  ['notify_offers', 'Offers', 'New offers and counteroffers'],
  ['notify_reviews', 'Reviews', 'New feedback after a handoff'],
  ['notify_saved_searches', 'Saved searches', 'Fresh listings that match your searches'],
]

function Switch({ title, children, ...input }) {
  return <label className="setting-row preference-switch">
    <span><strong>{title}</strong><small>{children}</small></span>
    <input type="checkbox" role="switch" {...input} />
  </label>
}

function Action({ title, children, className = '', ...button }) {
  return <button className={`setting-row ${className}`} {...button}>
    <span><strong>{title}</strong><small>{children}</small></span>
    <ArrowRightIcon size={20} />
  </button>
}

export default function Settings() {
  const errors = useFieldErrors()
  const navigate = useNavigate()
  const { user, setUser } = useAuth()
  const { theme, toggle } = useTheme()
  const [browserAlerts, setBrowserAlerts] = useState(() => window.Notification?.permission || 'unsupported')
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
    try { await action() } catch (err) { setError(err.message); if (!deleting) notify(err.message, 'error') }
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
    notify('Your data is ready in your downloads.')
  })

  useEffect(() => { api('/users/me/blocked').then(setBlocked).catch(err => notify(err.message, 'error')) }, [])

  // Deleting swaps the whole page, so start at the top, where the warning is.
  useEffect(() => { if (deleting) window.scrollTo({ top: 0, behavior: 'instant' }) }, [deleting])

  const unblock = person => perform(async () => {
    await api(`/users/${person.id}/block`, { method: 'DELETE' })
    setBlocked(current => current.filter(item => item.id !== person.id))
    notify(`You unblocked ${person.name}.`)
  })

  const setPreference = async (key, value) => {
    // The switch moves at once, and goes back if it could not be saved.
    const show = on => setUser(current => current && { ...current, [key]: on })
    show(value)
    try {
      if (key === 'notify_browser' && value && window.Notification?.permission === 'default') {
        const permission = await window.Notification.requestPermission()
        setBrowserAlerts(permission)
        if (permission !== 'granted') value = false
      }
      const updated = await api('/users/me', { method: 'PATCH', body: { [key]: value } })
      show(updated[key])
    } catch (err) {
      show(user[key])
      notify(err.message, 'error')
    }
  }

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

  return <div className="container page settings-page">
    <header>
      <h1 className="page-title">{deleting ? 'Delete your account' : 'Settings'}</h1>
      <div className="setting-person">
        <span className="avatar">{user.avatar_url ? <img width="56" height="56" src={imgUrl(user.avatar_url)} alt="" /> : (user.name?.[0] || 'U')}</span>
        <div><strong>{user.name}</strong><small>{user.email}</small><Link to={`/profile/${user.id}`}>View profile</Link></div>
      </div>
    </header>
    {!deleting ? <div className="setting-groups">
      {notice && <div className="success-msg" role="status">{notice}</div>}
      <section>
        <h2>Appearance</h2>
        <Switch title="Dark mode" checked={theme === 'dark'} onChange={toggle}>Easier on the eyes at night</Switch>
      </section>
      <section>
        <h2>Notifications</h2>
        {NOTIFICATIONS.map(([key, title, text]) => <Switch key={key} title={title} checked={user[key] !== false}
          onChange={event => setPreference(key, event.target.checked)}>{text}</Switch>)}
        <Switch title="Browser alerts" checked={user.notify_browser !== false && browserAlerts === 'granted'}
          disabled={['denied', 'unsupported'].includes(browserAlerts)}
          onChange={event => setPreference('notify_browser', event.target.checked)}>{BROWSER_ALERTS[browserAlerts]}</Switch>
        <p className="hint">Important account and safety notices always stay on.</p>
      </section>
      {blocked.length > 0 && <section>
        <h2>People you blocked</h2>
        <ul>{blocked.map(person => <li className="setting-row" key={person.id}>
          <strong>{person.name}</strong>
          <button className="link-button" disabled={busy} aria-label={`Unblock ${person.name}`} onClick={() => unblock(person)}>Unblock</button>
        </li>)}</ul>
      </section>}
      <section>
        <h2>Your account</h2>
        <Action title="Download my data" disabled={busy} onClick={download}>A copy of your profile, listings and messages</Action>
        <Action title="Sign out everywhere" disabled={busy} onClick={signOutEverywhere}>Every phone and computer, including this one</Action>
        <Action title="Delete my account" className="danger" disabled={busy} onClick={requestCode}>We email you a code to confirm first</Action>
      </section>
    </div> : <form className="form" noValidate onSubmit={remove}>
      {error && <div className="error-msg" role="alert">{error}</div>}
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
      <div className="setting-actions">
        <button type="button" className="btn" disabled={busy} onClick={cancel}>Keep my account</button>
        <button className="btn btn-crimson" disabled={busy}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
      </div>
    </form>}
  </div>
}
