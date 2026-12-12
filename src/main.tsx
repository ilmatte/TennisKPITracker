import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { resetLocalDatabaseOnce } from './db/database'
import { logTechnicalDiagnostic, normalizeUiError } from './services/uiMessages'
import { registerSW } from 'virtual:pwa-register'
import { shareTokenFromHash } from './features/shares/shareState'
import EnvironmentBanner from './config/EnvironmentBanner'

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

// A public share link (`/#share=<token>`) opens only the read-only viewer: no local database, no family, no sync, so a
// visitor without the app leaves nothing behind on the device.
const publicShareToken = shareTokenFromHash(window.location.hash);
// Loaded on demand, so the app's own stylesheet order does not change.
if (publicShareToken) {
  void import('./PublicShareEntry').then(({ PublicShareApp }) => {
    createRoot(rootElement).render(
      <StrictMode>
        <EnvironmentBanner />
        <PublicShareApp token={publicShareToken} />
      </StrictMode>,
    );
  }).catch(cause => {
    logTechnicalDiagnostic('public-share-startup', cause);
    rootElement.textContent = 'Impossibile aprire la condivisione. Controlla la connessione e riprova.';
  });
} else void resetLocalDatabaseOnce().then(() => {
  createRoot(rootElement).render(
    <StrictMode>
      <EnvironmentBanner />
      <App />
    </StrictMode>,
  )
}).catch(cause => {
  logTechnicalDiagnostic('local-database-startup', cause);
  rootElement.textContent = normalizeUiError('local-startup', cause);
});
