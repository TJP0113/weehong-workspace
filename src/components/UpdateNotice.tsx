/* Bottom pop-up: a new version of the system has been deployed, press Refresh to load it. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon } from './Icon';

const EVERY = 3 * 60 * 1000; // background check
const MIN_GAP = 60 * 1000; // checks on focus / page change at most once a minute

export function UpdateNotice() {
  const [latest, setLatest] = useState<string | null>(null);
  const [later, setLater] = useState<string | null>(null); // version the person chose to refresh later
  const last = useRef(0);
  const loc = useLocation();

  const check = async (force = false) => {
    if (!import.meta.env.PROD || !navigator.onLine) return;
    if (!force && Date.now() - last.current < MIN_GAP) return;
    last.current = Date.now();
    try {
      const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const { id } = await r.json();
      if (id && id !== __BUILD_ID__) setLatest(id);
    } catch { /* offline or blocked: try again next time */ }
  };

  useEffect(() => {
    check(true);
    const t = setInterval(() => check(true), EVERY);
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    window.addEventListener('online', onShow);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); window.removeEventListener('online', onShow); };
  }, []);
  useEffect(() => { check(); }, [loc.pathname]);

  const show = !!latest && latest !== later;
  // sit above a page's floating action bar (worksheet next step) instead of covering it
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    if (!show) return;
    const place = () => {
      const bar = document.querySelector<HTMLElement>('.actionbar');
      setLift(bar ? Math.max(0, window.innerHeight - bar.getBoundingClientRect().top) : 0);
    };
    place();
    const t = setInterval(place, 800);
    window.addEventListener('resize', place);
    return () => { clearInterval(t); window.removeEventListener('resize', place); };
  }, [show, loc.pathname]);

  if (!show) return null;
  return (
    <div className="updbar noprint" role="status" aria-live="polite" style={lift ? { bottom: lift + 12 } : undefined}>
      <span className="updicon" aria-hidden="true"><Icon name="sync" size={18} stroke={2.2} /></span>
      <span className="col" style={{ gap: 1, minWidth: 0 }}><b>系统有更新</b><span className="small">刷新后就是最新版本，没保存的输入会不见</span></span>
      <button className="btn ghost sm" type="button" onClick={() => setLater(latest)}>稍后</button>
      <button className="btn sm" type="button" onClick={() => window.location.reload()}>刷新</button>
    </div>
  );
}
