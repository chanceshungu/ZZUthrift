import { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!localStorage.getItem('zzu_token')) { setLoading(false); return }
    api('/auth/me')
      .then(setUser)
      .catch(() => localStorage.removeItem('zzu_token'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const expired = () => {
      localStorage.removeItem('zzu_token')
      setUser(null)
    }
    window.addEventListener('zzu:auth-expired', expired)
    return () => window.removeEventListener('zzu:auth-expired', expired)
  }, [])

  const signIn = (token, userData) => {
    localStorage.setItem('zzu_token', token)
    setUser(userData)
  }

  const signOut = () => {
    api('/auth/logout', { method: 'POST' }).catch(() => {})
    localStorage.removeItem('zzu_token')
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, setUser, signIn, signOut, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
