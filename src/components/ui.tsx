import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useReadErrors } from '../lib/store';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { friendlyError } from '../lib/friendlyError';
import { useOverlay } from '../lib/overlays';
import { Sheet } from './Sheet';
import type { SortState } from '../lib/useSort';
import type { StatusDef, Tone } from '../lib/types';
import { TONES } from '../lib/utils';
import { getPrefs } from '../lib/prefs';

/* ---------- pills ---------- */
export function Pill({ tone = 'grey', children }: { tone?: Tone; children: ReactNode }) {
  const t = TONES[tone];
  return <span className="pill" style={{ background: t.bg, color: t.ink }}><i style={{ background: t.ink }} />{children}</span>;
}
export const StatusPill = ({ s }: { s: StatusDef }) => <Pill tone={s.tone}>{s.label}</Pill>;

/* ---------- stat cards ---------- */
export function Stat({ n, label, tone, href }: { n: ReactNode; label: string; tone?: 'amber' | 'red'; href?: string }) {
  const inner = <><b>{n}</b><span>{label}</span></>;
  return href ? <a className={`stat ${tone || ''}`} href={href}>{inner}</a> : <div className={`stat ${tone || ''}`}>{inner}</div>;
}

/* ---------- collapse / expand button for a card ----------
   Put  as the first child of a .card; the next child is its header row and stays visible.
   The choice is remembered per page type and card, so e.g. 零件清单 stays folded on every worksheet. */
const FOLD_KEY = 'weehong-folds';
function readFolds(): Record<string, boolean> { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '{}'); } catch { return {}; } }
export function Fold({ id }: { id?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [folded, setFolded] = useState(false);
  const [label, setLabel] = useState('');
  const key = useRef('');
  useLayoutEffect(() => {
    const card = ref.current?.parentElement;
    if (!card) return;
    const name = id || card.getAttribute('aria-label') || card.querySelector('h2')?.textContent?.replace(/[（(]\d+[)）]|\d+/g, '').trim() || '';
    key.current = `${location.pathname.split('/')[1] || 'home'}:${name}`;
    setLabel(name);
    const f = !!readFolds()[key.current];
    setFolded(f);
    card.toggleAttribute('data-folded', f);
  }, [id]);
  const toggle = () => {
    const f = !folded;
    setFolded(f);
    ref.current?.parentElement?.toggleAttribute('data-folded', f);
    const all = readFolds();
    if (f) all[key.current] = true; else delete all[key.current];
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(all)); } catch { /* ignore */ }
  };
  return (
    <button ref={ref} className="fold noprint" type="button" aria-expanded={!folded} aria-label={`${folded ? '展开' : '收起'}${label}`} title={folded ? '展开' : '收起'} onClick={toggle}>
      <Icon name={folded ? 'plus' : 'minus'} size={16} stroke={2.2} />
    </button>
  );
}

/* ---------- expandable one-line list ---------- */
/** Rows that open the slide-out sheet with more detail (formerly expanded in place). */
export function ExpandList<T extends { id: string }>({ rows, cols, head, summary, detail, empty, initialOpen, sheet, foot, sortKeys, sort, onSort }: {
  rows: T[]; cols: string; head: ReactNode[]; summary: (r: T) => ReactNode; detail: (r: T) => ReactNode; empty?: ReactNode; initialOpen?: string;
  /** Title of the sheet for a row. */
  sheet: (r: T) => { title: ReactNode; sub?: ReactNode; badge?: ReactNode; chips?: ReactNode; label: string };
  foot?: (r: T) => ReactNode;
  /** sort key for each header (undefined = not sortable), with the page's useSort state */
  sortKeys?: (string | undefined)[];
  sort?: SortState | null;
  onSort?: (k: string) => void;
}) {
  const [open, setOpen] = useState<string | undefined>(initialOpen);
  const cur = rows.find((r) => r.id === open);
  if (!rows.length) return <>{empty ?? <Empty title="没有资料" />}</>;
  return (
    <div role="list">
      <div className="lhead" aria-hidden={onSort ? undefined : true} style={{ gridTemplateColumns: `${cols} 24px` }}>
        {head.map((h, i) => {
          const k = sortKeys?.[i];
          const on = !!sort && !!k && sort.k === k;
          return <span key={i}>{k && onSort ? <button type="button" className={`xsort ${on ? 'on' : ''}`} onClick={() => onSort(k)} title="按这一栏排序，再按一次反过来">{h}<Icon name={on ? (sort!.dir === 'asc' ? 'up' : 'down') : 'sort'} size={12} stroke={on ? 2.6 : 2} /></button> : h}</span>;
        })}
        <span />
      </div>
      {rows.map((r) => (
        <div key={r.id} className={`lrow ${open === r.id ? 'open' : ''}`} role="listitem">
          <button className="lsum" type="button" aria-haspopup="dialog" onClick={() => setOpen(r.id)} style={{ gridTemplateColumns: `${cols} 24px` }}>
            {summary(r)}
            <span className="chev"><Icon name="right" size={16} /></span>
          </button>
        </div>
      ))}
      {cur && (() => { const h = sheet(cur); return <Sheet {...h} onClose={() => setOpen(undefined)} foot={foot?.(cur)}>{detail(cur)}</Sheet>; })()}
    </div>
  );
}

export function Two({ a, b, strong = true }: { a: ReactNode; b?: ReactNode; strong?: boolean }) {
  return <span className="two"><span className="ell" style={{ fontWeight: strong ? 600 : 400 }}>{a}</span>{b !== undefined && <span className="ell">{b}</span>}</span>;
}

/* ---------- empty / loading / banners ---------- */
export function Empty({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return <div className="empty"><Icon name="ws" size={32} stroke={1.5} /><b style={{ color: 'var(--ink)' }}>{title}</b>{sub && <span>{sub}</span>}{action}</div>;
}
/** Placeholder while data loads. If a read has failed it says so instead of shimmering for ever. */
export function Loading({ page = false }: { n?: number; page?: boolean }) {
  const failed = useReadErrors().length > 0;
  if (failed) return <p className="small" role="status" style={{ margin: 0, color: 'var(--red-ink)' }}>资料读不到，原因和重试按钮在页面上方。</p>;
  // a turning wheel in the middle of the space the content will take; it fades in after a moment, so data that
  // is already on the phone shows without a flash
  return (
    <div className={`loader ${page ? 'page' : ''}`} role="status" aria-live="polite">
      <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
        <circle className="ld-track" cx="24" cy="24" r="19" />
        <circle className="ld-arc" cx="24" cy="24" r="19" />
        <g className="ld-hub">{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={24 + 7 * Math.cos((a * Math.PI) / 180)} cy={24 + 7 * Math.sin((a * Math.PI) / 180)} r="1.8" />)}</g>
      </svg>
      <span>正在载入…</span>
    </div>
  );
}
export function Banner({ tone, title, children, action }: { tone: 'amber' | 'red' | 'blue'; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`banner ${tone}`} role={tone === 'blue' ? 'status' : 'alert'}>
      <Icon name={tone === 'blue' ? 'bell' : 'warn'} size={20} stroke={2} style={{ marginTop: 2 }} />
      <div style={{ flex: 1 }}>{title && <b style={{ display: 'block', marginBottom: 2 }}>{title}</b>}{children}</div>
      {action}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)}><span /></button>;
}

/* ---------- dialogs + toasts ---------- */
interface ConfirmOpts { title: string; body?: ReactNode; ok?: string; cancel?: string; danger?: boolean }
interface Toast { id: number; text: string; undo?: () => void; tone: 'ok' | 'error' | 'info' }
interface UiCtx {
  toast: (text: string, undo?: () => void, tone?: 'ok' | 'error' | 'info') => void;
  confirm: (o: ConfirmOpts) => Promise<boolean>;
}
const Ctx = createContext<UiCtx>(null as any);
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dlg, setDlg] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const seq = useRef(0);
  const toast = useCallback((text: string, undo?: () => void, tone?: 'ok' | 'error' | 'info') => {
    const id = ++seq.current;
    // 旧的呼叫没有写 tone：文字讲到失败、没有网络等就当作提醒
    const t0 = tone || (/失败|没有完成|没有网络|不能|不可以|读不到|出错/.test(text) ? 'error' : 'ok');
    // 一次只显示一则：新的通知取代旧的，不往上叠
    setToasts([{ id, text, undo, tone: t0 }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 6000 : t0 === 'error' ? 7000 : 3500);
  }, []);
  // 任何操作出错（例如没有权限、断网时保存）都要说出来，不能按了没反应
  useEffect(() => {
    const onErr = (ev: PromiseRejectionEvent) => {
      const e: any = ev.reason;
      if (/dynamically imported module|Importing a module script failed/i.test(String(e?.message || ''))) return; // 换版本时由页面自己处理
      toast(friendlyError(e), undefined, 'error');
    };
    window.addEventListener('unhandledrejection', onErr);
    return () => window.removeEventListener('unhandledrejection', onErr);
  }, [toast]);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDlg({ ...o, resolve })), []);
  const close = (v: boolean) => { dlg?.resolve(v); setDlg(null); };
  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div className={`toast ${t.tone}`} key={t.id} role={t.tone === 'error' ? 'alert' : 'status'}>
            {t.tone === 'error' ? <Icon name="warn" size={18} stroke={2.2} style={{ color: '#FFB020', flex: 'none' }} /> : <Icon name="check" size={18} stroke={2.5} style={{ color: 'var(--green)', flex: 'none' }} />}
            <span>{t.text}</span>
            {t.undo && <button type="button" onClick={() => { t.undo!(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>撤销</button>}
          </div>
        ))}
      </div>
      {dlg && (
        <Modal title={dlg.title} onClose={() => close(false)}>
          {dlg.body && <div className="muted" style={{ lineHeight: 1.6 }}>{dlg.body}</div>}
          {/* 删除之类不能随手按错的：一打开先选中「取消」，按 Enter 不会直接删 */}
          <div className="dlgfoot">
            <button className="btn ghost" type="button" onClick={() => close(false)} autoFocus={!!dlg.danger}>{dlg.cancel || '取消'}</button>
            <button className={`btn ${dlg.danger ? 'danger' : ''}`} type="button" onClick={() => close(true)} autoFocus={!dlg.danger}>{dlg.ok || '确认'}</button>
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  );
}

/** 会保存资料的按钮：按下后锁住，直到做完（连按两下不会做两次）；失败时说明原因并可以再按。
    busyText 是进行中的文字，null = 不换字（例如按下后先跳出确认框的按钮）。 */
export function ActButton({ onClick, disabled, children, busyText = '保存中…', ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onClick: () => unknown; busyText?: string | null }) {
  const { toast } = useUi();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (lock.current) return;
    lock.current = true;
    try {
      const r = onClick();
      if (r && typeof (r as Promise<unknown>).then === 'function') { setBusy(true); await r; }
    } catch (e) { toast(friendlyError(e), undefined, 'error'); } finally { lock.current = false; setBusy(false); }
  };
  return <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy || undefined} onClick={run}>{busy && busyText ? busyText : children}</button>;
}

/** 按钮还不能按的原因：写在按钮旁边，不用猜 */
export const Missing = ({ list }: { list: string[] }) => <span className="missing" role="status">{list.length > 0 && <>还没填：{list.map((x, i) => <span key={x}>{i > 0 && (getPrefs().lang === 'zh' ? '、' : ', ')}<span>{x}</span></span>)}</>}</span>;

/** guard：有填过内容时，点外面、按 ×、Esc 或返回键会先问要不要放弃（「取消」按钮直接关）。
    里面的栏位本来就会马上保存的弹窗传 guard={false}；只是搜索用的输入框加 data-nodirty。 */
export function Modal({ title, sub, onClose, children, wide, guard = true, changed = false, locked = false }: {
  title: string; sub?: string; onClose: () => void; children: ReactNode; wide?: boolean;
  /** false = 里面的改动会马上保存，关掉时不用问 */
  guard?: boolean;
  /** 不是打字、而是按按钮改的内容（例如删掉一个单位）也算还没保存 */
  changed?: boolean;
  /** 正在处理，暂时不能关 */
  locked?: boolean;
}) {
  // rendered on <body> so a dialog opened from inside a glass card is not trapped by the card's blur layer
  const { confirm } = useUi();
  const ov = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const asking = useRef(false);
  const touched = (e: { target: EventTarget }) => {
    const t = e.target as HTMLElement;
    if (guard && box.current?.contains(t) && !t.closest('[data-nodirty]') && (t as HTMLInputElement).type !== 'search') dirty.current = true;
  };
  // 用按钮选的（服务、维修员、图片…）也算填过
  const picked = (e: { target: EventTarget }) => { if ((e.target as HTMLElement).closest('[aria-pressed], [aria-checked]')) touched(e); };
  /** 可以关就关；有填过的先问 */
  const tryClose = (): boolean => {
    if (locked) return false;
    if (!guard || !(dirty.current || changed)) { onClose(); return true; }
    if (!asking.current) {
      asking.current = true;
      void confirm({ title: '放弃刚才填的内容？', body: '这些内容还没有保存，关掉后不会保留。', ok: '放弃', cancel: '继续填写', danger: true }).then((ok) => { asking.current = false; if (ok) onClose(); });
    }
    return false;
  };
  const closeRef = useRef(tryClose);
  closeRef.current = tryClose;
  useOverlay(box, () => closeRef.current());
  useEffect(() => {
    // Esc closes the top-most dialog only
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('.overlay');
      if (all[all.length - 1] === ov.current) { e.stopImmediatePropagation(); closeRef.current(); }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);
  return createPortal(
    <div ref={ov} className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) tryClose(); }}>
      <div ref={box} className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onInput={touched} onChange={touched} onClick={picked}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
          <div className="col" style={{ gap: 4 }}><h2>{title}</h2>{sub && <span className="k">{sub}</span>}</div>
          <button className="iconbtn" type="button" aria-label="关闭" onClick={tryClose}><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
