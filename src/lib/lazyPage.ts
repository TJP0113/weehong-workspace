/* A page loaded on first use. After a new version is deployed the old page files are gone, so a tab that
   was left open can fail to load one: then the page reloads itself once to pick up the new version. */
import { lazy, type ComponentType } from 'react';

const FLAG = 'weehong-chunk-reload';

export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const m = await load();
      try { sessionStorage.removeItem(FLAG); } catch { /* ignore */ }
      return m;
    } catch (e) {
      let tried = false;
      try { tried = sessionStorage.getItem(FLAG) === '1'; sessionStorage.setItem(FLAG, '1'); } catch { /* ignore */ }
      if (!tried && navigator.onLine) { location.reload(); return new Promise<never>(() => {}); }
      throw e;
    }
  });
}
