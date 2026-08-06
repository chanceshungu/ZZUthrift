import { useEffect, useState } from 'react'
import { api } from '../api'
import { EmptyState } from '../components/shared'

export default function Admin() {
  const [reports, setReports] = useState(null)
  const [events, setEvents] = useState({})
  const [error, setError] = useState('')

  const load = () => {
    Promise.all([api('/admin/reports'), api('/admin/events/summary')])
      .then(([nextReports, nextEvents]) => { setReports(nextReports); setEvents(nextEvents) })
      .catch(err => { setReports([]); setError(err.message) })
  }
  useEffect(load, [])

  const setStatus = async (id, status) => {
    try {
      const updated = await api(`/admin/reports/${id}`, { method: 'PATCH', body: { status } })
      setReports(current => current.map(item => item.id === id ? updated : item))
    } catch (err) { setError(err.message) }
  }

  if (!reports) return <div className="container page"><div className="empty">Loading moderation queue…</div></div>
  return <div className="container page">
    <h1 className="page-title">Operations</h1>
    {error && <div className="error-msg" role="alert">{error}</div>}
    <h2 className="section-label">Marketplace funnel</h2>
    <div className="metric-grid">
      {Object.entries(events).map(([name, count]) => <div className="panel metric" key={name}><strong>{count}</strong><span>{name.replaceAll('_', ' ')}</span></div>)}
    </div>
    <h2 className="section-label">Moderation queue</h2>
    <div className="panel activity-list">
      {reports.length === 0 && <EmptyState compact eyebrow="Queue clear" title="No reports to review" description="New safety reports will appear here." />}
      {reports.map(item => <div className="activity-row" key={item.id}>
        <span><strong>{item.reason}</strong><small>{item.target_type} #{item.target_id} · {item.details || 'No additional details'}</small></span>
        <span className="activity-actions">
          <span className="pennant status">{item.status}</span>
          {item.status === 'open' && <button className="btn btn-ghost" onClick={() => setStatus(item.id, 'reviewed')}>Mark reviewed</button>}
          {item.status !== 'resolved' && <button className="btn btn-crimson" onClick={() => setStatus(item.id, 'resolved')}>Resolve</button>}
        </span>
      </div>)}
    </div>
  </div>
}
