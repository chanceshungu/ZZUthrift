import { useMemo } from 'react'

// The server stores one message per ID, so sending again after a lost reply is safe.
// Reuse one ID while the same text is being retried, and a new ID for the next message.
export default function useRetryId() {
  return useMemo(() => {
    let text = null
    let id
    const forText = value => {
      if (value !== text) { text = value; id = globalThis.crypto?.randomUUID?.() }
      return id
    }
    forText.done = () => { text = null }
    return forText
  }, [])
}
