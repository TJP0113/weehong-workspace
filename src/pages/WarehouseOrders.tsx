/* 仓库 · 供应商订货：货仓管理员订零件、追踪到货状态。 */
import { useMemo, useState } from 'react';
import { qPartsByName, qPOActive, qPORecent, useDebounced } from '../lib/queries';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DarkZone, DSearch, DSeg, LimeAdd, usePaged } from '../components/glass';
import { useOpenWorksheets } from '../components/Layout';
import { Loading, Modal, Pill, useUi } from '../components/ui';
import { useApp } from '../lib/app';
import { waLink } from '../lib/inspection';
import { cancelOrder, createOrder, isLate, isOpen, markOrdered, PO_STATUS, setEta, receive, supplierKey, supplierText, unordered, useWaitingParts, type WaitingLine } from '../lib/purchasing';
import { useCollection } from '../lib/store';
import type { Part, POItem, PurchaseOrder, Supplier } from '../lib/types';
import { addDays, daysBetween, daysSince, fmtDate, fmtMD, includesAny, today } from '../lib/utils';

/** Everything the 仓库 page needs about ordering; shared by the stats and the list. */
export function useWarehouse(enabled = true) {
  // open orders + those received in the last 30 days; older orders are never loaded
  const active = useCollection<PurchaseOrder>(enabled ? 'purchaseOrders' : null, qPOActive);
  const recent = useCollection<PurchaseOrder>(enabled ? 'purchaseOrders' : null, qPORecent(30));
  const orders = useMemo(() => (active && recent ? [...active, ...recent].sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1)) : null), [active, recent]);
  const open = useOpenWorksheets();
  const waiting = useWaitingParts(enabled ? open || undefined : []);
  const need = waiting && orders ? unordered(waiting, orders) : undefined;
  return { orders, waiting, need };
}

type F = 'need' | 'draft' | 'open' | 'received';

export function OrdersView({ data }: { data: ReturnType<typeof useWarehouse> }) {
  const { can } = useApp();
  const { orders, waiting, need } = data;
  const [f, setF] = useState<F | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [newFor, setNewFor] = useState<POItem[] | null>(null);
  const [detail, setDetail] = useState<PurchaseOrder | null>(null);
  const [recv, setRecv] = useState<PurchaseOrder | null>(null);
  const [send, setSend] = useState<PurchaseOrder | null>(null);
  const [etaFor, setEtaFor] = useState<PurchaseOrder | null>(null);
  const edit = can('parts.order');
  const all = orders || [];
  const n = { need: need?.length || 0, draft: all.filter((o) => o.status === 'draft').length, open: all.filter(isOpen).length, received: all.filter((o) => o.status === 'received' && daysSince(o.receivedAt) <= 30).length };
  const late = all.filter(isLate).length;
  const view: F = f ?? (n.need ? 'need' : n.open ? 'open' : 'draft');
  const rows = view === 'need' ? [] : all.filter((o) => (view === 'open' ? isOpen(o) : view === 'received' ? o.status === 'received' && daysSince(o.receivedAt) <= 30 : o.status === view)).filter((o) => includesAny([o.no, o.supplier, ...o.items.map((i) => i.name), ...o.items.map((i) => i.wsNo || '')], q));
  const lines = (need || []).filter((l) => includesAny([l.part.name, l.part.code, l.ws.no, l.ws.plate, l.ws.customer], q));
  const { shown, pager, reset } = usePaged(rows, 30);
  const key = (l: WaitingLine) => `${l.ws.id}/${l.part.id}`;
  const toItems = (ls: WaitingLine[]): POItem[] => ls.map((l) => ({ name: l.part.name, code: l.part.code, position: l.part.position || '', qty: l.part.qty, unit: l.part.unit || '', wsId: l.ws.id, wsNo: l.ws.no, partId: l.part.id }));
  const chosen = lines.filter((l) => pick.has(key(l)));
  const toggle = (k: string) => setPick((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });

  return (
    <>
      <DarkZone label="供应商订货" bar={<>
        <DSeg value={view} onChange={(k) => { setF(k); reset(); }} label="订货筛选" tabs={[
          { k: 'need', l: '需要订货', n: n.need, red: true }, { k: 'draft', l: '待下单', n: n.draft },
          { k: 'open', l: late ? `已下单 · ${late} 逾期` : '已下单', n: n.open }, { k: 'received', l: '30 天内到货', n: n.received },
        ]} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="零件、供应商、单号或工作表" />
        {edit && <LimeAdd onClick={() => setNewFor([])} label="新订单" />}
        {view !== 'need' && pager}
      </>}>
        {!orders || !waiting ? <Loading /> : view === 'need' ? (
          lines.length === 0 ? <p className="kd" style={{ margin: 0 }}>所有待料零件都已经订了。</p> : (
            <>
              <div className="orows" role="table" aria-label="需要订货的零件">
                <div className="orow ohead need" role="row"><span>{edit && <input type="checkbox" aria-label="全选" checked={chosen.length === lines.length} onChange={(e) => setPick(new Set(e.target.checked ? lines.map(key) : []))} />}</span><span>零件</span><span>数量</span><span>工作表</span><span>车辆 / 顾客</span><span>待料</span><span /></div>
                {lines.map((l) => {
                  const d = daysSince(l.ws.statusSince);
                  return (
                    <div key={key(l)} className={`orow need ${pick.has(key(l)) ? 'on' : ''}`} role="row">
                      <span>{edit && <input type="checkbox" aria-label={`选 ${l.part.name}`} checked={pick.has(key(l))} onChange={() => toggle(key(l))} />}</span>
                      <span className="ell"><b>{l.part.name}</b>{l.part.position && <span className="kd"> · {l.part.position}</span>}</span>
                      <span className="num">{l.part.qty} {l.part.unit}</span>
                      <span><Link to={`/worksheets/${l.ws.id}`} className="olink">{l.ws.no}</Link></span>
                      <span className="ell kd">{[l.ws.plate || l.ws.machineCode, l.ws.customer].filter(Boolean).join(' · ')}</span>
                      <span className={`num ${d >= 3 ? 'ored' : ''}`}>{d} 天</span>
                      <span className="oact">{edit && <button className="btn sm" type="button" onClick={() => setNewFor(toItems([l]))}>订货</button>}</span>
                    </div>
                  );
                })}
              </div>
              {edit && chosen.length > 0 && <div className="obar"><span>已选 {chosen.length} 项</span><button className="btn" type="button" onClick={() => setNewFor(toItems(chosen))}>为选中的零件建立订单</button></div>}
            </>
          )
        ) : shown.length === 0 ? <p className="kd" style={{ margin: 0 }}>没有订单</p> : (
          <div className="orows" role="table" aria-label="订单">
            <div className="orow ohead" role="row"><span>单号</span><span>供应商</span><span>零件</span><span>预计到货</span><span>到货</span><span>状态</span><span /></div>
            {shown.map((o) => {
              const got = o.items.reduce((s, i) => s + Math.min(i.qty, i.received || 0), 0);
              const tot = o.items.reduce((s, i) => s + i.qty, 0);
              const st = PO_STATUS[o.status];
              return (
                <div key={o.id} className={`orow ${isLate(o) ? 'late' : ''}`} role="row">
                  <span><button type="button" className="olink" onClick={() => setDetail(o)}>{o.no}</button></span>
                  <span className="ell"><b>{o.supplier || '—'}</b></span>
                  <span className="ell kd">{o.items.map((i) => i.name).slice(0, 2).join('、')}{o.items.length > 2 ? ` 等 ${o.items.length} 项` : ''}</span>
                  <span className={`num ${isLate(o) ? 'ored' : ''}`}>{o.status === 'received' ? `${fmtMD(o.receivedAt)} 到` : o.eta ? `${fmtMD(o.eta)}${isLate(o) ? ` · 逾期 ${daysBetween(o.eta, today())} 天` : ''}` : isOpen(o) ? <span className="kd">等供应商回复</span> : '—'}</span>
                  <span className="num">{got} / {tot}</span>
                  <span><Pill tone={isLate(o) ? 'red' : st.tone}>{isLate(o) ? '逾期未到' : st.label}</Pill></span>
                  <span className="oact">
                    {edit && o.status === 'draft' && <button className="btn sm" type="button" onClick={() => setSend(o)}>下单</button>}
                    {edit && isOpen(o) && !o.eta && <button className="btn sm ghost" type="button" onClick={() => setEtaFor(o)}>填预计到货</button>}
                    {edit && isOpen(o) && <button className="btn sm" type="button" onClick={() => setRecv(o)}>到货</button>}
                    <button className="iconbtn sm" type="button" aria-label={`查看 ${o.no}`} title="查看" onClick={() => setDetail(o)}><Icon name="right" size={15} /></button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </DarkZone>
      {newFor && <NewOrder items={newFor} onClose={() => setNewFor(null)} onDone={() => { setPick(new Set()); setNewFor(null); }} />}
      {send && <SendDialog o={send} onClose={() => setSend(null)} />}
      {recv && <ReceiveDialog o={recv} onClose={() => setRecv(null)} />}
      {etaFor && <EtaDialog o={etaFor} onClose={() => setEtaFor(null)} />}
      {detail && <OrderDetail o={all.find((x) => x.id === detail.id) || detail} onClose={() => setDetail(null)} onSend={() => { setSend(detail); setDetail(null); }} onReceive={() => { setRecv(detail); setDetail(null); }} onEta={() => { setEtaFor(detail); setDetail(null); }} />}
    </>
  );
}

function NewOrder({ items: init, onClose, onDone }: { items: POItem[]; onClose: () => void; onDone: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  // part names are suggested from what is being typed (the AutoCount list can be thousands long)
  const [typing, setTyping] = useState('');
  const tq = useDebounced(typing);
  const parts = useCollection<Part>(tq.trim().length >= 2 ? 'parts' : null, qPartsByName(tq));
  const suppliers = useCollection<Supplier>('suppliers');
  const [supplier, setSupplier] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<POItem[]>(init.length ? init : [{ name: '', qty: 1, unit: '' }]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null); // WhatsApp message being edited before sending
  const setItem = (n: number, patch: Partial<POItem>) => setItems(items.map((x, i) => (i === n ? { ...x, ...patch } : x)));
  const pickSupplier = (v: string) => { setSupplier(v); const s = (suppliers || []).find((x) => x.id === supplierKey(v)); if (s?.phone && !phone) setPhone(s.phone); };
  const pickPart = (n: number, v: string) => { setTyping(v); const p = (parts || []).find((x) => x.name === v); setItem(n, { name: v, ...(p ? { code: p.code, unit: p.unit || items[n].unit } : {}) }); };
  const clean = items.filter((i) => i.name.trim() && i.qty > 0);
  const ok = !!supplier.trim() && clean.length > 0;
  const save = async (sendNow: boolean) => {
    setBusy(true);
    const r = await createOrder(staff!, { supplier, phone, items: clean, note, send: sendNow });
    toast(sendNow ? `已下单 ${r.no}，供应商回复后再填预计到货日期` : `已存为待下单 ${r.no}`);
    setBusy(false);
    onDone();
  };
  const canWa = phone.replace(/\D/g, '').length >= 9;
  if (msg !== null) return (
    <Modal title="WhatsApp 讯息" sub={`${supplier} · ${phone}`} onClose={onClose}>
      <div className="field"><label htmlFor="po-msg">讯息（可以修改）</label><textarea id="po-msg" className="input" rows={9} value={msg} onChange={(e) => setMsg(e.target.value)} autoFocus /></div>
      <span className="small muted">按下后会打开 WhatsApp，讯息已经填好，你再按发送。订单同时记为「已下单」。</span>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button className="btn ghost" type="button" onClick={() => setMsg(null)}>上一步</button>
        <a className={`btn ${msg.trim() && !busy ? '' : 'disabled'}`} href={waLink(phone, msg)} target="_blank" rel="noreferrer" onClick={(e) => { if (!msg.trim() || busy) { e.preventDefault(); return; } save(true); }}><Icon name="bell" />打开 WhatsApp 发送</a>
      </div>
    </Modal>
  );
  return (
    <Modal title="向供应商订货" sub={init.length ? `${init.length} 项待料零件` : '新订单'} onClose={onClose} wide>
      <div className="grid2">
        <div className="field"><label htmlFor="po-s">供应商</label><input id="po-s" className="input" list="po-sup" value={supplier} onChange={(e) => pickSupplier(e.target.value)} placeholder="输入或选择供应商" /><datalist id="po-sup">{(suppliers || []).map((s) => <option key={s.id} value={s.name} />)}</datalist></div>
        <div className="field"><label htmlFor="po-ph">供应商 WhatsApp（选填）</label><input id="po-ph" className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="例如：07-355 1234" /></div>
      </div>
      <div className="field"><span className="lbl">零件</span>
        <div className="col" style={{ gap: 8 }}>
          {items.map((it, n) => (
            <div key={n} className="poline">
              <input className="input" list="po-parts" aria-label="零件名称" value={it.name} onChange={(e) => pickPart(n, e.target.value)} placeholder="零件名称" />
              <input className="input" type="number" min={1} aria-label="数量" value={it.qty} onChange={(e) => setItem(n, { qty: Number(e.target.value) })} />
              <input className="input" aria-label="单位" value={it.unit || ''} onChange={(e) => setItem(n, { unit: e.target.value })} placeholder="单位" />
              <span className="small muted ell">{it.wsNo ? `${it.wsNo}${it.position ? ` · ${it.position}` : ''}` : ''}</span>
              <button className="iconbtn sm" type="button" aria-label="移除" onClick={() => setItems(items.filter((_, i) => i !== n))}><Icon name="x" size={14} /></button>
            </div>
          ))}
          <datalist id="po-parts">{(parts || []).map((p) => <option key={p.id} value={p.name} />)}</datalist>
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} type="button" onClick={() => setItems([...items, { name: '', qty: 1, unit: '' }])}><Icon name="plus" size={14} />加一项</button>
        </div>
      </div>
      <div className="field"><label htmlFor="po-n">备注（选填）</label><input id="po-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <span className="small muted">预计到货日期等供应商回复后，再在订单上填。</span>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn ghost" type="button" disabled={!ok || busy} onClick={() => save(false)}>先存为待下单</button>
        {canWa
          ? <button className="btn" type="button" disabled={!ok || busy} onClick={() => setMsg(supplierText({ supplier, items: clean, note }))}><Icon name="bell" />用 WhatsApp 下单</button>
          : <button className="btn" type="button" disabled={!ok || busy} onClick={() => save(true)}>确认已下单</button>}
      </div>
    </Modal>
  );
}

/** Draft → ordered, optionally sending the order on WhatsApp (message editable first). */
function SendDialog({ o, onClose }: { o: PurchaseOrder; onClose: () => void }) {
  const { toast } = useUi();
  const [text, setText] = useState(supplierText(o));
  const canWa = (o.phone || '').replace(/\D/g, '').length >= 9;
  const go = async () => { await markOrdered(o); toast(`${o.no} 已下单，供应商回复后再填预计到货日期`); onClose(); };
  return (
    <Modal title={`下单 · ${o.no}`} sub={o.supplier} onClose={onClose}>
      {canWa && <div className="field"><label htmlFor="sd-t">WhatsApp 讯息（可以修改）</label><textarea id="sd-t" className="input" rows={8} value={text} onChange={(e) => setText(e.target.value)} /></div>}
      {!canWa && <p className="small muted" style={{ margin: 0 }}>这个供应商没有 WhatsApp 电话。用电话下单后按确认。</p>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        {canWa && <button className="btn ghost" type="button" onClick={go}>已用电话下单</button>}
        {canWa ? <a className={`btn ${text.trim() ? '' : 'disabled'}`} href={waLink(o.phone!, text)} target="_blank" rel="noreferrer" onClick={go}><Icon name="bell" />打开 WhatsApp 发送</a> : <button className="btn" type="button" onClick={go}>确认已下单</button>}
      </div>
    </Modal>
  );
}

/** 预计到货日期 from the supplier's reply. */
function EtaDialog({ o, onClose }: { o: PurchaseOrder; onClose: () => void }) {
  const { toast } = useUi();
  const [eta, setV] = useState(o.eta || '');
  return (
    <Modal title={`预计到货日期 · ${o.no}`} sub={`${o.supplier} · ${o.items.map((i) => i.name).slice(0, 2).join('、')}${o.items.length > 2 ? ` 等 ${o.items.length} 项` : ''}`} onClose={onClose}>
      <div className="field"><label htmlFor="eta-d">供应商说什么时候到</label><input id="eta-d" type="date" className="input" value={eta} onChange={(e) => setV(e.target.value)} autoFocus /></div>
      <span className="small muted">过了这个日期还没到货，订单会标为「逾期未到」。</span>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><button className="btn" type="button" disabled={!eta} onClick={async () => { await setEta(o, eta); toast(`${o.no} 预计 ${eta} 到货`); onClose(); }}>保存</button></div>
    </Modal>
  );
}

function ReceiveDialog({ o, onClose }: { o: PurchaseOrder; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [got, setGot] = useState<number[]>(o.items.map((i) => Math.max(0, i.qty - (i.received || 0))));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await receive(o, got, staff!);
    toast(r.done ? `${o.no} 全部到货${r.arrived ? `，已通知 ${r.arrived} 项零件的维修员` : ''}` : `已记录部分到货${r.arrived ? `，已通知 ${r.arrived} 项零件的维修员` : ''}`);
    setBusy(false);
    onClose();
  };
  return (
    <Modal title={`到货入库 · ${o.no}`} sub={`${o.supplier}${o.eta ? ` · 预计 ${fmtDate(o.eta)}` : ''}`} onClose={onClose} wide>
      <span className="small muted">填这次实际收到的数量。工作表在等的零件到齐后，会自动改为已领料并通知维修员。</span>
      <table className="mini">
        <thead><tr><th>零件</th><th>工作表</th><th>订</th><th>已到</th><th>这次到货</th></tr></thead>
        <tbody>{o.items.map((it, n) => {
          const left = Math.max(0, it.qty - (it.received || 0));
          return (
            <tr key={n}>
              <td><b>{it.name}</b>{it.position ? <span className="muted"> · {it.position}</span> : null}</td>
              <td className="small">{it.wsNo || '—'}</td>
              <td className="num">{it.qty} {it.unit}</td>
              <td className="num">{it.received || 0}</td>
              <td>{left ? <input className="input" type="number" min={0} max={left} aria-label={`${it.name} 这次到货`} style={{ width: 90, height: 38 }} value={got[n]} onChange={(e) => setGot(got.map((g, i) => (i === n ? Math.max(0, Math.min(left, Number(e.target.value))) : g)))} /> : <Pill tone="green">已齐</Pill>}</td>
            </tr>
          );
        })}</tbody>
      </table>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy || got.every((g) => !g)} onClick={save}>确认入库</button>
      </div>
    </Modal>
  );
}

function OrderDetail({ o, onClose, onSend, onReceive, onEta }: { o: PurchaseOrder; onClose: () => void; onSend: () => void; onReceive: () => void; onEta: () => void }) {
  const { can } = useApp();
  const { toast, confirm } = useUi();
  const edit = can('parts.order');
  const st = PO_STATUS[o.status];
  return (
    <Modal title={`${o.no} · ${o.supplier}`} sub={`${o.createdBy} 建立 · ${fmtDate(o.createdAt)}`} onClose={onClose} wide>
      <div className="chips">
        <Pill tone={isLate(o) ? 'red' : st.tone}>{isLate(o) ? '逾期未到' : st.label}</Pill>
        {o.eta ? <span className="tag">预计 {fmtDate(o.eta)}</span> : isOpen(o) && <span className="tag amber">等供应商回复到货日期</span>}
        {o.orderedAt && <span className="tag">下单 {fmtDate(o.orderedAt)}</span>}
        {o.receivedAt && <span className="tag green">到货 {fmtDate(o.receivedAt)}</span>}
        {o.phone && <span className="tag">WhatsApp {o.phone}</span>}
      </div>
      <table className="mini">
        <thead><tr><th>零件</th><th>工作表</th><th>订</th><th>已到</th></tr></thead>
        <tbody>{o.items.map((it, n) => <tr key={n}><td><b>{it.name}</b>{it.position ? <span className="muted"> · {it.position}</span> : null}</td><td className="small">{it.wsId ? <Link to={`/worksheets/${it.wsId}`} onClick={onClose}>{it.wsNo}</Link> : '—'}</td><td className="num">{it.qty} {it.unit}</td><td className="num">{it.received || 0}</td></tr>)}</tbody>
      </table>
      {o.note && <span className="small muted">备注：{o.note}</span>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        {edit && (o.status === 'draft' || isOpen(o)) && !o.items.some((i) => i.received) ? <button className="btn ghost" type="button" style={{ color: 'var(--red-ink)' }} onClick={async () => { if (await confirm({ title: `取消 ${o.no}？`, body: '订单里的待料零件会回到「需要订货」。', ok: '取消订单', danger: true })) { await cancelOrder(o); toast(`${o.no} 已取消`); onClose(); } }}>取消订单</button> : <span />}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {o.phone && <a className="btn ghost" href={waLink(o.phone, supplierText(o))} target="_blank" rel="noreferrer"><Icon name="bell" />WhatsApp 供应商</a>}
          {edit && o.status === 'draft' && <button className="btn" type="button" onClick={onSend}>下单</button>}
          {edit && isOpen(o) && <button className="btn ghost" type="button" onClick={onEta}>{o.eta ? '修改预计到货' : '填预计到货'}</button>}
          {edit && isOpen(o) && <button className="btn" type="button" onClick={onReceive}>到货入库</button>}
        </div>
      </div>
    </Modal>
  );
}
