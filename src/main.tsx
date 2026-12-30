import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppProvider } from './lib/app';
import { registerSW } from './lib/notify';
import { applyPrefs, getPrefs } from './lib/prefs';
import { UiProvider } from './components/ui';
import { PageError } from './components/PageError';
import { installCaps } from './lib/caps';
import './styles.css';
import { loadDict, startAutoTranslate } from './lib/autoTranslate';
import { installIosViewportFix } from './lib/iosViewport';

applyPrefs();
installCaps();
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyPrefs());
startAutoTranslate();
installIosViewportFix();
if (import.meta.env.PROD) registerSW().catch(() => {});

// iPhone Safari ignores user-scalable=no, so two-finger zoom is stopped here; the photo viewer and the print preview keep it.
const keepZoom = (e: Event) => (e.target as Element | null)?.closest?.('.pview, .jsp-view');
document.addEventListener('gesturestart', (e) => { if (!keepZoom(e)) e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && !keepZoom(e)) e.preventDefault(); }, { passive: false });

// 英文 / 马来文：先等翻译表（单独一个文件，和主程式同时下载），画面才不会先闪一下中文；最多等 4 秒
const ready = getPrefs().lang === 'zh' ? Promise.resolve() : Promise.race([loadDict().catch(() => undefined), new Promise<void>((r) => { setTimeout(r, 4000); })]);
void ready.then(() => createRoot(document.getElementById('root')!).render(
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
));
