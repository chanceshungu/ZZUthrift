import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, imgUrl } from '../api'
import { useAuth } from '../auth'
import { onRealtime } from '../realtime'
import { Price } from '../components/shared'

// Busy, well-lit campus spots for handoffs. Tapping one drops it into the
// composer so arranging a safe meetup is one click, not a negotiation.
const MEETUP_SPOTS = [
  'the CUB (main floor)',
  'Holland Library lobby',
  'Chinook Student Center',
  'Terrell Mall',
  'the Stadium Way Starbucks',
]
const MESSAGE_PAGE_SIZE = 100

export default function Conversation() {
  const { id } = useParams()
  const { user } = useAuth()
  const [convo, setConvo] = useState(null)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [hasOlder, setHasOlder] = useState(false)
  const endRef = useRef()

  const loadMessages = () => api(`/conversations/${id}/messages?limit=${MESSAGE_PAGE_SIZE}`)
    .then(items => { setMessages(items); setHasOlder(items.length === MESSAGE_PAGE_SIZE) })
    .catch(err => setError(err.message))

  const loadOlder = async () => {
    try {
      const items = await api(`/conversations/${id}/messages?limit=${MESSAGE_PAGE_SIZE}&offset=${messages.length}`)
      setMessages(current => [...items, ...current])
      setHasOlder(items.length === MESSAGE_PAGE_SIZE)
    } catch (err) { setError(err.message) }
  }

  useEffect(() => {
    api(`/conversations/${id}`).then(setConvo).catch(err => setError(err.message))
    loadMessages()
    const t = setInterval(loadMessages, 20000) // fallback only; live path is the socket
    return () => clearInterval(t)
  }, [id])

  // Live messages: reload on push so the server also marks them read.
  useEffect(() => onRealtime(evt => {
    if (evt.type === 'message' && evt.conversation_id === Number(id)) loadMessages()
  }), [id])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages.length])

  if (!convo) return <div className="container page"><div className="empty">Loading…</div></div>

  const other = convo.buyer.id === user.id ? convo.seller : convo.buyer
  const cover = convo.listing.images?.[0]

  const send = async (e) => {
    e.preventDefault()
    if (!draft.trim()) return
    setSending(true)
    setError('')
    try {
      const msg = await api(`/conversations/${id}/messages`, {
        method: 'POST',
        body: { body: draft.trim() },
      })
      setMessages(ms => [...ms, msg])
      setDraft('')
    } catch (err) { setError(err.message) }
    finally {
      setSending(false)
    }
  }

  const reportMessage = async (messageId) => {
    try {
      await api('/reports', { method: 'POST', body: {
        target_type: 'message', target_id: messageId, reason: 'unsafe message', details: '',
      } })
      setError('Report received. Thank you for helping keep ZZU Thrift safe.')
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="container page" style={{ maxWidth: 720, paddingBottom: 0 }}>
      <Link to={`/listing/${convo.listing.id}`} className="convo-row" style={{ marginBottom: 6 }}>
        <span className="convo-thumb">{cover && <img src={imgUrl(cover.url)} alt="" />}</span>
        <span>
          <strong>{convo.listing.title}</strong>
          <div className="hint">with {other.name} · <Price listing={convo.listing} className="" /></div>
        </span>
      </Link>
      {error && <div className={error.startsWith('Report received') ? 'success-msg' : 'error-msg'} role="status">{error}</div>}

      <div className="thread">
        {hasOlder && <button className="btn btn-ghost" onClick={loadOlder}>Load older messages</button>}
        {messages.map(m => (
          <div key={m.id} className={'bubble ' + (m.sender_id === user.id ? 'mine' : 'theirs')}>
            {m.body}
            <div className="bubble-time">
              {new Date(m.created_at + 'Z').toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              {m.sender_id === user.id && m.read && ' · Read'}
            </div>
            {m.sender_id !== user.id && <button className="message-report" onClick={() => reportMessage(m.id)}>Report</button>}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="meetup-row" aria-label="Suggest a meetup spot">
        <span className="hint" style={{ whiteSpace: 'nowrap' }}>Meet at:</span>
        {MEETUP_SPOTS.map(spot => (
          <button key={spot} type="button" className="chip"
            onClick={() => setDraft(d => (d ? d + ' ' : '') + `Want to meet at ${spot}?`)}>
            {spot}
          </button>
        ))}
      </div>

      <form className="composer" onSubmit={send}>
        <input value={draft} onChange={e => setDraft(e.target.value)}
          placeholder={`Message ${other.name.split(' ')[0]}…`} aria-label="Message" />
        <button className="btn btn-crimson" disabled={sending || !draft.trim()}>Send</button>
      </form>
    </div>
  )
}
