import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { useAuth } from '../auth'
import { EmptyState } from '../components/shared'

export default function Inbox() {
  const { user } = useAuth()
  const [convos, setConvos] = useState(null)

  useEffect(() => {
    api('/conversations').then(setConvos).catch(() => setConvos([]))
  }, [])

  if (!convos) return <div className="container page"><div className="empty">Loading…</div></div>

  return (
    <div className="container page" style={{ maxWidth: 760 }}>
      <h1 className="page-title">Inbox</h1>
      {convos.length === 0 ? (
        <EmptyState eyebrow="Your inbox is quiet" title="Start a conversation"
          description="Open a listing and message the seller. Your conversation will appear here." actionLabel="Find something" actionTo="/" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {convos.map(c => {
            const other = c.buyer.id === user.id ? c.seller : c.buyer
            const cover = c.listing.images?.[0]
            return (
              <Link to={`/inbox/${c.id}`} className={'convo-row' + (c.unread_count ? ' unread' : '')} key={c.id}>
                <span className="convo-thumb">
                  {cover && <img src={imgUrl(cover.url)} alt="" />}
                </span>
                <span style={{ minWidth: 0 }}>
                  <strong>{other.name}</strong>
                  <span className="hint"> · {c.listing.title}</span>
                  <div className="convo-preview">
                    {c.last_message ? c.last_message.body : 'No messages yet'}
                  </div>
                </span>
                {c.unread_count > 0 && <span className="unread-pill">{c.unread_count} new</span>}
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
