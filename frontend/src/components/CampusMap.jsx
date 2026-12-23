import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CAMPUS_SPOTS, FULL_MAP, mapUrl } from '../campus-spots'
import { MapPinIcon, XIcon } from '../icons'

// The map is several megabytes and its provider collects usage data, so it stays
// off until a student asks for it.
export default function CampusMap({ spot: initialSpot = CAMPUS_SPOTS[0], startOpen = false }) {
  const [spot, setSpot] = useState(initialSpot)
  const [shown, setShown] = useState(startOpen)

  return (
    <div className="campus-map">
      <div className="campus-map-spots" role="group" aria-label="Meetup spots">
        {CAMPUS_SPOTS.map(item => (
          <button key={item.name} type="button" className={`chip${item === spot ? ' on' : ''}`}
            aria-pressed={item === spot} onClick={() => setSpot(item)}>{item.name}</button>
        ))}
      </div>
      <div className={`campus-map-frame${shown ? '' : ' closed'}`}>
        {shown ? <>
          <p role="status">Loading the map…</p>
          <iframe key={spot.name} title={`Map of ${spot.place}`} src={mapUrl(spot)} referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-popups" />
        </> : <div className="campus-map-intro">
          <MapPinIcon size={40} />
          <strong>{spot.place}</strong>
          <button type="button" className="btn btn-crimson" onClick={() => setShown(true)}>Show the map</button>
          <small>Loads from Esri, which provides WSU’s map.</small>
        </div>}
      </div>
      <p className="campus-map-credit">
        Map by WSU Facilities Services and Esri. <a href={FULL_MAP} target="_blank" rel="noopener noreferrer">Open WSU’s full map<span className="sr-only"> in a new tab</span></a>
      </p>
    </div>
  )
}

export function CampusMapButton({ spot }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="btn btn-link campus-map-open" onClick={() => setOpen(true)}><MapPinIcon size={16} /> {spot ? 'See it on the map' : 'See safe meetup spots'}</button>
    {open && createPortal(<MapDialog spot={spot} onClose={() => setOpen(false)} />, document.body)}
  </>
}

function MapDialog({ spot, onClose }) {
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])

  return (
    <dialog className="detail-dialog campus-map-dialog" ref={dialog} aria-labelledby="map-title"
      onCancel={event => { event.preventDefault(); onClose() }}>
      <div className="detail-dialog-head">
        <h2 id="map-title">Campus meetup spots</h2>
        <button type="button" className="icon-btn" aria-label="Close map" onClick={onClose}><XIcon /></button>
      </div>
      <CampusMap spot={spot} startOpen />
    </dialog>
  )
}
