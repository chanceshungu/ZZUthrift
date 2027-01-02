// The price as the biggest thing on screen. Each character rolls into place.
export function priceText(listing) {
  if (listing.listing_type === 'free') return 'Free'
  if (listing.listing_type === 'trade') return 'Trade'
  return `$${Number(listing.price).toFixed(listing.price % 1 ? 2 : 0)}`
}

export default function HugePrice({ listing, stamp }) {
  const text = priceText(listing)
  return (
    <p className="huge-price" style={{ '--k': Math.min(1, 3.1 / text.length) }}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{[...text].map((letter, i) => <span className="slot" key={i}><b style={{ '--i': i }}>{letter}</b></span>)}</span>
      {stamp && <span className="stamp" aria-hidden="true">{stamp}</span>}
    </p>
  )
}
