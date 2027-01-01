import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { serverDate } from '../dates'
import ListingImage from '../components/ListingImage'
import ModerateDialog, { actionLabel } from '../components/ModerateDialog'
import { EmptyState, Price, STATUS_LABEL } from '../components/shared'
import { REASONS } from '../report-reasons'

const PAGE = 50
const day = value => serverDate(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`

function MemberRow({ item, act }) {
  return <>
    <span>
      <strong><Link to={`/profile/${item.id}`}>{item.name}</Link></strong>
      <small>{item.email}</small>
      <small>Joined {day(item.created_at)} · {count(item.listing_count, 'listing')} · {count(item.wanted_count, 'wanted post')}</small>
    </span>
    <span className="activity-actions">
      {item.is_admin && <span className="pennant status">Admin</span>}
      {!item.email_verified_at && <span className="pennant status">Email not confirmed</span>}
      {item.suspended_at && <span className="pennant status">Suspended</span>}
      {!item.is_admin && <button className="btn btn-ghost" aria-label={`${item.suspended_at ? 'Restore' : 'Suspend'} ${item.name}`}
        onClick={() => act({ kind: item.suspended_at ? 'restore' : 'suspend', id: item.id, name: `${item.name}, ${item.email}` })}>
        {item.suspended_at ? 'Restore' : 'Suspend'}
      </button>}
    </span>
  </>
}

const Owner = ({ item }) => <small>
  <Link to={`/profile/${item.owner_id}`}>{item.owner_name}</Link> · {item.owner_email} · {day(item.created_at)}
</small>

function ItemRow({ item, act, kind }) {
  return <>
    <span className="admin-item">
      {item.images?.[0] && <ListingImage image={item.images[0]} width={56} height={56} sizes="56px" alt="" />}
      <span>
        <strong>{kind === 'listing' && item.status !== 'archived' ? <Link to={`/listing/${item.id}`}>{item.title}</Link> : item.title}</strong>
        {kind === 'listing'
          ? <small><Price listing={item} className="" /> · {STATUS_LABEL[item.status]}</small>
          : item.description && <small>{item.description}</small>}
        <Owner item={item} />
      </span>
    </span>
    <span className="activity-actions">
      <button className="btn btn-ghost" aria-label={`Remove ${item.title}`} onClick={() => act({ kind, id: item.id, name: item.title })}>Remove</button>
    </span>
  </>
}

function SearchList({ path, label, hint = 'Title, name or email', act, version, children, filter }) {
  const [text, setText] = useState('')
  const [only, setOnly] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [found, setFound] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    const load = async () => {
      const query = new URLSearchParams({ q: text.trim(), ...(only && { [filter.key]: true }) })
      const rows = []
      let total = 0
      try {
        for (let offset = 0; offset < limit; offset += PAGE) {
          const page = await api(`${path}?${query}&offset=${offset}&limit=${PAGE}`)
          rows.push(...page.items)
          total = page.total
          if (!current || rows.length >= total) break
        }
        if (current) { setFound({ rows, total }); setError('') }
      } catch (err) { if (current) setError(err.message) }
    }
    const timer = setTimeout(load, text ? 250 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [path, text, only, limit, version])

  return <>
    <div className="admin-search">
      <input type="search" className="filter-input" aria-label={`Search ${label}`} placeholder={hint} maxLength={140}
        value={text} onChange={event => { setLimit(PAGE); setText(event.target.value) }} />
      {filter && <label className="check-field">
        <input type="checkbox" checked={only} onChange={event => { setLimit(PAGE); setOnly(event.target.checked) }} />{filter.label}
      </label>}
      <span className="hint" role="status">{found ? `${found.total} found` : error ? '' : 'Loading…'}</span>
    </div>
    {error && <div className="error-msg" role="alert">{error}</div>}
    {found && (found.rows.length === 0 ? <EmptyState compact title="Nothing found" /> : <div className="panel activity-list">
      {found.rows.map(item => <div className="activity-row" key={item.id}>{children(item, act)}</div>)}
    </div>)}
    {found && found.rows.length < found.total && <button className="btn btn-ghost admin-more" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
  </>
}

function Reports({ act, version, onChange }) {
  const [reports, setReports] = useState(null)
  const [events, setEvents] = useState({})
  const [context, setContext] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    Promise.all([api('/admin/reports'), api('/admin/events/summary')])
      .then(([rows, summary]) => { if (current) { setReports(rows); setEvents(summary) } })
      .catch(err => { if (current) { setReports([]); setError(err.message) } })
    return () => { current = false }
  }, [version])

  const attempt = async work => {
    setError('')
    try { await work() } catch (err) { setError(err.message) }
  }
  const setStatus = (id, status) => attempt(async () => {
    const updated = await api(`/admin/reports/${id}`, { method: 'PATCH', body: { status } })
    setReports(current => current.map(item => item.id === id ? updated : item))
    onChange()
  })
  const review = item => attempt(async () => {
    setContext({ ...await api(`/admin/reports/${item.id}/context`), report: item })
  })
  const start = (report, kind, id) => act({ kind, id, rule: report.reason, reason: `Report #${report.id}: ${report.reason}` })
  const Act = ({ report, kind, id }) => <button className="btn btn-ghost" onClick={() => start(report, kind, id)}>{actionLabel(kind)}</button>

  if (!reports) return <div className="empty">Loading reports…</div>
  return <>
    {error && <div className="error-msg" role="alert">{error}</div>}
    {reports.length === 0 && !error && <EmptyState compact title="No reports to review" description="New safety reports will appear here." />}
    {reports.length > 0 && <div className="panel activity-list">
      {reports.map(item => <div className="activity-row" key={item.id}>
        <span><strong>{REASONS[item.reason] || item.reason}</strong><small>{item.target_type === 'user' ? <Link to={`/profile/${item.target_id}`}>Profile #{item.target_id}</Link> : `${item.target_type} #${item.target_id}`} · {item.details || 'No additional details'}</small></span>
        <span className="activity-actions">
          <span className="pennant status">{item.status}</span>
          <button className="btn btn-ghost" onClick={() => review(item)}>Review content</button>
          {item.status !== 'resolved' && <>
            {item.target_type === 'listing' && <Act report={item} kind="listing" id={item.target_id} />}
            {item.target_type === 'wanted' && <Act report={item} kind="wanted" id={item.target_id} />}
            {item.target_type === 'user' && <Act report={item} kind="suspend" id={item.target_id} />}
            <button className="btn btn-crimson" onClick={() => setStatus(item.id, 'resolved')}>Resolve</button>
          </>}
        </span>
      </div>)}
    </div>}
    {context && <section className="panel compact-form admin-context">
      <h2 className="section-label">Report #{context.report.id}</h2>
      <p>{context.content}</p>
      <div className="activity-actions">
        <Act report={context.report} kind="suspend" id={context.account_id} />
        {context.listing_id && <Act report={context.report} kind="listing" id={context.listing_id} />}
        {context.wanted_id && <Act report={context.report} kind="wanted" id={context.wanted_id} />}
        <button className="btn btn-ghost" onClick={() => setContext(null)}>Close review</button>
      </div>
    </section>}
    {Object.keys(events).length > 0 && <>
      <h2 className="section-label">Activity in the last 90 days</h2>
      <div className="metric-grid">
        {Object.entries(events).map(([name, total]) => <div className="panel metric" key={name}><strong>{total}</strong><span>{name.replaceAll('_', ' ')}</span></div>)}
      </div>
    </>}
  </>
}

function History({ version }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api('/admin/moderation-actions').then(setRows).catch(err => setError(err.message)) }, [version])
  if (error) return <div className="error-msg" role="alert">{error}</div>
  if (!rows) return <div className="empty">Loading history…</div>
  if (!rows.length) return <EmptyState compact title="No actions yet" description="Everything an admin removes, suspends or restores is saved here." />
  return <div className="panel activity-list">
    {rows.map(item => <div className="activity-row" key={item.id}>
      <span><strong>{item.action.replaceAll('_', ' ')} #{item.target_id}</strong><small>{item.reason}</small></span>
      <span className="hint">Admin #{item.admin_id} · {serverDate(item.created_at).toLocaleString()}</span>
    </div>)}
  </div>
}

const TABS = [['reports', 'Reports'], ['members', 'Members'], ['listings', 'Listings'], ['wanted', 'Wanted posts'], ['history', 'History']]

export default function Admin() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([key]) => key === params.get('tab')) ? params.get('tab') : 'reports'
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [target, setTarget] = useState(null)
  const [version, setVersion] = useState(0) // Goes up after each change, so the lists load again.
  const refresh = () => setVersion(value => value + 1)

  useEffect(() => {
    api('/admin/status').then(setStatus).catch(err => setError(err.message))
  }, [version])

  if (error) return <div className="container page"><div className="error-msg" role="alert">{error}</div></div>
  if (!status) return <div className="container page"><div className="empty">Loading…</div></div>
  const shared = { act: setTarget, version }
  return <div className="container page">
    <h1 className="page-title">Operations</h1>
    <p className={status.environment === 'production' ? 'environment live' : 'environment'}>
      {status.environment === 'production' ? 'LIVE PRODUCTION: actions affect real students.' : `Test system (${status.environment})`}
    </p>
    {status.cleanup_overdue && <p className="error-msg" role="alert">
      Daily cleanup has not succeeded in the last 36 hours, so expired data is not being deleted. {status.last_cleanup ? `Last success: ${serverDate(status.last_cleanup).toLocaleString()}.` : 'It has never succeeded here.'}
    </p>}
    {status.backup_overdue && <p className="error-msg" role="alert">
      The daily backup has not succeeded in the last 36 hours, so new data could be lost. {status.last_backup ? `Last success: ${serverDate(status.last_backup).toLocaleString()}.` : 'It has never succeeded here.'}
    </p>}
    <div className="type-filters admin-tabs" role="group" aria-label="Operations sections">
      {TABS.map(([key, label]) => <button key={key} type="button" className={'chip' + (tab === key ? ' on' : '')} aria-pressed={tab === key}
        onClick={() => setParams(key === 'reports' ? {} : { tab: key }, { replace: true })}>
        {label}{key === 'reports' && status.open_reports > 0 ? ` (${status.open_reports})` : ''}
      </button>)}
    </div>
    {tab === 'reports' && <Reports {...shared} onChange={refresh} />}
    {tab === 'members' && <SearchList key={tab} path="/admin/members" label="members" hint="Name or email" filter={{ key: 'suspended', label: 'Suspended only' }} {...shared}>
      {(item, act) => <MemberRow item={item} act={act} />}
    </SearchList>}
    {tab === 'listings' && <SearchList key={tab} path="/admin/listings" label="listings" {...shared}>
      {(item, act) => <ItemRow item={item} act={act} kind="listing" />}
    </SearchList>}
    {tab === 'wanted' && <SearchList key={tab} path="/admin/wanted" label="wanted posts" {...shared}>
      {(item, act) => <ItemRow item={item} act={act} kind="wanted" />}
    </SearchList>}
    {tab === 'history' && <History version={version} />}
    {target && <ModerateDialog target={target} onClose={() => setTarget(null)} onDone={() => { setTarget(null); refresh() }} />}
  </div>
}
