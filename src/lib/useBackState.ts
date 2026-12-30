/* useState that is remembered on the current browser history entry, so pressing back (or the
   top-left back arrow) returns to the same tab / filter the page was left on. */
import { useCallback, useState } from 'react';

type Ui = Record<string, unknown>;

// 同一页只是改网址参数（例如 ?view=fleet）时，router 会换掉整份 state：把记住的分页、搜索带过去
if (typeof window !== 'undefined') {
  const replace = window.history.replaceState.bind(window.history);
  window.history.replaceState = (state, title, url) => {
    const old = (window.history.state || {}) as { idx?: unknown; ui?: Ui };
    const s = state as { idx?: unknown; ui?: Ui } | null;
    const same = !url || new URL(url, window.location.href).pathname === window.location.pathname;
    replace(s && old.ui && !('ui' in s) && s.idx === old.idx && same ? { ...s, ui: old.ui } : state, title, url);
  };
}
const read = (key: string): unknown => ((window.history.state as { ui?: Ui } | null)?.ui || {})[key];

/** 最近写过的那一份。弹窗打开时浏览记录会多一格，关掉后把这一份带回原来那一格 */
let last: { idx: unknown; ui: Ui } | null = null;
export function keepUi() {
  const st = (window.history.state || {}) as { idx?: unknown; ui?: Ui };
  if (last && st.idx === last.idx && st.ui !== last.ui) window.history.replaceState({ ...st, ui: last.ui }, '');
}

export function useBackState<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { const s = read(key); return s === undefined ? init : (s as T); });
  const set = useCallback((next: T) => {
    setV(next);
    // keep react-router's own fields (usr, key, idx) and add ours beside them
    const st = (window.history.state || {}) as { idx?: unknown; ui?: Ui };
    last = { idx: st.idx, ui: { ...(st.ui || {}), [key]: next } };
    window.history.replaceState({ ...st, ui: last.ui }, '');
  }, [key]);
  return [v, set];
}
