import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppProvider } from './lib/app';
import { registerSW } from './lib/notify';
import { applyPrefs } from './lib/prefs';
import { UiProvider } from './components/ui';
import { PageError } from './components/PageError';
import { installCaps } from './lib/caps';
import './styles.css';
import { startAutoTranslate } from './lib/autoTranslate';
import { installIosViewportFix } from './lib/iosViewport';

applyPrefs();
installCaps();
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyPrefs());
startAutoTranslate();
installIosViewportFix();
if (import.meta.env.PROD) registerSW().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageError root>
    <BrowserRouter>
      <AppProvider>
        <UiProvider>
          <App />
        </UiProvider>
      </AppProvider>
    </BrowserRouter>
    </PageError>
  </StrictMode>,
);
