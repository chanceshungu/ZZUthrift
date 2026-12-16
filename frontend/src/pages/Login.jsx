import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { track } from '../telemetry'

const demo = import.meta.env.VITE_DEMO === 'true'
const accounts = [
  ['avery.chen@wsu.edu', 'Avery Chen'],
  ['jordan.reyes@wsu.edu', 'Jordan Reyes'],
  ['sam.okafor@wsu.edu', 'Sam Okafor'],
]

export function CodeFlow({ register }) {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState(demo ? (register ? 'demo.student@wsu.edu' : accounts[0][0]) : '')
  const [name, setName] = useState(demo ? 'Demo Student' : '')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [debugCode, setDebugCode] = useState('')
  const [busy, setBusy] = useState(false)

  const requestCode = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = { email }
      if (register || (demo && email === 'demo.student@wsu.edu')) body.name = name
      const res = await api('/auth/request-code', { method: 'POST', body })
      setDebugCode(res.debug_code || '')
      if (demo && res.debug_code) setCode(res.debug_code)
      setNotice(res.debug_code
        ? 'Use this development code to continue.'
        : `We emailed a 6-digit code to ${email}. It expires in 10 minutes.`)
      setStep('code')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await api('/auth/verify', { method: 'POST', body: { email, code } })
      signIn(res.token, res.user)
      track(register ? 'register' : 'verify', {})
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container page">
      <div className="panel panel-narrow">
        <h1 className="page-title">{demo ? (register ? 'Try registration' : 'Try a demo account') : register ? 'Join the Cougs' : 'Welcome back, Coug'}</h1>
        <p className="hint" style={{ marginTop: -10, marginBottom: 18 }}>
          {demo ? 'Use a sample account. Your code will appear here, and no email will be sent.' : register
            ? 'ZZU Thrift is for WSU students. Sign up with your @wsu.edu email. No password needed.'
            : 'Enter your @wsu.edu email and we\u2019ll send a one-time code. No password to remember.'}
        </p>
        {error && <div className="error-msg" style={{ marginBottom: 14 }}>{error}</div>}
        {step === 'email' ? (
          <form className="form" onSubmit={requestCode}>
            {register && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input id="name" value={name} onChange={e => setName(e.target.value)}
                  required placeholder="How other Cougs will see you" />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">{demo ? 'Sample account' : 'WSU email'}</label>
              {demo ? (
                <select id="email" value={email} onChange={e => setEmail(e.target.value)}>
                  {!register && accounts.map(([address, display]) => <option key={address} value={address}>{display}</option>)}
                  <option value="demo.student@wsu.edu">Demo Student</option>
                </select>
              ) : (
                <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                  required placeholder="butch.cougar@wsu.edu" />
              )}
            </div>
            <button className="btn btn-crimson btn-block" disabled={busy}>
              {busy ? 'Sending…' : demo ? 'Get demo code' : 'Email me a code'}
            </button>
          </form>
        ) : (
          <form className="form" onSubmit={verify}>
            {notice && <p className="hint">{notice}</p>}
            {debugCode && <div className="dev-login-code" role="status"><span>Development sign-in code</span><strong>{debugCode}</strong>{demo && <small>No email was sent.</small>}</div>}
            <div className="field">
              <label htmlFor="code">6-digit code</label>
              <input id="code" value={code} onChange={e => setCode(e.target.value)}
                required inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
                placeholder="000000" autoFocus
                style={{ fontSize: 24, letterSpacing: '0.4em', textAlign: 'center' }} />
            </div>
            <button className="btn btn-crimson btn-block" disabled={busy}>
              {busy ? 'Checking…' : 'Sign in'}
            </button>
            <button type="button" className="btn btn-ghost btn-block"
              onClick={() => { setStep('email'); setCode(''); setDebugCode('') }}>
              Use a different email
            </button>
          </form>
        )}
        <p className="hint" style={{ marginTop: 18, textAlign: 'center' }}>
          {register
            ? <>Already on ZZU Thrift? <Link to="/login">Log in</Link></>
            : <>First time here? <Link to="/register">{demo ? 'Try registration' : 'Join with your WSU email'}</Link></>}
        </p>
      </div>
    </div>
  )
}

export default function Login() {
  return <CodeFlow register={false} />
}
