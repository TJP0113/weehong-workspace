import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../lib/app';
import { DEMO } from '../lib/firebase';
import { t } from '../lib/i18n';
import { listenForeground, syncPushLang } from '../lib/notify';
import { noteText } from '../lib/notifyTemplates';
import { playSound, usePrefs } from '../lib/prefs';
import { useCollection } from '../lib/store';
import type { AppNotification, Inspection, Trip, Worksheet } from '../lib/types';
import { waitingCheck } from '../lib/actions';
import { assigneesOf, isAssignedTo, roleLabel } from '../lib/types';
import { daysSince, initial, statusOf, today } from '../lib/utils';
import { Icon } from './Icon';
import { useSlider } from './motion';
import { UpdateNotice } from './UpdateNotice';
import { ReadErrorBar } from './ReadErrorBar';
import { OfflineBar } from './OfflineBar';
import { MaintBar } from './MaintBar';
import { useUi } from './ui';

export function useMyNotifications() {
  const { staff } = useApp();
  // 分开两个查询（发给我的、发给我这个角色的）再合并：数据库规则对 to == 某一个值最容易判断，
  // 用 'in' 一次查两个，有时会被规则拒绝（「没有权限读取通知」）
  const mine = useCollection<AppNotification>(staff ? 'notifications' : null, staff ? { where: [['to', '==', staff.id]], orderBy: ['createdAt', 'desc'], limit: 40 } : undefined);
  const byRole = useCollection<AppNotification>(staff ? 'notifications' : null, staff ? { where: [['to', '==', `${staff.role}@role`]], orderBy: ['createdAt', 'desc'], limit: 40 } : undefined);
  const rows = useMemo(() => (mine && byRole ? [...new Map([...mine, ...byRole].map((n) => [n.id, n])).values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 40) : undefined), [mine, byRole]);
  const unread = (rows || []).filter((n) => !(n.readBy || []).includes(staff?.id || ''));
  return { rows, unread };
}

export function useOpenWorksheets() {
  return useCollection<Worksheet>('worksheets', { where: [['status', '!=', 'closed']] });
}

export function Layout({ children }: { children: ReactNode }) {
  const { staff, role, statuses, general, signOut, can } = useApp();
  const [prefs] = usePrefs();
  const nav = useNavigate();
  const { toast } = useUi();
  const [q, setQ] = useState('');
  const loc = useLocation();
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => { menuRef.current?.removeAttribute('open'); }, [loc.pathname]);
  const slide = useSlider<HTMLElement>(`${loc.pathname}|${prefs.lang}`, '.tab.on');
  // phones: the nav scrolls sideways, so bring the current page's tab into view
  useEffect(() => {
    const nav = slide.ref.current;
    const a = nav?.querySelector<HTMLElement>('.tab.on');
    if (!nav || !a || nav.scrollWidth <= nav.clientWidth) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    nav.scrollTo({ left: a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
  }, [loc.pathname, slide.ref]);
  const open = useOpenWorksheets();
  const insp = useCollection<Inspection>('inspections', { where: [['date', '==', today()]] });
  const trips = useCollection<Trip>('trips', { where: [['date', '==', today()]] });
  const { rows: noteRows, unread } = useMyNotifications();

  const counts = useMemo(() => {
    const ws = open || [];
    const mine = ws.filter((w) => (statusOf(statuses, w.status).owner === role && (role !== 'mechanic' || !assigneesOf(w).length || isAssignedTo(w, staff?.id)) && !(role === 'clerk' && waitingCheck(w)))
      || (waitingCheck(w) && role !== 'clerk' && can('ws.check'))
      || (role === 'admin' && statusOf(statuses, w.status).owner === 'mechanic' && isAssignedTo(w, staff?.id))).length;
    return {
      home: mine,
      board: 0,
      insp: (insp || []).filter((i) => i.result === 'booked').length,
      route: (trips || []).filter((x) => x.status !== 'done').length,
    };
  }, [open, insp, trips, role, statuses, staff?.id, can]);

  // sound + toast when a new notification arrives while the system is open
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!noteRows) return;
    if (seen.current !== null && unread.length > seen.current) {
      playSound();
      toast((unread[0] && noteText(unread[0], prefs.lang).title) || '有新通知');
    }
    seen.current = unread.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread.length, noteRows === null]);
  useEffect(() => { listenForeground((title) => toast(title)); }, [toast]);
  useEffect(() => { if (staff?.id) syncPushLang(staff.id); }, [staff?.id, prefs.lang]);

  const items: { to: string; label: string; n?: number; red?: boolean; icon: string }[] = [
    { to: '/', label: '我的工作', n: counts.home, red: true, icon: 'home' },
    // the board is for the people who run the floor (default 管理员 and 文员; see 设置 · 人员与权限)
    ...(can('board.view') ? [{ to: '/board', label: '看板', n: counts.board, red: true, icon: 'board' }] : []),
    { to: '/worksheets', label: '工作表', icon: 'ws' },
    { to: '/inspections', label: '验车', n: counts.insp, icon: 'insp' },
    ...(can('rent.view') ? [{ to: '/rentals', label: '租赁', icon: 'rent' }] : []),
    { to: '/customers', label: '顾客', icon: 'user' },
    { to: '/transport', label: '运输', n: counts.route, icon: 'route' },
    { to: '/calendar', label: '日历', icon: 'cal' },
    { to: '/parts', label: '货仓', icon: 'parts' },
  ];
  // 手机：底部放前 4 个，其余收进「更多」
  const primary = items.slice(0, 4);
  const extra = items.slice(4);
  // 设置、搜索结果、顾客详情这些不在导航里的页面，算在「更多」底下，免得底部导航一项都没亮
  const primaryOn = primary.some((it) => (it.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(it.to)));
  const extraOn = !primaryOn;
  const extraN = extra.reduce((n, it) => n + (it.n || 0), 0);
  const [more, setMore] = useState(false);
  const [sOpen, setSOpen] = useState(false);
  const qRef = useRef<HTMLInputElement>(null);
  useEffect(() => setMore(false), [loc.pathname]);

  return (
    <div className="shell" data-lang={prefs.lang}>
      <div className="bgphoto" aria-hidden="true" />
      <header className={`topnav noprint ${sOpen ? 'searching' : ''}`}>
        <Link to="/" className="brand" aria-label={`${general.companyName} · 我的工作`}>
          <img className="logo-dark" src="/logo-white.png" alt="WEE HONG" />
          <img className="logo-light" src="/logo-color.png" alt="WEE HONG" />
        </Link>
        <nav aria-label="主导航" className={`tabs ${slide.on ? 'slid' : ''}`} ref={slide.ref}>
          {slide.pill}
          {items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => `tab ${isActive ? 'on' : ''}`}>
              {t(it.label)}
              {!!it.n && <span className={`count ${it.red ? 'red' : ''}`}>{it.n}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="tools">
          <form className={`searchbox ${sOpen ? 'open' : ''}`} role="search" onSubmit={(e) => { e.preventDefault(); nav(`/search?q=${encodeURIComponent(q)}`); }}>
            <button type="button" className="sbtoggle" aria-label={t('搜索')} aria-expanded={sOpen} onClick={() => { setSOpen(true); qRef.current?.focus(); }}><Icon name="search" /></button>
            <input ref={qRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setSOpen(true)}
              onBlur={() => { if (!q.trim()) setSOpen(false); }} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); setSOpen(false); qRef.current?.blur(); } }}
              placeholder="搜索车牌、工作表号、顾客" aria-label={t('搜索')} />
          </form>
          <Link className="iconbtn" to="/#notifications" aria-label={`通知，${unread.length} 项未读`}>
            <Icon name="bell" />{unread.length > 0 && <span className="badge">{unread.length}</span>}
          </Link>
          <details className="usermenu" ref={menuRef}>
            <summary aria-label={`${staff?.name || ''} · 账号`}><span className="avatar notranslate sm me-avatar">{initial(staff?.name)}</span></summary>
            <div className="menu">
              <div className="two"><b className="ell">{staff?.name}</b><span>{t(roleLabel(role || ''))}{DEMO ? ' · 示范' : ''}</span></div>
              <Link className="btn ghost sm" to="/settings"><Icon name="set" />{t('设置')}</Link>
              <Link className="btn ghost sm" to="/settings/display"><Icon name="moon" />{t('显示与语言')}</Link>
              <button className="btn ghost sm" type="button" onClick={() => signOut()}><Icon name="logout" />{t('退出登录')}</button>
            </div>
          </details>
        </div>
      </header>
      {/* keyed by page so each page change gets one short fade; filters inside a page don't */}
      <MaintBar />
      <OfflineBar />
      <ReadErrorBar />
      <main className="main" key={loc.pathname}>{children}</main>
      <UpdateNotice />
      <nav className="bottomnav noprint" aria-label="手机导航">
        {primary.map((it) => (
          <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => `bn ${isActive ? 'on' : ''}`}>
            <span className="bi"><Icon name={it.icon as any} />{!!it.n && <span className={`count ${it.red ? 'red' : ''}`}>{it.n}</span>}</span>
            <span className="bl">{t(it.label)}</span>
          </NavLink>
        ))}
        <button type="button" className={`bn ${extraOn || more ? 'on' : ''}`} aria-expanded={more} aria-controls="bn-more" onClick={() => setMore(!more)}>
          <span className="bi"><Icon name="menu" />{extraN > 0 && <span className="count">{extraN}</span>}</span>
          <span className="bl">{t('更多')}</span>
        </button>
        {more && (
          <div id="bn-more" className="bnmore" role="menu">
            {extra.map((it) => (
              <NavLink key={it.to} to={it.to} role="menuitem" className={({ isActive }) => `bnm ${isActive ? 'on' : ''}`}>
                <Icon name={it.icon as any} /><span>{t(it.label)}</span>{!!it.n && <span className="count">{it.n}</span>}
              </NavLink>
            ))}
          </div>
        )}
      </nav>
    </div>
  );
}
