/* Building blocks for the liquid-glass page layout: a hero on the blue gradient, glass stat cards,
   and a dark work zone with filter pills, pager and expandable cards with progress rings. */
import { cloneElement, Fragment, isValidElement, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/app';
import { wsTypesLabel, type Worksheet } from '../lib/types';
import { fmtDate, statusOf, inShopDays } from '../lib/utils';
import { useBackState } from '../lib/useBackState';
import { Icon } from './Icon';
import { getPrefs } from '../lib/prefs';
import { useSlider } from './motion';


/** Inner-page titles are written as two lines (<br />) but shown on one: the break becomes a gap that is
 *  empty in Chinese and a space in English / Malay, so "Rented out" + "4 machines" don't run together. */
function oneLine(t: ReactNode): ReactNode {
  if (Array.isArray(t)) return t.map((x, i) => <Fragment key={i}>{oneLine(x)}</Fragment>);
  if (isValidElement(t)) {
    if (t.type === 'br') return <span className="hbr" />;
    const kids = (t.props as { children?: ReactNode }).children;
    if (t.type === Fragment) return <>{oneLine(kids)}</>;
    return kids === undefined ? t : cloneElement(t as ReactElement<any>, undefined, oneLine(kids));
  }
  return t;
}

export function PageHero({ kicker, title, sub, actions, photo = false, art, left, side, label }: {
  kicker?: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; photo?: string | false; left?: ReactNode; side?: ReactNode; label?: string;
  /** a picture element of its own (e.g. the vehicle picked on 新建工作表) in place of `photo` */
  art?: ReactNode;
}) {
  return (
    <section className={`hero home-hero pagehero ${photo || art ? '' : 'nophoto'}`} aria-label={label}>
      <div className="hero-col">
        {kicker && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>{kicker}</div>}
        <h1 data-i18n-join="">{oneLine(title)}</h1>
        {sub && <p className="hero-sub">{sub}</p>}
        {actions && <div className="chips">{actions}</div>}
        {left}
      </div>
      {photo && <div className="hero-photo"><img src={photo} alt="" width={1280} height={487} /></div>}
      {art}
      {side && <div className="hero-col right">{side}</div>}
    </section>
  );
}

/** 英文只有 1 的时候用单数（1 vehicle，不是 1 vehicles）；其他语言、其他数字交给页面翻译 */
const SINGULAR: Record<string, string> = { 辆: 'vehicle', 张: 'sheet', 趟: 'trip', 台: 'unit', 项: 'item', 件: 'item', 天: 'day', 次: 'time' };
function UnitText({ unit, n }: { unit: string; n: ReactNode }) {
  const one = n === 1 && getPrefs().lang === 'en' && SINGULAR[unit];
  return one ? <small translate="no" style={{ fontSize: '0.85rem', fontWeight: 600, marginLeft: 3 }}>{one}</small> : <small style={{ fontSize: '0.85rem', fontWeight: 600, marginLeft: 3 }}>{unit}</small>;
}
export interface StatItem { n: ReactNode; unit?: string; label: string; /** 图表里对应的颜色（当图例用） */ swatch?: string; tone?: 'amber' | 'red' | 'green'; href?: string; onClick?: () => void; on?: boolean }
export function GlassStat({ title, items, children, label }: { title: string; items: StatItem[]; children?: ReactNode; label?: string }) {
  return (
    <section className="card" aria-label={label || title}>
      <h2>{title}</h2>
      {/* the wrapper measures the card, so the numbers go two per row whenever the card is narrow (not only on phones) */}
      <div className="bnwrap"><div className="bignums">
        {items.map((x) => {
          const inner = <><b className="num">{x.n}{x.unit && <UnitText unit={x.unit} n={x.n} />}</b><span>{x.swatch && <i className="swatch" style={{ background: x.swatch }} aria-hidden="true" />}{x.label}</span></>;
          const cls = `${x.tone || ''} ${x.on ? 'on' : ''}`;
          if (x.href) return <Link key={x.label} to={x.href} className={cls}>{inner}</Link>;
          if (x.onClick) return <button key={x.label} type="button" className={`bn ${cls}`} aria-pressed={!!x.on} onClick={x.onClick}>{inner}</button>;
          return <div key={x.label} className={cls}>{inner}</div>;
        })}
      </div></div>
      {children}
    </section>
  );
}

export function DarkZone({ bar, children, id, label }: { bar?: ReactNode; children: ReactNode; id?: string; label?: string }) {
  // 筛选和排序都在「筛选」按钮的面板里（useListFilter），列表上方只留分类、搜寻和按钮
  return (
    <section className="darkzone" id={id} aria-label={label}>
      {bar && <div className="dzbar">{bar}</div>}
      {children}
    </section>
  );
}

export function DSeg<K extends string>({ tabs, value, onChange, label }: { tabs: { k: K; l: string; n?: number; red?: boolean; icon?: string }[]; value: K; onChange: (k: K) => void; label?: string }) {
  const slide = useSlider<HTMLDivElement>(`${value}|${tabs.map((t) => t.l + (t.n ?? '')).join()}`, 'button.on');
  return (
    <div className={`dseg ${slide.on ? 'slid' : ''}`} role="tablist" aria-label={label} ref={slide.ref}>
      {slide.pill}
      {tabs.map((t) => (
        <button key={t.k} type="button" role="tab" aria-selected={value === t.k} className={value === t.k ? 'on' : ''} onClick={() => onChange(t.k)}>
          {t.icon && <Icon name={t.icon} size={14} style={{ fill: 'currentColor', marginRight: 6 }} />}{t.l}{t.n !== undefined && <span className={`num ${t.red && t.n ? 'red' : ''}`}>{t.n}</span>}
        </button>
      ))}
    </div>
  );
}

export function FSelect({ label, value, onChange, all, options }: { label: string; value: string; onChange: (v: string) => void; all: string; options: { v: string; l: string }[] }) {
  return (
    <label className="fpill"><span className="sr">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all}</option>{options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
      <Icon name="chev" size={14} />
    </label>
  );
}

export function DSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="fpill dsearch"><Icon name="search" size={16} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
  );
}

export function LimeAdd({ to, onClick, label, text = true, alt }: { to?: string; onClick?: () => void; label: string; /** 显示文字（同一排有两个新增按钮时用，免得分不清） */ text?: boolean; alt?: boolean }) {
  const icon = <><Icon name="plus" size={18} stroke={2.4} />{text && <span>{label}</span>}</>;
  const cls = `limebtn ${text ? 'txt' : ''} ${alt ? 'alt' : ''}`;
  return to ? <Link className={cls} to={to} aria-label={label} title={label}>{icon}</Link> : <button className={cls} type="button" onClick={onClick} aria-label={label} title={label}>{icon}</button>;
}

/** 手机宽度（和 CSS 的 760px 断点一致），转屏或拉宽窗口会跟着变 */
export function useIsPhone() {
  const q = '(max-width: 760px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

/** 所有列表一页 10 行 */
export const PAGE_SIZE = 10;

/** 翻页后回到列表顶端（留出上方导航列的高度） */
function scrollToList(from: HTMLElement | null) {
  const zone = from?.closest('.darkzone, .card, section') as HTMLElement | null;
  const list = (zone?.querySelector('.xrows') as HTMLElement | null) || zone;
  if (!list) return;
  const top = list.getBoundingClientRect().top + window.scrollY - 96;
  if (top < window.scrollY) window.scrollTo({ top, behavior: 'smooth' });
}

/** 分页：电脑页码在上方工具列（pager），手机放在列表底部（more）；一页 PAGE_SIZE 行 */
/** key：同一页面有几个列表时要不同。页码记在浏览记录里，打开一笔再返回还在同一页 */
export function usePaged<T>(list: T[], key = 'page') {
  const phone = useIsPhone();
  const [page, setPage] = useBackState(key, 0);
  const per = PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(list.length / per));
  const pg = Math.min(page, pages - 1);
  const shown = list.slice(pg * per, pg * per + per);
  if (phone) return { shown, pager: null, more: <Pager page={pg} pages={pages} onChange={setPage} bottom />, reset: () => setPage(0) };
  return { shown, pager: <Pager page={pg} pages={pages} onChange={setPage} />, more: null, reset: () => setPage(0) };
}
/** 页码：01 / 05 + 上一页 / 下一页；bottom = 放在列表底部（翻页后捲回列表顶端） */
export function Pager({ page, pages, onChange, bottom }: { page: number; pages: number; onChange: (p: number) => void; bottom?: boolean }) {
  // 只有一页就不显示页码，省一行
  if (pages <= 1) return null;
  const go = (p: number, e: { currentTarget: HTMLElement }) => { const el = e.currentTarget; onChange(p); if (bottom) requestAnimationFrame(() => scrollToList(el)); };
  return (
    <nav className={`pager ${bottom ? 'pager-bottom' : ''}`} aria-label="翻页">
      {bottom && <button className="dbtn" type="button" aria-label="上一页" disabled={page === 0} onClick={(e) => go(page - 1, e)}><Icon name="left" /></button>}
      <span className="pgno num" aria-current="page">{String(page + 1).padStart(2, '0')}</span><span className="kd num">/ {String(pages).padStart(2, '0')}</span>
      {!bottom && <button className="dbtn" type="button" aria-label="上一页" disabled={page === 0} onClick={(e) => go(page - 1, e)}><Icon name="left" /></button>}
      <button className="dbtn" type="button" aria-label="下一页" disabled={page >= pages - 1} onClick={(e) => go(page + 1, e)}><Icon name="right" /></button>
    </nav>
  );
}

/** 列表没有结果：说明原因；有搜索字或筛选时给「清除搜索和筛选」 */
export function NoMatch({ text, q, filtered, onClear, children }: { text: ReactNode; q?: string; filtered?: boolean; onClear?: () => void; children?: ReactNode }) {
  const what = q && filtered ? '清除搜索和筛选' : q ? '清除搜索' : filtered ? '清除筛选' : '';
  return (
    <div className="nomatch">
      <p className="kd">{text}</p>
      {(what && onClear) || children ? <div className="chips">{what && onClear && <button className="dbtn wide" type="button" onClick={onClear}>{what}</button>}{children}</div> : null}
    </div>
  );
}

export function Ring({ pct, big, small, color = '#D2F45C' }: { pct: number; big: ReactNode; small?: string; color?: string }) {
  return (
    <div className="ring" style={{ background: `conic-gradient(${color} ${Math.max(0, Math.min(100, pct))}%, rgba(255,255,255,0.1) 0)` }} role="img" aria-label={`${small || ''} ${typeof big === 'string' || typeof big === 'number' ? big : ''}`}>
      <span><b>{big}</b>{small && <small>{small}</small>}</span>
    </div>
  );
}

/** Dark card: header, chips, status line and a ring. With `to` the whole card opens that page;
    otherwise `children` (action buttons) sit along the bottom. */
export function DarkCard({ plate, title, sub, chips, dot, meta, ring, children, alert, to }: {
  plate?: string; title: ReactNode; sub?: ReactNode; chips?: ReactNode[]; dot?: string; meta?: ReactNode; ring?: ReactNode; children?: ReactNode; alert?: boolean; to?: string;
}) {
  const body = (
    <>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        {plate && <span className="dplate">{plate}</span>}
        <div className="two" style={{ flex: 1 }}><b className="ell" style={{ fontSize: '1rem' }}>{title}</b>{sub && <span className="kd ell">{sub}</span>}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div className="col" style={{ flex: 1, gap: 10 }}>
          {chips && chips.filter(Boolean).length > 0 && <div className="chips" style={{ gap: 6 }}>{chips.filter(Boolean).map((t, i) => <span key={i} className="dchip">{t}</span>)}</div>}
          {meta && <span className="kd" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{dot && <i style={{ width: 8, height: 8, borderRadius: '50%', background: dot, flex: 'none' }} />}{meta}</span>}
        </div>
        {ring}
      </div>
      {children && <div className="col dmore">{children}</div>}
    </>
  );
  return to
    ? <Link to={to} className={`gdark wscard link ${alert ? 'alert' : ''}`}>{body}</Link>
    : <article className={`gdark wscard ${alert ? 'alert' : ''}`}>{body}</article>;
}

/** Dark key/value grid used inside an expanded dark card. */
export function DGrid({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="ddl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export const PROGRESS: Record<string, number> = { pending: 0, repairing: 40, waiting_parts: 30, waiting_customer: 30, repaired: 60, clerk: 75, review: 90, closed: 100 };

export function WsCard({ w, late }: { w: Worksheet; late?: boolean }) {
  const { statuses, fields } = useApp();
  const st = statusOf(statuses, w.status);
  const pct = PROGRESS[w.status] ?? 0;
  const closed = w.status === 'closed';
  return (
    <DarkCard to={`/worksheets/${w.id}`}
      plate={w.plate || w.machineCode || '—'} title={w.model || w.no}
      sub={`${w.customer || ''} · ${closed ? `已结案 ${w.statusSince ? fmtDate(w.statusSince) : ''}` : `${st.label} · 进厂第 ${inShopDays(w, fields)} 天`}`}
      chips={[wsTypesLabel(w), w.waitingParts && !closed ? `${w.waitingParts} 项待料` : '', w.source?.kind === 'inspection' ? w.source.label.replace(/^验车服务 · /, '') : '']}
      dot={late ? 'var(--red)' : `var(--${st.tone})`} meta={`${st.label} · ${w.assigneeName || '未派工'}`}
      ring={<Ring pct={pct} big={`${pct}%`} small="进度" />} alert={late}
    />
  );
}
