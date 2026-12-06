import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { uiStyleService } from './services/uiStyleService'
import { AutoSyncRoot } from './components/AutoSyncRoot'

void uiStyleService.applySaved()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AutoSyncRoot>
      <App />
    </AutoSyncRoot>
  </StrictMode>,
)
