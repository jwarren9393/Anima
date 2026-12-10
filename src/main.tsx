import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { uiStyleService } from './services/uiStyleService'
import { initPwaUpdateMonitor } from './services/pwaUpdateService'

void uiStyleService.applySaved()
initPwaUpdateMonitor()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
