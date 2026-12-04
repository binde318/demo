import { useEffect } from 'react'
import { AlertTriangle, CheckCircle2, X } from 'lucide-react'

export default function Toast({ toast, onDismiss }) {
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(onDismiss, 5000)
    return () => window.clearTimeout(timer)
  }, [toast?.id, onDismiss])

  if (!toast) return null
  const success = toast.type === 'success'
  return <div className={`toast ${success ? 'success' : 'error'}`} role={success ? 'status' : 'alert'} aria-live="polite">
    {success ? <CheckCircle2 size={18}/> : <AlertTriangle size={18}/>}<p>{toast.message}</p><button type="button" onClick={onDismiss} aria-label="Dismiss notification"><X size={16}/></button>
  </div>
}
