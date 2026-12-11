/* 照片全屏查看：点缩图在本页放大，不跳到新分页。
   左右滑或按两侧箭头换张，往下滑、按 ×、Esc 或手机的返回键关闭；点两下放大到 2 倍，可以拖着看细节。 */
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export interface ViewerPhoto { url: string; alt?: string; caption?: string }

export function PhotoViewer({ photos, start = 0, onClose }: { photos: ViewerPhoto[]; start?: number; onClose: () => void }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), photos.length - 1));
  const [zoom, setZoom] = useState(false);
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const p0 = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastTap = useRef(0);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const pushed = useRef(false);
  const n = photos.length;
  const go = (d: number) => { if (n < 2) return; setZoom(false); setI((x) => (x + d + n) % n); };

  // 手机的返回键 / 返回手势关掉照片，而不是离开这一页
  const close = () => { if (pushed.current) { pushed.current = false; window.history.back(); } else onClose(); };
  useEffect(() => {
    window.history.pushState({ ...(window.history.state || {}), photoViewer: true }, '');
    pushed.current = true;
    const pop = () => { pushed.current = false; onClose(); };
    window.addEventListener('popstate', pop);
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', k, true);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus({ preventScroll: true });
    const back = opener.current;
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('keydown', k, true);
      document.body.style.overflow = overflow;
      if (back instanceof HTMLElement) back.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const down = (e: PointerEvent) => {
    if (zoom) return;
    p0.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!p0.current) return;
    const x = e.clientX - p0.current.x, y = e.clientY - p0.current.y;
    if (Math.abs(x) > Math.abs(y)) { setDx(x); setDy(0); } else { setDy(Math.max(0, y)); setDx(0); }
  };
  const up = () => {
    if (!p0.current) return;
    p0.current = null;
    if (dx < -60) go(1);
    else if (dx > 60) go(-1);
    else if (dy > 110) { close(); return; }
    setDx(0); setDy(0);
  };
  // 点两下放大 / 还原（电脑上是双击）
  const tap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) { setZoom((z) => !z); lastTap.current = 0; } else lastTap.current = now;
  };

  const p = photos[i];
  if (!p) return null;
  return createPortal(
    <div className="pview" role="dialog" aria-modal="true" aria-label={`照片 ${i + 1} / ${n}`} style={dy ? { background: `rgba(4, 10, 20, ${Math.max(0.4, 1 - dy / 500)})` } : undefined}>
      <div className="pv-top">
        <span className="pv-count num">{n > 1 ? `${i + 1} / ${n}` : ''}</span>
        <a className="pv-btn" href={p.url} target="_blank" rel="noreferrer" aria-label="打开原图" title="打开原图"><Icon name="ext" size={20} /></a>
        <button ref={closeBtn} className="pv-btn" type="button" aria-label="关闭" onClick={close}><Icon name="x" size={22} stroke={2.2} /></button>
      </div>
      <div className={`pv-stage ${zoom ? 'zoomed' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={tap}>
        <img key={p.url} src={p.url} alt={p.alt || '照片'} draggable={false}
          style={zoom ? undefined : { transform: `translate(${dx}px, ${dy}px) scale(${dy ? Math.max(0.8, 1 - dy / 900) : 1})`, transition: dx || dy ? 'none' : undefined }} />
      </div>
      {p.caption && <p className="pv-cap">{p.caption}</p>}
      {n > 1 && <>
        <button className="pv-btn pv-prev" type="button" aria-label="上一张" onClick={() => go(-1)}><Icon name="left" size={22} /></button>
        <button className="pv-btn pv-next" type="button" aria-label="下一张" onClick={() => go(1)}><Icon name="right" size={22} /></button>
      </>}
    </div>,
    document.body,
  );
}
