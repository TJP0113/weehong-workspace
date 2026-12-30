/* The one slide-out panel every list opens.
   Computer: slides in from the right. Phone (≤760px): rises from the bottom to 3/4 of the screen,
   and can be dragged down to close. Esc, the × button and a tap outside also close it. */
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { useOverlay } from '../lib/overlays';

export interface SheetProps {
  /** Read out by screen readers, e.g. "工作表 JS-2026-0142". */
  label: string;
  /** Small outlined tag above the title (plate, order no.). */
  badge?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  /** Status chips under the title. */
  chips?: ReactNode;
  children?: ReactNode;
  /** Actions pinned to the bottom of the panel. */
  foot?: ReactNode;
  onClose: () => void;
  /** Wider panel on a computer (forms with several columns). */
  wide?: boolean;
  /** Computer only: the panel stays beside the list without dimming it, so the list can be used while it is open (filters).
      On a phone it is a normal bottom sheet. */
  docked?: boolean;
}

const LEAVE_MS = 200;
const phone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;

export function Sheet({ label, badge, title, sub, chips, children, foot, onClose, wide, docked }: SheetProps) {
  const [dock] = useState(() => !!docked && !phone());
  const [leaving, setLeaving] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(typeof document !== 'undefined' ? document.activeElement : null);

  const close = () => {
    if (leaving) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { onClose(); return; }
    setLeaving(true);
    setTimeout(onClose, LEAVE_MS);
  };

  // 返回键关侧栏、Tab 不跑到后面、后面不捲动；停在旁边的筛选面板（docked）不算，页面照样可以用
  useOverlay(box, close, !dock);
  useEffect(() => {
    closeBtn.current?.focus({ preventScroll: true });
    // Esc closes a dialog opened from the sheet first, not the sheet under it
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.overlay')) close(); };
    window.addEventListener('keydown', k);
    // the page behind stays where it is (a docked panel leaves the page usable: the page makes room for it instead)
    if (dock) document.body.classList.add('fdock');
    const back = dock ? opener.current : null;
    return () => {
      window.removeEventListener('keydown', k);
      if (dock) document.body.classList.remove('fdock');
      if (back instanceof HTMLElement) back.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // phone: drag the handle / header down to close
  const down = (e: PointerEvent) => { if (!phone()) return; start.current = e.clientY; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => { if (start.current !== null) setDrag(Math.max(0, e.clientY - start.current)); };
  const up = () => {
    if (start.current === null) return;
    start.current = null;
    if (drag > 110) close();
    setDrag(0);
  };

  return createPortal(
    <div className={`qov ${dock ? 'docked' : ''} ${leaving ? 'out' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <aside ref={box} tabIndex={-1} className={`qsheet ${wide ? 'wide' : ''} ${drag ? 'dragging' : ''}`} role="dialog" aria-modal={!dock} aria-label={label} style={drag ? { transform: `translateY(${drag}px)` } : undefined}>
        <div className="qtop" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="qgrab" aria-hidden="true" />
          <div className="qhead">
            <div className="col" style={{ gap: 6, minWidth: 0 }}>
              {badge && <span><span className="dplate">{badge}</span></span>}
              <b className="qtitle">{title}</b>
              {sub && <span className="kd">{sub}</span>}
            </div>
            <button ref={closeBtn} className="iconbtn" type="button" aria-label="关闭" onClick={close} onPointerDown={(e) => e.stopPropagation()}><Icon name="x" /></button>
          </div>
          {chips && <div className="chips" style={{ gap: 6 }}>{chips}</div>}
        </div>
        <div className="qbody">{children}</div>
        {foot && <div className="qfoot">{foot}</div>}
      </aside>
    </div>,
    document.body,
  );
}

/** Label / value line inside a sheet. */
export const SheetRow = ({ k, children }: { k: ReactNode; children: ReactNode }) => <div className="qrow"><span>{k}</span><span>{children}</span></div>;

/** Step-by-step progress bar (done steps white, current lime, red when it needs attention). */
export function Steps({ labels, cur, red }: { labels: string[]; cur: number; red?: boolean }) {
  return (
    <div className={`qflow ${red ? 'red' : ''}`} style={{ gridTemplateColumns: `repeat(${labels.length}, 1fr)` }} aria-label={`流程 ${Math.min(cur + 1, labels.length)} / ${labels.length}`}>
      {labels.map((l, i) => <div key={i} className={i < cur ? 'done' : i === cur ? 'cur' : ''}><i /><span>{l}</span></div>)}
    </div>
  );
}
