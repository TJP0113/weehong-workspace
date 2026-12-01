/* useState that is remembered on the current browser history entry, so pressing back (or the
   top-left back arrow) returns to the same tab / filter the page was left on. */
import { useCallback, useState } from 'react';

type Ui = Record<string, unknown>;
const read = (key: string): unknown => ((window.history.state as { ui?: Ui } | null)?.ui || {})[key];

export function useBackState<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { const s = read(key); return s === undefined ? init : (s as T); });
  const set = useCallback((next: T) => {
    setV(next);
    // keep react-router's own fields (usr, key, idx) and add ours beside them
    const st = (window.history.state || {}) as { ui?: Ui };
    window.history.replaceState({ ...st, ui: { ...(st.ui || {}), [key]: next } }, '');
  }, [key]);
  return [v, set];
}
