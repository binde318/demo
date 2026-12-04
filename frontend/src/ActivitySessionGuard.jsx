import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock3, LogOut } from 'lucide-react'

const MINUTE = 60 * 1000
const DEFAULT_TIMEOUT_MS = 30 * MINUTE
const DEFAULT_WARNING_MS = 5 * MINUTE
const MIN_TIMEOUT_MS = 5 * MINUTE
const MIN_WARNING_MS = MINUTE

const configuredMinutes = (value, fallback) => {
  const minutes = Number(value)
  return Number.isFinite(minutes) && minutes > 0 ? minutes * MINUTE : fallback
}

export function getActivitySessionConfig(config = window.NOVA_MEMO_CONFIG || {}) {
  const timeoutMs = Math.max(MIN_TIMEOUT_MS, configuredMinutes(config.inactivityTimeoutMinutes, DEFAULT_TIMEOUT_MS))
  const requestedWarningMs = configuredMinutes(config.inactivityWarningMinutes, DEFAULT_WARNING_MS)
  return {
    timeoutMs,
    warningMs: Math.min(Math.max(MIN_WARNING_MS, requestedWarningMs), timeoutMs - MIN_WARNING_MS)
  }
}

const formatRemaining = milliseconds => {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function SessionWarning({ remainingMs, continuing, onContinue, onSignOut }) {
  const continueButton = useRef(null)

  useEffect(() => {
    continueButton.current?.focus()
  }, [])

  return createPortal(<div className="session-timeout-backdrop">
    <section className="session-timeout-modal" role="alertdialog" aria-modal="true" aria-labelledby="session-timeout-title" aria-describedby="session-timeout-description">
      <div className="session-timeout-icon"><Clock3 size={21} aria-hidden="true" /></div>
      <h2 id="session-timeout-title">Are you still working?</h2>
      <p id="session-timeout-description">For your security, you will be signed out after <strong>{formatRemaining(remainingMs)}</strong> of inactivity. Continue to verify your sign-in and keep working.</p>
      <div className="session-timeout-actions">
        <button className="secondary" type="button" onClick={onSignOut} disabled={continuing}><LogOut size={15} /> Sign out</button>
        <button ref={continueButton} className="primary" type="button" onClick={onContinue} disabled={continuing}>{continuing ? 'Verifying…' : 'Continue working'}</button>
      </div>
    </section>
  </div>, document.body)
}

/**
 * Browser activity is a usability control, not the authorization boundary. The API
 * still validates every bearer token; the parent must renew the token before this
 * guard permits a timed-out user to continue.
 */
export default function ActivitySessionGuard({ onContinue, onExpire, onSignOut }) {
  const { timeoutMs, warningMs } = getActivitySessionConfig()
  const lastActivityAt = useRef(Date.now())
  const [activityAt, setActivityAt] = useState(lastActivityAt.current)
  const warningOpen = useRef(false)
  const [warning, setWarning] = useState(false)
  const [remainingMs, setRemainingMs] = useState(warningMs)
  const [continuing, setContinuing] = useState(false)

  const evaluate = useCallback(() => {
    const remaining = timeoutMs - (Date.now() - lastActivityAt.current)
    if (remaining <= 0) {
      onExpire()
      return
    }
    if (remaining <= warningMs) {
      warningOpen.current = true
      setRemainingMs(remaining)
      setWarning(true)
    }
  }, [onExpire, timeoutMs, warningMs])

  useEffect(() => {
    evaluate()
    const timer = window.setTimeout(evaluate, Math.max(0, timeoutMs - warningMs - (Date.now() - activityAt)))
    return () => window.clearTimeout(timer)
  }, [activityAt, evaluate, timeoutMs, warningMs])

  useEffect(() => {
    if (!warning) return undefined
    const timer = window.setInterval(() => {
      const remaining = timeoutMs - (Date.now() - lastActivityAt.current)
      if (remaining <= 0) {
        window.clearInterval(timer)
        onExpire()
      } else setRemainingMs(remaining)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [onExpire, timeoutMs, warning])

  useEffect(() => {
    const recordActivity = () => {
      if (warningOpen.current) return
      const now = Date.now()
      // Input events can fire rapidly. Recording at most once per second keeps the
      // guard inexpensive while preserving the intended inactivity semantics.
      if (now - lastActivityAt.current < 1000) return
      lastActivityAt.current = now
      setActivityAt(now)
    }
    const catchUp = () => evaluate()
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'input']
    activityEvents.forEach(event => window.addEventListener(event, recordActivity, { passive: true }))
    window.addEventListener('focus', catchUp)
    document.addEventListener('visibilitychange', catchUp)
    return () => {
      activityEvents.forEach(event => window.removeEventListener(event, recordActivity))
      window.removeEventListener('focus', catchUp)
      document.removeEventListener('visibilitychange', catchUp)
    }
  }, [evaluate])

  const continueSession = async () => {
    setContinuing(true)
    try {
      const renewed = await onContinue()
      if (!renewed) return
      lastActivityAt.current = Date.now()
      setActivityAt(lastActivityAt.current)
      warningOpen.current = false
      setWarning(false)
    } finally {
      setContinuing(false)
    }
  }

  return warning ? <SessionWarning remainingMs={remainingMs} continuing={continuing} onContinue={continueSession} onSignOut={onSignOut} /> : null
}
