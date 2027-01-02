import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { ArrowRightIcon } from '../icons'
import Rail from './Rail'

// The newest items, with the newest free ones at every third spot.
const mix = (newest, free) => {
  const items = newest.filter(item => !free.some(one => one.id === item.id)).slice(0, 12 - free.length)
  free.forEach((item, i) => items.splice(i * 3 + 2, 0, item))
  return items
}

export default function FrontRail() {
  const { user } = useAuth()
  const [items, setItems] = useState(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let current = true
    setFailed(false)
    // The rail still works if the free part fails.
    Promise.all([api('/listings?limit=12&sort=newest'), api('/listings?type=free&limit=4&sort=newest').catch(() => [])])
      .then(([newest, free]) => { if (current) setItems(mix(newest, free)) })
      .catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [retry])

  return (
    <section className="front-rail" data-snap aria-labelledby="front-title">
      <h1 id="front-title" className="sr-only">Buy, sell and trade with fellow WSU Cougs</h1>
      {failed ? <div className="rail-note" role="alert"><p>We couldn’t load the newest items.</p><button className="btn btn-ghost" onClick={() => setRetry(value => value + 1)}>Try again</button></div>
        : items?.length === 0 ? <div className="rail-note"><p>Nothing in the shop yet.</p><Link className="btn btn-crimson" to={user ? '/sell' : '/register'}>List the first one</Link></div>
          : items ? <Rail items={items} word="Go Cougs" label="newest items" />
            : <div className="rail" role="status"><span className="sr-only">Loading the newest items</span><div className="rail-bar" /></div>}
      <div className="front-bottom">
        <a className="front-more down" href="#one-coug-away">Browse the shop <ArrowRightIcon size={16} /></a>
      </div>
    </section>
  )
}
