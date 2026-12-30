import { useState } from 'react';
import { CustomerLink } from '../components/CustomerLink';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CustomerInput } from '../components/CustomerInput';
import { Icon } from '../components/Icon';
import { DateInput } from '../components/DateInput';
import { CopyBtn } from '../components/CopyBtn';
import { BackButton } from '../components/BackButton';
import { ActButton, Empty, Loading, Missing, Modal, Pill, useUi } from '../components/ui';
import { friendlyError } from '../lib/friendlyError';
import { leaveOverlays } from '../lib/overlays';
import { useApp } from '../lib/app';
import { notifyT } from '../lib/notify';
import { store, useCollection, useDoc } from '../lib/store';
import { ORDER_CANCELLED, RATE_LABEL, wsTypesOf, type Machine, type MachineReturn, type MachineSwap, type Renewal, type RentRate, type RentalOrder, type Worksheet } from '../lib/types';
import { addDays, addMonths, fmtDate, fmtTime, now, today } from '../lib/utils';
import { M_STATUS, ORDER_STEPS, OrderDialog } from './Rentals';

export default function RentalDetail() {
  const { code } = useParams();
  const m = useDoc<Machine>(`machines/${code}`);
  const orders = useCollection<RentalOrder>('rentalOrders', { where: [['machineCode', '==', code]] });
  const renewals = useCollection<Renewal>(`machines/${code}/renewals`, { orderBy: ['at', 'desc'] });
  const maint = useCollection<Worksheet>('worksheets', { where: [['machineCode', '==', code]] });
  const swaps = useCollection<MachineSwap>(`machines/${code}/swaps`, { orderBy: ['at', 'desc'] });
  const { staff, can, role } = useApp();
  const { toast, confirm } = useUi();
  const [renew, setRenew] = useState(false);
  const [swap, setSwap] = useState(false);
  const [ending, setEnding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editOrder, setEditOrder] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const returns = useCollection<MachineReturn>(`machines/${code}/returns`, { orderBy: ['at', 'desc'] });
  const [invoiceFor, setInvoiceFor] = useState<Renewal | null>(null);
  const [orderInvoice, setOrderInvoice] = useState('');
  if (m === undefined || !orders) return <Loading />;
  if (m === null) return <Empty title="找不到这台机械" action={<Link className="btn ghost sm" to="/rentals">回到机械租赁</Link>} />;
  const active = orders.filter((o) => o.step <= 3).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  const past = orders.filter((o) => o.step > 3).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const advance = async () => {
    if (!active) return;
    const step = active.step + 1;
    if (active.step === 2 && !orderInvoice.trim()) { toast('请先填开单号码'); return; }
    const log = [...(active.log || []), { step: active.step, at: now(), byName: staff!.name, ...(active.step === 2 ? { note: `开单 ${orderInvoice.trim()}` } : {}) }];
    if (step === 4) {
      if (!(await confirm({ title: `确认 ${m.code} 已交机？`, body: `机械状态会改为“在出租”，地点改为 ${active.location}。`, ok: '确认已交机' }))) return;
      await store.update(`machines/${m.code}`, { status: 'rented', client: active.client, location: active.location, rentStart: active.start, rentEnd: active.end, rate: active.rate, nextMaintenance: m.provider === 'own' ? addMonths(active.start, 1) : '' });
    }
    await store.update(`rentalOrders/${active.id}`, { step, log, ...(active.step === 2 ? { invoiceNo: orderInvoice.trim() } : {}) });
    setOrderInvoice('');
    if (step === 2) await notifyT({ role: 'clerk' }, 'rent.ship', { 订单号: active.no, 机械代号: m.code, 机械名称: m.name, 顾客: active.client, 日期: fmtDate(active.start) }, `/rentals/${m.code}`);
    toast(step === 4 ? '已改为在出租' : `已完成「${ORDER_STEPS[step - 1]}」`);
  };
  const canAdvance = active && ((active.step === 1 && (role === 'mechanic' || role === 'admin' || role === 'warehouse')) || (active.step >= 2 && can('rent.ship')));
  const actionText = active ? ['', '检查完成，交给文员', '已开单、运输已安排', '确认已交机'][active.step] : '';
  // 出租中途进厂维修：顾客、租期、工地地点都留着，修好可以回到在出租
  const leased = !!m.client && !!m.rentEnd && (m.status === 'rented' || m.status === 'repair');
  // 工作表开好了、但没连回订单（例如刚好断网）：照样找得到，免得再开一张
  const orderWs = active && (active.worksheetId || (maint || []).find((w) => w.source?.kind === 'rental' && w.source.id === active.id)?.id);
  const setStatus = async (status: 'idle' | 'repair') => {
    if (status === 'repair' && m.status === 'rented') {
      if (!(await confirm({ title: `${m.code} 改为在维修？`, body: `正租给 ${m.client || '—'}。顾客、租期和地点都会保留，修好后可以改回在出租。`, ok: '改为在维修' }))) return;
      await store.update(`machines/${m.code}`, { status });
      toast('已改为在维修，租约资料保留', () => store.update(`machines/${m.code}`, { status: 'rented' }));
      return;
    }
    const prev = { status: m.status, client: m.client || '', location: m.location || '', rentStart: m.rentStart || '', rentEnd: m.rentEnd || '' };
    await store.update(`machines/${m.code}`, status === 'idle' ? { status, client: '', location: '公司场地', rentStart: '', rentEnd: '' } : { status, location: '公司维修场' });
    toast(status === 'idle' ? '已结束租赁，改为在闲置' : '已改为在维修', () => store.update(`machines/${m.code}`, prev));
  };

  const backToRent = async () => {
    // 旧做法会把地点改成公司维修场：从那张订单找回工地地点
    const location = m.location === '公司维修场' ? past.find((o) => !o.cancelled && o.client === m.client)?.location || m.location : m.location || '';
    const prev = { status: m.status, location: m.location || '' };
    await store.update(`machines/${m.code}`, { status: 'rented', location });
    toast('已改回在出租', () => store.update(`machines/${m.code}`, prev));
  };
  const stepState = (i: number) => (!active ? 'done' : i < active.step ? 'done' : i === active.step ? 'cur' : '');
  const stepWho = ['管理员', '维修员；货仓管理员开工作表', '文员 · 开单在系统外完成', '系统自动'];
  return (
    <>
      <div className="wshead">
        <BackButton fallback="/rentals" />
        <span className="gchip">{m.kind || '机械'}</span>
        <span className="gchip dark"><i style={{ background: `var(--${M_STATUS[m.status][1]})` }} />{M_STATUS[m.status][0]}</span>
        <span className="gchip">{m.provider === 'own' ? '本公司' : `供应商${m.supplierName ? ` · ${m.supplierName}` : ''}`}</span>
      </div>
      <section className="hero" aria-label="机械概要">
        <div className="hero-text">
          <span className="k">{[m.name, m.serial && `系列号 ${m.serial}`, m.location].filter(Boolean).join(' · ')}</span>
          <h1 className="plate-big">{m.code}</h1>
          <div className="chips">
            {/* 没出租时不显示空的租赁格子，改显示所在地点 */}
            {leased || m.status === 'rented' ? <>
              <div className="infochip"><span>租赁公司</span><b>{m.client ? <CustomerLink name={m.client} /> : '—'}</b></div>
              <div className="infochip"><span>租期至</span><b>{fmtDate(m.rentEnd)}</b></div>
              {m.rate && <div className="infochip"><span>性质</span><b>{`按${RATE_LABEL[m.rate]}`}</b></div>}
            </> : <div className="infochip"><span>所在地点</span><b>{m.location || '公司场地'}</b></div>}
            <div className="infochip"><span>下次保养</span><b>{m.provider === 'own' ? fmtDate(m.nextMaintenance) : '供应商负责'}</b></div>
          </div>
        </div>
      </section>
      <div className="row">
        <section className="card grow">
          {active ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
                <div className="col" style={{ gap: 4 }}><h2>租赁订单 {active.no} · 流程进度</h2><span className="k">{active.client} · {fmtDate(active.start)} → {fmtDate(active.end)} · {`按${RATE_LABEL[active.rate]}`} · {active.location}</span></div>
                <span className="small muted">{Math.min(active.step, 4)} / 4 步完成</span>
              </div>
              {can('rent.order') && <div className="chips">
                <button className="btn ghost sm" type="button" onClick={() => setEditOrder(true)}><Icon name="edit" />修改订单</button>
                <button className="btn ghost sm danger" type="button" onClick={() => setCancelling(true)}>取消订单</button>
              </div>}
              {active.edited && <span className="small muted">{`${active.edited.by} 在 ${fmtTime(active.edited.at)} 修改过订单`}</span>}
              <ol className="steps">
                {ORDER_STEPS.map((l, i) => {
                  const st = stepState(i);
                  const lg = (active.log || []).find((x) => x.step === i);
                  return (
                    <li key={l} className={`step ${st}`}>
                      <div className="rail"><span className="dot">{st === 'done' ? <Icon name="check" size={14} stroke={3} /> : i + 1}</span><span className="bar" /></div>
                      <div className="body">
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><b style={{ fontSize: '1.05rem', color: st ? undefined : 'var(--muted)' }}>{l}</b><Pill tone={st === 'done' ? 'green' : st === 'cur' ? 'blue' : 'grey'}>{st === 'done' ? '已完成' : st === 'cur' ? '进行中' : '未开始'}</Pill></div>
                        <span className="small" style={{ color: 'var(--ink3)' }}>{i === 1 && active.mechanicName ? `维修员 · ${active.mechanicName}；货仓管理员开工作表` : stepWho[i]}</span>
                        {lg && <span className="small muted">{fmtTime(lg.at)} · {lg.byName}{lg.note ? ` · ${lg.note}` : ''}</span>}
                        {i === 1 && (orderWs ? <Link className="small" to={`/worksheets/${orderWs}`}>打开出租前检查工作表</Link> : st === 'cur' && can('ws.create') && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} to={`/worksheets/new?rental=${active.id}`}>开出租前检查工作表</Link>)}
                        {i === 2 && st === 'cur' && can('transport.edit') && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} to={`/transport?new=交机&place=${encodeURIComponent(active.client)}&address=${encodeURIComponent(active.location)}&task=${encodeURIComponent(`${m.code} 交给 ${active.client}（${active.no}）`)}`}>安排运输行程</Link>}
                        {i === 2 && st === 'cur' && canAdvance && <div className="field" style={{ maxWidth: 320 }}><label htmlFor="o-inv">开单号码</label><input id="o-inv" className="input" value={orderInvoice} onChange={(e) => setOrderInvoice(e.target.value)} placeholder="例如：INV-2026-0123" /></div>}
                        {i === 2 && active.invoiceNo && <span className="small">开单号码 <b className="num">{active.invoiceNo}</b></span>}
                        {st === 'cur' && canAdvance && <ActButton className="btn" style={{ alignSelf: 'flex-start', marginTop: 6 }} onClick={advance}>{actionText}</ActButton>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <div className="col" style={{ gap: 10 }}>
              <h2>目前没有进行中的订单</h2>
              {m.status === 'rented' && <p className="muted" style={{ margin: 0 }}>正出租给 {m.client}，租期至 {fmtDate(m.rentEnd)}。</p>}
              {m.status === 'repair' && leased && <p className="muted" style={{ margin: 0 }}>{`出租中途维修。租给 ${m.client}，租期至 ${fmtDate(m.rentEnd)}。`}</p>}
              <div className="chips">
                {m.status === 'repair' && leased && can('rent.ship') && <ActButton className="btn" onClick={backToRent}>修好了，回到在出租</ActButton>}
                {m.status === 'rented' && can('rent.renew') && <button className="btn" type="button" onClick={() => setRenew(true)}>续租</button>}
                {leased && can('rent.ship') && <button className="btn ghost" type="button" onClick={() => setEnding(true)}>结束租赁（已收回）</button>}
                {leased && can('rent.ship') && <button className="btn ghost" type="button" onClick={() => setSwap(true)}><Icon name="rent" size={16} />换机</button>}
                {m.status !== 'repair' && can('rent.ship') && <ActButton className="btn ghost" onClick={() => setStatus('repair')}>改为在维修</ActButton>}
                {m.status === 'repair' && !leased && can('rent.ship') && <ActButton className="btn ghost" onClick={() => setStatus('idle')}>修好了，改为在闲置</ActButton>}
              </div>
            </div>
          )}
        </section>
        <div className="col aside" style={{ gap: 20 }}>
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2>机械资料 <span className="tag" style={{ marginLeft: 6, verticalAlign: 'middle' }}>{m.manual ? '系统新增' : (m as any).source === 'excel' ? 'Excel 导入' : 'AutoCount'}</span></h2>
              {role === 'admin' && <button className="btn ghost sm" type="button" onClick={() => setEditing(true)}><Icon name="edit" />修改资料</button>}
            </div>
            <dl className="kv">
              <div><dt>机械代号</dt><dd>{m.code}<CopyBtn text={m.code} what="机械代号" /></dd></div><div><dt>种类</dt><dd>{m.kind}</dd></div>
              <div className="full"><dt>机械名称</dt><dd>{m.name}<CopyBtn text={m.name} what="机械名称" /></dd></div>
              <div className="full"><dt>系列号码</dt><dd className="num">{m.serial || '—'}<CopyBtn text={m.serial} what="系列号码" /></dd></div>
              <div><dt>提供方</dt><dd>{m.provider === 'own' ? '本公司' : `供应商 · ${m.supplierName || ''}`}</dd></div>
              <div><dt>目前地点</dt><dd>{m.location || '—'}</dd></div>
              {leased && <><div><dt>租赁公司</dt><dd>{m.client}<CopyBtn text={m.client} what="租赁公司" /></dd></div><div><dt>租期</dt><dd className="num">{fmtDate(m.rentStart)} → {fmtDate(m.rentEnd)}</dd></div></>}
            </dl>
          </section>
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}><h2>每月保养</h2><span className="small muted">{m.provider === 'own' ? `下次 ${fmtDate(m.nextMaintenance)}` : '供应商负责'}</span></div>
            {m.provider === 'own' && can('ws.create') && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} to={`/worksheets/new?machine=${m.code}&type=maintenance`}>开保养工作表</Link>}
            {(maint || []).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).map((w) => <Link key={w.id} to={`/worksheets/${w.id}`} className="sub small" style={{ display: 'flex', justifyContent: 'space-between', textDecoration: 'none' }}><span>{fmtDate(w.createdAt)} · {wsTypesOf(w).includes('prerental') ? '出租前检查' : '保养'}</span><span className="muted">{w.no} ›</span></Link>)}
          </section>
          <section className="card">
            <h2>租赁与续租记录</h2>
            {(swaps || []).map((x) => <div key={x.id} className="sub small col" style={{ gap: 2 }}><b>换机 · {x.from} → {x.to}</b><span className="muted"><span className="num">{fmtDate(x.date)}</span> · {x.client} · <span className="notranslate">{x.reason}</span> · {x.by}</span>{x.from === m.code && <Link to={`/rentals/${x.to}`}>查看替换的 {x.to}</Link>}{x.to === m.code && <Link to={`/rentals/${x.from}`}>查看换下的 {x.from}</Link>}</div>)}
            {(returns || []).map((x) => <div key={x.id} className="sub small" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span className="col" style={{ gap: 2, flex: 1, minWidth: 160 }}><b>结束租赁 · {x.client}</b><span className="muted num">{x.start ? `${fmtDate(x.start)} → ` : ''}收回 {fmtDate(x.returnedOn)} · {x.by}</span></span><span className="tag green">{/^DO/i.test(x.doNo) ? '' : 'DO '}<b className="num">{x.doNo}</b></span></div>)}
            {(renewals || []).map((r) => (
              <div key={r.id} className="sub small" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="col" style={{ gap: 2, flex: 1, minWidth: 160 }}><b>续租 · {`按${RATE_LABEL[r.rate]}`}</b><span className="muted num">{fmtDate(r.from)} → {fmtDate(r.to)}{r.note ? <> · <span className={r.note.startsWith('手动登记') ? '' : 'notranslate'}>{r.note}</span></> : ''} · {r.by}</span></span>
                {r.invoiceNo ? <span className="tag green">开单 <b className="num">{r.invoiceNo}</b></span> : can('rent.ship') ? <button className="btn sm" type="button" onClick={() => setInvoiceFor(r)}>去开单</button> : <span className="tag amber">待开单</span>}
              </div>
            ))}
            {past.map((o) => <div key={o.id} className="sub small col" style={{ gap: 2 }}><b>{o.client} · {`按${RATE_LABEL[o.rate]}`}</b><span className="muted num">{o.no} · {fmtDate(o.start)} → {fmtDate(o.end)}{o.invoiceNo ? ` · 开单 ${o.invoiceNo}` : ''}</span>{o.cancelled && <span className="muted">已取消 · <span className="notranslate">{o.cancelled.reason}</span> · {o.cancelled.by}</span>}</div>)}
            {!renewals?.length && !past.length && !swaps?.length && !returns?.length && <p className="muted small">出租、续租、换机或收回之后，会记在这里。</p>}
          </section>
        </div>
      </div>
      {renew && <RenewDialog m={m} onClose={() => setRenew(false)} />}
      {swap && <SwapDialog m={m} onClose={() => setSwap(false)} />}
      {editOrder && active && <OrderDialog order={active} onClose={() => setEditOrder(false)} />}
      {cancelling && active && <CancelOrderDialog o={active} onClose={() => setCancelling(false)} />}
      {ending && <EndRentalDialog m={m} onClose={() => setEnding(false)} />}
      {editing && <EditMachineDialog m={m} subs={[...(renewals || []).map((r) => `machines/${m.code}/renewals/${r.id}`), ...(swaps || []).map((x) => `machines/${m.code}/swaps/${x.id}`), ...(returns || []).map((x) => `machines/${m.code}/returns/${x.id}`)]} onClose={() => setEditing(false)} />}
      {invoiceFor && <Modal title="续租开单" sub={`${m.code} · 续租 ${invoiceFor.from} → ${invoiceFor.to}`} onClose={() => setInvoiceFor(null)}><InvoiceForm code={m.code} renewalId={invoiceFor.id} onDone={() => setInvoiceFor(null)} /></Modal>}
    </>
  );
}

function RenewDialog({ m, onClose }: { m: Machine; onClose: () => void }) {
  const { staff, can } = useApp();
  const renewCount = (useCollection<Renewal>(`machines/${m.code}/renewals`) || []).filter((r) => !m.rentStart || r.from > m.rentStart).length;
  const { toast } = useUi();
  // fixed when the dialog opens: after saving, m.rentEnd already holds the new end date
  const [from] = useState(() => (m.rentEnd ? addDays(m.rentEnd, 1) : today()));
  const [end, setEnd] = useState(addMonths(m.rentEnd || today(), 1));
  const [rate, setRate] = useState<RentRate>(m.rate === 'year' ? 'month' : m.rate || 'month');
  const [note, setNote] = useState('');
  // 最初租用日期：这次出租一开始的日期（续租不会改）。旧资料没有的话可以在这里补上
  const [first, setFirst] = useState(m.rentStart || '');
  const [doneId, setDoneId] = useState<string | null>(null);
  const save = async () => {
    const prev = { rentEnd: m.rentEnd || '', rate: m.rate || 'month', rentStart: m.rentStart || '' };
    const rid = await store.add(`machines/${m.code}/renewals`, { from, to: end, rate, note, by: staff!.name, at: now() });
    await store.update(`machines/${m.code}`, { rentEnd: end, rate, ...(first && first !== m.rentStart ? { rentStart: first } : {}) });
    await notifyT({ role: 'clerk' }, 'rent.renew', { 机械代号: m.code, 机械名称: m.name, 顾客: m.client, 起: fmtDate(from), 止: fmtDate(end), 计费: RATE_LABEL[rate] }, `/rentals/${m.code}`);
    toast(`已续租至 ${fmtDate(end)}`, async () => { await store.remove(`machines/${m.code}/renewals/${rid}`); await store.update(`machines/${m.code}`, prev); });
    setDoneId(rid);
  };
  if (doneId) return (
    <Modal title="续租已确认，去开单" sub={`${m.code} · ${m.client} · ${fmtDate(from)} → ${fmtDate(end)} · 按${RATE_LABEL[rate]}`} onClose={onClose}>
      {can('rent.ship')
        ? <InvoiceForm code={m.code} renewalId={doneId} onDone={onClose} later />
        : <><p className="muted" style={{ margin: 0 }}>已通知文员开单。开单后，文员会在「租赁与续租记录」填上开单号码。</p><div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn" type="button" onClick={onClose}>好</button></div></>}
    </Modal>
  );
  return (
    <Modal title="续租" sub={`${m.code} · ${m.name} · ${m.kind}`} onClose={onClose}>
      <dl className="kv sub" style={{ padding: 16 }}>
        <div><dt>租赁公司</dt><dd>{m.client}</dd></div><div><dt>地点</dt><dd>{m.location}</dd></div>
        <div><dt>最初租用日期</dt><dd className="num">{m.rentStart ? fmtDate(m.rentStart) : '—'}</dd></div><div><dt>目前到期日</dt><dd className="num">{fmtDate(m.rentEnd)}</dd></div>
        <div><dt>已续租</dt><dd className="num">{renewCount} 次</dd></div><div><dt>目前性质</dt><dd>{m.rate ? RATE_LABEL[m.rate] : '—'}</dd></div>
      </dl>
      {!m.rentStart && <div className="field"><label htmlFor="r-first">最初租用日期（旧资料没有，请补上）</label><DateInput id="r-first" value={first} max={m.rentEnd || undefined} onChange={(v) => setFirst(v)} /></div>}
      <div className="grid2">
        <div className="field"><span className="lbl">续租开始</span><span className="input" style={{ display: 'flex', alignItems: 'center', color: 'var(--muted)' }}>{fmtDate(from)}（接原到期日）</span></div>
        <div className="field"><label htmlFor="r-end">新的结束日期 *</label><DateInput id="r-end" min={from} value={end} onChange={(v) => setEnd(v)} /></div>
      </div>
      <div className="field"><span className="lbl">续租性质</span><div role="radiogroup" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>{(['day', 'week', 'month'] as RentRate[]).map((r) => <button key={r} type="button" role="radio" aria-checked={rate === r} className={`choice ${rate === r ? 'on' : ''}`} onClick={() => setRate(r)}>{`按${RATE_LABEL[r]}`}</button>)}</div></div>
      <div className="field"><label htmlFor="r-note">备注（选填）</label><input id="r-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：客户来电续租" /></div>
      <span className="small" style={{ color: 'var(--blue-ink)' }}>确认后，租期更新为 {fmtDate(first || m.rentStart)} → {fmtDate(end)}，Google 日历的到期日也会更新</span>
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!end || end < from} onClick={save}>确认续租</ActButton></div>
    </Modal>
  );
}

/** Records the invoice number (开单号码) for a renewal. */
function InvoiceForm({ code, renewalId, onDone, later }: { code: string; renewalId: string; onDone: () => void; later?: boolean }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [no, setNo] = useState('');
  const save = async () => {
    await store.update(`machines/${code}/renewals/${renewalId}`, { invoiceNo: no.trim(), invoicedBy: staff!.name, invoicedAt: now() });
    toast(`已记录开单号码 ${no.trim()}`);
    onDone();
  };
  return (
    <>
      <span className="small muted">在 AutoCount 开好单后，把开单号码填在这里，方便以后对账。</span>
      <div className="field"><label htmlFor="inv-no">开单号码</label><input id="inv-no" className="input" autoFocus value={no} onChange={(e) => setNo(e.target.value)} placeholder="例如：INV-2026-0123" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.closest('.dialog')?.querySelector<HTMLButtonElement>('[data-save]')?.click(); }} /></div>
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onDone}>{later ? '稍后开单' : '取消'}</button>
        <ActButton data-save className="btn" disabled={!no.trim()} onClick={save}>完成开单</ActButton>
      </div>
    </>
  );
}

/** Swaps a rented machine for an idle one: the new machine takes over customer, place and rental period. */
function SwapDialog({ m, onClose }: { m: Machine; onClose: () => void }) {
  const { staff, can } = useApp();
  const { toast } = useUi();
  const idle = useCollection<Machine>('machines', { where: [['status', '==', 'idle']] });
  const openOrders = useCollection<RentalOrder>('rentalOrders', { where: [['step', '<=', 3]] });
  const reserved = new Set((openOrders || []).map((o) => o.machineCode)); // idle but already promised to another order
  const [to, setTo] = useState('');
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');
  const [oldTo, setOldTo] = useState<'repair' | 'idle'>('repair');
  const [done, setDone] = useState<Machine | null>(null);
  const [snap] = useState(m); // customer and place as they were before the swap cleared them
  const list = (idle || []).filter((x) => x.code !== m.code && !reserved.has(x.code)).sort((a, b) => (a.kind === m.kind ? -1 : 0) - (b.kind === m.kind ? -1 : 0));
  const save = async () => {
    const n = list.find((x) => x.code === to);
    if (!n) return;
    const rec = { date, from: m.code, fromName: m.name, to: n.code, toName: n.name, client: m.client || '', location: m.location || '', reason: reason.trim(), oldTo, by: staff!.name, at: now() };
    await store.add(`machines/${m.code}/swaps`, rec);
    await store.add(`machines/${n.code}/swaps`, rec);
    await store.update(`machines/${n.code}`, { status: 'rented', client: m.client || '', location: m.location || '', rentStart: date, rentEnd: m.rentEnd || '', rate: m.rate || 'month', nextMaintenance: n.provider === 'own' ? addMonths(date, 1) : '' });
    await store.update(`machines/${m.code}`, oldTo === 'repair' ? { status: 'repair', client: '', location: '公司维修场', rentStart: '', rentEnd: '' } : { status: 'idle', client: '', location: '公司场地', rentStart: '', rentEnd: '' });
    await notifyT({ role: 'clerk' }, 'rent.swap', { 机械代号: m.code, 新代号: n.code, 顾客: m.client, 原因: reason.trim() }, `/rentals/${n.code}`);
    toast(`已换机：${m.code} → ${n.code}`);
    setDone(n);
  };
  if (done) return (
    <Modal title="换机完成" sub={`${m.code} → ${done.code} · ${snap.client || ''}`} onClose={onClose}>
      <dl className="kv sub" style={{ padding: 16 }}>
        <div><dt>换上</dt><dd>{done.code} · {done.name}</dd></div><div><dt>换下</dt><dd>{m.code} · 改为{oldTo === 'repair' ? '在维修' : '在闲置'}</dd></div>
        <div className="full"><dt>原因</dt><dd className="notranslate">{reason}</dd></div>
      </dl>
      <div className="chips">
        {can('transport.edit') && <Link className="btn ghost" to={`/transport?new=换机&place=${encodeURIComponent(snap.client || '')}&address=${encodeURIComponent(snap.location || '')}&task=${encodeURIComponent(`送 ${done.code} 到 ${snap.client || ''}，收回 ${m.code}（${reason}）`)}`}>安排运输行程</Link>}
        {oldTo === 'repair' && can('ws.create') && <Link className="btn ghost" to={`/worksheets/new?machine=${m.code}&type=repair&why=${encodeURIComponent(`换机收回：${reason}`)}`}>给 {m.code} 开维修工作表</Link>}
        <Link className="btn" to={`/rentals/${done.code}`} onClick={onClose}>查看 {done.code}</Link>
      </div>
    </Modal>
  );
  return (
    <Modal title="换机" sub={`${m.code} · ${m.name} · 目前租给 ${m.client || '—'}`} onClose={onClose}>
      <span className="small muted">换上的机械会接手同一个顾客、地点和租期（到 {fmtDate(m.rentEnd)}），两台机械都会留下换机记录。</span>
      <div className="field"><span className="lbl">换上哪一台（在闲置）*</span>
        {!idle || !openOrders ? <Loading n={1} /> : list.length === 0 ? <p style={{ color: 'var(--amber-ink)', margin: 0 }}>目前没有在闲置的机械可以换</p> : (
          <div className="col" style={{ gap: 6 }}>
            {list.map((x) => <button key={x.code} type="button" aria-pressed={to === x.code} className={`choice ${to === x.code ? 'on' : ''}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, textAlign: 'left', minHeight: 48 }} onClick={() => setTo(x.code)}><span><b>{x.code}</b> · {x.name}</span><span className="small muted">{x.kind}{x.kind === m.kind ? ' · 同种类' : ''}</span></button>)}
          </div>
        )}
      </div>
      <div className="grid2">
        <div className="field"><label htmlFor="sw-date">换机日期 *</label><DateInput id="sw-date" value={date} onChange={(v) => setDate(v)} /></div>
        <div className="field"><span className="lbl">换下的 {m.code} 改为</span><div className="chips">{(['repair', 'idle'] as const).map((k) => <button key={k} type="button" aria-pressed={oldTo === k} className={`choice ${oldTo === k ? 'on' : ''}`} onClick={() => setOldTo(k)}>{k === 'repair' ? '在维修' : '在闲置'}</button>)}</div></div>
      </div>
      <div className="field"><label htmlFor="sw-why">换机原因 *</label><input id="sw-why" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例如：液压漏油，现场修不好" /></div>
      <div className="dlgfoot"><Missing list={[!to && '换上的机械', !date && '换机日期', !reason.trim() && '换机原因'].filter(Boolean) as string[]} /><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" busyText="换机中…" disabled={!to || !reason.trim() || !date} onClick={save}>确认换机</ActButton></div>
    </Modal>
  );
}

/** 取消订单：要写原因；记录留在「租赁与续租记录」，机械可以再接别的订单 */
function CancelOrderDialog({ o, onClose }: { o: RentalOrder; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [reason, setReason] = useState('');
  const save = async () => {
    await store.update(`rentalOrders/${o.id}`, { step: ORDER_CANCELLED, cancelled: { by: staff!.name, at: now(), reason: reason.trim(), step: o.step } });
    const v = { 订单号: o.no, 机械代号: o.machineCode, 顾客: o.client, 原因: reason.trim() };
    const mechs = o.mechanics?.length ? o.mechanics : o.mechanic ? [o.mechanic] : [];
    const to = [...(o.step === 1 ? mechs : []), { role: 'warehouse' as const }, ...(o.step >= 2 ? [{ role: 'clerk' as const }] : [])];
    onClose();
    toast(`已取消订单 ${o.no}`, () => store.update(`rentalOrders/${o.id}`, { step: o.step, cancelled: null }));
    await Promise.all(to.map((w) => notifyT(w, 'rent.cancel', v, `/rentals/${o.machineCode}`, 'amber')));
  };
  return (
    <Modal title={`取消订单 ${o.no}？`} sub={`${o.machineCode} · ${o.client}`} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>订单会结束，记录还在；这台机械可以接别的订单。</p>
      {(o.worksheetId || o.invoiceNo) && <p style={{ margin: 0, color: 'var(--amber-ink)' }}>{o.invoiceNo ? '已经开单、安排运输的，请记得在 AutoCount 和「运输」一起取消。' : '出租前检查工作表不会一起取消，请到那张工作表处理。'}</p>}
      <div className="field"><label htmlFor="oc-why">取消原因 *</label><input id="oc-why" className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例如：顾客延期" /></div>
      <div className="dlgfoot"><Missing list={reason.trim() ? [] : ['取消原因']} /><button className="btn ghost" type="button" onClick={onClose}>不取消</button><ActButton className="btn danger" disabled={!reason.trim()} onClick={save}>取消订单</ActButton></div>
    </Modal>
  );
}

/** 结束租赁（机械已收回）：文员要填 DO 号码，记录在「租赁与续租记录」 */
function EndRentalDialog({ m, onClose }: { m: Machine; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [doNo, setDoNo] = useState('');
  const [on, setOn] = useState(today());
  const save = async () => {
    await store.add(`machines/${m.code}/returns`, { client: m.client || '', start: m.rentStart || '', end: m.rentEnd || '', returnedOn: on, doNo: doNo.trim(), by: staff!.name, at: now() });
    // 还在维修的机械：租赁结束了，但修好之前不能当作在闲置
    const fix = m.status === 'repair';
    await store.update(`machines/${m.code}`, { status: fix ? 'repair' : 'idle', client: '', location: fix ? '公司维修场' : '公司场地', rentStart: '', rentEnd: '' });
    toast(fix ? `${m.code} 已结束租赁，仍在维修` : `${m.code} 已结束租赁，改为在闲置`);
    onClose();
  };
  return (
    <Modal title={`结束 ${m.code} 的租赁`} sub={`${m.client || ''} · ${m.rentStart ? `${fmtDate(m.rentStart)} → ` : ''}${fmtDate(m.rentEnd)}`} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>{m.status === 'repair' ? '租赁会结束，机械留在「在维修」，修好后再改为在闲置。' : '机械会改为「在闲置」，地点改为公司场地。'}</p>
      <div className="grid2">
        <div className="field"><label htmlFor="er-do">DO 号码 *</label><input id="er-do" className="input" autoFocus value={doNo} onChange={(e) => setDoNo(e.target.value)} placeholder="例如：DO 2612 0001" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.closest('.dialog')?.querySelector<HTMLButtonElement>('[data-save]')?.click(); }} /></div>
        <div className="field"><label htmlFor="er-on">收回日期 *</label><DateInput id="er-on" value={on} max={today()} onChange={(v) => setOn(v)} /></div>
      </div>
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <ActButton data-save className="btn" disabled={!doNo.trim() || !on} onClick={save}>结束租赁</ActButton>
      </div>
    </Modal>
  );
}

/** 管理员修改机械资料（导入或同步进来的资料有错时用）。机械本身的资料和出租资料，规则要分两次存。
    从「在闲置」改成「在出租」时，顺便留一笔租约记录（例如本来就已经在工地的机械）。 */
function EditMachineDialog({ m, subs, onClose }: { m: Machine; subs: string[]; onClose: () => void }) {
  const { general, staff } = useApp();
  const { toast, confirm } = useUi();
  const nav = useNavigate();
  const [f, setF] = useState({
    name: m.name || '', kind: m.kind || '', serial: m.serial || '', provider: m.provider || 'own', supplierName: m.supplierName || '',
    status: m.status || 'idle', client: m.client || '', location: m.location || '', rentStart: m.rentStart || '', rentEnd: m.rentEnd || '', rate: (m.rate || 'month') as RentRate, nextMaintenance: m.nextMaintenance || '', invoiceNo: '',
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const kinds = [...new Set([...general.machineKinds, ...(m.kind ? [m.kind] : [])])];
  const rented = f.status === 'rented';
  const becameRented = rented && m.status !== 'rented';
  const canDelete = m.manual || (m as any).source === 'excel';
  const missing = !f.name.trim() ? '机械名称' : rented && !f.client.trim() ? '租赁公司' : rented && !f.rentEnd ? '结束日期' : rented && f.rentStart && f.rentEnd < f.rentStart ? '结束日期要在开始日期之后' : f.provider === 'supplier' && !f.supplierName.trim() ? '供应商名称' : '';

  const save = async () => {
    if (missing) { toast(`请先填：${missing}`); return; }
    setBusy(true);
    try {
      const ident = { name: f.name.trim(), kind: f.kind, serial: f.serial.trim(), provider: f.provider, supplierName: f.provider === 'supplier' ? f.supplierName.trim() : '' };
      const rent = rented
        ? { status: f.status, client: f.client.trim(), location: f.location.trim(), rentStart: f.rentStart, rentEnd: f.rentEnd, rate: f.rate, nextMaintenance: f.provider === 'own' ? f.nextMaintenance : '' }
        : { status: f.status, client: '', location: f.location.trim() || (f.status === 'repair' ? '公司维修场' : '公司场地'), rentStart: '', rentEnd: '', nextMaintenance: f.provider === 'own' ? f.nextMaintenance : '' };
      const changed = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([k, v]) => ((m as any)[k] ?? '') !== v));
      const a = changed(ident), b = changed(rent);
      if (Object.keys(a).length) await store.update(`machines/${m.code}`, a);
      if (Object.keys(b).length) await store.update(`machines/${m.code}`, b);
      if (becameRented) await store.add(`machines/${m.code}/renewals`, { from: f.rentStart || today(), to: f.rentEnd, rate: f.rate, note: '手动登记（已在工地）', ...(f.invoiceNo.trim() ? { invoiceNo: f.invoiceNo.trim(), invoicedBy: staff!.name, invoicedAt: now() } : {}), by: staff!.name, at: now() });
      toast(Object.keys(a).length || Object.keys(b).length ? '已保存资料' : '没有改动');
      onClose();
    } catch (e) { toast(friendlyError(e), undefined, 'error'); }
    setBusy(false);
  };
  const remove = async () => {
    if (!(await confirm({ title: `删除 ${m.code}？`, body: '这台机械和它的租赁、换机、收回记录会从系统删除，不能复原。工作表里写过的机号不会变。', ok: '删除', danger: true }))) return;
    setBusy(true);
    try {
      for (const p of subs) await store.remove(p).catch(() => undefined);
      await store.remove(`machines/${m.code}`);
      toast(`已删除 ${m.code}`);
      await leaveOverlays();
      nav('/rentals', { replace: true });
    } catch (e) { toast(friendlyError(e), undefined, 'error'); setBusy(false); }
  };

  return (
    <Modal title={`修改 ${m.code}`} sub="机号不能改；机号错了请删除后重新新增。" onClose={onClose}>
      <div className="field"><label htmlFor="em-n">机械名称</label><input id="em-n" className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></div>
      <div className="grid2">
        <div className="field"><label htmlFor="em-k">种类</label><select id="em-k" className="input" value={f.kind} onChange={(e) => set('kind', e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{k}</option>)}</select></div>
        <div className="field"><label htmlFor="em-s">系列号码</label><input id="em-s" className="input" value={f.serial} onChange={(e) => set('serial', e.target.value)} /></div>
      </div>
      <div className="field"><span className="lbl">提供方</span><div className="chips">{(['own', 'supplier'] as const).map((k) => <button key={k} type="button" aria-pressed={f.provider === k} className={`choice ${f.provider === k ? 'on' : ''}`} onClick={() => set('provider', k)}>{k === 'own' ? '本公司' : '供应商'}</button>)}</div></div>
      {f.provider === 'supplier' && <div className="field"><label htmlFor="em-sp">供应商名称</label><input id="em-sp" className="input" value={f.supplierName} onChange={(e) => set('supplierName', e.target.value)} placeholder="例如：P&N、AKTIO、JPN" /></div>}
      <div className="field"><span className="lbl">状态</span><div className="chips">{(['rented', 'idle', 'repair'] as const).map((k) => <button key={k} type="button" aria-pressed={f.status === k} className={`choice ${f.status === k ? 'on' : ''}`} onClick={() => set('status', k)}>{M_STATUS[k][0]}</button>)}</div></div>
      {rented && <>
        <div className="field"><label htmlFor="em-c">租赁公司</label><CustomerInput id="em-c" value={f.client} onChange={(v) => set('client', v)} /></div>
        <div className="field"><label htmlFor="em-l">工地地点</label><input id="em-l" className="input" value={f.location} onChange={(e) => set('location', e.target.value)} /></div>
        <div className="grid2">
          <div className="field"><label htmlFor="em-rs">开始日期</label><DateInput id="em-rs" value={f.rentStart} onChange={(v) => set('rentStart', v)} /></div>
          <div className="field"><label htmlFor="em-re">结束日期</label><DateInput id="em-re" value={f.rentEnd} min={f.rentStart || undefined} onChange={(v) => set('rentEnd', v)} /></div>
        </div>
        <div className="field"><span className="lbl">计价方式</span><div className="chips">{(['day', 'week', 'month'] as RentRate[]).map((r) => <button key={r} type="button" aria-pressed={f.rate === r} className={`choice ${f.rate === r ? 'on' : ''}`} onClick={() => set('rate', r)}>{`按${RATE_LABEL[r]}`}</button>)}</div></div>
        {becameRented && <div className="field"><label htmlFor="em-inv">开单号码（选填）</label><input id="em-inv" className="input" value={f.invoiceNo} onChange={(e) => set('invoiceNo', e.target.value)} placeholder="例如：2611-93" /></div>}
      </>}
      {!rented && <div className="field"><label htmlFor="em-l2">地点</label><input id="em-l2" className="input" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder={f.status === 'repair' ? '公司维修场' : '公司场地'} /></div>}
      {f.provider === 'own' && <div className="field"><label htmlFor="em-nm">下次保养（选填）</label><DateInput id="em-nm" value={f.nextMaintenance} onChange={(v) => set('nextMaintenance', v)} /></div>}
      {becameRented && <span className="small" style={{ color: 'var(--blue-ink)' }}>保存后改为「在出租」，并在租赁记录里留一笔：{f.rentStart ? fmtDate(f.rentStart) : '今天'} → {f.rentEnd ? fmtDate(f.rentEnd) : '…'}</span>}
      <div className="dlgfoot split">
        {canDelete ? <ActButton className="btn ghost" busyText={null} disabled={busy} onClick={remove} style={{ color: 'var(--red-ink)' }}><Icon name="trash" />删除这台机械</ActButton> : <span />}
        <div style={{ display: 'flex', gap: 10 }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={busy} onClick={save}>保存</ActButton></div>
      </div>
    </Modal>
  );
}
