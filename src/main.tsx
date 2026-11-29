import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { resetLocalDatabaseOnce } from './db/database'
import { logTechnicalDiagnostic, normalizeUiError } from './services/uiMessages'
import { registerSW } from 'virtual:pwa-register'

// iOS keeps an installed PWA suspended in memory, so it would keep running the old bundle: look for a new version
// whenever the app comes back to the foreground. With registerType 'autoUpdate' the page reloads once it is active.
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void registration.update();
    });
  },
});

const rootElement = document.getElementById('root')!;

void resetLocalDatabaseOnce().then(() => {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}).catch(cause => {
  logTechnicalDiagnostic('local-database-startup', cause);
  rootElement.textContent = normalizeUiError('local-startup', cause);
});
