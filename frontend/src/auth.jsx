import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { endSession, notify, refreshSession, setSession } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useLayoutEffect(() => {
    // Clear legacy persisted credentials without reading or reusing them.
    try { localStorage.removeItem('zzu_token') } catch { /* Storage may be disabled. */ }
    let active = true
    const expired = () => setUser(null)
    window.addEventListener('zzu:auth-expired', expired)
    refreshSession()
      .then(restored => { if (active && restored) setUser(restored) })
      .catch(err => {
        if (active && err.status !== 401) notify('Could not restore your session. Reload to try again.', 'error')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => {
      active = false
      window.removeEventListener('zzu:auth-expired', expired)
    }
  }, [])

  const signIn = (token, userData) => {
    setSession(token, userData)
    setUser(userData)
  }

  const signOut = async () => {
    try {
      await endSession()
      return true
    } catch (err) {
      if (err.status === 401) return true
      notify('Could not sign out. Check your connection and try again.', 'error')
      return false
    }
  }

  return (
    <AuthContext.Provider value={{ user, setUser, signIn, signOut, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
