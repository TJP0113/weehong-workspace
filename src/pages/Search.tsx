import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PageHero } from '../components/glass';
import { Loading, Pill } from '../components/ui';
import { useApp } from '../lib/app';
import { renewOnly, stageLabel, stageOf } from '../lib/inspection';
import { prefix, useCollection } from '../lib/store';
import { plateAlt, qPartsByCode, qPartsByName, qWords, upperPrefix } from '../lib/queries';
import type { FleetCar } from '../lib/fleet';
import { customerPhone, qCustomersByCode, qCustomersByName } from '../lib/customers';
import { customerHref } from '../components/CustomerLink';
import type { Customer, Inspection, Machine, Part, Tone, Trip, Worksheet } from '../lib/types';
import { fmtDate, includesAny, statusOf } from '../lib/utils';
import { M_STATUS } from './Rentals';

interface Hit { title: string; sub: string; status: string; tone: Tone; href: string }

export default function Search() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  useEffect(() => { setQ(params.get('q') || ''); }, [params]);
  const { statuses, can } = useApp();
  const term = params.get('q') || '';
  // ask the server for matches that start with what was typed, at most 10 per kind — never whole collections
  const t = term.trim();
  const on = t.length >= 1 ? 1 : 0;
  const n = 10;
  const wsPlate = useCollection<Worksheet>(on ? 'worksheets' : null, { where: upperPrefix('plate', t), orderBy: ['plate', 'asc'], limit: n });
  const wsNo = useCollection<Worksheet>(on ? 'worksheets' : null, { where: upperPrefix('no', t), orderBy: ['no', 'asc'], limit: n });
  const wsCust = useCollection<Worksheet>(on ? 'worksheets' : null, { where: prefix('customerLower', t), orderBy: ['customerLower', 'asc'], limit: n });
  const insp = useCollection<Inspection>(on ? 'inspections' : null, { where: upperPrefix('plate', t), orderBy: ['plate', 'asc'], limit: n });
  const machines = useCollection<Machine>(on ? 'machines' : null);
  const trips = useCollection<Trip>(on ? 'trips' : null, { orderBy: ['date', 'desc'], limit: 100 });
  const pName = useCollection<Part>(on ? 'parts' : null, qPartsByName(t, n));
  const pCode = useCollection<Part>(on ? 'parts' : null, qPartsByCode(t, n));
  const cName = useCollection<Customer>(on ? 'customers' : null, qCustomersByName(t, n));
  const cCode = useCollection<Customer>(on ? 'customers' : null, qCustomersByCode(t, 5));
  // 车牌另一种写法（JTA1182 ↔ JTA 1182）
  const alt = on ? plateAlt(t) : '';
  const wsAlt = useCollection<Worksheet>(alt ? 'worksheets' : null, { where: upperPrefix('plate', alt), orderBy: ['plate', 'asc'], limit: n });
  const inspAlt = useCollection<Inspection>(alt ? 'inspections' : null, { where: upperPrefix('plate', alt), orderBy: ['plate', 'asc'], limit: n });
  // 名字、车牌里的任何一段（PRISE → ENTERPRISE、6889 → JWA 6889）：用搜索关键字查
  const wq = on ? qWords(t, 20) : null;
  const cWord = useCollection<Customer>(wq ? 'customers' : null, wq || {});
  const pWord = useCollection<Part>(wq ? 'parts' : null, wq || {});
  const fWord = useCollection<FleetCar>(wq ? 'inspFleet' : null, wq || {});
  const fPlate = useCollection<FleetCar>(on ? 'inspFleet' : null, { where: upperPrefix('plate', alt || t), orderBy: ['plate', 'asc'], limit: n });
  const wsWord = useCollection<Worksheet>(wq ? 'worksheets' : null, wq || {});
  const inspWord = useCollection<Inspection>(wq ? 'inspections' : null, wq || {});
  const uniq = <X extends { id: string }>(...l: (X[] | null)[]) => (l.every(Boolean) ? [...new Map((l as X[][]).flat().map((x) => [x.id, x])).values()] : null);
  const opt = <X,>(l: X[] | null, need: unknown) => (need ? l : []);
  const ws = uniq(wsPlate, wsNo, wsCust, opt(wsAlt, alt), opt(wsWord, wq));
  const insps = uniq(insp, opt(inspAlt, alt), opt(inspWord, wq));
  const parts = uniq(pName, pCode, opt(pWord, wq));
  const custs = uniq(cName, cCode, opt(cWord, wq));
  const fleet = uniq(fPlate, opt(fWord, wq));
  const ready = ws && insps && machines && trips && parts && custs && fleet;
  const groups: { name: string; items: Hit[] }[] = ready && term.trim() ? [
    { name: '顾客', items: custs.filter((c) => c.active !== false && includesAny([c.name, c.code, customerPhone(c)], term)).map((c) => ({ title: c.name, sub: [c.code, customerPhone(c)].filter(Boolean).join(' · ') || 'AutoCount 顾客', status: '顾客', tone: 'grey' as Tone, href: customerHref(c.name) })) },
    { name: '工作表', items: ws.filter((w) => includesAny([w.no, w.plate, w.customer, w.model, w.serial], term)).map((w) => { const s = statusOf(statuses, w.status); return { title: `${w.no} · ${w.plate || w.model || ''}`, sub: `${w.customer || ''} · ${fmtDate(w.createdAt)}${w.assigneeName ? ` · ${w.assigneeName}` : ''}`, status: s.label, tone: s.tone, href: `/worksheets/${w.id}` }; }) },
    { name: '验车服务', items: insps.filter((i) => includesAny([i.plate, i.customer, i.phone], term)).map((i) => ({ title: renewOnly(i) ? `${i.plate} · 更新保险 / 路税` : `${i.plate} · 第 ${i.attempt || 1} 次验车`, sub: renewOnly(i) ? i.customer : `${i.customer} · ${i.date ? `验车 ${i.date}` : i.expiry ? `到期 ${i.expiry}` : '未预约'}`, status: stageLabel(i), tone: (stageOf(i) === 'done' ? 'green' : 'blue') as Tone, href: `/inspections/${i.id}` })) },
    { name: '验车顾客名单', items: fleet.filter((c) => includesAny([c.plate, c.customer, c.phone], term)).map((c) => ({ title: `${c.plate} · ${c.customer || '—'}`, sub: `验车到期 ${fmtDate(c.expiry)}${c.phone ? ` · ${c.phone}` : ''}`, status: '验车名单', tone: 'grey' as Tone, href: `/inspections?view=fleet&car=${encodeURIComponent(c.id)}` })) },
    { name: '机械', items: !can('rent.view') ? [] : machines.filter((m) => includesAny([m.code, m.name, m.serial, m.client], term)).map((m) => ({ title: `${m.code} · ${m.name}`, sub: `${m.kind}${m.client ? ` · ${m.client}` : ''}`, status: M_STATUS[m.status][0], tone: M_STATUS[m.status][1], href: `/rentals/${m.code}` })) },
    { name: '交通运输', items: trips.filter((t) => includesAny([t.no, t.title, t.driverName, ...t.stops.map((s) => `${s.place} ${s.task}`)], term)).map((t) => ({ title: `${t.no} · ${t.title}`, sub: `${t.driverName || '未指派'} · ${fmtDate(t.date)}`, status: { planned: '待出发', active: '进行中', done: '已完成', cancelled: '已取消' }[t.status], tone: (t.status === 'done' ? 'green' : t.status === 'active' ? 'blue' : 'grey') as Tone, href: `/transport?trip=${encodeURIComponent(t.id)}` })) },
    { name: '零件', items: parts.filter((p) => includesAny([p.code, p.name], term)).map((p) => ({ title: `${p.name}`, sub: [p.category, p.unit].filter(Boolean).join(' · ') || '零件', status: '零件', tone: 'grey' as Tone, href: `/parts?part=${encodeURIComponent(p.id)}` })) },
  ].filter((g) => g.items.length) : [];
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  return (
    <>
      <PageHero label="搜索" photo={false} title={<>全局<br />搜索</>} />
      <form className="col" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); setParams({ q }); }}>
        <label className="searchbox" style={{ maxWidth: 'none', height: 60, border: '1.5px solid var(--accent)' }}>
          <Icon name="search" size={20} />
          <input autoFocus={!term} type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="全局搜索" style={{ fontSize: '1.2rem', fontWeight: 600 }} placeholder="车牌、机械代号、工作表号、顾客、零件" />
          {term && ready && <span className="small muted">{total} 个结果</span>}
        </label>
        <span className="small muted">打名字、车牌、编号里的任何一段都可以，例如车牌、机械代号、工作表号、顾客公司、AutoCount 顾客编号、零件名称、验车名单</span>
      </form>
      {!ready ? <Loading /> : !term.trim() ? null : total === 0 ? <div className="empty">找不到「{term}」</div> : groups.map((g) => (
        <section key={g.name} className="card" style={{ gap: 8 }}>
          <h2>{g.name} <span className="muted" style={{ fontWeight: 400 }}>{g.items.length}</span></h2>
          {g.items.slice(0, 20).map((it, i) => (
            <Link key={i} to={it.href} className="sub hitrow" style={{ minHeight: 56, textDecoration: 'none' }}>
              <span className="two"><b className="ell">{it.title}</b><span className="ell">{it.sub}</span></span>
              <Pill tone={it.tone}>{it.status}</Pill>
              <Icon name="right" />
            </Link>
          ))}
        </section>
      ))}
    </>
  );
}
