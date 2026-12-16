import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import useFieldErrors from '../components/useFieldErrors'
import { track } from '../telemetry'

const demo = import.meta.env.VITE_DEMO === 'true'
const accounts = [
  ['avery.chen@wsu.edu', 'Avery Chen'],
  ['jordan.reyes@wsu.edu', 'Jordan Reyes'],
  ['sam.okafor@wsu.edu', 'Sam Okafor'],
]

export function CodeFlow({ register }) {
  const errors = useFieldErrors()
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
    setError('')
    errors.clear()
    if (register && !name.trim()) return errors.show('name', 'Enter your name so students know who you are.')
    if (!demo && (!e.currentTarget.elements.email.validity.valid || !/@(?:[a-z0-9-]+\.)*wsu\.edu$/i.test(email.trim()))) {
      return errors.show('email', 'Enter a valid WSU email, such as student@wsu.edu.')
    }
    setBusy(true)
    try {
      const body = { email: email.trim() }
      if (register || (demo && email === 'demo.student@wsu.edu')) body.name = name.trim()
      const res = await api('/auth/request-code', { method: 'POST', body })
      setDebugCode(res.debug_code || '')
      if (demo && res.debug_code) setCode(res.debug_code)
      setNotice(res.debug_code
        ? 'Use this development code to continue.'
        : `If ${email} can sign in, a six-digit code will arrive shortly. It expires in 10 minutes.`)
      setStep('code')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async (e) => {
    e.preventDefault()
    setError('')
    errors.clear()
    if (!/^[0-9]{6}$/.test(code)) return errors.show('code', 'Enter all six digits of your sign-in code.')
    setBusy(true)
    try {
      const res = await api('/auth/verify', { method: 'POST', body: { email: email.trim(), code } })
      signIn(res.token, res.user)
      track(register ? 'register' : 'verify', {})
      navigate('/')
    } catch (err) {
      if (err.status === 401) errors.show('code', err.message)
      else setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container page">
      <div className="panel panel-narrow">
        <h1 className="page-title">{demo ? (register ? 'Try registration' : 'Try a demo account') : register ? 'Join ZZU Thrift' : 'Welcome back'}</h1>
        <p className="hint form-intro">
          {demo ? 'Use a sample account. Your code will appear here, and no email will be sent.' : register
            ? 'ZZU Thrift is for WSU students. Sign up with your @wsu.edu email. No password needed.'
            : 'Enter your @wsu.edu email and we\u2019ll send a one-time code. No password to remember.'}
        </p>
        {error && <div role="alert" className="error-msg login-error">{error}</div>}
        {step === 'email' ? (
          <form className="form" noValidate onSubmit={requestCode}>
            {register && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input id="name" value={name} onChange={e => setName(e.target.value)}
                  required placeholder="Your display name" autoComplete="name" maxLength={120} {...errors.props('name')} />
                {errors.message('name')}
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
                  required name="email" placeholder="student@wsu.edu" autoComplete="email" {...errors.props('email')} />
              )}
              {errors.message('email')}
            </div>
            <button className="btn btn-crimson btn-block" disabled={busy}>
              {busy ? 'Sending…' : demo ? 'Get demo code' : 'Email me a code'}
            </button>
          </form>
        ) : (
          <form className="form" noValidate onSubmit={verify}>
            {notice && <p className="hint">{notice}</p>}
            {debugCode && <div className="dev-login-code" role="status"><span>Development sign-in code</span><strong>{debugCode}</strong>{demo && <small>No email was sent.</small>}</div>}
            <div className="field">
              <label htmlFor="code">6-digit code</label>
              <input id="code" value={code} onChange={e => setCode(e.target.value)}
                required inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
                placeholder="000000" autoFocus
                className="login-code" autoComplete="one-time-code" {...errors.props('code')} />
              {errors.message('code')}
            </div>
            <button className="btn btn-crimson btn-block" disabled={busy}>
              {busy ? 'Checking…' : 'Sign in'}
            </button>
            <button type="button" className="btn btn-ghost btn-block"
              onClick={() => { setStep('email'); setCode(''); setDebugCode(''); setError(''); errors.clear() }}>
              Use a different email
            </button>
          </form>
        )}
        <p className="hint login-switch">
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
