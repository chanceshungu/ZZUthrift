import { useEffect, useState } from 'react'
import { api } from '../api'
import { serverDate } from '../dates'
import { EmptyState } from '../components/shared'

export default function Admin() {
  const [reports, setReports] = useState(null)
  const [events, setEvents] = useState({})
  const [error, setError] = useState('')
  const [action, setAction] = useState('remove')
  const [targetId, setTargetId] = useState('')
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState([])
  const [context, setContext] = useState(null)
  const [status, setSystem] = useState(null)

  const load = () => {
    Promise.all([api('/admin/reports'), api('/admin/events/summary'), api('/admin/moderation-actions'), api('/admin/status')])
      .then(([nextReports, nextEvents, nextHistory, nextStatus]) => { setSystem(nextStatus); setReports(nextReports); setEvents(nextEvents); setHistory(nextHistory) })
      .catch(err => { setReports([]); setError(err.message) })
  }

  const review = async item => {
    setError('')
    try {
      const details = await api(`/admin/reports/${item.id}/context`)
      setContext({ ...details, reportId: item.id })
    } catch (err) { setError(err.message) }
  }
  useEffect(load, [])

  const setStatus = async (id, status) => {
    try {
      const updated = await api(`/admin/reports/${id}`, { method: 'PATCH', body: { status } })
      setReports(current => current.map(item => item.id === id ? updated : item))
    } catch (err) { setError(err.message) }
  }

  const moderate = async event => {
    event.preventDefault()
    if (pending) return
    setError('')
    setNotice('')
    setPending(true)
    try {
      const path = action === 'remove' ? `/admin/listings/${targetId}/remove` : `/admin/users/${targetId}/${action}`
      await api(path, { method: 'POST', body: { reason: reason.trim() } })
      setNotice(action === 'remove' ? 'Listing removed.' : action === 'suspend' ? 'Account suspended and sessions revoked.' : 'Account restored. Archived listings can be renewed by the owner.')
      setReason('')
      setTargetId('')
      setHistory(await api('/admin/moderation-actions'))
    } catch (err) { setError(err.message) }
    finally { setPending(false) }
  }

  if (!reports) return <div className="container page"><div className="empty">Loading moderation queue…</div></div>
  return <div className="container page">
    <h1 className="page-title">Operations</h1>
    {status && <p className={status.environment === 'production' ? 'environment live' : 'environment'}>
      {status.environment === 'production' ? 'LIVE PRODUCTION: actions affect real students.' : `Test system (${status.environment})`}
    </p>}
    {status?.cleanup_overdue && <p className="error-msg" role="alert">
      Daily cleanup has not succeeded in the last 36 hours, so expired data is not being deleted. {status.last_cleanup ? `Last success: ${serverDate(status.last_cleanup + 'Z').toLocaleString()}.` : 'It has never succeeded here.'}
    </p>}
    {error && <div className="error-msg" role="alert">{error}</div>}
    {notice && <div className="success-msg" role="status">{notice}</div>}
    <h2 className="section-label">Marketplace funnel</h2>
    <div className="metric-grid">
      {Object.entries(events).map(([name, count]) => <div className="panel metric" key={name}><strong>{count}</strong><span>{name.replaceAll('_', ' ')}</span></div>)}
    </div>
    <h2 className="section-label">Moderation queue</h2>
    <div className="panel activity-list">
      {reports.length === 0 && <EmptyState compact title="No reports to review" description="New safety reports will appear here." />}
      {reports.map(item => <div className="activity-row" key={item.id}>
        <span><strong>{item.reason}</strong><small>{item.target_type} #{item.target_id} · {item.details || 'No additional details'}</small></span>
        <span className="activity-actions">
          <span className="pennant status">{item.status}</span>
          <button className="btn btn-ghost" onClick={() => review(item)}>Review content</button>
          {item.target_type !== 'message' && <button className="btn btn-ghost" onClick={() => { setAction(item.target_type === 'listing' ? 'remove' : 'suspend'); setTargetId(String(item.target_id)); setReason(`Report #${item.id}`) }}>Select for moderation</button>}
          {item.status === 'open' && <button className="btn btn-ghost" onClick={() => setStatus(item.id, 'reviewed')}>Mark reviewed</button>}
          {item.status !== 'resolved' && <button className="btn btn-crimson" onClick={() => setStatus(item.id, 'resolved')}>Resolve</button>}
        </span>
      </div>)}
    </div>
    {context && <section className="panel compact-form">
      <h2 className="section-label">Report #{context.reportId}</h2>
      <p>{context.content}</p>
      <p className="hint">Account #{context.account_id}</p>
      <button className="btn btn-ghost" onClick={() => { setAction('suspend'); setTargetId(String(context.account_id)); setReason(`Report #${context.reportId}`) }}>Select account</button>
      {context.listing_id && <button className="btn btn-ghost" onClick={() => { setAction('remove'); setTargetId(String(context.listing_id)); setReason(`Report #${context.reportId}`) }}>Select listing</button>}
      <button className="btn btn-ghost" onClick={() => setContext(null)}>Close review</button>
    </section>}
    <h2 className="section-label">Moderation actions</h2>
    <form className="panel form compact-form" onSubmit={moderate}>
      <div className="field">
        <label htmlFor="moderation-action">Action</label>
        <select id="moderation-action" value={action} onChange={e => setAction(e.target.value)} disabled={pending}>
          <option value="remove">Remove listing</option>
          <option value="suspend">Suspend account</option>
          <option value="restore">Restore account</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="moderation-target">{action === 'remove' ? 'Listing ID' : 'Account ID'}</label>
        <input id="moderation-target" type="number" min="1" step="1" required value={targetId} onChange={e => setTargetId(e.target.value)} disabled={pending} />
      </div>
      <div className="field">
        <label htmlFor="moderation-reason">Reason (recorded in the moderation log)</label>
        <textarea id="moderation-reason" required minLength={3} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} disabled={pending} />
      </div>
      <p className="hint">Removing a listing hides it and ends outstanding offers. Suspending an account revokes sessions, archives its active listings and closes its wanted posts.</p>
      <button className="btn btn-crimson" disabled={pending || reason.trim().length < 3 || !targetId}>{pending ? 'Applying…' : 'Apply moderation action'}</button>
    </form>
    <h2 className="section-label">Recent moderation actions</h2>
    <div className="panel activity-list">
      {history.length === 0 && <p>No moderation actions recorded.</p>}
      {history.map(item => <div className="activity-row" key={item.id}>
        <span><strong>{item.action.replaceAll('_', ' ')} #{item.target_id}</strong><small>{item.reason}</small></span>
        <span className="hint">Admin #{item.admin_id} · {serverDate(item.created_at).toLocaleString()}</span>
      </div>)}
    </div>
  </div>
}
