/* Building blocks for the liquid-glass page layout: a hero on the blue gradient, glass stat cards,
   and a dark work zone with filter pills, pager and expandable cards with progress rings. */
import { cloneElement, Fragment, isValidElement, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/app';
import { wsTypesLabel, type Worksheet } from '../lib/types';
import { daysSince, fmtDate, statusOf, inShopDays } from '../lib/utils';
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
  // 手机上筛选和排序先收起来，按「筛选与排序」才展开（电脑版不受影响）
  const [open, setOpen] = useState(false);
  return (
    <section className="darkzone" id={id} aria-label={label}>
      {bar && <div className={`dzbar ${open ? 'open' : ''}`}>
        <button className="fpill dzfilt" type="button" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="sort" size={15} />{open ? '收起筛选' : '筛选与排序'}</button>
        {bar}
      </div>}
      {children}
    </section>
  );
}

export function DSeg<K extends string>({ tabs, value, onChange, label }: { tabs: { k: K; l: string; n?: number; red?: boolean }[]; value: K; onChange: (k: K) => void; label?: string }) {
  const slide = useSlider<HTMLDivElement>(`${value}|${tabs.map((t) => t.l + (t.n ?? '')).join()}`, 'button.on');
  return (
    <div className={`dseg ${slide.on ? 'slid' : ''}`} role="tablist" aria-label={label} ref={slide.ref}>
      {slide.pill}
      {tabs.map((t) => (
        <button key={t.k} type="button" role="tab" aria-selected={value === t.k} className={value === t.k ? 'on' : ''} onClick={() => onChange(t.k)}>
          {t.l}{t.n !== undefined && <span className={`num ${t.red && t.n ? 'red' : ''}`}>{t.n}</span>}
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

/** 列表底部的「再显示 N 张」：手机不用翻页，往下滑、按一下接着看 */
export function MoreButton({ left, per, unit = '项', onMore }: { left: number; per: number; unit?: string; onMore: () => void }) {
  if (left <= 0) return null;
  return <button className="morebtn" type="button" onClick={onMore}><Icon name="down" /><span>{`再显示 ${Math.min(per, left)} ${unit}`}</span><span className="kd">{`还有 ${left} ${unit}`}</span></button>;
}

/** 电脑：上方页码翻页；手机：一路往下接着显示，列表底部放「再显示」按钮（more） */
export function usePaged<T>(list: T[], per = 8, unit = '项') {
  const phone = useIsPhone();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(list.length / per));
  const pg = Math.min(page, pages - 1);
  if (phone) {
    const shown = list.slice(0, (pg + 1) * per);
    return { shown, pager: null, more: <MoreButton left={list.length - shown.length} per={per} unit={unit} onMore={() => setPage(pg + 1)} />, reset: () => setPage(0) };
  }
  return { shown: list.slice(pg * per, pg * per + per), pager: <Pager page={pg} pages={pages} onChange={setPage} />, more: null, reset: () => setPage(0) };
}
export function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  // 只有一页就不显示页码，省一行
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <span className="pgno num">{String(page + 1).padStart(2, '0')}</span><span className="kd num">/ {String(pages).padStart(2, '0')}</span>
      <button className="dbtn" type="button" aria-label="上一页" disabled={page === 0} onClick={() => onChange(page - 1)}><Icon name="left" /></button>
      <button className="dbtn" type="button" aria-label="下一页" disabled={page >= pages - 1} onClick={() => onChange(page + 1)}><Icon name="right" /></button>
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
