export default function Handoff({ offer, userId, busy, onConfirm }) {
  if (offer.status !== 'accepted') return null
  const buyer = userId === offer.buyer_id
  if (buyer ? offer.buyer_confirmed : offer.seller_confirmed) {
    return <span role="status">Waiting for the {buyer ? 'seller' : 'buyer'} to confirm.</span>
  }
  return <button className="btn btn-crimson" disabled={busy} onClick={onConfirm}>Confirm handoff</button>
}
