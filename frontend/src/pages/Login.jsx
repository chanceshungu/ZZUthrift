import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import useFieldErrors from '../components/useFieldErrors'
import { termsVersion } from '../policy'
import { track } from '../telemetry'

const demo = import.meta.env.VITE_DEMO === 'true'
const codeLifetime = 10 * 60 // seconds, matching CODE_TTL_MINUTES on the server
const resendDelay = 30
const accounts = [
  ['avery.chen@wsu.edu', 'Avery Chen'],
  ['jordan.reyes@wsu.edu', 'Jordan Reyes'],
  ['sam.okafor@wsu.edu', 'Sam Okafor'],
]

export function CodeFlow({ register }) {
  const errors = useFieldErrors()
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState(demo ? (register ? 'demo.student@wsu.edu' : accounts[0][0]) : '')
  const [name, setName] = useState(demo ? 'Demo Student' : '')
  const [code, setCode] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [confirmAge, setConfirmAge] = useState(false)
  const [remember, setRemember] = useState(true)
  // Returning students agreed already. The server says when someone still has to, or when the rules changed.
  const [askAgain, setAskAgain] = useState(false)
  const newAccount = register || (demo && email === 'demo.student@wsu.edu')
  const checks = useRef(null)
  useEffect(() => { if (askAgain) checks.current?.querySelector('input').focus() }, [askAgain])
  const [error, setError] = useState('')
  const [sentAt, setSentAt] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const expired = seconds >= codeLifetime
  const cooldown = Math.max(0, resendDelay - seconds)

  useEffect(() => {
    if (!sentAt) return
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - sentAt) / 1000)
      setSeconds(Math.max(0, elapsed))
      if (elapsed >= resendDelay) clearInterval(timer)
    }, 1000)
    const expiry = setTimeout(() => setSeconds(codeLifetime), codeLifetime * 1000)
    return () => {
      clearInterval(timer)
      clearTimeout(expiry)
    }
  }, [sentAt])
  const [debugCode, setDebugCode] = useState('')
  const [pending, setPending] = useState('')
  const busy = Boolean(pending)

  const handleError = err => {
    if (err instanceof TypeError) setError('Check your connection and try again.')
    else if (err.status === 429) setError('Too many attempts. Wait a few minutes before trying again.')
    else setError(err.message)
  }

  const requestCode = async (e) => {
    e.preventDefault()
    if (busy || (sentAt && cooldown)) return
    setError('')
    errors.clear()
    if (register && !name.trim()) return errors.show('name', 'Enter your name so students know who you are.')
    if (!sentAt && !demo && (!e.currentTarget.elements.email.validity.valid || !/@(?:[a-z0-9-]+\.)*wsu\.edu$/i.test(email.trim()))) {
      return errors.show('email', 'Enter a valid WSU email, such as student@wsu.edu.')
    }
    if (newAccount && (!acceptTerms || !confirmAge)) return setError('Confirm your age and accept the terms to continue.')
    setPending('send')
    try {
      const body = { email: email.trim(), terms_version: acceptTerms ? termsVersion : null, age_confirmed: confirmAge }
      if (newAccount) body.name = name.trim()
      const res = await api('/auth/request-code', { method: 'POST', body })
      setDebugCode(res.debug_code || '')
      setCode(demo ? res.debug_code || '' : '')
      setSeconds(0)
      setSentAt(Date.now())
    } catch (err) {
      handleError(err)
    } finally {
      setPending('')
    }
  }

  const verify = async (e) => {
    e.preventDefault()
    setError('')
    errors.clear()
    if (busy || expired) return
    if (!/^[0-9]{6}$/.test(code)) return errors.show('code', 'Enter all six digits of your sign-in code.')
    if (askAgain && (!acceptTerms || !confirmAge)) return setError('Confirm your age and accept the terms to continue.')
    setPending('verify')
    try {
      const res = await api('/auth/verify', { method: 'POST', body: { email: email.trim(), code, terms_version: acceptTerms ? termsVersion : null, age_confirmed: confirmAge, remember } })
      signIn(res.token, res.user)
      track(register ? 'register' : 'verify', {})
      navigate('/')
    } catch (err) {
      if (err.status === 403 && /accept the current terms/.test(err.message)) setAskAgain(true)
      else if (err.status === 401) errors.show('code', err.message)
      else handleError(err)
    } finally {
      setPending('')
    }
  }

  const consent = <div className="sign-in-checks" ref={checks}>
    <label className="check-field"><input type="checkbox" checked={confirmAge} onChange={e => setConfirmAge(e.target.checked)} disabled={busy} required /> I am 18 years of age or older.</label>
    <label className="check-field"><input type="checkbox" checked={acceptTerms} onChange={e => setAcceptTerms(e.target.checked)} disabled={busy} required /> <span>I agree to the <Link to="/legal#terms" target="_blank">Terms of Use</Link> and acknowledge the <Link to="/legal#privacy" target="_blank">Privacy Policy</Link>.</span></label>
  </div>

  return (
    <div className="container page">
      <div className="panel sign-in">
        <img className="sign-in-photo" loading="lazy" src="/campus/1.webp" alt="" width="1120" height="747" />
        <div className="sign-in-form">
          <h1 className="page-title">{sentAt ? (demo || debugCode ? 'Enter your code' : 'Check your email') : demo ? (register ? 'Try registration' : 'Try a demo account') : register ? 'Join ZZU Thrift' : 'Welcome back'}</h1>
          {!sentAt && <p className="hint form-intro">
            {demo ? 'Use a sample account. Your code will appear here, and no email will be sent.' : register
              ? 'For WSU students. No password needed.'
              : 'We\u2019ll email you a code. No password needed.'}
          </p>}
          {error && <div role="alert" className="error-msg login-error">{error}</div>}
          {!sentAt ? (
            <form className="form" noValidate onSubmit={requestCode}>
              {register && (
                <div className="field">
                  <label htmlFor="name">Name</label>
                  <input id="name" readOnly={busy} value={name} onChange={e => setName(e.target.value)}
                    required placeholder="Your display name" autoComplete="name" maxLength={120} {...errors.props('name')} />
                  {errors.message('name')}
                </div>
              )}
              <div className="field">
                <label htmlFor="email">{demo ? 'Sample account' : 'WSU email'}</label>
                {demo ? (
                  <select id="email" disabled={busy} value={email} onChange={e => setEmail(e.target.value)}>
                    {!register && accounts.map(([address, display]) => <option key={address} value={address}>{display}</option>)}
                    <option value="demo.student@wsu.edu">Demo Student</option>
                  </select>
                ) : (
                  <input id="email" readOnly={busy} type="email" value={email} onChange={e => setEmail(e.target.value)}
                    required name="email" placeholder="student@wsu.edu" autoComplete="email" {...errors.props('email')} />
                )}
                {errors.message('email')}
              </div>
              {newAccount && consent}
              <div className="sign-in-checks sign-in-remember">
                <label className="check-field"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} disabled={busy} aria-describedby="remember-hint" /> Keep me signed in</label>
                <p className="hint" id="remember-hint">Turn this off on a shared computer.</p>
              </div>
              <button className="btn btn-crimson btn-block" disabled={busy}>
                {busy ? 'Sending…' : demo ? 'Get demo code' : 'Email me a code'}
              </button>
            </form>
          ) : (
            <form className="form" noValidate onSubmit={verify}>
              <p role="status" className="hint form-intro">
                {expired ? 'This code has expired. Resend the code to continue.'
                  : askAgain ? 'One more thing before you go in. Please confirm these two.'
                  : debugCode ? 'Use this development code to continue.'
                    : `If ${email.trim()} can sign in, check your inbox and spam folder. Use the newest code within 10 minutes.`}
              </p>
              {debugCode && !expired && <div className="dev-login-code" role="status"><span>Development sign-in code</span><strong>{debugCode}</strong>{demo && <small>No email was sent.</small>}</div>}
              <div className="field">
                <label htmlFor="code">6-digit code</label>
                <input key={sentAt} id="code" readOnly={busy || expired} value={code} onChange={e => setCode(e.target.value)}
                  required inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
                  placeholder="000000" autoFocus
                  className="login-code" autoComplete="one-time-code" {...errors.props('code')} />
                {errors.message('code')}
              </div>
              {askAgain && consent}
              <button className="btn btn-crimson btn-block" disabled={busy || expired}>
                {pending === 'verify' ? 'Checking…' : 'Sign in'}
              </button>
              <div className="sign-in-more">
                <button type="button" className="btn btn-link"
                  disabled={busy || cooldown > 0} onClick={requestCode}>
                  {pending === 'send' ? 'Sending…' : cooldown ? `Resend code in ${cooldown}s` : 'Resend code'}
                </button>
                <button type="button" className="btn btn-link" disabled={busy}
                  onClick={() => { setSentAt(0); setCode(''); setAskAgain(false); setDebugCode(''); setError(''); errors.clear() }}>
                  Use another email
                </button>
              </div>
            </form>
          )}
          {!sentAt && <><p className="hint login-switch">
            {register
              ? <>Already on ZZU Thrift? <Link to="/login">Log in</Link></>
              : <>First time here? <Link to="/register">{demo ? 'Try registration' : 'Create an account'}</Link></>}
          </p>
          <p className="hint sign-in-note">A WSU email shows someone can use that mailbox. It does not confirm enrollment, identity, age, or trustworthiness.</p></>}
        </div>
      </div>
    </div>
  )
}

export default function Login() {
  return <CodeFlow register={false} />
}
