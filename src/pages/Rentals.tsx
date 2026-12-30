import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DateInput } from '../components/DateInput';
import { DarkZone, DSearch, DSeg, GlassStat, LimeAdd, NoMatch, PageHero, usePaged } from '../components/glass';
import { Dot, Rows } from '../components/Rows';
import { Sheet, SheetRow, Steps } from '../components/Sheet';
import { useSort, type SortState } from '../lib/useSort';
import { ActButton, Loading, Missing, Modal, useUi } from '../components/ui';
import { nextNo } from '../lib/actions';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { loadDict, tr } from '../lib/autoTranslate';
import { notifyT } from '../lib/notify';
import { store, useCollection, useDoc } from '../lib/store';
import { CustomerInput } from '../components/CustomerInput';
import { customerCodeOf } from '../lib/customers';
import { RATE_LABEL, type Machine, type RentRate, type RentalOrder, type Staff, type Tone } from '../lib/types';
import { daysBetween, fmtDate, fmtMD, includesAny, now, today } from '../lib/utils';
import { useListFilter } from '../lib/useListFilter';
import { AutoCountBanner } from '../components/AutoCountBanner';
import { AcImportDialog, ImportUndoButton } from '../components/AcImportDialog';
import { LegacyRentalImport } from '../components/LegacyRentalImport';

export const M_STATUS: Record<string, [string, Tone]> = { rented: ['在出租', 'blue'], idle: ['在闲置', 'grey'], repair: ['在维修', 'amber'] };

/** a machine kind as typed in Chinese and as shown in English / Malay, so searching "Excavator" finds 挖掘机 */
const kindNames = (k?: string) => (k ? [k, tr(k, 'en'), tr(k, 'ms')] : []);

export default function Rentals() {
  const { can, role } = useApp();
  const [importing, setImporting] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const imports = useDoc<{ legacyRental?: { at: string } }>('settings/imports');
  const machines = useCollection<Machine>('machines', { orderBy: ['code', 'asc'] });
  const orders = useCollection<RentalOrder>('rentalOrders', { where: [['step', '<=', 3]] });
  const [view, setView] = useBackState<'machines' | 'orders'>('rent.view', 'machines');
  const [q, setQ] = useBackState('rent.q', '');
  const [oq, setOq] = useBackState('rent.oq', '');
  // 种类也能用英文 / 马来文找（例如 excavator）：开始搜索才下载翻译表
  const [, setDict] = useState(false);
  const typing = !!q.trim();
  useEffect(() => { if (typing) loadDict().then(() => setDict(true)).catch(() => undefined); }, [typing]);
  const [newOrder, setNewOrder] = useState(false);
  const [newMachine, setNewMachine] = useState(false);
  const all = machines || [];
  const n = (st: string) => all.filter((m) => m.status === st).length;
  const t0 = today();
  // 已过期的也要列（排最前面、标红），不然过了到期日就没有人看到
  const ending = all.filter((m) => m.status === 'rented' && m.rentEnd && daysBetween(t0, m.rentEnd) <= 7).sort((a, b) => (a.rentEnd! > b.rentEnd! ? 1 : -1));
  const over = ending.filter((m) => m.rentEnd! < t0).length;
  const list = all.filter((m) => includesAny([m.code, m.name, m.serial, m.client, ...kindNames(m.kind)], q))
    .sort((a, b) => ((a.status === 'rented' ? a.rentEnd || '9' : '9' + a.code) > (b.status === 'rented' ? b.rentEnd || '9' : '9' + b.code) ? 1 : -1));
  const mSort = useSort<Machine>('rent-machines', [
    { k: 'code', l: '代号', v: (m) => m.code },
    { k: 'name', l: '机械', v: (m) => m.name },
    { k: 'kind', l: '种类', v: (m) => m.kind },
    { k: 'status', l: '状态', v: (m) => m.status },
    { k: 'client', l: '租给 / 地点', v: (m) => m.client || m.location },
    { k: 'end', l: '到期日', v: (m) => (m.status === 'rented' ? m.rentEnd : '') },
    { k: 'service', l: '下次保养', v: (m) => m.nextMaintenance },
  ]);
  const oSort = useSort<RentalOrder>('rent-orders', [
    { k: 'start', l: '开始日期', v: (o) => o.start },
    { k: 'client', l: '顾客', v: (o) => o.client },
    { k: 'machine', l: '机械', v: (o) => o.machineCode },
    { k: 'no', l: '单号', v: (o) => o.no, dir: 'desc' },
    { k: 'step', l: '步骤', v: (o) => o.step },
  ]);
  const mf = useListFilter<Machine>('rent-machines', mSort, [
    { k: 'status', l: '状态', opts: Object.entries(M_STATUS).map(([k, [l]]) => ({ v: k, l })), test: (m, v) => m.status === v },
    { k: 'src', l: '来源', opts: [{ v: 'own', l: '本公司' }, { v: 'supplier', l: '供应商' }], test: (m, v) => m.provider === v },
  ], () => reset());
  const of = useListFilter<RentalOrder>('rent-orders', oSort, []);
  const orderList = (orders || []).filter((o) => includesAny([o.no, o.client, o.machineCode, o.machineName, o.mechanicName, o.location], oq));
  const tab = (mf.sel.status || []).length === 1 ? mf.sel.status[0] : '';
  const setTab = (v: string) => mf.setGroup('status', v ? [v] : []);
  const { shown, pager, more, reset } = usePaged(mf.apply(list), 'rent.page');
  return (
    <>
      <PageHero label="机械租赁"
        title={<span translate="no">{t('租赁')}</span>}
        actions={<>
          {can('rent.order') && <button className="btn ghost" type="button" onClick={() => setNewMachine(true)}><Icon name="plus" />新增机械</button>}
          {role === 'admin' && <button className="btn ghost hide-sm" type="button" onClick={() => setImporting(true)}><Icon name="folder" />从 Excel 导入机械</button>}
          {role === 'admin' && imports !== undefined && !imports?.legacyRental && <button className="btn ghost hide-sm" type="button" onClick={() => setLegacy(true)}><Icon name="folder" />从 Excel 导入旧租赁表</button>}
          {role === 'admin' && <span className="hide-sm"><ImportUndoButton kind="machines" /></span>}
        </>}
        left={<>
          <AutoCountBanner />
        </>}
        side={<>
          <section className="card" aria-label="已过期和 7 天内到期">
            <h2>已过期和 7 天内到期{ending.length > 0 && <span className="k" style={{ fontWeight: 500, marginLeft: 8 }}>{`${ending.length} 台`}</span>}{over > 0 && <span className="tag red" style={{ marginLeft: 8, verticalAlign: 'middle' }}>{`${over} 台过期`}</span>}</h2>
            {ending.length === 0 ? <p className="k" style={{ margin: 0 }}>没有过期或 7 天内到期的机械</p> : (
              // 固定显示 5 项，其余在框里往下滑
              <div className={`duelist ${ending.length > 5 ? 'more' : ''}`} tabIndex={ending.length > 5 ? 0 : undefined} role={ending.length > 5 ? 'region' : undefined} aria-label={ending.length > 5 ? '已过期和 7 天内到期的机械，可以往下滑' : undefined}>
                {ending.map((m) => { const d = daysBetween(t0, m.rentEnd!); return (
                  <div key={m.code} className={`duerow ${d < 0 ? 'over' : ''}`}>
                    <span className="duenum"><b className="bigone num" style={{ fontSize: '1.9rem' }}>{Math.abs(d)}</b><small>{d < 0 ? '天前过期' : d === 0 ? '今天到期' : '天后到期'}</small></span>
                    <div className="two" style={{ flex: 1, minWidth: 0 }}><b className="ell">{m.code} · {m.name}</b><span className="ell">{m.client} · {fmtMD(m.rentEnd)}</span></div>
                    {can('rent.renew') && <Link className="btn sm" to={`/rentals/${m.code}`}>续租</Link>}
                  </div>
                ); })}
              </div>
            )}
          </section>
          <GlassStat title="机队状况" items={[
            { n: n('rented'), unit: '台', label: '在出租', swatch: 'var(--fl-rented)', onClick: () => { setView('machines'); setTab('rented'); reset(); }, on: tab === 'rented' },
            { n: n('idle'), unit: '台', label: '在闲置', swatch: 'var(--fl-idle)', onClick: () => { setView('machines'); setTab('idle'); reset(); }, on: tab === 'idle' },
            { n: n('repair'), unit: '台', label: '在维修', swatch: 'var(--fl-repair)', tone: n('repair') ? 'amber' : undefined, onClick: () => { setView('machines'); setTab('repair'); reset(); }, on: tab === 'repair' },
          ]}>
            {/* 颜色经过 dataviz 检查脚本（浅色、深色各一套），上面的数字前有同色圆点当图例 */}
            <div className="fleetbar" role="img" aria-label={`在出租 ${n('rented')} 台，在闲置 ${n('idle')} 台，在维修 ${n('repair')} 台`}>{([['rented', '在出租'], ['idle', '在闲置'], ['repair', '在维修']] as const).filter(([k]) => n(k) > 0).map(([k, l]) => <i key={k} title={`${l}：${n(k)} 台`} style={{ flex: n(k), background: `var(--fl-${k})` }} />)}</div>
          </GlassStat>
        </>}
      />
      <DarkZone label="机械与订单" bar={<>
        <DSeg value={view} onChange={setView} tabs={[{ k: 'machines', l: '机械', n: all.length }, { k: 'orders', l: '租赁订单', n: (orders || []).length }, ]} />
        {view === 'machines' && <>
          <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="代号、种类、系列号码、租赁公司" />
          {mf.button(machines ? list : null)}
        </>}
        {view === 'orders' && <>
          <DSearch value={oq} onChange={setOq} placeholder="单号、顾客、机械" />
          {of.button(orders ? orderList : null)}
        </>}
        {can('rent.order') && <LimeAdd text onClick={() => setNewOrder(true)} label="新租赁订单" />}
        {view === 'machines' && pager}
        {view === 'machines' ? mf.chips : of.chips}
      </>}>
        {!machines || !orders ? <Loading /> : view === 'machines' ? (
          shown.length === 0 ? <NoMatch q={q.trim()} filtered={mf.filtered} text="没有符合的机械" onClear={() => { setQ(''); mf.clear(); reset(); }} /> : <>
            <MachineRows rows={shown} sort={mSort.sort} onSort={(k) => { mSort.choose(k); reset(); }} />{more}
          </>
        ) : (
          orders.length === 0 ? <p className="kd" style={{ margin: 0 }}>没有进行中的订单</p> : orderList.length === 0 ? <NoMatch q={oq.trim()} text="没有符合的订单" onClear={() => setOq('')} /> : (
            <OrderRows rows={of.apply(orderList)} sort={oSort.sort} onSort={oSort.choose} />
          )
        )}
      </DarkZone>
      {newOrder && <OrderDialog onClose={() => setNewOrder(false)} />}
      {legacy && machines && <LegacyRentalImport machines={machines} onClose={() => setLegacy(false)} />}
      {importing && machines && <AcImportDialog kind="machines" machines={machines} onClose={() => setImporting(false)} />}
      {newMachine && machines && <NewMachineDialog machines={machines} onClose={() => setNewMachine(false)} />}
    </>
  );
}

export const ORDER_STEPS = ['接单', '检查 + 工作表', '开单 + 运输', '在出租'];
export function OrderBar({ step }: { step: number }) {
  return (
    <ol aria-label="订单进度" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
      {ORDER_STEPS.map((l, i) => <li key={l} className="col" style={{ gap: 6 }}><span style={{ height: 4, borderRadius: 2, background: i < step ? 'var(--green)' : i === step ? 'var(--accent)' : 'var(--line)' }} /><span className="small" style={{ color: i === step ? 'var(--ink)' : 'var(--muted)', fontWeight: i === step ? 600 : 400 }}>{l}</span></li>)}
    </ol>
  );
}

/** 新租赁订单；有 order 就是修改那张订单 */
export function OrderDialog({ order, onClose }: { order?: RentalOrder; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const nav = useNavigate();
  const mechanics = useCollection<Staff>('users', { where: [['role', '==', 'mechanic'], ['active', '==', true]] });
  const idleAll = useCollection<Machine>('machines', { where: [['status', '==', 'idle']] });
  const openOrders = useCollection<RentalOrder>('rentalOrders', { where: [['step', '<=', 3]] });
  // 在闲置、但已经答应给别的订单的不能再选（和「换机」一样）
  const reserved = new Set((openOrders || []).filter((o) => o.id !== order?.id).map((o) => o.machineCode));
  const loaded = !!idleAll && !!openOrders;
  const idle = loaded ? idleAll.filter((m) => !reserved.has(m.code)).sort((a, b) => (a.code > b.code ? 1 : -1)) : [];
  // 修改时：还没检查、还没开工作表才可以换别台机械
  const lockMachine = !!order && (order.step > 1 || !!order.worksheetId);
  const [f, setF] = useState(order ? { machine: order.machineCode, client: order.client, start: order.start, end: order.end, rate: order.rate, location: order.location } : { machine: '', client: '', start: today(), end: '', rate: 'month' as RentRate, location: '' });
  const [mechs, setMechs] = useState<string[]>(order ? order.mechanics?.length ? order.mechanics : order.mechanic ? [order.mechanic] : [] : []);
  const wrongEnd = !!f.start && !!f.end && f.end < f.start;
  // 还缺什么，写在按钮旁边
  const miss = [!f.machine && '机械', !f.client.trim() && '租赁公司', !f.start && '开始日期', !f.end && '结束日期', !f.location.trim() && '地点'].filter(Boolean) as string[];
  const ok = !miss.length && !wrongEnd;
  const save = async () => {
    const picked = (mechanics || []).filter((x) => mechs.includes(x.id));
    const names = picked.map((x) => x.name).join('、');
    if (order) {
      const nm = f.machine === order.machineCode ? { code: order.machineCode, name: order.machineName } : idle.find((x) => x.code === f.machine)!;
      const old = order.mechanics?.length ? order.mechanics : order.mechanic ? [order.mechanic] : [];
      const newMechs = old.length !== mechs.length || mechs.some((x) => !old.includes(x));
      const changed = nm.code !== order.machineCode || (['client', 'start', 'end', 'rate', 'location'] as const).some((k) => f[k] !== order[k]);
      if (!changed && !newMechs) { toast('没有改动'); onClose(); return; }
      await store.update(`rentalOrders/${order.id}`, {
        client: f.client, ...(f.client !== order.client ? { customerCode: await customerCodeOf(f.client) } : {}), machineCode: nm.code, machineName: nm.name, start: f.start, end: f.end, rate: f.rate, location: f.location,
        ...(newMechs ? { mechanic: picked[0]?.id || null, mechanics: picked.map((x) => x.id), mechanicName: names || null } : {}), edited: { by: staff!.name, at: now() },
      });
      const v = { 订单号: order.no, 机械代号: nm.code, 机械名称: nm.name, 顾客: f.client, 日期: fmtDate(f.start) };
      // 检查之前：新委派的维修员收到「出租前检查」，原本的收到「有修改」；开单阶段才需要告诉文员
      if (order.step === 1) await Promise.all(picked.filter((x) => changed || !old.includes(x.id)).map((x) => notifyT(x.id, old.includes(x.id) ? 'rent.edit' : 'rent.check', v, `/rentals/${nm.code}`)));
      else if (changed) await notifyT({ role: 'clerk' }, 'rent.edit', v, `/rentals/${nm.code}`);
      toast(`已保存 ${order.no}`);
      onClose();
      if (nm.code !== order.machineCode) nav(`/rentals/${nm.code}`, { replace: true });
      return;
    }
    const m = idle.find((x) => x.code === f.machine)!;
    const no = await nextNo('RO');
    await store.add('rentalOrders', { no, client: f.client, customerCode: await customerCodeOf(f.client), machineCode: m.code, machineName: m.name, start: f.start, end: f.end, rate: f.rate, location: f.location, step: 1, mechanic: picked[0]?.id || null, mechanics: picked.map((x) => x.id), mechanicName: names || null, note: '', createdAt: now(), log: [{ step: 0, at: now(), byName: staff!.name, note: names ? `委派${names}检查 ${m.code}` : '' }] });
    const rv = { 订单号: no, 机械代号: m.code, 机械名称: m.name, 顾客: f.client, 日期: fmtDate(f.start) };
    if (picked.length) await Promise.all(picked.map((x) => notifyT(x.id, 'rent.check', rv, `/rentals/${m.code}`)));
    else await notifyT({ role: 'mechanic' }, 'rent.check', rv, `/rentals/${m.code}`);
    await notifyT({ role: 'warehouse' }, 'rent.needWs', rv, `/rentals/${m.code}`);
    toast('已建立订单，已通知维修员和货仓管理员');
    onClose();
    nav(`/rentals/${m.code}`);
  };
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <Modal title={order ? `修改订单 ${order.no}` : '新租赁订单'} sub={order ? (order.step >= 3 ? '已经开单：改了租期或顾客，记得在 AutoCount 一起改' : order.worksheetId ? '工作表已经开了：改了顾客，记得在工作表一起改' : undefined) : '接收客户订单，委派维修员检查机械'} onClose={onClose}>
      <div className="grid2">
        <div className="field"><label htmlFor="o-m">机械（在闲置）*</label><select id="o-m" className="input" disabled={!loaded || lockMachine} value={f.machine} onChange={(e) => set('machine', e.target.value)}><option value="">{loaded ? '请选择机械' : '载入中…'}</option>{order && <option value={order.machineCode}>{order.machineCode} · {order.machineName}</option>}{idle.filter((m) => m.code !== order?.machineCode).map((m) => <option key={m.code} value={m.code}>{m.code} · {m.name}</option>)}</select>{lockMachine && <span className="small muted">已经检查或开了工作表，不能换机械；要换请取消订单再重开</span>}</div>
        <div className="field"><label htmlFor="o-c">租赁公司 *</label><CustomerInput id="o-c" value={f.client} onChange={(v) => set('client', v)} /></div>
        <div className="field"><label htmlFor="o-s">开始日期 *</label><DateInput id="o-s" value={f.start} onChange={(v) => set('start', v)} /></div>
        <div className="field"><label htmlFor="o-e">结束日期 *</label><DateInput id="o-e" min={f.start || undefined} value={f.end} onChange={(v) => set('end', v)} />{wrongEnd && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>结束日期不能早过开始日期</span>}</div>
        <div className="field"><span className="lbl">租赁性质</span><div className="chips">{(Object.keys(RATE_LABEL) as RentRate[]).map((r) => <button key={r} type="button" className={`choice ${f.rate === r ? 'on' : ''}`} aria-pressed={f.rate === r} onClick={() => set('rate', r)}>{`按${RATE_LABEL[r]}`}</button>)}</div></div>
        <div className="field"><label htmlFor="o-l">地点 *</label><input id="o-l" className="input" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="客户工地地址" /></div>
        {(!order || order.step === 1) && <div className="field" style={{ gridColumn: '1 / -1' }}><span className="lbl">委派维修员检查 <span className="small muted" style={{ fontWeight: 400 }}>{order ? '可多选' : '可多选；不选就通知所有维修员'}</span></span>
          <div className="chips" role="group" aria-label="委派维修员检查，可多选">
            {(mechanics || []).map((x) => { const on = mechs.includes(x.id); return <button key={x.id} type="button" aria-pressed={on} className={`choice ${on ? 'on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setMechs(on ? mechs.filter((y) => y !== x.id) : [...mechs, x.id])}>{on && <Icon name="check" size={13} stroke={3} />}{x.name}</button>; })}
          </div>
          {!order && <span className="small muted">{mechs.length ? `会通知：${(mechanics || []).filter((x) => mechs.includes(x.id)).map((x) => x.name).join('、')}` : '会通知所有维修员'}</span>}
        </div>}
      </div>
      {loaded && !order && idle.length === 0 && <p style={{ color: 'var(--amber-ink)', margin: 0 }}>目前没有可以出租的机械（在闲置的都没有，或已经订给别的订单）</p>}
      <div className="dlgfoot">{miss.length > 0 && <Missing list={miss} />}<button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!ok} onClick={save}>{order ? '保存' : '建立订单并通知'}</ActButton></div>
    </Modal>
  );
}

/* Machines and rental orders, one row each; a row opens the sheet. */
function rentInfo(m: Machine) {
  const t0 = today();
  const rented = m.status === 'rented' && !!m.rentStart && !!m.rentEnd;
  const left = rented ? daysBetween(t0, m.rentEnd!) : 0;
  return { rented, left, soon: rented && left <= 7, st: M_STATUS[m.status] || ['—', 'grey'] as [string, Tone] };
}

function MachineRows({ rows, sort, onSort }: { rows: Machine[]; sort?: SortState | null; onSort?: (k: string) => void }) {
  const { can } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const cur = rows.find((m) => m.code === sel);
  const withId = rows.map((m) => ({ ...m, id: m.code }));
  return (
    <>
      <Rows rows={withId} label="机械" onOpen={(m) => setSel(m.code)} sort={sort} onSort={onSort} tone={(m) => { const f = rentInfo(m); return f.rented && f.left < 0 ? 'late' : f.soon ? 'warn' : ''; }} rowLabel={(m) => `${m.code} ${m.name}，查看详情`}
        cols={[
          { h: '代号', w: '104px', m: 'main', sk: 'code', c: (m) => <span className="dplate">{m.code}</span> },
          { h: '机械', w: 'minmax(140px, 1.4fr)', m: 'main', cls: 'b', sk: 'name', c: (m) => m.name },
          { h: '种类', w: 'minmax(80px, 0.8fr)', m: 'none', cls: 'k', sk: 'kind', c: (m) => m.kind || '—' },
          { h: '状态', w: 'minmax(96px, 0.8fr)', sk: 'status', c: (m) => { const f = rentInfo(m); return <Dot tone={f.st[1]}>{f.st[0]}</Dot>; } },
          { h: '租给 / 地点', w: 'minmax(140px, 1.3fr)', cls: 'k', sk: 'client', c: (m) => m.client || m.location || '公司场地' },
          { h: '到期日', w: 'minmax(110px, 0.9fr)', m: 'side', sk: 'end', c: (m) => { const f = rentInfo(m); return f.rented ? <b className={`num ${f.soon ? 'amber-t' : ''}`} title={f.left < 0 ? `过期 ${-f.left} 天` : `剩 ${f.left} 天`}>{fmtDate(m.rentEnd)}{f.left < 0 && <span className="dlate">过期</span>}</b> : <span className="kd">—</span>; } },
          { h: '来源', w: 'minmax(80px, 0.7fr)', m: 'none', cls: 'k', c: (m) => (m.provider === 'own' ? '本公司' : '供应商') },
        ]} />
      {cur && (() => {
        const f = rentInfo(cur);
        return (
          <Sheet label={`机械 ${cur.code}`} badge={cur.code} title={cur.name} sub={[cur.kind, cur.serial].filter(Boolean).join(' · ') || undefined} onClose={() => setSel(null)}
            chips={<>
              <span className="dchip">{f.st[0]}</span>
              {f.soon && <span className={`dchip ${f.left < 0 ? 'red' : 'hold'}`}>{f.left < 0 ? '已过期' : '快到期'}</span>}
              <span className="dchip">{cur.provider === 'own' ? '本公司' : `供应商${cur.supplierName ? ` · ${cur.supplierName}` : ''}`}</span>
              {cur.rate && RATE_LABEL[cur.rate] && <span className="dchip">{`按${RATE_LABEL[cur.rate]}`}</span>}
            </>}
            foot={<>
              <Link className="btn" to={`/rentals/${cur.code}`}>{cur.status === 'rented' && can('rent.renew') ? '续租 / 详情' : '查看详情'}</Link>
              {cur.provider === 'own' && can('ws.create') && <Link className="btn ghost" to={`/worksheets/new?machine=${cur.code}&type=maintenance`}>开保养工作表</Link>}
            </>}>
            <div>
              <SheetRow k="租给">{cur.client || '—'}</SheetRow>
              <SheetRow k="租期">{f.rented ? `${fmtDate(cur.rentStart)} 至 ${fmtDate(cur.rentEnd)} · ${f.left < 0 ? `已过期 ${-f.left} 天` : `还有 ${f.left} 天`}` : '—'}</SheetRow>
              <SheetRow k="地点">{cur.location || '公司场地'}</SheetRow>
              <SheetRow k="下次保养">{cur.provider === 'own' ? (cur.nextMaintenance ? fmtDate(cur.nextMaintenance) : '—') : '由供应商负责'}</SheetRow>
            </div>
          </Sheet>
        );
      })()}
    </>
  );
}

function OrderRows({ rows, sort, onSort }: { rows: RentalOrder[]; sort?: SortState | null; onSort?: (k: string) => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const cur = rows.find((o) => o.id === sel);
  return (
    <>
      <Rows rows={rows} label="租赁订单" onOpen={(o) => setSel(o.id)} sort={sort} onSort={onSort} rowLabel={(o) => `${o.no} ${o.client}，查看订单`}
        cols={[
          { h: '机械', w: '104px', m: 'main', sk: 'machine', c: (o) => <span className="dplate">{o.machineCode}</span> },
          { h: '顾客', w: 'minmax(140px, 1.4fr)', m: 'main', cls: 'b', sk: 'client', c: (o) => o.client },
          { h: '单号', w: 'minmax(110px, 0.9fr)', m: 'none', cls: 'k', sk: 'no', c: (o) => o.no },
          { h: '现在', w: 'minmax(120px, 1fr)', c: (o) => <Dot tone="blue">{ORDER_STEPS[o.step] || ''}</Dot> },
          { h: '开始', w: 'minmax(90px, 0.7fr)', cls: 'k', sk: 'start', c: (o) => `${fmtMD(o.start)} 起` },
          { h: '检查', w: 'minmax(96px, 0.8fr)', cls: 'k', c: (o) => o.mechanicName || '未委派' },
          { h: '步骤', w: '52px', m: 'side', sk: 'step', c: (o) => <b className="num">{o.step + 1}/{ORDER_STEPS.length}</b> },
        ]} />
      {cur && (
        <Sheet label={`租赁订单 ${cur.no}`} badge={cur.machineCode} title={cur.client} sub={`${cur.no} · ${cur.machineName}`} onClose={() => setSel(null)}
          chips={<><span className="dchip">{ORDER_STEPS[cur.step]}</span><span className="dchip">{`按${RATE_LABEL[cur.rate]}`}</span></>}
          foot={<Link className="btn" to={`/rentals/${cur.machineCode}`}>打开订单流程</Link>}>
          <Steps labels={ORDER_STEPS} cur={cur.step} />
          <div>
            <SheetRow k="租期">{fmtDate(cur.start)}{cur.end ? ` 至 ${fmtDate(cur.end)}` : ''}</SheetRow>
            <SheetRow k="出租前检查">{cur.mechanicName || '还没委派维修员'}</SheetRow>
            {cur.location && <SheetRow k="地点">{cur.location}</SheetRow>}
            {cur.note && <SheetRow k="备注"><span className="notranslate">{cur.note}</span></SheetRow>}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** AutoCount 里没有的机械（例如刚买、借来的），在系统里手动新增。之后 AutoCount 同步不会删掉它。 */
function NewMachineDialog({ machines, onClose }: { machines: Machine[]; onClose: () => void }) {
  const { general } = useApp();
  const { toast } = useUi();
  const nav = useNavigate();
  const [f, setF] = useState({ code: '', name: '', kind: general.machineKinds[0] || '', serial: '', provider: 'own' as Machine['provider'], supplierName: '', location: '公司场地' });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const code = f.code.trim().toUpperCase().replace(/[\/\s]+/g, '-');
  const dup = !!code && machines.some((m) => m.code.toUpperCase() === code);
  const ok = !!code && !dup && !!f.name.trim() && (f.provider === 'own' || !!f.supplierName.trim());
  const save = async () => {
    await store.set(`machines/${code}`, {
      code, name: f.name.trim(), kind: f.kind.trim(), serial: f.serial.trim(), provider: f.provider, supplierName: f.provider === 'supplier' ? f.supplierName.trim() : '',
      status: 'idle', location: f.location.trim() || '公司场地', client: '', rentStart: '', rentEnd: '', rate: '', nextMaintenance: '', manual: true,
    });
    toast(`已新增机械 ${code}`);
    onClose();
    nav(`/rentals/${code}`);
  };
  return (
    <Modal title="新增机械" sub="AutoCount 里没有的机械可以在这里加入；新增后是「在闲置」" onClose={onClose}>
      <div className="grid2">
        <div className="field"><label htmlFor="nm-c">机械代号 *</label><input id="nm-c" className="input" autoFocus value={f.code} onChange={(e) => set('code', e.target.value)} placeholder="例如：EX-12" aria-invalid={dup} />
          {dup && <span className="small" style={{ color: 'var(--red-ink)' }}>代号 {code} 已经有机械在用</span>}</div>
        <div className="field"><label htmlFor="nm-k">种类</label><select id="nm-k" className="input" value={f.kind} onChange={(e) => set('kind', e.target.value)}>{general.machineKinds.map((k) => <option key={k} value={k}>{k}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor="nm-n">机械名称 *</label><input id="nm-n" className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：KOBELCO SK200" /></div>
      <div className="field"><label htmlFor="nm-s">系列号码（选填）</label><input id="nm-s" className="input" value={f.serial} onChange={(e) => set('serial', e.target.value)} /></div>
      <div className="field"><span className="lbl">来源</span>
        <div className="chips" role="radiogroup" aria-label="来源">
          {([['own', '本公司'], ['supplier', '供应商']] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.provider === k} className={`choice ${f.provider === k ? 'on' : ''}`} onClick={() => set('provider', k)}>{l}</button>)}
        </div>
      </div>
      {f.provider === 'supplier' && <div className="field"><label htmlFor="nm-sp">供应商名称 *</label><input id="nm-sp" className="input" value={f.supplierName} onChange={(e) => set('supplierName', e.target.value)} /></div>}
      <div className="field"><label htmlFor="nm-l">目前地点</label><input id="nm-l" className="input" value={f.location} onChange={(e) => set('location', e.target.value)} /></div>
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <ActButton className="btn" disabled={!ok} onClick={save}>新增机械</ActButton>
      </div>
    </Modal>
  );
}
