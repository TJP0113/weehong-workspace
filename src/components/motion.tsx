/* Motion that answers the person's action: the highlight slides from the old choice to the new one,
   so it is clear what changed. Nothing moves on its own. */
import { useLayoutEffect, useRef, useState } from 'react';

/** A highlight pill that slides to the selected child (`.on` or aria-selected) of the returned ref.
    The container must be position: relative; the active item's own background is hidden while the pill shows. */
/** 横向可以滑的一排（分页、筛选）：还有内容藏在左 / 右边时加淡出（data-fl / data-fr），选中的那项自动滑进画面 */
export function useEdgeFade(ref: { current: HTMLElement | null }, dep: unknown, selector = '.on, [aria-selected="true"], [aria-current="page"]') {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => {
      const max = el.scrollWidth - el.clientWidth;
      el.toggleAttribute('data-fl', max > 2 && el.scrollLeft > 2);
      el.toggleAttribute('data-fr', max > 2 && el.scrollLeft < max - 2);
    };
    const a = el.querySelector<HTMLElement>(selector);
    if (a && el.scrollWidth > el.clientWidth) {
      const left = a.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      if (left < el.scrollLeft || left + a.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.max(0, left - (el.clientWidth - a.offsetWidth) / 2);
    }
    upd();
    el.addEventListener('scroll', upd, { passive: true });
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', upd); ro.disconnect(); };
  }, [dep, selector, ref]);
}

export function useSlider<T extends HTMLElement>(dep: unknown, selector = '.on, [aria-selected="true"]') {
  const ref = useRef<T>(null);
  useEdgeFade(ref, dep);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const a = el.querySelector<HTMLElement>(selector);
      if (!a) { setBox(null); return; }
      const next = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight };
      setBox((b) => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next));
    };
    measure();
    // counts and translations change widths after the first paint
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    document.fonts?.ready.then(measure).catch(() => {});
    return () => ro.disconnect();
  }, [dep, selector]);
  const pill = box ? <span className="slider" aria-hidden="true" style={{ width: box.w, height: box.h, transform: `translate(${box.x}px, ${box.y}px)` }} /> : null;
  return { ref, pill, on: !!box };
}
