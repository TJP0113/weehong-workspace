import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useOpenWorksheets } from '../components/Layout';
import { qFleetDue, qInspActive, qInspDone } from '../lib/queries';
import { Icon } from '../components/Icon';
import { DarkZone, DSearch, DSeg, GlassStat, LimeAdd, PageHero, usePaged } from '../components/glass';
import { Dot, Rows } from '../components/Rows';
import { Sheet, SheetRow, Steps } from '../components/Sheet';
import { useSort, type SortState } from '../lib/useSort';
import { Loading, Modal, useUi } from '../components/ui';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { expiryLeft, failedBefore, needsRetest, stageIdx, stageLabel, stageOf, STAGES, waLink, waText, WA_KINDS, type WaKind } from '../lib/inspection';
import { NOTIFY_DAYS, plateKey, type FleetCar } from '../lib/fleet';
import { notify } from '../lib/notify';
import { store, useCollection } from '../lib/store';
import { dueCars, FleetView } from './InspFleet';
import type { Inspection, InspFile, InspStage, Tone, Worksheet } from '../lib/types';
import { daysBetween, fmtDate, fmtMD, includesAny, now, relDay, statusOf, today } from '../lib/utils';

/** Kept for older screens (search). */
export const RESULT: Record<string, [string, Tone]> = { unbooked: ['未预约', 'grey'], booked: ['待验车', 'blue'], pass: ['通过', 'green'], fail: ['不通过', 'red'] };
const READY = ['repaired', 'clerk', 'review', 'closed'];
const SOON = 30;
const DONE_DAYS = 3; // finished inspections drop off the list after this many days // days before 验车到期日 that a vehicle shows up as 即将到期

export function useInspectionActions() {
  const { staff } = useApp();
  const { toast } = useUi();
  const up = (i: Inspection, patch: Partial<Inspection>) => store.update(`inspections/${i.id}`, patch);
  return {
    async notified(i: Inspection, kind: WaKind, phone: string) {
      const notifiedList = [...(i.notified || []), { at: now(), by: staff!.name, kind }];
      await up(i, { notified: notifiedList, phone, ...(stageOf(i) === 'notify' && kind === 'expiry' ? { stage: 'book' as InspStage } : {}) });
      toast(stageOf(i) === 'notify' && kind === 'expiry' ? '已记录 WhatsApp 通知，下一步：等顾客预定日期' : '已记录 WhatsApp 讯息');
    },
    // booking only records the inspection date; the worksheet is opened on the day the car comes in
    async book(i: Inspection, date: string, place: string) {
      await up(i, { date, place, result: 'booked', stage: 'service', sentAt: '' });
      toast(`已预定 ${date} 验车，下一步：等顾客把车送到厂保养`);
    },
    async arrived(i: Inspection) {
      await up(i, { receivedAt: today() });
      await notify({ role: 'warehouse' }, `${i.plate} 已送到厂，请开保养工作表`, `${i.customer} · ${fmtMD(i.date)} 验车`, `/worksheets/new?inspection=${i.id}`, 'amber');
      toast('已记录车辆送到厂，已提醒货仓管理员开保养工作表');
    },
    async toInspect(i: Inspection) {
      await up(i, { stage: 'inspect', sentAt: '' });
      toast('维修 / 保养完成，等送去验车');
    },
    async sent(i: Inspection) {
      await up(i, { stage: 'inspect', sentAt: now() });
      toast('已送去验车，验完记录结果');
    },
    async pass(i: Inspection, o: { insurance: boolean; roadtax: boolean; nextExpiry: string; note: string }) {
      const history = [...(i.history || []), { date: i.date || today(), result: 'pass' as const, note: o.note, by: staff!.name }];
      const renew = { ...(o.insurance ? { insurance: 'todo' as const } : {}), ...(o.roadtax ? { roadtax: 'todo' as const } : {}) };
      const stage: InspStage = o.insurance || o.roadtax ? 'renew' : 'handover';
      await up(i, { result: 'pass', stage, history, renew, nextExpiry: o.nextExpiry, note: o.note || '通过' });
      await notify({ role: 'admin' }, `${i.plate} 验车通过`, `${i.customer} · ${staff!.name}`, `/inspections/${i.id}`, 'green');
      toast(stage === 'renew' ? '已记录通过，下一步：更新保险 / 路税' : '已记录通过，下一步：完成交车');
    },
    async fail(i: Inspection, o: { note: string; reports: InspFile[]; nextDate: string; place: string }) {
      const history = [...(i.history || []), { date: i.date || today(), result: 'fail' as const, note: o.note, reports: o.reports, by: staff!.name }];
      const patch: Partial<Inspection> = o.nextDate
        ? { history, attempt: (i.attempt || 1) + 1, date: o.nextDate, place: o.place, result: 'booked', stage: 'service', sentAt: '', worksheetId: '', note: `不通过：${o.note}` }
        : { history, attempt: (i.attempt || 1) + 1, date: '', result: 'unbooked', stage: 'book', sentAt: '', worksheetId: '', note: `不通过：${o.note}` };
      await up(i, patch);
      await notify({ role: 'warehouse' }, `${i.plate} 验车不通过`, `${o.note} · 需要开维修工作表${o.nextDate ? ` · 复验 ${o.nextDate}` : ''}`, `/inspections/${i.id}`, 'red');
      await notify({ role: 'admin' }, `${i.plate} 验车不通过`, `${i.customer} · ${o.note}`, `/inspections/${i.id}`, 'red');
      toast(o.nextDate ? `已记录不通过，已预定 ${o.nextDate} 复验，已通知货仓管理员开维修工作表` : '已记录不通过，请再和顾客预定复验日期');
    },
    async renewed(i: Inspection, renew: NonNullable<Inspection['renew']>) {
      const left = (['insurance', 'roadtax'] as const).some((k) => renew[k] === 'todo');
      await up(i, { renew, ...(left ? {} : { stage: 'handover' as InspStage }) });
      toast(left ? '已保存' : '保险 / 路税都更新好了，下一步：完成交车');
    },
    async handover(i: Inspection) {
      await up(i, { stage: 'invoice', handedAt: now() });
      await notify({ role: 'clerk' }, `${i.plate} 验车完成，请开单`, `${i.customer}`, `/inspections/${i.id}`, 'amber');
      toast('已完成交车，已通知文员开单');
    },
    async invoice(i: Inspection, no: string) {
      await up(i, { stage: 'done', invoiceNo: no, invoicedAt: now() });
      // the next round starts as a reminder on the next due date
      if (i.nextExpiry) await store.set(`inspFleet/${plateKey(i.plate)}`, { plate: i.plate, customer: i.customer, model: i.model || '', phone: i.phone || '', expiry: i.nextExpiry, updatedAt: now() }, true);
      toast(i.nextExpiry ? `已开单 ${no}，这次验车完成；顾客名单的到期日已更新为 ${i.nextExpiry}` : `已开单 ${no}，这次验车完成`);
    },
  };
}

/** The button(s) for the current step, plus their dialogs. Used on the list cards and the detail page. */
export function InspActions({ i, ws, big }: { i: Inspection; ws?: Worksheet; big?: boolean }) {
  const { can, statuses } = useApp();
  const act = useInspectionActions();
  const [dlg, setDlg] = useState<'wa' | 'book' | 'result' | 'renew' | 'invoice' | null>(null);
  const { confirm } = useUi();
  const s = stageOf(i);
  const edit = can('inspection.edit');
  const cls = `btn ${big ? 'big' : ''}`;
  const retest = failedBefore(i);
  // after a failed test the earlier worksheet no longer counts: a new repair worksheet is needed
  const lastFail = [...(i.history || [])].reverse().find((h) => h.result === 'fail')?.date || '';
  const cur = ws && (!lastFail || ws.createdAt.slice(0, 10) >= lastFail) ? ws : undefined;
  const ready = !!cur && READY.includes(cur.status);
  const btns: JSX.Element[] = [];
  const t0 = today();
  const testDay = !i.date || i.date <= t0; // 记录结果 only from the test date on
  const left = i.date ? daysBetween(t0, i.date) : 0;
  const arrived = !!i.receivedAt || retest || !!cur; // a retest car is already with us; a worksheet means the car came in
  const note = (k: string, text: string) => btns.push(<span key={k} className={big ? 'small muted' : 'kd small'} style={{ alignSelf: 'center' }}>{text}</span>);
  // one button for the current step only
  if (s === 'notify' && edit) btns.push(<button key="wa" className={cls} type="button" onClick={() => setDlg('wa')}><Icon name="bell" />WhatsApp 通知顾客</button>);
  if (s === 'book' && edit) btns.push(<button key="bk" className={cls} type="button" onClick={() => setDlg('book')}>登记{retest ? '复验' : ''}预定日期</button>);
  if (s === 'service') {
    if (!arrived) {
      if (edit) btns.push(<button key="ar" className={cls} type="button" onClick={() => act.arrived(i)}>车已送到厂</button>);
      else note('ar', `等顾客把车送到厂 · ${fmtMD(i.date)} 验车`);
    } else if (!cur) {
      if (can('ws.create')) btns.push(<Link key="ws" className={cls} to={`/worksheets/new?inspection=${i.id}`}>开{retest ? '维修' : '保养'}工作表</Link>);
      else note('ws', `等货仓管理员开${retest ? '维修' : '保养'}工作表`);
      if (edit && big) btns.push(<button key="skip" className="btn ghost" type="button" onClick={() => act.toInspect(i)}>不用{retest ? '维修' : '保养'}，直接验车</button>);
    } else if (!ready) note('st', `${retest ? '维修' : '保养'}：${statusOf(statuses, cur.status).label} · ${cur.no}`);
    else if (edit) btns.push(<button key="rd" className={cls} type="button" onClick={() => act.toInspect(i)}>{retest ? '维修' : '保养'}完成，准备验车</button>);
  }
  if (s === 'inspect') {
    if (!testDay) note('wait', `${fmtMD(i.date)} 验车 · 还有 ${left} 天`);
    else if (!edit) note('wait', i.sentAt ? '验车中，等结果' : '今天验车');
    else if (!i.sentAt) btns.push(<button key="se" className={cls} type="button" onClick={() => act.sent(i)}>已送去验车</button>);
    else btns.push(<button key="rs" className={cls} type="button" onClick={() => setDlg('result')}>记录{retest ? '复验' : '验车'}结果</button>);
  }
  if (edit) {
    if (s === 'renew') btns.push(<button key="rn" className={cls} type="button" onClick={() => setDlg('renew')}>更新保险 / 路税</button>);
    if (s === 'handover') btns.push(<button key="ho" className={cls} type="button" onClick={async () => { if (await confirm({ title: `${i.plate} 完成交车？`, body: '确认车辆已交还顾客，下一步由文员开单。', ok: '完成交车' })) act.handover(i); }}>完成交车</button>);
    if (s === 'invoice') btns.push(<button key="iv" className={cls} type="button" onClick={() => setDlg('invoice')}>开单</button>);
  }
  if (edit && s !== 'notify' && s !== 'done' && big) btns.push(<button key="wa2" className="btn ghost" type="button" onClick={() => setDlg('wa')}><Icon name="bell" />WhatsApp 顾客</button>);
  return (
    <>
      {btns}
      {dlg === 'wa' && <WhatsAppDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'book' && <BookDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'result' && <ResultDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'renew' && <InsureDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'invoice' && <InvoiceDialog i={i} onClose={() => setDlg(null)} />}
    </>
  );
}

type Tab = 'today' | 'notify' | 'book' | 'booked' | 'service' | 'inspect' | 'after' | 'retest' | 'done';

export default function Inspections() {
  const { can, statuses } = useApp();
  // in-progress inspections + those finished in the last 3 days; older ones stay on the server
  const active = useCollection<Inspection>('inspections', qInspActive);
  const doneRecent = useCollection<Inspection>('inspections', qInspDone(DONE_DAYS));
  const rows = useMemo(() => (active && doneRecent ? [...active, ...doneRecent] : null), [active, doneRecent]);
  // worksheets of inspections in progress are open worksheets: reuse that listener (shared with the nav)
  const wss = useOpenWorksheets();
  const [tab, setTab] = useBackState<Tab | null>('insp.tab', null); // null = everything still in progress + finished in the last 3 days
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(false);
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'fleet' ? 'fleet' : 'flow';
  const setView = (v: string) => setParams(v === 'fleet' ? { view: 'fleet' } : {}, { replace: true });
  const fleet = useCollection<FleetCar>('inspFleet', qFleetDue(NOTIFY_DAYS));
  const t0 = today();
  // finished vehicles stay on the list for 3 days only
  const doneAt = (x: Inspection) => x.invoicedAt || x.handedAt || x.createdAt;
  const all = (rows || []).filter((x) => stageOf(x) !== 'done' || Date.now() - new Date(doneAt(x)).getTime() <= DONE_DAYS * 864e5);
  const inTab = (x: Inspection, k: Tab) => {
    const s = stageOf(x);
    if (k === 'today') return x.date === t0 && ['service', 'inspect'].includes(s);
    // 已预定: an inspection date is booked and there is no result yet (waiting for the car, servicing, or at the test)
    if (k === 'booked') return !!x.date && ['service', 'inspect'].includes(s);
    // 验车 also lists passed vehicles still being finished (insurance / road tax, handover, invoice)
    if (k === 'inspect') return ['inspect', 'renew', 'handover', 'invoice'].includes(s);
    if (k === 'retest') return needsRetest(x);
    return s === k;
  };
  const inView = (x: Inspection) => (tab ? inTab(x, tab) : true);
  const n = (k: Tab) => all.filter((x) => inTab(x, k)).length;
  const soon = dueCars(fleet || [], rows || []).length; // roster vehicles inside the 14-day window, not yet notified
  const order = (x: Inspection) => `${String(stageIdx(stageOf(x)) === 7 ? 9 : 0)}${x.date || x.expiry || '9999'}`;
  const sorted = [...all].sort((a, b) => (order(a) > order(b) ? 1 : -1));
  const list = sorted.filter((x) => inView(x) && includesAny([x.plate, x.customer, x.model, x.phone], q));
  const sorter = useSort<Inspection>('inspections', [
    { k: 'date', l: '验车日期', v: (x) => x.date },
    { k: 'expiry', l: '到期日', v: (x) => x.expiry },
    { k: 'plate', l: '车牌', v: (x) => x.plate },
    { k: 'customer', l: '顾客', v: (x) => x.customer },
    { k: 'stage', l: '阶段', v: (x) => stageIdx(stageOf(x)) },
    { k: 'created', l: '登记日期', v: (x) => x.createdAt, dir: 'desc' },
  ]);
  const { shown, pager, reset } = usePaged(sorter.apply(list), 12);
  // latest worksheet made for this inspection
  // a linked worksheet that is not among the open ones has been closed, so its work is done
  const wsOf = (i: Inspection) => (wss || []).find((w) => w.id === i.worksheetId) || (wss || []).find((w) => w.source?.kind === 'inspection' && w.source.id === i.id)
    || (i.worksheetId ? ({ id: i.worksheetId, no: '', status: 'closed', createdAt: '9999' } as Worksheet) : undefined);
  const pick = (k: Tab) => { setTab(tab === k ? null : k); reset(); }; // press the chosen tab again to see everything
  const switcher = <DSeg value={view} onChange={setView} label="验车页面" tabs={[{ k: 'flow', l: '验车流程', n: all.length }, { k: 'fleet', l: '顾客名单', n: soon, red: true }]} />;
  return (
    <>
      <PageHero label="验车服务"
        kicker={<span className="datechip">通知顾客 → 预定日期 → 车送到厂 → 维修保养 → 验车 → 交车开单</span>}
        title={<>验车<br />服务</>}
        side={<GlassStat title="验车概况" items={[
          { n: n('today'), unit: '辆', label: '今天验车', tone: n('today') ? 'amber' : undefined, onClick: () => { setView('flow'); pick('today'); }, on: view === 'flow' && tab === 'today' },
          { n: n('book'), unit: '辆', label: '待预定', onClick: () => pick('book'), on: tab === 'book' },
          { n: n('inspect'), unit: '辆', label: '验车', onClick: () => pick('inspect'), on: tab === 'inspect' },
          { n: n('retest'), unit: '辆', label: '需复验', tone: n('retest') ? 'red' : undefined, onClick: () => pick('retest'), on: tab === 'retest' },
        ]} />}
      />
      {view === 'fleet' ? <FleetView insp={rows || []} switcher={switcher} /> : <DarkZone label="验车车辆" bar={<>
        {switcher}
        <DSeg value={(tab || '') as Tab} onChange={(k) => { if (k) pick(k); else { setTab(null); reset(); } }} label="验车阶段" tabs={[
          { k: '' as Tab, l: '全部', n: all.length },
          ...(n('notify') ? [{ k: 'notify' as Tab, l: '待通知', n: n('notify') }] : []), { k: 'book', l: '待预定', n: n('book') }, { k: 'booked', l: '已预定', n: n('booked') },
          { k: 'service', l: '维修保养', n: n('service') }, { k: 'inspect', l: '验车', n: n('inspect') },
          { k: 'retest', l: '需复验', n: n('retest'), red: true },
        ]} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="车牌、顾客或电话" />
        {sorter.pill}
        {can('inspection.edit') && <LimeAdd onClick={() => setAdd(true)} label="登记验车" />}
        {pager}
      </>}>
        {!rows || !wss ? <Loading /> : shown.length === 0 ? <p className="kd" style={{ margin: 0 }}>没有符合的车辆</p> : (
          <InspRows rows={shown} wsOf={wsOf} sort={sorter.sort} onSort={(k) => { sorter.choose(k); reset(); }} />
        )}
      </DarkZone>}
      {add && <AddInspection onClose={() => setAdd(false)} />}
    </>
  );
}

function AddInspection({ onClose }: { onClose: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ plate: '', customer: '', model: '', phone: '', expiry: '', date: '', place: '' });
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    const stage: InspStage = f.date ? 'service' : 'book';
    const plate = f.plate.trim().toUpperCase();
    await store.add('inspections', { ...f, plate, result: f.date ? 'booked' : 'unbooked', stage, note: '', attempt: 1, history: [], notified: [], createdAt: now() });
    if (f.expiry) await store.set(`inspFleet/${plateKey(plate)}`, { plate, customer: f.customer, phone: f.phone, model: f.model, expiry: f.expiry, updatedAt: now() }, true);
    if (f.date) await notify({ role: 'warehouse' }, `${f.plate.toUpperCase()} 预定 ${f.date} 验车`, `${f.customer} · 请安排维修 / 保养`, '/inspections');
    toast(f.date ? '已登记，已通知货仓管理员安排维修 / 保养' : '已登记，下一步：登记顾客预定日期');
    onClose();
  };
  return (
    <Modal title="登记验车" sub={`顾客已经联络好要验车时用；还没联络的车辆请放进「顾客名单」，到期前 ${NOTIFY_DAYS} 天（3 个礼拜）会提醒`} onClose={onClose}>
      <div className="grid2">
        <div className="field"><label htmlFor="i-p">车牌</label><input id="i-p" className="input" value={f.plate} onChange={(e) => set('plate', e.target.value)} /></div>
        <div className="field"><label htmlFor="i-c">顾客公司</label><input id="i-c" className="input" value={f.customer} onChange={(e) => set('customer', e.target.value)} /></div>
        <div className="field"><label htmlFor="i-m">车型</label><input id="i-m" className="input" value={f.model} onChange={(e) => set('model', e.target.value)} /></div>
        <div className="field"><label htmlFor="i-ph">顾客 WhatsApp 电话</label><input id="i-ph" className="input" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="例如：012-345 6789" /></div>
        <div className="field"><label htmlFor="i-x">验车到期日</label><input id="i-x" type="date" className="input" value={f.expiry} onChange={(e) => set('expiry', e.target.value)} /></div>
        <div className="field"><label htmlFor="i-d">验车日期（顾客已预定才填）</label><input id="i-d" type="date" className="input" value={f.date} onChange={(e) => set('date', e.target.value)} /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="i-pl">验车地点（选填）</label><input id="i-pl" className="input" value={f.place} onChange={(e) => set('place', e.target.value)} placeholder="例如：PUSPAKOM 新山" /></div>
      </div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><button className="btn" type="button" disabled={!f.plate || !f.customer} onClick={save}>登记</button></div>
    </Modal>
  );
}

/** Opens WhatsApp with a ready message; the message is sent by the person, the system only records it. */
export function WhatsAppDialog({ i, onClose, kind: k0, onSent }: { i: Inspection; onClose: () => void; kind?: WaKind; onSent?: (kind: WaKind, phone: string) => Promise<void> }) {
  const s = stageOf(i);
  const def: WaKind = k0 || (s === 'notify' ? 'expiry' : s === 'service' || s === 'book' ? (needsRetest(i) && s === 'service' ? 'fail' : 'booked') : ['renew', 'handover', 'invoice', 'done'].includes(s) ? 'pass' : 'booked');
  const [kind, setKind] = useState<WaKind>(def);
  const [phone, setPhone] = useState(i.phone || '');
  const [text, setText] = useState(waText(i, def));
  const { notified } = useInspectionActions();
  const choose = (k: WaKind) => { setKind(k); setText(waText(i, k)); };
  const ok = phone.replace(/\D/g, '').length >= 9;
  return (
    <Modal title={`WhatsApp · ${i.plate}`} sub={`${i.customer}${i.expiry ? ` · 验车到期 ${fmtDate(i.expiry)}` : ''}`} onClose={onClose}>
      <div className="chips" role="group" aria-label="讯息内容">{WA_KINDS.map((x) => <button key={x.k} type="button" aria-pressed={kind === x.k} className={`choice ${kind === x.k ? 'on' : ''}`} onClick={() => choose(x.k)}>{x.l}</button>)}</div>
      <div className="field"><label htmlFor="wa-ph">顾客 WhatsApp 电话</label><input id="wa-ph" className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="例如：012-345 6789" /></div>
      <div className="field"><label htmlFor="wa-t">讯息（可以修改）</label><textarea id="wa-t" className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <span className="small muted">按下后会打开 WhatsApp，讯息已经填好，你检查后按发送。系统会记下这次通知。</span>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <a className={`btn ${ok ? '' : 'disabled'}`} aria-disabled={!ok} href={ok ? waLink(phone, text) : undefined} target="_blank" rel="noreferrer"
          onClick={async (e) => { if (!ok) { e.preventDefault(); return; } if (onSent) await onSent(kind, phone); else await notified(i, kind, phone); onClose(); }}>用 WhatsApp 发送</a>
      </div>
    </Modal>
  );
}

export function BookDialog({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const { book } = useInspectionActions();
  const [date, setDate] = useState('');
  const [place, setPlace] = useState(i.place || '');
  return (
    <Modal title={`顾客预定${failedBefore(i) ? '复验' : '验车'}日期 · ${i.plate}`} sub={`${i.customer}${i.expiry ? ` · 验车到期 ${fmtDate(i.expiry)}` : ''}`} onClose={onClose}>
      <div className="grid2"><div className="field"><label htmlFor="b-d">验车日期</label><input id="b-d" type="date" min={today()} className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div><div className="field"><label htmlFor="b-p">验车地点（选填）</label><input id="b-p" className="input" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="例如：PUSPAKOM 新山" /></div></div>
      {i.expiry && date && date > i.expiry && <span className="small" style={{ color: 'var(--amber-ink)' }}>这个日期已经超过验车到期日 {fmtDate(i.expiry)}</span>}
      <span className="small muted">预定后会通知货仓管理员安排维修 / 保养。</span>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><button className="btn" type="button" disabled={!date} onClick={async () => { await book(i, date, place); onClose(); }}>确认预定</button></div>
    </Modal>
  );
}

export function ResultDialog({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const act = useInspectionActions();
  const { toast } = useUi();
  const [pass, setPass] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [insurance, setInsurance] = useState(false);
  const [roadtax, setRoadtax] = useState(false);
  const [nextExpiry, setNextExpiry] = useState('');
  const [reports, setReports] = useState<InspFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const [nextDate, setNextDate] = useState('');
  const [place, setPlace] = useState(i.place || '');
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = async (files: File[]) => {
    setUploading((x) => x + files.length);
    for (const f of files) {
      try {
        const path = `inspections/${i.id}/${Date.now()}-${f.name.replace(/[^\w.-]/g, '_')}`;
        const url = await store.upload(path, f);
        setReports((r) => [...r, { url, path, name: f.name, type: f.type }]);
      } catch (e: any) { toast(`上传失败：${e.message}`); }
      setUploading((x) => x - 1);
    }
  };
  const save = async () => {
    if (pass) await act.pass(i, { insurance, roadtax, nextExpiry, note: note.trim() });
    else await act.fail(i, { note: note.trim(), reports, nextDate, place });
    onClose();
  };
  const toggle = (on: boolean, set: (v: boolean) => void, label: string) => <button type="button" aria-pressed={on} className={`choice ${on ? 'on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => set(!on)}>{on && <Icon name="check" size={13} stroke={3} />}{label}</button>;
  return (
    <Modal title={`记录${failedBefore(i) ? '复验' : '验车'}结果 · ${i.plate}`} sub={`${i.customer} · ${fmtMD(i.date)} · 第 ${i.attempt || 1} 次`} onClose={onClose}>
      <div className="grid2">
        <button type="button" className={`choice ${pass === true ? 'on' : ''}`} style={{ minHeight: 64, ...(pass === true ? { borderColor: 'var(--green)', background: 'var(--green-bg)' } : {}) }} onClick={() => setPass(true)}>通过</button>
        <button type="button" className={`choice ${pass === false ? 'on' : ''}`} style={{ minHeight: 64, ...(pass === false ? { borderColor: 'var(--red)', background: 'var(--red-bg)' } : {}) }} onClick={() => setPass(false)}>不通过</button>
      </div>
      {pass === true && <>
        <div className="field"><span className="lbl">要帮顾客更新保险 / 路税吗？</span>
          <div className="chips">{toggle(insurance, setInsurance, '更新保险')}{toggle(roadtax, setRoadtax, '更新路税')}</div>
          <span className="small muted">{insurance || roadtax ? '下一步先更新，完成后交车' : '都不用的话，下一步直接交车'}</span>
        </div>
        <div className="grid2">
          <div className="field"><label htmlFor="res-x">下次验车到期日（选填）</label><input id="res-x" type="date" className="input" value={nextExpiry} onChange={(e) => setNextExpiry(e.target.value)} /></div>
          <div className="field"><label htmlFor="res-n">备注（选填）</label><input id="res-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
      </>}
      {pass === false && <>
        <div className="field"><label htmlFor="res-f">不通过的原因（必填）</label><input id="res-f" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：刹车效能不足" /></div>
        <div className="field"><span className="lbl">Fail Report（照片或 PDF，可多个）</span>
          <div className="entryline">
            {reports.map((r) => <span key={r.path} className="filechip"><a href={r.url} target="_blank" rel="noreferrer"><Icon name="ws" size={14} />{r.name}</a><button type="button" aria-label={`移除 ${r.name}`} onClick={() => setReports(reports.filter((x) => x.path !== r.path))}><Icon name="x" size={12} /></button></span>)}
            <button className="btn ghost sm" type="button" onClick={() => fileRef.current?.click()}><Icon name="camera" size={14} />上传 Fail Report</button>
            {uploading > 0 && <span className="small muted">上传中…</span>}
          </div>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { upload(Array.from(e.target.files || [])); e.target.value = ''; }} />
        </div>
        <div className="grid2">
          <div className="field"><label htmlFor="res-d">预定下次验车日期</label><input id="res-d" type="date" min={today()} className="input" value={nextDate} onChange={(e) => setNextDate(e.target.value)} /></div>
          <div className="field"><label htmlFor="res-pl">验车地点（选填）</label><input id="res-pl" className="input" value={place} onChange={(e) => setPlace(e.target.value)} /></div>
        </div>
        <span className="small muted">{nextDate ? '会通知货仓管理员开维修工作表，修好后复验。' : '还没和顾客定日期的话可以先空着，之后再预定。'}</span>
      </>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><button className="btn" type="button" disabled={pass === null || uploading > 0 || (pass === false && !note.trim())} onClick={save}>保存结果</button></div>
    </Modal>
  );
}

function InsureDialog({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const { renewed } = useInspectionActions();
  const [r, setR] = useState({ ...(i.renew || {}) });
  const items = ([['insurance', '保险'], ['roadtax', '路税']] as const).filter(([k]) => r[k]);
  return (
    <Modal title={`更新保险 / 路税 · ${i.plate}`} sub={i.customer} onClose={onClose}>
      {items.map(([k, l]) => {
        const done = r[k] === 'done';
        const ek = `${k}Expiry` as 'insuranceExpiry' | 'roadtaxExpiry';
        return (
          <div key={k} className="sub" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: 14 }}>
            <b style={{ width: 48 }}>{l}</b>
            <button type="button" aria-pressed={done} className={`choice ${done ? 'on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setR({ ...r, [k]: done ? 'todo' : 'done' })}>{done && <Icon name="check" size={13} stroke={3} />}已更新</button>
            <label className="small muted" htmlFor={`ex-${k}`}>新到期日</label>
            <input id={`ex-${k}`} type="date" className="input" style={{ width: 170 }} value={r[ek] || ''} onChange={(e) => setR({ ...r, [ek]: e.target.value })} />
          </div>
        );
      })}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><button className="btn" type="button" onClick={async () => { await renewed(i, r); onClose(); }}>保存</button></div>
    </Modal>
  );
}

function InvoiceDialog({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const { invoice } = useInspectionActions();
  const [no, setNo] = useState('');
  return (
    <Modal title={`开单 · ${i.plate}`} sub={`${i.customer} · 验车通过${i.handedAt ? ` · ${fmtMD(i.handedAt)} 已交车` : ''}`} onClose={onClose}>
      <span className="small muted">在 AutoCount 开好单后，把开单号码填在这里，这次验车就完成了。</span>
      <div className="field"><label htmlFor="iv-no">开单号码</label><input id="iv-no" className="input" autoFocus value={no} onChange={(e) => setNo(e.target.value)} placeholder="例如：INV-2026-0123" onKeyDown={async (e) => { if (e.key === 'Enter' && no.trim()) { await invoice(i, no.trim()); onClose(); } }} /></div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><button className="btn" type="button" disabled={!no.trim()} onClick={async () => { await invoice(i, no.trim()); onClose(); }}>完成开单</button></div>
    </Modal>
  );
}

/* Inspections as one row each; a row opens the sheet with the flow, the details and the current step's button. */
function inspInfo(i: Inspection, w: Worksheet | undefined, statuses: ReturnType<typeof useApp>['statuses']) {
  const t0 = today();
  const s = stageOf(i);
  const idx = stageIdx(s);
  const left = expiryLeft(i);
  const dateLeft = i.date ? daysBetween(t0, i.date) : null;
  const red = needsRetest(i);
  const when = ['notify', 'book'].includes(s)
    ? (i.expiry ? `到期 ${fmtMD(i.expiry)}${left !== null ? (left < 0 ? ` · 已过期 ${-left} 天` : ` · 还有 ${left} 天`) : ''}` : '没有到期日')
    : i.date && s !== 'done' && !['renew', 'handover', 'invoice'].includes(s) ? `${fmtMD(i.date)} 验车${dateLeft === 0 ? ' · 今天' : dateLeft !== null && dateLeft > 0 ? ` · 还有 ${dateLeft} 天` : ''}` : '';
  const meta = s === 'done' ? `${fmtMD(i.invoicedAt || i.handedAt)} 完成` : w && ['service', 'inspect'].includes(s) ? `${w.no} · ${statusOf(statuses, w.status).label}` : (i.notified?.length ? `已 WhatsApp 通知 ${i.notified.length} 次 · ${fmtMD(i.notified[i.notified.length - 1].at)}` : '还没通知顾客');
  const tone = red ? 'red' : s === 'done' ? 'green' : (left !== null && left <= 7 && idx < 2) ? 'amber' : 'blue';
  return { s, idx, left, red, when, meta, tone };
}

function InspRows({ rows, wsOf, sort, onSort }: { rows: Inspection[]; wsOf: (i: Inspection) => Worksheet | undefined; sort?: SortState | null; onSort?: (k: string) => void }) {
  const { statuses } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const cur = rows.find((i) => i.id === sel);
  const steps = STAGES.filter((x) => x.k !== 'done');
  return (
    <>
      <Rows rows={rows} label="验车车辆" onOpen={(i) => setSel(i.id)} sort={sort} onSort={onSort}
        tone={(i) => (needsRetest(i) ? 'late' : '')}
        rowLabel={(i) => `${i.plate} ${i.customer}，查看验车流程`}
        cols={[
          { h: '车牌', w: '112px', m: 'main', sk: 'plate', c: (i) => <span className="dplate">{i.plate}</span> },
          { h: '顾客', w: 'minmax(140px, 1.4fr)', m: 'main', cls: 'b', sk: 'customer', c: (i) => i.customer || '—' },
          { h: '阶段', w: 'minmax(130px, 1.1fr)', sk: 'stage', c: (i) => { const f = inspInfo(i, wsOf(i), statuses); return <Dot tone={f.tone}>{stageLabel(i)}{(i.attempt || 1) > 1 ? ` · 第 ${i.attempt} 次` : ''}</Dot>; } },
          { h: '日期', w: 'minmax(150px, 1.3fr)', cls: 'k', sk: 'date', c: (i) => inspInfo(i, wsOf(i), statuses).when || '—' },
          { h: '进度', w: 'minmax(170px, 1.5fr)', m: 'none', cls: 'k', c: (i) => inspInfo(i, wsOf(i), statuses).meta },
          { h: '流程', w: '56px', m: 'side', c: (i) => { const f = inspInfo(i, wsOf(i), statuses); return <b className={`num ${f.red ? 'red' : ''}`}>{f.s === 'done' ? '完成' : `${f.idx + 1}/${steps.length}`}</b>; } },
        ]} />
      {cur && (() => {
        const w = wsOf(cur);
        const f = inspInfo(cur, w, statuses);
        return (
          <Sheet label={`验车 ${cur.plate}`} badge={cur.plate} title={cur.customer || '—'} sub={[cur.model, cur.phone].filter(Boolean).join(' · ') || undefined} onClose={() => setSel(null)}
            chips={<>
              <span className={`dchip ${f.red ? 'red' : ''}`}>{stageLabel(cur)}</span>
              {f.when && <span className="dchip">{f.when}</span>}
              {(cur.attempt || 1) > 1 && <span className="dchip">第 {cur.attempt} 次</span>}
              {f.s === 'done' && cur.invoiceNo && <span className="dchip">开单 {cur.invoiceNo}</span>}
            </>}
            foot={<><InspActions i={cur} ws={w} /><Link className="btn ghost" to={`/inspections/${cur.id}`}>流程详情</Link></>}>
            <Steps labels={steps.map((x) => x.short)} cur={f.s === 'done' ? steps.length : f.idx} red={f.red} />
            <div>
              <SheetRow k="到期日">{cur.expiry ? `${fmtDate(cur.expiry)}${f.left !== null ? (f.left < 0 ? ` · 已过期 ${-f.left} 天` : ` · 还有 ${f.left} 天`) : ''}` : '—'}</SheetRow>
              <SheetRow k="验车日期">{cur.date ? `${fmtDate(cur.date)}${cur.place ? ` · ${cur.place}` : ''}` : '还没预定'}</SheetRow>
              <SheetRow k="维修 / 保养">{w ? <Link to={`/worksheets/${w.id}`}>{w.no} · {statusOf(statuses, w.status).label}</Link> : '还没开工作表'}</SheetRow>
              <SheetRow k="WhatsApp">{cur.notified?.length ? `已通知 ${cur.notified.length} 次 · 最近 ${fmtMD(cur.notified[cur.notified.length - 1].at)}` : '还没通知顾客'}</SheetRow>
              {cur.note && <SheetRow k="备注">{cur.note}</SheetRow>}
            </div>
          </Sheet>
        );
      })()}
    </>
  );
}
