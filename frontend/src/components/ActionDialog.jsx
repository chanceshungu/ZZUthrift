import { useEffect, useRef } from 'react'
import { XIcon } from '../icons'

export default function ActionDialog({ title, onClose, busy, error, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])

  return (
    <dialog className="detail-dialog" ref={dialog} aria-labelledby="action-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
      <div className="detail-dialog-head">
        <h2 id="action-title">{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}><XIcon /></button>
      </div>
      {error && <p className="error-msg" role="alert">{error}</p>}
      {children}
    </dialog>
  )
}
