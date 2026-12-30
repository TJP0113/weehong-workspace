/* 弹窗、侧栏和「还没保存的表单」共用的一套：
   1. 手机的返回键（或返回手势）先关掉最上面的弹窗，不会离开整页；
   2. 打开时把键盘焦点放进去，Tab 不会跑到后面的页面，关掉后回到原来的按钮；
   3. 打开期间后面的页面不会捲动。

   做法：有弹窗打开时，在浏览记录上多放一格（同一个网址，state.ov = true）。按返回只会退掉这一格，
   这时关掉最上面的弹窗；用别的方式关掉弹窗时，再自己把这一格退掉。
   在弹窗里按连结去别页时，新的一页直接盖掉这一格，返回时不会多按一次。 */
import { useEffect, useRef, type RefObject } from 'react';
import { keepUi } from './useBackState';

interface Layer { back: () => boolean | void }
const stack: Layer[] = [];
/** 多放的那一格还在最上面：记住当时的 idx（react-router 每换一页就加 1） */
let mark: { idx: unknown } | null = null;
let ignore = 0;
let timer = 0;
let waiting: (() => void) | null = null;

const st = () => (window.history.state || {}) as Record<string, unknown>;
const onMark = () => !!mark && st().idx === mark.idx;

function sync() {
  timer = 0;
  if (stack.length) {
    if (!onMark()) { window.history.pushState({ ...st(), ov: true }, ''); mark = { idx: st().idx }; }
  } else if (mark) {
    const here = onMark();
    mark = null;
    if (here) { ignore += 1; window.history.back(); }
  }
}
// 等这一轮画面更新完才整理：一个弹窗关掉、另一个马上打开时不用来回
const later = () => { if (!timer) timer = window.setTimeout(sync, 0); };

function onPop() {
  if (!st().ov) keepUi(); // 弹窗打开期间改过的分页、筛选，带回原来那一格
  if (ignore) { ignore -= 1; waiting?.(); waiting = null; return; }
  if (st().ov) {
    // 停在多放的那一格，但弹窗已经不在（例如换页后再返回）：直接再退一格
    if (stack.length) mark = { idx: st().idx }; else window.history.back();
    return;
  }
  mark = null;
  const top = stack.pop();
  if (!top) return;
  if (top.back() === false) stack.push(top);
  later();
}

if (typeof window !== 'undefined') {
  // 重新整理后弹窗不在了，不要留着记号
  if (st().ov) window.history.replaceState({ ...st(), ov: undefined }, '');
  window.addEventListener('popstate', onPop);
  const push = window.history.pushState.bind(window.history);
  window.history.pushState = (state, title, url) => {
    if (onMark() && st().ov && (state as Record<string, unknown> | null)?.idx !== mark!.idx) { mark = null; window.history.replaceState(state, title, url); } else push(state, title, url);
  };
}

/** back() 传回 false = 还不能关（例如要先问有没有保存） */
export function addLayer(layer: Layer): () => void {
  stack.push(layer);
  later();
  return () => { const i = stack.indexOf(layer); if (i >= 0) stack.splice(i, 1); later(); };
}

/** 要换到别页（nav replace）之前先退掉多放的那一格，返回时才不会多按一次 */
export function leaveOverlays(): Promise<void> {
  stack.length = 0;
  if (timer) { clearTimeout(timer); timer = 0; }
  const here = onMark();
  mark = null;
  if (!here) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); resolve(); };
    const t = window.setTimeout(() => { waiting = null; resolve(); }, 400); // 浏览器没有回应时也不要卡住
    waiting = done;
    ignore += 1;
    window.history.back();
  });
}

/* ---------- 后面的页面不捲动（可以叠很多层） ---------- */
let locks = 0;
let before = '';
export function lockScroll(): () => void {
  // 要锁在 html：全站 html 有 overflow-x: clip，锁在 body 上不会生效
  const root = document.documentElement;
  if (locks === 0) { before = root.style.overflow; root.style.overflow = 'hidden'; }
  locks += 1;
  let on = true;
  return () => { if (!on) return; on = false; locks -= 1; if (locks === 0) root.style.overflow = before; };
}

/* ---------- 键盘焦点留在弹窗里 ---------- */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const visible = (el: HTMLElement) => el.tabIndex >= 0 && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);

function trapTab(e: KeyboardEvent, box: HTMLElement) {
  if (e.key !== 'Tab') return;
  const els = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
  if (!els.length) { e.preventDefault(); box.focus(); return; }
  const first = els[0], last = els[els.length - 1], cur = document.activeElement as HTMLElement | null;
  if (!cur || !box.contains(cur)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); } else if (e.shiftKey && (cur === first || cur === box)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
}

/** 弹窗和侧栏都用这个。onBack：按返回键时做什么，传回 false = 先不要关 */
export function useOverlay(box: RefObject<HTMLElement>, onBack: () => boolean | void, on = true) {
  const opener = useRef<Element | null>(typeof document !== 'undefined' ? document.activeElement : null);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (!on) return;
    const off = addLayer({ back: () => back.current() });
    const unlock = lockScroll();
    const el = box.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      const all = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
      if (box.current && all[all.length - 1] === box.current) trapTab(e, box.current); // 只管最上面那一层
    };
    document.addEventListener('keydown', key, true);
    const from = opener.current;
    return () => {
      off(); unlock();
      document.removeEventListener('keydown', key, true);
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
