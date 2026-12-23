import ListingImage from '../components/ListingImage'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { serverDate } from '../dates'
import { useAuth } from '../auth'
import { EmptyState } from '../components/shared'

function sentAt(value) {
  const date = serverDate(value)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export default function Inbox() {
  const { user } = useAuth()
  const [convos, setConvos] = useState(null)

  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setError(false)
    api('/conversations').then(setConvos).catch(() => setError(true))
  }, [retry])

  if (error) return <div className="container page" role="alert">
    <EmptyState title="We couldn’t load your inbox" description="Check your connection and try again."
      actionLabel="Try again" onAction={() => setRetry(value => value + 1)} />
  </div>
  if (!convos) return <div className="container page"><div className="empty" role="status">Loading conversations…</div></div>

  return (
    <div className="container page inbox-page">
      <h1 className="page-title">Inbox</h1>
      {convos.length === 0 ? (
        <EmptyState title="Start a conversation"
          description="Open a listing and message the seller. Your conversation will appear here." actionLabel="Find something" actionTo="/" />
      ) : (
        <div className="inbox-list">
          {convos.map(c => {
            const other = c.buyer.id === user.id ? c.seller : c.buyer
            const cover = c.listing.images?.[0]
            return (
              <Link to={`/inbox/${c.id}`} className={'convo-row' + (c.unread_count ? ' unread' : '')} key={c.id}>
                <span className="convo-thumb">
                  {cover && <ListingImage image={cover} width={54} height={54} sizes="54px" />}
                </span>
                <span className="convo-summary">
                  <strong>{other.name}</strong>
                  <span className="convo-item">{c.listing.title}</span>
                  <span className="convo-preview">{c.last_message ? c.last_message.body : 'No messages yet'}</span>
                </span>
                <span className="convo-side">
                  {c.last_message?.created_at && <time dateTime={c.last_message.created_at + 'Z'}>{sentAt(c.last_message.created_at)}</time>}
                  {c.unread_count > 0 && <span className="unread-pill">{c.unread_count} new</span>}
                </span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
