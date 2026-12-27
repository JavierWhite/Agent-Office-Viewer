import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import './style.css'
import './officeLayout.css'

const PortraitStudy = lazy(() => import('./components/PortraitStudy').then(module => ({ default: module.PortraitStudy })))
const study = location.pathname === '/' && new URLSearchParams(location.search).has('portrait')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {study
        ? <Suspense fallback={<p role="status">Preparing model…</p>}><PortraitStudy /></Suspense>
        : <App />}
    </BrowserRouter>
  </StrictMode>,
)
