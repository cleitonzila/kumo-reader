import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n'
import App from './App.tsx'
import { installBrowserGuards } from './shell/browserGuards'

installBrowserGuards(window)

if (import.meta.env.VITE_E2E) {
  // Hooks the end-to-end tests drive the app through.
  void import('./shell/e2eBridge')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
