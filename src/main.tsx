import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App, AppErrorBoundary } from './app.tsx'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode><AppErrorBoundary><App /></AppErrorBoundary></StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const worker = new URL(import.meta.env.BASE_URL + 'sw.js', window.location.href)
  const register = () => {
    void navigator.serviceWorker.register(worker, {updateViaCache: 'none'}).catch(error => {
      console.warn('WorkMeasure could not enable its offline app shell.', error)
    })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, {once: true})
}
