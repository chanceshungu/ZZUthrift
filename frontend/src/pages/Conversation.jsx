import Handoff from '../components/Handoff'
import ListingImage from '../components/ListingImage'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { serverDate } from '../dates'
import { useAuth } from '../auth'
import useRetryId from '../components/useRetryId'
import { onRealtime, sendRealtime } from '../realtime'
import { Price } from '../components/shared'
import { CheckIcon, MapPinIcon, ShieldCheckIcon } from '../icons'
import SelectMenu from '../components/SelectMenu'
import { CampusMapButton } from '../components/CampusMap'
import { CAMPUS_SPOTS, findSpot } from '../campus-spots'

const MEETUP_SPOTS = [...CAMPUS_SPOTS.map(spot => spot.meetAt), 'the Stadium Way Starbucks']
const MESSAGE_PAGE_SIZE = 100

// The planner opens above the message box, so bring it into view and start there.
const showPlanner = node => {
  node?.querySelector('button')?.focus({ preventScroll: true })
  node?.scrollIntoView({ block: 'nearest' })
}

// Words that often come before a scam: paying early, or handing over a sign-in code.
const RISKY = /\b(zelle|venmo|cash ?app|paypal|gift ?cards?|wire transfer|deposit|(sign[ -]?in|log[ -]?in|verification|6[ -]digit) code)\b/i

export default function Conversation() {
  const { id } = useParams()
  return <Thread key={id} id={id} />
}

function mergeMessages(current, incoming) {
  const messages = new Map(current.map(message => [message.id, message]))
  for (const message of incoming) messages.set(message.id, message)
  return [...messages.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
}

function Thread({ id }) {
  const { user } = useAuth()
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [convo, setConvo] = useState(null)
  const [messages, setMessages] = useState([])
  const [offers, setOffers] = useState([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sentId, setSentId] = useState(null)
  const [error, setError] = useState('')
  const [hasOlder, setHasOlder] = useState(true)
  const [otherTyping, setOtherTyping] = useState(false)
  const [meetupOpen, setMeetupOpen] = useState(false)
  const [meetupDate, setMeetupDate] = useState('')
  const [meetupTime, setMeetupTime] = useState('')
  const [meetupSpot, setMeetupSpot] = useState(MEETUP_SPOTS[0])
  const [counter, setCounter] = useState(null)
  const [offerBusy, setOfferBusy] = useState(null)
  const retryId = useRetryId()
  const endRef = useRef()
  const typingTimer = useRef()

  const loadMessages = () => api(`/conversations/${id}/messages?limit=${MESSAGE_PAGE_SIZE}`)
    .then(items => {
      setMessages(current => mergeMessages(current, items))
      if (items.length < MESSAGE_PAGE_SIZE) setHasOlder(false)
    })
    .catch(err => setError(err.message))

  const loadOlder = async () => {
    setLoadingOlder(true)
    try {
      const items = await api(`/conversations/${id}/messages?limit=${MESSAGE_PAGE_SIZE}&offset=${messages.length}`)
      setMessages(current => mergeMessages(current, items)); setHasOlder(items.length === MESSAGE_PAGE_SIZE)
    } catch (err) { setError(err.message) }
    finally { setLoadingOlder(false) }
  }

  useEffect(() => {
    let active = true
    setLoadError('')
    api(`/conversations/${id}`)
      .then(data => { if (active) setConvo(data) })
      .catch(err => { if (active) setLoadError(err.message) })
    return () => { active = false }
  }, [id, retry])

  useEffect(() => {
    if (!convo) return
    loadMessages()
    api('/offers').then(setOffers).catch(err => setError(err.message))
    const timer = setInterval(loadMessages, 20000)
    return () => { clearInterval(timer); clearTimeout(typingTimer.current); sendRealtime({ type: 'typing', conversation_id: Number(id), typing: false }) }
  }, [id, convo])

  useEffect(() => onRealtime(event => {
    if (event.type === 'message' && event.conversation_id === Number(id)) loadMessages()
    if (event.type === 'typing' && event.conversation_id === Number(id)) {
      setOtherTyping(event.typing)
      if (event.typing) setTimeout(() => setOtherTyping(false), 3500)
    }
  }), [id])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' }) }, [messages.at(-1)?.id])

  if (loadError) return <div className="container page" role="alert">
    <p>Couldn’t open this conversation. {loadError}</p>
    <button className="btn btn-ghost" onClick={() => setRetry(value => value + 1)}>Try again</button>
  </div>
  if (!convo) return <div className="container page"><div className="empty">Loading…</div></div>

  const other = convo.buyer.id === user.id ? convo.seller : convo.buyer
  const cover = convo.listing.images?.[0]
  const riskyId = messages.findLast(message => message.sender_id !== user.id && RISKY.test(message.body))?.id
  const conversationOffers = offers.filter(offer => offer.listing_id === convo.listing.id && offer.buyer_id === convo.buyer.id)

  const send = async event => {
    event.preventDefault()
    if (sending || !draft.trim()) return
    setSending(true); setError('')
    try {
      const message = await api(`/conversations/${id}/messages`, { method: 'POST', body: { body: draft.trim(), client_id: retryId(draft.trim()) } })
      retryId.done()
      setSentId(message.id)
      setMessages(current => mergeMessages(current, [message]))
      setDraft(current => current === draft ? '' : current)
      sendRealtime({ type: 'typing', conversation_id: Number(id), typing: false })
    } catch (err) { setError(err.message) }
    finally { setSending(false) }
  }

  const changeDraft = event => {
    setDraft(event.target.value)
    sendRealtime({ type: 'typing', conversation_id: Number(id), typing: true })
    clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => sendRealtime({ type: 'typing', conversation_id: Number(id), typing: false }), 1400)
  }

  const offerAction = async (offer, action) => {
    setOfferBusy(offer.id); setError('')
    try {
      const updated = await api(`/offers/${offer.id}/${action}`, { method: 'POST' })
      setOffers(current => current.map(item => item.id === offer.id ? updated : item))
      if (counter?.offerId === offer.id) setCounter(null)
    } catch (err) { setError(err.message) }
    finally { setOfferBusy(null) }
  }

  const startCounter = offer => {
    const current = Number(offer.amount || 0)
    const suggested = user.id === offer.seller_id ? current + 5 : Math.max(1, current - 5)
    setCounter({ offerId: offer.id, amount: String(suggested), message: '' })
  }

  const submitCounter = async event => {
    event.preventDefault()
    const offerId = counter.offerId
    setOfferBusy(offerId); setError('')
    try {
      const updated = await api(`/offers/${offerId}/counter`, {
        method: 'POST',
        body: { amount: Number(counter.amount), message: counter.message.trim() },
      })
      setOffers(current => current.map(item => item.id === offerId ? updated : item))
      setCounter(null)
    } catch (err) { setError(err.message) }
    finally { setOfferBusy(null) }
  }

  const reportMessage = async messageId => {
    try {
      await api('/reports', { method: 'POST', body: { target_type: 'message', target_id: messageId, reason: 'unsafe message', details: '' } })
      setError('Report received. Thank you for helping keep ZZU Thrift safe.')
    } catch (err) { setError(err.message) }
  }

  const scheduleMeetup = () => {
    const when = meetupDate ? new Date(`${meetupDate}T${meetupTime || '12:00'}`).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'a time that works for you'
    setDraft(`Meetup proposal: ${meetupSpot} on ${when}. Does that work?`); setMeetupOpen(false)
  }

  const markSold = async () => {
    try {
      const status = convo.listing.listing_type === 'trade' ? 'traded' : 'sold'
      const listing = await api(`/listings/${convo.listing.id}`, { method: 'PATCH', body: { status, sold_to_user_id: convo.buyer.id } })
      setConvo(current => ({ ...current, listing }))
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="container page conversation-page">
      <div className="conversation-pinned">
        <div className="convo-row">
          <span className="convo-thumb">{cover && <ListingImage image={cover} width={54} height={54} sizes="54px" />}</span>
          <div><Link className="convo-listing" to={`/listing/${convo.listing.id}`}><strong>{convo.listing.title}</strong></Link><div className="hint">with {other.name === 'Deleted account' ? other.name : <Link className="convo-person" to={`/profile/${other.id}`}>{other.name}</Link>} · <Price listing={convo.listing} className="" /></div></div>
          {other.verified_wsu && <span className="verified-badge" title="WSU mailbox access verified; identity and enrollment are self-reported."><CheckIcon size={16} /> Verified WSU email</span>}
        </div>
        {user.id === convo.seller.id && convo.listing.status === 'available' && <button className="btn btn-ghost convo-sold" onClick={markSold}>Mark sold to {convo.buyer.name.split(' ')[0]}</button>}
      </div>
      {error && <div className={error.startsWith('Report received') ? 'success-msg' : 'error-msg'} role="status">{error}</div>}

      {conversationOffers.length > 0 && <div className="offer-stack">{conversationOffers.map(offer => {
        const lastOffererId = (offer.last_offered_by || 'buyer') === 'buyer' ? offer.buyer_id : offer.seller_id
        const canRespond = offer.status === 'pending' && user.id !== lastOffererId
        const isCounter = Number(offer.counter_count || 0) > 0
        return <div className="offer-card" key={offer.id}>
          <span className="eyebrow">{isCounter ? 'Counteroffer' : 'Offer'} · {offer.status}</span>
          <strong>{offer.amount == null ? 'Trade offer' : `$${offer.amount}`}</strong>
          <span className="offer-sender">{user.id === lastOffererId ? 'Sent by you' : `Sent by ${other.name.split(' ')[0]}`}</span>
          {offer.status === 'pending' && offer.expires_at && <span className="offer-expiry">Expires {serverDate(offer.expires_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
          {offer.message && <p>{offer.message}</p>}
          <div className="offer-actions">
            {canRespond && <>
              <button className="btn btn-crimson" disabled={offerBusy === offer.id} onClick={() => offerAction(offer, 'accept')}>Accept</button>
              <button className="btn btn-ghost" disabled={offerBusy === offer.id} onClick={() => startCounter(offer)}>Counteroffer</button>
              <button className="btn btn-ghost" disabled={offerBusy === offer.id} onClick={() => offerAction(offer, 'decline')}>Decline</button>
            </>}
            {offer.status === 'pending' && user.id === lastOffererId && <button className="btn btn-ghost" disabled={offerBusy === offer.id} onClick={() => offerAction(offer, 'withdraw')}>Withdraw</button>}
            <Handoff offer={offer} userId={user.id} busy={offerBusy === offer.id}
                onConfirm={() => offerAction(offer, 'confirm')} />
          </div>
          {counter?.offerId === offer.id && <form className="counter-offer-form" onSubmit={submitCounter}>
            <div className="counter-amount"><span>$</span><input type="number" min="1" max="100000" step="0.01" required value={counter.amount} onChange={event => setCounter(value => ({ ...value, amount: event.target.value }))} aria-label="Counteroffer amount" /></div>
            <input className="counter-note" maxLength="1000" value={counter.message} onChange={event => setCounter(value => ({ ...value, message: event.target.value }))} placeholder="Add a short note (optional)" aria-label="Counteroffer note" />
            <div className="counter-form-actions"><button type="button" className="btn btn-ghost" onClick={() => setCounter(null)}>Cancel</button><button className="btn btn-crimson" disabled={offerBusy === offer.id || !counter.amount}>Send counter</button></div>
          </form>}
        </div>
      })}</div>}

      <div className="thread">
        {hasOlder && messages.length > 0 && <button disabled={loadingOlder} className="btn btn-ghost" onClick={loadOlder}>Load older messages</button>}
        {messages.map(message => <div key={message.id} className={'bubble ' + (message.sender_id === user.id ? 'mine' : 'theirs') + (message.id === sentId ? ' sent' : '')}>
          {message.body}<div className="bubble-time">{serverDate(message.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{message.sender_id === user.id && (message.read ? ' · Read' : ' · Sent')}</div>
          {message.sender_id !== user.id && <button className="message-report" onClick={() => reportMessage(message.id)}>Report</button>}
          {message.id === riskyId && <p className="scam-tip"><ShieldCheckIcon size={16} /> See the item before you pay. We never ask for your sign-in code, so don’t share it.</p>}
        </div>)}
        {otherTyping && <div className="typing-indicator" role="status"><i /><i /><i /> {other.name.split(' ')[0]} is typing</div>}
        <div ref={endRef} />
      </div>

      {meetupOpen && <div className="meetup-planner panel" ref={showPlanner}><div className="field"><label htmlFor="meet-spot">Public meetup spot</label><SelectMenu id="meet-spot" ariaLabel="Public meetup spot" value={meetupSpot} onChange={setMeetupSpot} options={MEETUP_SPOTS} />{findSpot(meetupSpot) && <CampusMapButton spot={findSpot(meetupSpot)} />}</div><div className="field-grid"><div className="field"><label htmlFor="meet-date">Date</label><input id="meet-date" type="date" value={meetupDate} onChange={event => setMeetupDate(event.target.value)} /></div><div className="field"><label htmlFor="meet-time">Time</label><input id="meet-time" type="time" value={meetupTime} onChange={event => setMeetupTime(event.target.value)} /></div></div><button className="btn btn-crimson" onClick={scheduleMeetup}>Add proposal to message</button></div>}
      <div className="message-dock">
        <div className="meetup-row" aria-label="Suggest a meetup spot"><span className="hint"><MapPinIcon size={16} /> Meet at</span>{MEETUP_SPOTS.slice(0, 3).map(spot => <button key={spot} type="button" className="chip" onClick={() => setDraft(value => `${value}${value ? ' ' : ''}Want to meet at ${spot}?`)}>{spot}</button>)}<button type="button" className="chip on" aria-expanded={meetupOpen} onClick={() => setMeetupOpen(value => !value)}>Schedule</button></div>
        <form className="composer" onSubmit={send}><input maxLength={4000} value={draft} onChange={changeDraft} placeholder={`Message ${other.name.split(' ')[0]}…`} aria-label="Message" /><button className="btn btn-crimson" disabled={sending || !draft.trim()}>Send</button></form>
      </div>
    </div>
  )
}
