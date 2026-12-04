import React from 'react'
import ReactDOM from 'react-dom/client'
import { MsalProvider } from '@azure/msal-react'
import App, { DemoApp } from './App'
import { demoMode, msalInstance } from './auth'
import './index.css'
import './lifecycle.css'

async function bootstrap() {
  if (!demoMode) await msalInstance.initialize()
  const application = demoMode
    ? <DemoApp />
    : <MsalProvider instance={msalInstance}><App /></MsalProvider>
  ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode>{application}</React.StrictMode>)
}

bootstrap()
