/* 顾客页面：一个顾客的维修历史、车辆、验车和租赁。
   按顾客名字找（系统里的工作表、验车、租赁都存名字；从顾客搜索框选的名字和 AutoCount 一样）。
   维修历史分页载入，每次 20 张，不会一次读完老顾客几百张工作表。 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { DarkZone, DSeg, GlassStat } from '../components/glass';
import { Icon } from '../components/Icon';
import { CopyBtn } from '../components/CopyBtn';
import { Dot, Rows } from '../components/Rows';
import { ActButton, Empty, Loading, Modal, useUi } from '../components/ui';
import { leaveOverlays } from '../lib/overlays';
import { useWsSort, WsRows } from '../components/WsRows';
import { useApp } from '../lib/app';
import { customerPhone, findCustomer } from '../lib/customers';
import { expiryLeft, stageLabel, stageOf, STAGES, waLink } from '../lib/inspection';
import { plateKey, type FleetCar } from '../lib/fleet';
import { store, useCollection, useCount, useDoc } from '../lib/store';
import { useBackState } from '../lib/useBackState';
import { useSort } from '../lib/useSort';
import type { Customer, Inspection, RentalOrder, Tone, Worksheet } from '../lib/types';
import { fmtDate, now } from '../lib/utils';
import { ORDER_STEPS } from './Rentals';
import { WalkinEditDialog, walkinId, type Walkin } from '../components/WalkinEdit';
import { customerHref } from '../components/CustomerLink';

const PAGE = 20;
type Tab = 'ws' | 'cars' | 'insp' | 'rent';

interface Car { id: string; plate: string; model: string; last: string; n: number; expiry: string; machine: boolean }

export default function CustomerDetail() {
  const [params] = useSearchParams();
  const name = (params.get('n') || '').trim();
  // 同一个顾客名的几种写法（前后多了空格的旧资料）一起找
  const raw = params.get('raw') || '';
  const names = [...new Set([name, raw, `${name} `, ` ${name}`].filter((x) => x.trim()))];
  const nav = useNavigate();
  const { statuses, can, role } = useApp();
  // the AutoCount record, if this name is in the index (walk-in customers are not)
  const [found, setFound] = useState<Customer | null | undefined>(undefined);
  useEffect(() => { let live = true; setFound(undefined); findCustomer(name).then((c) => live && setFound(c)); return () => { live = false; }; }, [name]);
  // then follow that one record live, so a WhatsApp number saved here shows straight away
  const liveDoc = useDoc<Customer>(found ? `customers/${found.id}` : null);
  const cust = found ? liveDoc || found : found;
  const [tab, setTab] = useBackState<Tab>('cust.tab', 'ws');
  // 不在 AutoCount 的顾客：本系统自己存的电话
  const walkin = useDoc<Walkin>(found === null && name ? `walkins/${walkinId(name)}` : null);
  const [editing, setEditing] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [name]);

  // Records are found by AutoCount code when this customer has one (so a customer renamed in AutoCount keeps its
  // history) and by name otherwise (walk-ins, or records saved before codes were kept).
  const ready = cust !== undefined;
  const code = cust?.code || '';
  const eq = (f: string, v: string) => [[f, '==', v]] as [string, '==', string][];
  const nByCode = useCount(ready && code ? 'worksheets' : null, { where: eq('customerCode', code) });
  const wsKey: [string, string] | null = !ready || (code && nByCode === null) ? null : code && nByCode ? ['customerCode', code] : ['customer', name];
  const wsWhere: [string, any, any][] = !wsKey ? [] : wsKey[0] === 'customer' ? [['customer', 'in', names]] : eq(wsKey[0], wsKey[1]);
  const ws = useCollection<Worksheet>(wsKey ? 'worksheets' : null, { where: wsWhere, orderBy: ['createdAt', 'desc'], limit });
  const wsTotal = useCount(wsKey ? 'worksheets' : null, { where: wsWhere });
  const open = statuses.filter((s) => s.key !== 'closed').map((s) => s.key).slice(0, 30);
  const inShop = useCount(wsKey && open.length ? 'worksheets' : null, { where: [...wsWhere, ['status', 'in', open]] });
  // the shorter lists: both ways, merged
  const both = <T extends { id: string }>(a: T[] | null, b: T[] | null) => (a && (b || !code) ? [...new Map([...a, ...(b || [])].map((x) => [x.id, x])).values()] : null);
  const newest = <T extends { createdAt?: string }>(l: T[] | null) => l && [...l].sort((x, y) => ((x.createdAt || '') < (y.createdAt || '') ? 1 : -1));
  const inspN = useCollection<Inspection>(name ? 'inspections' : null, { where: [['customer', 'in', names]], orderBy: ['createdAt', 'desc'], limit: 50 });
  const inspC = useCollection<Inspection>(code ? 'inspections' : null, { where: eq('customerCode', code), orderBy: ['createdAt', 'desc'], limit: 50 });
  const insp = newest(both(inspN, inspC));
  const fleetN = useCollection<FleetCar>(name ? 'inspFleet' : null, { where: [['customer', 'in', names]], limit: 200 });
  const fleetC = useCollection<FleetCar>(code ? 'inspFleet' : null, { where: eq('customerCode', code), limit: 200 });
  const fleet = both(fleetN, fleetC);
  const rentN = useCollection<RentalOrder>(name ? 'rentalOrders' : null, { where: [['client', 'in', names]], orderBy: ['createdAt', 'desc'], limit: 50 });
  const rentC = useCollection<RentalOrder>(code ? 'rentalOrders' : null, { where: eq('customerCode', code), orderBy: ['createdAt', 'desc'], limit: 50 });
  const rent = newest(both(rentN, rentC));

  const wsSort = useWsSort('customer-ws');
  const cars = useMemo(() => {
    const m = new Map<string, Car>();
    const key = (p: string) => plateKey(p);
    (ws || []).forEach((w) => {
      const p = w.plate || w.machineCode || '';
      if (!p) return;
      const r = m.get(key(p));
      if (r) { r.n += 1; if (w.createdAt > r.last) r.last = w.createdAt; if (!r.model && w.model) r.model = w.model; }
      else m.set(key(p), { id: key(p), plate: p, model: w.model || '', last: w.createdAt, n: 1, expiry: '', machine: !w.plate && !!w.machineCode });
    });
    (fleet || []).forEach((f) => {
      const r = m.get(key(f.plate));
      if (r) { r.expiry = f.expiry; if (!r.model) r.model = f.model || ''; }
      else m.set(key(f.plate), { id: key(f.plate), plate: f.plate, model: f.model || '', last: '', n: 0, expiry: f.expiry, machine: false });
    });
    return [...m.values()];
  }, [ws, fleet]);
  const carSort = useSort<Car>('customer-cars', [
    { k: 'last', l: '最近进厂', v: (c) => c.last, dir: 'desc' },
    { k: 'plate', l: '车牌 / 代号', v: (c) => c.plate },
    { k: 'n', l: '工作表数', v: (c) => c.n, dir: 'desc' },
    { k: 'expiry', l: '验车到期日', v: (c) => c.expiry },
  ]);
  const inspSort = useSort<Inspection>('customer-insp', [
    { k: 'created', l: '登记日期', v: (i) => i.createdAt, dir: 'desc' },
    { k: 'plate', l: '车牌', v: (i) => i.plate },
    { k: 'date', l: '验车日期', v: (i) => i.date, dir: 'desc' },
    { k: 'expiry', l: '验车到期日', v: (i) => i.expiry },
  ]);
  const rentSort = useSort<RentalOrder>('customer-rent', [
    { k: 'created', l: '订单日期', v: (o) => o.createdAt, dir: 'desc' },
    { k: 'start', l: '租期开始', v: (o) => o.start, dir: 'desc' },
    { k: 'machine', l: '机械', v: (o) => o.machineCode },
  ]);

  if (!name) return <Empty title="没有指定顾客" action={<Link className="btn ghost sm" to="/customers">回到顾客</Link>} />;
  const phone = customerPhone(cust) || (cust === null ? (walkin?.phone || '').trim() : '');
  const activeInsp = (insp || []).filter((i) => stageOf(i) !== 'done').length;
  const sorter = tab === 'ws' ? wsSort : tab === 'cars' ? carSort : tab === 'insp' ? inspSort : rentSort;
  const hasMore = !!ws && wsTotal !== null && ws.length < wsTotal;

  return (
    <>
      {editing && <WalkinEditDialog name={name} names={names} walkin={walkin || null} cust={cust} onClose={() => setEditing(false)}
        onRenamed={async (to) => { setEditing(false); await leaveOverlays(); nav(customerHref(to), { replace: true }); }}
        onDeleted={async () => { setEditing(false); await leaveOverlays(); nav('/customers', { replace: true }); }} />}
      <div className="wshead">
        <BackButton fallback="/customers" />
        <span className="gchip">顾客</span>
        {cust === undefined ? null : cust ? <span className="gchip dark cphead">AutoCount · <span className="num">{cust.code || '—'}</span><CopyBtn text={cust.code} what="顾客编号" /></span> : <span className="gchip">不在 AutoCount 顾客名单</span>}
        {cust && cust.active === false && <span className="gchip">AutoCount 已停用</span>}
      </div>
      <section className="hero home-hero nophoto" aria-label="顾客概要">
        <div className="hero-col">
          <h1 className="cphero" style={{ fontSize: 'clamp(2rem, 6vw, 3.4rem)', lineHeight: 1.05, wordBreak: 'break-word' }}><CopyBtn text={name} what="顾客名称" />{name}</h1>
          <div className="chips">
            {cust === null
              ? <div className="infochip"><span>WhatsApp（本系统）</span><b className="num">{walkin?.phone || '—'}<CopyBtn text={walkin?.phone} what="电话" /></b></div>
              : <div className="infochip"><span>AutoCount 电话</span><b className="num">{cust?.phone || '—'}<CopyBtn text={cust?.phone} what="电话" /></b></div>}
            {cust?.phoneOwn && <div className="infochip"><span>WhatsApp（本系统）</span><b className="num">{cust.phoneOwn}<CopyBtn text={cust.phoneOwn} what="电话" /></b></div>}
            {phone && <a className="btn sm" href={waLink(phone, '')} target="_blank" rel="noreferrer"><Icon name="bell" />WhatsApp</a>}
            {cust && <PhoneButton c={cust} />}
            {cust !== undefined && (role === 'admin' || (cust === null && can('ws.review'))) && <button className="btn ghost sm" type="button" onClick={() => setEditing(true)}><Icon name="edit" />修改顾客资料</button>}
          </div>
        </div>
        <div className="hero-col right">
          <GlassStat title="概况" items={[
            { n: wsTotal ?? '…', unit: '张', label: '工作表', onClick: () => setTab('ws'), on: tab === 'ws' },
            { n: inShop ?? '…', unit: '张', label: '在厂中', tone: inShop ? 'amber' : undefined, onClick: () => setTab('ws') },
            { n: cars.length, unit: '辆', label: '车辆 / 机械', onClick: () => setTab('cars'), on: tab === 'cars' },
            { n: activeInsp, unit: '辆', label: '验车进行中', onClick: () => setTab('insp'), on: tab === 'insp' },
          ]} />
        </div>
      </section>

      <DarkZone label="顾客记录" bar={<>
        <DSeg value={tab} onChange={setTab} label="顾客记录" tabs={[
          { k: 'ws', l: '维修历史', n: wsTotal ?? undefined },
          { k: 'cars', l: '车辆', n: cars.length },
          { k: 'insp', l: '验车', n: (insp || []).length },
          ...(can('rent.view') ? [{ k: 'rent' as const, l: '租赁', n: (rent || []).length }] : []),
        ]} />
        {sorter.pill}
      </>}>
        {tab === 'ws' && (!ws ? <Loading /> : ws.length === 0 ? <p className="kd" style={{ margin: 0 }}>这个顾客还没有工作表</p> : (
          <>
            <WsRows rows={wsSort.apply(ws)} label="维修历史" sort={wsSort.sort} onSort={wsSort.choose} noCustomer />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span className="kd small">已显示 {ws.length}{wsTotal !== null ? ` / ${wsTotal}` : ''} 张{wsSort.sort ? '（排序只排已载入的）' : ''}</span>
              {hasMore && <button className="btn ghost sm" type="button" onClick={() => setLimit(limit + PAGE)}>再载入 {Math.min(PAGE, (wsTotal || 0) - ws.length)} 张</button>}
            </div>
          </>
        ))}
        {tab === 'cars' && (!ws || !fleet ? <Loading /> : cars.length === 0 ? <p className="kd" style={{ margin: 0 }}>还没有车辆记录</p> : (
          <>
            <Rows rows={carSort.apply(cars)} label="车辆" sort={carSort.sort} onSort={carSort.choose}
              onOpen={(c) => nav(`/search?q=${encodeURIComponent(c.plate)}`)} rowLabel={(c) => `${c.plate}，搜索这辆车的记录`}
              cols={[
                { h: '车牌 / 代号', w: '136px', m: 'main', sk: 'plate', c: (c) => <span className="dplate">{c.plate}</span> },
                { h: '车型', w: 'minmax(120px, 1.4fr)', m: 'main', cls: 'b', c: (c) => c.model || (c.machine ? '机械' : '—') },
                { h: '最近进厂', w: 'minmax(100px, 1fr)', m: 'side', cls: 'k', sk: 'last', c: (c) => <span className="num">{c.last ? fmtDate(c.last) : '—'}</span> },
                { h: '工作表', w: '80px', cls: 'k', sk: 'n', c: (c) => `${c.n} 张` },
                { h: '验车到期', w: 'minmax(100px, 1fr)', cls: 'k', sk: 'expiry', c: (c) => <span className="num">{c.expiry ? fmtDate(c.expiry) : '—'}</span> },
              ]} />
            {hasMore && <span className="kd small">车辆按已载入的 {ws.length} 张工作表和验车名单整理；载入更多维修历史会补上更早的车辆。</span>}
          </>
        ))}
        {tab === 'insp' && (!insp ? <Loading /> : insp.length === 0 ? <p className="kd" style={{ margin: 0 }}>这个顾客没有验车记录</p> : (
          <Rows rows={inspSort.apply(insp)} label="验车记录" sort={inspSort.sort} onSort={inspSort.choose}
            onOpen={(i) => nav(`/inspections/${i.id}`)} rowLabel={(i) => `${i.plate}，打开验车记录`}
            cols={[
              { h: '车牌', w: '112px', m: 'main', sk: 'plate', c: (i) => <span className="dplate">{i.plate}</span> },
              { h: '阶段', w: 'minmax(140px, 1.3fr)', m: 'main', c: (i) => { const s = stageOf(i); return <Dot tone={i.cancelled ? 'grey' : STAGES.find((x) => x.k === s)?.tone || 'grey'}>{stageLabel(i)}</Dot>; } },
              { h: '验车日期', w: 'minmax(100px, 1fr)', cls: 'k', sk: 'date', c: (i) => <span className="num">{i.date ? fmtDate(i.date) : '—'}</span> },
              { h: '结果', w: 'minmax(120px, 1fr)', cls: 'k', c: (i) => { const h = i.history || []; return h.length ? `${h.filter((x) => x.result === 'pass').length ? '通过' : '未通过'}${h.length > 1 ? ` · 验了 ${h.length} 次` : ''}` : '—'; } },
              { h: '到期日', w: 'minmax(100px, 1fr)', m: 'side', cls: 'k', sk: 'expiry', c: (i) => { const l = expiryLeft(i); return <span className={`num ${l !== null && l < 0 && stageOf(i) !== 'done' ? 'red' : ''}`}>{i.expiry ? fmtDate(i.expiry) : '—'}</span>; } },
            ]} />
        ))}
        {tab === 'rent' && (!rent ? <Loading /> : rent.length === 0 ? <p className="kd" style={{ margin: 0 }}>这个顾客没有租赁记录</p> : (
          <Rows rows={rentSort.apply(rent)} label="租赁记录" sort={rentSort.sort} onSort={rentSort.choose}
            onOpen={(o) => nav(`/rentals/${o.machineCode}`)} rowLabel={(o) => `${o.no} ${o.machineCode}，打开机械`}
            cols={[
              { h: '订单', w: '120px', m: 'main', cls: 'b', c: (o) => <span className="num">{o.no}</span> },
              { h: '机械', w: 'minmax(150px, 1.5fr)', m: 'main', sk: 'machine', c: (o) => `${o.machineCode} · ${o.machineName}` },
              { h: '租期', w: 'minmax(170px, 1.4fr)', cls: 'k', sk: 'start', c: (o) => <span className="num">{fmtDate(o.start)} → {fmtDate(o.end)}</span> },
              { h: '进度', w: 'minmax(110px, 1fr)', m: 'side', c: (o) => <Dot tone={(o.cancelled ? 'grey' : o.step > 3 ? 'green' : 'blue') as Tone}>{o.cancelled ? '已取消' : o.step > 3 ? '已完成' : ORDER_STEPS[o.step - 1] || '—'}</Dot> },
            ]} />
        ))}
      </DarkZone>
    </>
  );
}

/** Add or change the WhatsApp number kept in this system (AutoCount's own phone is never changed here). */
function PhoneButton({ c }: { c: Customer }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(c.phoneOwn || '');
  const save = async (val: string) => {
    await store.update(`customers/${c.id}`, { phoneOwn: val.trim(), phoneOwnBy: staff?.name || '', phoneOwnAt: now() });
    toast(val.trim() ? '已保存 WhatsApp 电话' : '已清除，改用 AutoCount 的电话');
    setOpen(false);
  };
  return (
    <>
      <button className="btn ghost sm" type="button" onClick={() => { setV(c.phoneOwn || ''); setOpen(true); }}><Icon name="edit" />{c.phoneOwn ? '改 WhatsApp 电话' : '补 WhatsApp 电话'}</button>
      {open && (
        <Modal title="WhatsApp 电话" sub="只存在本系统，不会改动 AutoCount。留空就用 AutoCount 的电话。" onClose={() => setOpen(false)}>
          <div className="field"><label htmlFor="cp-ph">WhatsApp 电话</label><input id="cp-ph" className="input" inputMode="tel" autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={c.phone || '例如：012-345 6789'} /></div>
          {c.phoneOwnBy && <span className="small muted">上次由 {c.phoneOwnBy} 在 {fmtDate(c.phoneOwnAt)} 修改</span>}
          <div className="dlgfoot">
            <button className="btn ghost" type="button" onClick={() => setOpen(false)}>取消</button>
            <ActButton className="btn" disabled={v.trim().length > 0 && v.replace(/\D/g, '').length < 9} onClick={() => save(v)}>保存</ActButton>
          </div>
        </Modal>
      )}
    </>
  );
}

