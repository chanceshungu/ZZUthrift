import { useMemo } from 'react'
import { messageId } from '../api'

// Reuse one ID while the same text is being retried, and a new ID for the next message.
export default function useRetryId() {
  return useMemo(() => {
    let text = null
    let id
    const forText = value => {
      if (value !== text) { text = value; id = messageId() }
      return id
    }
    forText.done = () => { text = null }
    return forText
  }, [])
}
