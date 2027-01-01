import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { inspWords } from '../lib/searchWords';
import { t } from '../lib/i18n';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useOpenWorksheets } from '../components/Layout';
import { qFleetDue, qInspActive, qInspDone } from '../lib/queries';
import { Icon } from '../components/Icon';
import { DateInput } from '../components/DateInput';
import { DarkZone, DSearch, DSeg, GlassStat, LimeAdd, NoMatch, PageHero, usePaged } from '../components/glass';
import { useListFilter } from '../lib/useListFilter';
import { ExportList, type ExportCol } from '../components/ExportList';
import { Dot, Rows } from '../components/Rows';
import { Sheet, SheetRow, Steps } from '../components/Sheet';
import { useSort, type SortState } from '../lib/useSort';
import { ActButton, Loading, Missing, Modal, useUi } from '../components/ui';
import { friendlyError } from '../lib/friendlyError';
import { useBackState } from '../lib/useBackState';
import { getPrefs } from '../lib/prefs';
import { useApp } from '../lib/app';
import { defaultNextExpiry, qrUrl, bookingUrl, expiryLeft, failedBefore, needsRetest, renewOnly, renewText, SERVICES, stageIdx, stageLabel, stageOf, STAGES, tiCanSend, tiQueue, tiText, waLink, waText, WA_KINDS, WA_LANGS, type WaKind, type WaLang } from '../lib/inspection';
import { NOTIFY_DAYS, plateKey, saveFleet, type FleetCar } from '../lib/fleet';
import { callApi, notifyT } from '../lib/notify';
import { DEMO } from '../lib/firebase';
import { store, useCollection } from '../lib/store';
import { changeStatus, logChange, shrink } from '../lib/actions';
import { DONE_KEEP_DAYS, HOLD_STATES } from '../lib/defaults';
import { customerCodeOf, customerPhone, findCustomer, phoneAfterPick, rememberPhone } from '../lib/customers';
import { CustomerInput } from '../components/CustomerInput';
import { FleetView } from './InspFleet';
import { dueCars } from '../lib/fleet';
import { tr } from '../lib/autoTranslate';
import { MarkStar, useInspMarks } from '../components/InspMark';
import type { Customer, InspMark, Inspection, InspBilling, InspFile, InspService, InspStage, Tone, Worksheet } from '../lib/types';
import { daysBetween, fmtDate, fmtMD, includesAny, now, oneDot, statusOf, today } from '../lib/utils';

/** Kept for older screens (search). */
export const RESULT: Record<string, [string, Tone]> = { unbooked: ['未预约', 'grey'], booked: ['待验车', 'blue'], pass: ['通过', 'green'], fail: ['不通过', 'red'] };
const READY = ['repaired', 'clerk', 'review', 'closed'];
const DONE_DAYS = DONE_KEEP_DAYS; // finished inspections drop off the list after this many days // days before 验车到期日 that a vehicle shows up as 即将到期

/** 刚排队的单请后端马上送去 TrustInsure；失败没关系，排程每 5 分钟会再送 */
const tiPush = (id: string, x: { ti?: unknown }) => { if (x.ti && !DEMO) callApi('/api/trustinsure/send', { id }).catch(() => undefined); };

export function useInspectionActions() {
  const { staff, statuses } = useApp();
  const { toast } = useUi();
  const up = (i: Inspection, patch: Partial<Inspection>) => store.update(`inspections/${i.id}`, patch);
  return {
    async notified(i: Inspection, kind: WaKind, phone: string) {
      const notifiedList = [...(i.notified || []), { at: now(), by: staff!.name, kind }];
      await up(i, { notified: notifiedList, phone, ...(stageOf(i) === 'notify' && kind === 'expiry' ? { stage: 'book' as InspStage } : {}) });
      toast(stageOf(i) === 'notify' && kind === 'expiry' ? '已记录 WhatsApp 通知，下一步：等顾客确认要验车和日期' : '已记录 WhatsApp 讯息');
    },
    // 2: the customer confirms and says which day they want; the clerk then books it on the PUSPAKOM website
    // 同时记下顾客要的服务；这次不验车、只更新保险 / 路税的，直接到更新那一步
    async want(i: Inspection, date: string, note: string, services: InspService[]) {
      const back = { services: i.services || ['inspection' as const], wantDate: i.wantDate || '', wantNote: i.wantNote || '' };
      if (renewOnly({ services })) {
        const renew = Object.fromEntries(services.map((k) => [k, 'todo' as const]));
        const q = tiQueue(renew);
        await up(i, { services, wantDate: '', wantNote: note, stage: 'renew', renew, ...q });
        tiPush(i.id, q);
        toast('已改为只更新保险 / 路税，不用验车', () => up(i, { ...back, stage: 'book', renew: i.renew || {}, ...(q.ti ? { ti: { ...q.ti, state: 'cancel' as const } } : {}) }));
        return;
      }
      await up(i, { services, wantDate: date, wantNote: note });
      if (i.wantDate) toast(date !== i.wantDate ? `顾客要的日期改为 ${fmtDate(date)}` : '已更新顾客订单', () => up(i, back));
      else toast(`已记录顾客要 ${date} 验车，下一步：到 GiCheck 网站预约`);
    },
    // 3: booked on the PUSPAKOM website; the car comes in a day or two before (a retest car is already here)
    /** change a booked date / place without moving the inspection to another step */
    async rebook(i: Inspection, date: string, place: string) {
      await up(i, { date, place, rebookedAt: now(), rebookedBy: staff!.name, ...(date > today() ? { sentAt: '' } : {}) });
      toast(`验车日期改为 ${fmtDate(date)}${date !== i.date ? '，记得 WhatsApp 通知顾客' : ''}`, () => up(i, { date: i.date || '', place: i.place || '' }));
    },
    async book(i: Inspection, date: string, place: string, noBooking = false) {
      await up(i, { date, place, bookedAt: now(), bookedBy: staff!.name, result: 'booked', stage: 'service', sentAt: '', ...(noBooking ? { noBooking: true, bookingNo: '' } : {}) });
      // 不用预约：按一下就往下一步，不用填任何东西；可以撤销
      if (noBooking) { toast(date ? `不用预约，验车日期 ${fmtDate(date)}` : '已记录不用预约，往下一步', () => up(i, { date: i.date || '', place: i.place || '', bookedAt: i.bookedAt || '', bookedBy: i.bookedBy || '', result: i.result, stage: i.stage, sentAt: i.sentAt || '', noBooking: !!i.noBooking })); return; }
      toast( failedBefore(i) ? `已记录 ${date} 复验，修好后送验` : `已记录 PUSPAKOM 预约 ${date}，车会在前一两天送到厂保养`);
    },
    // 顾客这次不验了：结束这笔验车（保留记录），顾客名单在到期日改之前不再提醒；可以撤销
    async cancel(i: Inspection) {
      const fid = plateKey(i.plate);
      const tiLive = !!i.ti && ['queued', 'sent'].includes(i.ti.state); // 已经送去 TrustInsure：也通知那边
      // 只更新保险 / 路税的取消，不影响顾客名单的验车提醒
      const car = renewOnly(i) ? null : await store.get<FleetCar>(`inspFleet/${fid}`).catch(() => null);
      await up(i, { stage: 'done', cancelled: { by: staff!.name, at: now() }, ...(tiLive ? { ti: { ...i.ti!, state: 'cancel' as const } } : {}) });
      if (car) await store.update(`inspFleet/${fid}`, { cancelledFor: car.expiry, changed: { via: '取消验车', by: staff!.name, at: now() } });
      toast(renewOnly(i) ? `已取消 ${i.plate} 这次更新` : `已取消 ${i.plate} 这次验车`, async () => {
        await up(i, { stage: stageOf(i), cancelled: null, ...(tiLive ? { ti: { ...i.ti!, state: 'queued' as const } } : {}) });
        if (car) await store.update(`inspFleet/${fid}`, { cancelledFor: car.cancelledFor || '' });
      });
    },
    async arrived(i: Inspection) {
      await up(i, { receivedAt: today() });
      // 货仓管理员自己按的：下一步就是他开工作表，不用再通知货仓
      if (staff!.role === 'warehouse') { toast('已记录车辆送到厂，下一步：开保养工作表', () => up(i, { receivedAt: '' })); return; }
      await notifyT({ role: 'warehouse' }, 'insp.arrived', { 车牌: i.plate, 顾客: i.customer, 日期: fmtMD(i.date) }, `/worksheets/new?inspection=${i.id}`, 'amber');
      toast('已记录车辆送到厂，已提醒货仓管理员开保养工作表');
    },
    async toInspect(i: Inspection) {
      await up(i, { stage: 'inspect', sentAt: '' });
      toast('维修 / 保养完成，等送去验车');
    },
    /** 选了「不用保养，直接验车」后反悔：回到维修 / 保养这一步，可以开工作表 */
    async needService(i: Inspection) {
      await up(i, { stage: 'service', sentAt: '', receivedAt: i.receivedAt || today() });
      toast(`已改为需要${failedBefore(i) ? '维修' : '保养'}，请开工作表`, () => up(i, { stage: i.stage, sentAt: i.sentAt || '', receivedAt: i.receivedAt || '' }));
    },
    async sent(i: Inspection) {
      await up(i, { stage: 'inspect', sentAt: now() });
      toast('已送去验车，验完记录结果');
    },
    // 7: passed → (insurance / road tax if needed) → the clerk invoices
    async pass(i: Inspection, o: { insurance: boolean; roadtax: boolean; note: string; nextExpiry: string }) {
      const history = [...(i.history || []), { date: i.date || today(), result: 'pass' as const, note: o.note, by: staff!.name }];
      const renew = { ...(o.insurance ? { insurance: 'todo' as const } : {}), ...(o.roadtax ? { roadtax: 'todo' as const } : {}) };
      const stage: InspStage = o.insurance || o.roadtax ? 'renew' : 'invoice';
      const q = tiQueue(renew);
      await up(i, { result: 'pass', stage, history, renew, note: o.note || '通过', nextExpiry: o.nextExpiry, ...q });
      tiPush(i.id, q);
      // 通过就把下一次到期日记进顾客名单，不用等开单
      if (o.nextExpiry) await saveFleet(plateKey(i.plate), { plate: i.plate, customer: i.customer, customerCode: i.customerCode || '', model: i.model || '', phone: i.phone || '', expiry: o.nextExpiry, updatedAt: now() }, '验车通过', staff!.name);
      await notifyT({ role: 'admin' }, 'insp.pass', { 车牌: i.plate, 顾客: i.customer, 操作的人: staff!.name }, `/inspections/${i.id}`, 'green');
      if (stage === 'invoice') await notifyT({ role: 'clerk' }, 'insp.passInvoice', { 车牌: i.plate, 顾客: i.customer, 开单提示: i.worksheetId ? '在工作表开单' : '' }, i.worksheetId ? `/worksheets/${i.worksheetId}` : `/inspections/${i.id}`, 'amber');
      toast(stage === 'renew' ? '已记录通过，下一步：更新保险 / 路税' : '已记录通过，下一步：开单');
    },
    // 8: failed → the clerk books a retest; the car stays here.
    //    复验的维修合并到第一张工作表一起开单：原本的工作表退回「维修中」，加上不通过的原因当维修事项。
    //    （原本没开工作表、或已经结案的，才通知货仓另开一张维修工作表）
    async fail(i: Inspection, o: { note: string; reports: InspFile[] }) {
      const history = [...(i.history || []), { date: i.date || today(), result: 'fail' as const, note: o.note, reports: o.reports, by: staff!.name }];
      const ws = i.worksheetId ? await store.get<Worksheet>(`worksheets/${i.worksheetId}`) : null;
      const reopen = !!ws && ws.status !== 'closed';
      await up(i, { history, attempt: (i.attempt || 1) + 1, date: '', place: '', bookingNo: '', wantDate: '', wantNote: '', result: 'unbooked', stage: 'book', sentAt: '', worksheetId: reopen ? i.worksheetId : '', note: o.note ? `不通过：${o.note}` : '不通过' });
      if (reopen && ws) {
        const t = now();
        await store.add(`worksheets/${ws.id}/entries`, { text: `验车不通过${o.note ? `：${o.note}` : ''}（复验前修好）`, photos: [], by: staff!.id, byName: staff!.name, role: staff!.role, at: t });
        await logChange(ws.id, staff!, `验车不通过${o.note ? `：${o.note}` : ''}，退回维修，复验费用合并在这张单`);
        if (ws.status !== 'repairing' && !HOLD_STATES.includes(ws.status)) await changeStatus(ws, 'repairing', staff!, statuses, '验车不通过，继续维修');
        await notifyT({ role: 'warehouse' }, 'insp.failBack', { 车牌: i.plate, 顾客: i.customer, 工作表号: ws.no, 原因: o.note }, `/worksheets/${ws.id}`, 'red');
      } else {
        await notifyT({ role: 'warehouse' }, 'insp.failNew', { 车牌: i.plate, 顾客: i.customer, 原因: o.note }, `/worksheets/new?inspection=${i.id}`, 'red');
      }
      await notifyT({ role: 'admin' }, 'insp.fail', { 车牌: i.plate, 顾客: i.customer, 原因: o.note }, `/inspections/${i.id}`, 'red');
      toast(reopen && ws ? `已记录不通过：${ws.no} 退回维修中，复验费用合并在这张单；请重新预约复验` : '已记录不通过：请重新到 GiCheck 预约复验；已通知货仓管理员开维修工作表');
    },
    // 7: each of insurance / road tax is confirmed with one tap; when both are done the clerk invoices
    async renewDone(i: Inspection, k: 'insurance' | 'roadtax') {
      const renew = { ...(i.renew || {}), [k]: 'done' as const };
      const left = (['insurance', 'roadtax'] as const).some((x) => renew[x] === 'todo');
      await up(i, { renew, ...(left ? {} : { stage: 'invoice' as InspStage }) });
      if (!left) await notifyT({ role: 'clerk' }, 'insp.renewed', { 车牌: i.plate, 顾客: i.customer, 开单提示: i.worksheetId ? '在工作表开单' : '' }, i.worksheetId ? `/worksheets/${i.worksheetId}` : `/inspections/${i.id}`, 'amber');
      const label = k === 'insurance' ? '保险' : '路税';
      toast(left ? `${label}已更新` : `${label}已更新，下一步：开单`, () => up(i, { renew: i.renew, stage: 'renew' }));
    },
    /** 随时加上或拿掉「更新保险 / 更新路税」：验车还没通过只是先选好；通过后才加的，回到更新那一步。
        不会自动送去 TrustInsure，照旧由员工按「送去 TrustInsure」。 */
    async pickRenew(i0: Inspection, k: 'insurance' | 'roadtax') {
      const i = (await store.get<Inspection>(`inspections/${i0.id}`)) || i0; // 用最新的，免得盖掉刚更新好的
      const was = i.services?.length ? i.services : ['inspection' as const];
      const passed = ['renew', 'invoice'].includes(stageOf(i));
      if (stageOf(i) === 'done' || renewLock(i, k)) { toast('资料刚刚更新过，请再看一次', undefined, 'info'); return; }
      const on = !renewPicked(i, k);
      const services = SERVICES.map((o) => o.k).filter((o) => (o === k ? on : was.includes(o)));
      const patch: Partial<Inspection> = { services };
      if (passed) {
        const renew = { ...(i.renew || {}) };
        if (on) renew[k] = 'todo'; else delete renew[k];
        patch.renew = renew;
        patch.stage = renew.insurance === 'todo' || renew.roadtax === 'todo' ? 'renew' : 'invoice';
      }
      await up(i, patch);
      const label = k === 'insurance' ? '更新保险' : '更新路税';
      toast(on ? `已加上：${label}` : `已拿掉：${label}`, () => up(i, { services: was, ...(passed ? { renew: i.renew || {}, stage: stageOf(i) } : {}) }));
    },
    /** 旧的单、或 TrustInsure 没办成想再送一次 */
    async tiSend(i: Inspection) {
      const q = tiQueue(i.renew);
      await up(i, q);
      tiPush(i.id, q);
      toast('已排队送去 TrustInsure', () => up(i, { ti: { ...q.ti!, state: 'cancel' } }));
    },
    /** 顾客不更新保险 / 路税了，验车的费用照样开单 */
    async skipRenew(i: Inspection) {
      await up(i, { renew: {}, stage: 'invoice' });
      toast('不更新保险 / 路税，下一步：开单', () => up(i, { renew: i.renew || {}, stage: 'renew' }));
    },
    // 10: invoicing also records the next 验车到期日, so the roster reminds again 3 weeks before it
    async invoice(i: Inspection, no: string, nextExpiry: string, billing?: InspBilling) {
      await up(i, { stage: 'done', invoiceNo: no, invoicedAt: now(), ...(nextExpiry ? { nextExpiry } : {}), ...(billing ? { billing } : {}) });
      // 没有验车就没有新的验车到期日，顾客名单不动
      if (renewOnly(i)) { toast(`已开单 ${no}，保险 / 路税更新完成`); return; }
      await saveFleet(plateKey(i.plate), { plate: i.plate, customer: i.customer, customerCode: i.customerCode || '', model: i.model || '', phone: i.phone || '', expiry: nextExpiry, notified: [], updatedAt: now() }, '验车开单完成', staff!.name);
      toast(`已开单 ${no}，这次验车完成；下一次到期 ${nextExpiry} 已记在顾客名单`);
    },
  };
}

/** 有没有选要更新：验车通过前看登记的服务，通过后看实际要更新的项目 */
const renewPicked = (i: Inspection, k: 'insurance' | 'roadtax') => (['renew', 'invoice'].includes(stageOf(i)) ? !!i.renew?.[k] : !!i.services?.includes(k));
/** 不能再改的：已经更新好、TrustInsure 正在办的保险、或只更新保险 / 路税时的最后一项（要用「取消更新」） */
const renewLock = (i: Inspection, k: 'insurance' | 'roadtax') => {
  if (!['renew', 'invoice'].includes(stageOf(i)) || !i.renew?.[k]) return false;
  const other = k === 'insurance' ? 'roadtax' : 'insurance';
  return i.renew[k] === 'done' || (!!i.ti && ['queued', 'sent'].includes(i.ti.state)) || (renewOnly(i) && !i.renew[other]);
};

/** 「下一步」卡片底部：随时勾选要不要更新保险 / 路税 */
function RenewPick({ i }: { i: Inspection }) {
  const act = useInspectionActions();
  const [busy, setBusy] = useState(false);
  const id = useId();
  const passed = ['renew', 'invoice'].includes(stageOf(i));
  const pick = async (k: 'insurance' | 'roadtax') => { if (busy) return; setBusy(true); try { await act.pickRenew(i, k); } finally { setBusy(false); } };
  return (
    <div className="field rnpick">
      <span className="lbl" id={id}>更新保险 / 路税</span>
      <div className="svpick" role="group" aria-labelledby={id}>{(['insurance', 'roadtax'] as const).map((k) => {
        const on = renewPicked(i, k), done = passed && i.renew?.[k] === 'done';
        return <button key={k} type="button" aria-pressed={on} disabled={renewLock(i, k)} className={`choice ${on ? 'on' : ''}`} onClick={() => pick(k)}><span className="svbox" aria-hidden="true">{on && <Icon name="check" size={13} stroke={3} />}</span>{k === 'insurance' ? (done ? '保险已更新' : '更新保险') : done ? '路税已更新' : '更新路税'}</button>;
      })}</div>
      {!passed && <span className="small muted">{i.services?.some((x) => x !== 'inspection') ? '已选要更新，验车通过后处理' : '随时可以选，验车通过后处理'}</span>}
    </div>
  );
}

/** The button(s) for the current step, plus their dialogs. Used on the list cards and the detail page. */
export function InspActions({ i, ws, big }: { i: Inspection; ws?: Worksheet; big?: boolean }) {
  const { can, statuses, general } = useApp();
  const act = useInspectionActions();
  const [dlg, setDlg] = useState<'wa' | 'want' | 'book' | 'rebook' | 'result' | 'invoice' | null>(null);
  const { confirm } = useUi();
  const nav = useNavigate();
  const s = stageOf(i);
  const edit = can('inspection.edit');
  const cls = `btn ${big ? 'big' : ''}`;
  const retest = failedBefore(i);
  // 复验的维修合并在原本的工作表；只有原本那张已经结案，才要另开维修工作表
  const lastFail = [...(i.history || [])].reverse().find((h) => h.result === 'fail')?.date || '';
  // 复验的维修合并在原本的工作表：还没结案的工作表一直算数；已结案的，要是不通过之后开的才算
  const cur = ws && (ws.status !== 'closed' || !lastFail || ws.createdAt.slice(0, 10) >= lastFail) ? ws : undefined;
  const ready = !!cur && READY.includes(cur.status);
  const btns: JSX.Element[] = [];
  const t0 = today();
  const testDay = !i.date || i.date <= t0; // 记录结果 only from the test date on
  // 到了验车日期就能直接记录通过 / 不通过，不用等维修保养完成，也不用先按「已送去验车」；
  // main = 这一步没有别的主按钮，记录结果就是主按钮
  const resultBtn = (main: boolean) => { if (edit && testDay) btns.push(<button key="rs" className={`btn ${main ? '' : 'ghost'} ${big ? 'big' : ''}`} type="button" onClick={() => setDlg('result')}>记录{retest ? '复验' : '验车'}结果</button>); };
  const left = i.date ? daysBetween(t0, i.date) : 0;
  const arrived = !!i.receivedAt || retest || !!cur; // a retest car is already with us; a worksheet means the car came in
  const note = (k: string, text: string) => btns.push(<span key={k} className={big ? 'small muted' : 'kd small'} style={{ alignSelf: 'center' }}>{text}</span>);
  // one button for the current step only
  if (s === 'notify' && edit) btns.push(<button key="wa" className={cls} type="button" onClick={() => setDlg('wa')}><Icon name="bell" />WhatsApp 通知顾客</button>);
  if (s === 'book') {
    // 2: the customer's date → book it on the PUSPAKOM website → 3: record the booking
    if (edit && !i.wantDate) btns.push(<button key="wd" className={cls} type="button" onClick={() => setDlg('want')}>记录顾客订单</button>);
    if (edit && i.wantDate) {
      btns.push(<a key="pk" className={`btn ghost ${big ? 'big' : ''}`} href={bookingUrl(general.puspakomUrl)} target="_blank" rel="noreferrer"><Icon name="ext" />打开 GiCheck 预约网站</a>);
      btns.push(<button key="bk" className={cls} type="button" onClick={() => setDlg('book')}>预约好了，记录日期</button>);
      // 顾客改了想要的日期：还没预约之前可以改
      btns.push(<button key="wd2" className={`btn ghost ${big ? 'big' : ''}`} type="button" onClick={() => setDlg('want')}><Icon name="edit" size={16} />修改顾客订单</button>);
    }
    if (!edit) note('bk', i.wantDate ? `顾客要 ${fmtMD(i.wantDate)} · 等文员到 PUSPAKOM 预约` : '等顾客确认日期');
    // 8: after a failed test the car stays here and the further repair starts while the retest is being booked
    if (retest) {
      if (!cur) { if (can('ws.create')) btns.push(<Link key="rws" className={`btn ${edit ? 'ghost' : ''} ${big ? 'big' : ''}`} to={`/worksheets/new?inspection=${i.id}`}>开维修工作表</Link>); else note('rws', '等货仓管理员开维修工作表'); }
      else note('rst', `维修：${statusOf(statuses, cur.status).label} · ${cur.no}`);
    }
  }
  if (s === 'service') {
    if (!arrived) {
      // 货仓管理员收车、开工作表：不用「登记验车」权限也可以按
      if (edit || can('ws.create')) btns.push(<ActButton key="ar" className={cls} onClick={() => act.arrived(i)}>车已送到厂</ActButton>);
      else note('ar', `等顾客把车送到厂 · ${fmtMD(i.date)} 验车`);
    } else if (!cur) {
      if (can('ws.create')) btns.push(<Link key="ws" className={cls} to={`/worksheets/new?inspection=${i.id}`}>开{retest ? '维修' : '保养'}工作表</Link>);
      else note('ws', `等货仓管理员开${retest ? '维修' : '保养'}工作表`);
      if (edit && big) btns.push(<ActButton key="skip" className="btn ghost" onClick={() => act.toInspect(i)}>不用{retest ? '维修' : '保养'}，直接验车</ActButton>);
    } else if (!ready) note('st', `${retest ? '维修' : '保养'}：${statusOf(statuses, cur.status).label} · ${cur.no}`);
    else if (edit) btns.push(<ActButton key="rd" className={cls} onClick={() => act.toInspect(i)}>{retest ? '维修' : '保养'}完成，准备验车</ActButton>);
    resultBtn(arrived && !!cur && !ready);
  }
  if (s === 'inspect') {
    if (!testDay) note('wait', `${fmtMD(i.date)} 验车 · 还有 ${left} 天`);
    else if (!edit) note('wait', i.sentAt ? '验车中，等结果' : '今天验车');
    else if (!i.sentAt) { btns.push(<ActButton key="se" className={cls} onClick={() => act.sent(i)}>已送去验车</ActButton>); resultBtn(false); }
    else resultBtn(true);
    // 选了不用保养 / 维修，之后发现要做：改回来并开工作表（还没有工作表时才显示）
    if (!cur && edit && big) btns.push(<ActButton key="ns" className="btn ghost" onClick={async () => { await act.needService(i); if (can('ws.create')) nav(`/worksheets/new?inspection=${i.id}`); }}>改为需要{retest ? '维修' : '保养'}</ActButton>);
  }
  if (edit) {
    // 已经送去 TrustInsure：办好会自动更新，手动的按钮退成次要的
    const auto = s === 'renew' && !!i.ti && ['queued', 'sent'].includes(i.ti.state);
    if (auto && big) note('ti-n', '已交给 TrustInsure 办理，办好会自动更新。自己处理好了才按下面的按钮。');
    if (s === 'renew') (['insurance', 'roadtax'] as const).filter((k) => i.renew?.[k] === 'todo').forEach((k) => btns.push(
      <ActButton key={`rn-${k}`} className={`${cls} ${auto && (k === 'insurance' || i.renew?.insurance === 'todo') ? 'ghost' : ''}`} onClick={() => act.renewDone(i, k)}><Icon name="check" />{k === 'insurance' ? '保险已更新' : '路税已更新'}</ActButton>,
    ));
    if (tiCanSend(i)) btns.push(<button key="ti" className={`btn ghost ${big ? 'big' : ''}`} type="button" onClick={() => act.tiSend(i)}>{i.ti?.state === 'lost' ? '再送去 TrustInsure' : '送去 TrustInsure'}</button>);
    if (s === 'renew' && i.ti?.state === 'lost' && !renewOnly(i)) btns.push(<button key="sk" className={`btn ghost ${big ? 'big' : ''}`} type="button" onClick={() => act.skipRenew(i)}>顾客不更新，直接开单</button>);
    // 只更新保险 / 路税：没有「预约」那一步，取消放在这里
    if (s === 'renew' && renewOnly(i)) btns.push(<button key="cx" className="btn ghost" type="button" onClick={async () => { if (await confirm({ title: `取消 ${i.plate} 这次更新？`, body: '这笔保险 / 路税更新会结束，记录还在。', ok: '取消更新', cancel: '不取消', danger: true })) await act.cancel(i); }}>取消更新</button>);
    // 验车的单和保养 / 维修的单分开开：有工作表的也在这里开验车的单（工作表那边照原本流程开保养单）
    if (s === 'invoice') btns.push(<button key="iv" className={cls} type="button" onClick={() => setDlg('invoice')}>开单 / 完成</button>);
  }
  // 已预约、还没送验：去 GiCheck 拿验车当天要出示的 QR Code（谁送车去都可能要用）
  if (i.date && (s === 'service' || (s === 'inspect' && !i.sentAt))) btns.push(<a key="qr" className={`btn ghost ${big ? 'big' : ''}`} href={qrUrl(general)} target="_blank" rel="noreferrer"><Icon name="ext" />拿验车 QR Code</a>);
  // a booked date can still change (PUSPAKOM moved it, the customer asked for another day) until the result is in
  if (edit && i.date && (s === 'service' || (s === 'inspect' && !i.sentAt))) btns.push(<button key="rb" className="btn ghost" type="button" onClick={() => setDlg('rebook')}><Icon name="cal" />改验车日期</button>);
  if (edit && s !== 'notify' && s !== 'done' && big && !(s === 'renew' && renewOnly(i))) btns.push(<button key="wa2" className="btn ghost" type="button" onClick={() => setDlg('wa')}><Icon name="bell" />WhatsApp 顾客</button>);
  // 顾客这次不验了：取消这笔验车。放在最后、先问一次（取消后提示里还可以撤销）
  if (s === 'book' && edit) btns.push(<ActButton key="cx" className="btn ghost quiet" busyText={null} onClick={async () => {
    if (await confirm({ title: `取消 ${i.plate} 这次验车？`, body: '这笔登记会结束，记录还在；顾客名单在到期日改之前不再提醒。', ok: '取消验车', cancel: '不取消', danger: true })) await act.cancel(i);
  }}>取消验车</ActButton>);
  return (
    <>
      {btns}
      {big && edit && s !== 'done' && <RenewPick i={i} />}
      {dlg === 'wa' && <WhatsAppDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'want' && <WantDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'book' && <BookDialog i={i} onClose={() => setDlg(null)} />}
      {dlg === 'rebook' && <BookDialog i={i} edit onClose={() => setDlg(null)} />}
      {dlg === 'result' && <ResultDialog i={i} open={cur && !ready ? cur : undefined} onClose={() => setDlg(null)} />}
      {dlg === 'invoice' && <InvoiceDialog i={i} onClose={() => setDlg(null)} />}
    </>
  );
}

type Tab = 'mark' | 'today' | 'notify' | 'book' | 'booked' | 'service' | 'inspect' | 'after' | 'renew' | 'retest' | 'done';

export default function Inspections() {
  const { can } = useApp();
  // in-progress inspections + those finished in the last 3 days; older ones stay on the server
  const active = useCollection<Inspection>('inspections', qInspActive);
  const doneRecent = useCollection<Inspection>('inspections', qInspDone(DONE_DAYS));
  const rows = useMemo(() => (active && doneRecent ? [...active, ...doneRecent] : null), [active, doneRecent]);
  // worksheets of inspections in progress are open worksheets: reuse that listener (shared with the nav)
  const wss = useOpenWorksheets();
  const [tab, setTab] = useBackState<Tab | null>('insp.tab', null); // null = everything still in progress + finished in the last 3 days
  const [q, setQ] = useBackState('insp.q', '');
  const [add, setAdd] = useState(false);
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'fleet' ? 'fleet' : 'flow';
  const setView = (v: string) => setParams(v === 'fleet' ? { view: 'fleet' } : {}, { replace: true });
  const fleet = useCollection<FleetCar>('inspFleet', qFleetDue(NOTIFY_DAYS));
  const t0 = today();
  // finished vehicles stay on the list for 3 days only
  const doneAt = (x: Inspection) => x.invoicedAt || x.handedAt || x.createdAt;
  const all = (rows || []).filter((x) => stageOf(x) !== 'done' || Date.now() - new Date(doneAt(x)).getTime() <= DONE_DAYS * 864e5);
  const { on: canMark, marks } = useInspMarks(); // 自己的注意名单
  const inTab = (x: Inspection, k: Tab) => {
    if (k === 'mark') return marks.has(x.id);
    const s = stageOf(x);
    if (k === 'today') return x.date === t0 && ['service', 'inspect'].includes(s);
    // 已预定: an inspection date is booked and there is no result yet (waiting for the car, servicing, or at the test)
    if (k === 'booked') return !!x.date && ['service', 'inspect'].includes(s);
    // 验车 also lists passed vehicles still being finished (insurance / road tax, handover, invoice)
    // 保险 / 路税: 没有验车、只更新保险 / 路税的
    if (k === 'renew') return renewOnly(x) && s !== 'done';
    if (k === 'inspect') return !renewOnly(x) && ['inspect', 'renew', 'invoice'].includes(s);
    if (k === 'retest') return needsRetest(x);
    return s === k;
  };
  const inView = (x: Inspection) => (tab ? inTab(x, tab) : true);
  const n = (k: Tab) => all.filter((x) => inTab(x, k)).length;
  const soon = dueCars(fleet || [], rows || []).length; // roster vehicles inside the 14-day window, not yet notified
  const order = (x: Inspection) => `${String(stageIdx(stageOf(x)) === 7 ? 9 : 0)}${x.date || x.expiry || '9999'}`;
  const sorted = [...all].sort((a, b) => (order(a) > order(b) ? 1 : -1));
  // 阶段：七个步骤，加上「已取消」（取消的验车也算完成，分开列）
  const stageKey = (x: Inspection) => (x.cancelled ? 'cancelled' : stageOf(x));
  // 只勾选了更新路税的单（没有验车、没有保险）：面板里一直列出来，没有单也找得到
  const onlyRoadtax = (x: Inspection) => !x.cancelled && x.services?.length === 1 && x.services[0] === 'roadtax';
  const list = sorted.filter((x) => inView(x) && includesAny([x.plate, x.customer, x.model, x.phone], q));
  const sorter = useSort<Inspection>('inspections', [
    { k: 'date', l: '验车日期', v: (x) => x.date },
    { k: 'expiry', l: '到期日', v: (x) => x.expiry },
    { k: 'plate', l: '车牌', v: (x) => x.plate },
    { k: 'customer', l: '顾客', v: (x) => x.customer },
    { k: 'stage', l: '阶段', v: (x) => stageIdx(stageOf(x)) },
    { k: 'created', l: '登记日期', v: (x) => x.createdAt, dir: 'desc' },
    ...(canMark ? [{ k: 'mark', l: '注意名单排前面', v: (x: Inspection) => (marks.has(x.id) ? '0' : ''), noDir: true }] : []),
  ]);
  // 阶段：分页标签里一个标签可能包含几个阶段（例如「验车」= 验车、保险路税、待开单），面板可以再细分；也可以看已完成、已取消
  const lf = useListFilter<Inspection>('inspections', sorter, [
    { k: 'stage', l: '阶段', opts: [...STAGES.map((st) => ({ v: st.k as string, l: st.short })), { v: 'cancelled', l: '已取消' }, { v: 'only-roadtax', l: '只更新路税', always: true }],
      test: (x, v) => (v === 'only-roadtax' ? onlyRoadtax(x) : stageKey(x) === v) },
  ], (sel) => { if (sel.stage?.includes('only-roadtax')) setTab(null); reset(); });
  const visible = lf.apply(list);
  const { shown, pager, more, reset } = usePaged(visible, 'insp.page');
  // 导出：栏位跟着分页走（待预约要顾客想要的日期；预约后要验车日期、地点、编号）
  const tabName: Record<string, string> = { mark: '注意名单', today: '今天验车', notify: '待通知', book: '待预约', booked: '已预约', service: '维修保养', inspect: '验车', renew: '保险 / 路税', retest: '需复验' };
  // 「待预约」只导出顾客已经给了日期、要去 PUSPAKOM 预约的；还在等顾客日期的不导出
  const toBook = tab === 'book';
  const exportRows = toBook ? visible.filter((x) => x.wantDate) : visible;
  const exportTitle = toBook ? '验车名单 · 待 PUSPAKOM 预约' : `验车名单 · ${tab ? tabName[tab] || '' : '全部'}`;
  const xd = (d?: string) => (d ? fmtDate(d) : '');
  const exportCols: ExportCol<Inspection>[] = [
    { l: '车牌', v: (x) => x.plate },
    { l: '顾客', v: (x) => x.customer, wide: true },
    { l: '电话', v: (x) => x.phone },
    { l: '型号', v: (x) => x.model },
    { l: '登记的服务', v: (x) => SERVICES.filter((o) => (x.services || ['inspection']).includes(o.k)).map((o) => tr(o.short)).join(' + '), wide: true },
    { l: '到期日', v: (x) => xd(x.expiry) },
    ...(tab === 'book' || tab === 'notify' ? [
      { l: '顾客要的日期', v: (x: Inspection) => xd(x.wantDate) },
      { l: '备注', v: (x: Inspection) => x.wantNote, wide: true },
    ] : [
      { l: '验车日期', v: (x: Inspection) => xd(x.date) },
      { l: '地点', v: (x: Inspection) => x.place },
      { l: '预约编号', v: (x: Inspection) => x.bookingNo },
      { l: '阶段', v: (x: Inspection) => tr(STAGES.find((st) => st.k === stageOf(x))?.short || '') },
      { l: '开单号码', v: (x: Inspection) => x.invoiceNo || '' },
      ...BILL_FIELDS.filter(([k]) => !OLD_BILL.includes(k) || visible.some((x) => typeof (x.billing as any)?.[k] === 'number')).map(([k, l]) => ({ l, v: (x: Inspection) => { const n = (x.billing as any)?.[k]; return typeof n === 'number' ? n : ''; } })),
      { l: '合计', v: (x: Inspection) => x.billing ? x.billing.total : '' },
    ]),
  ];
  // latest worksheet made for this inspection
  // a linked worksheet that is not among the open ones has been closed, so its work is done
  const wsOf = (i: Inspection) => (wss || []).find((w) => w.id === i.worksheetId) || (wss || []).find((w) => w.source?.kind === 'inspection' && w.source.id === i.id)
    || (i.worksheetId ? ({ id: i.worksheetId, no: '', status: 'closed', createdAt: '9999' } as Worksheet) : undefined);
  const pick = (k: Tab) => { setTab(tab === k ? null : k); reset(); }; // press the chosen tab again to see everything
  // 概况的数字：在「顾客名单」按的话先切回验车流程，再筛选
  const toFlow = (k: Tab) => { if (view === 'flow') { pick(k); return; } setView('flow'); setTab(k); reset(); };
  const switcher = <DSeg value={view} onChange={setView} label="验车页面" tabs={[{ k: 'flow', l: '验车流程', n: all.length }, { k: 'fleet', l: '顾客名单', n: soon, red: true }]} />;
  return (
    <>
      <PageHero label="验车服务"
        kicker={<span className="datechip">通知顾客 → PUSPAKOM 预约 → 车送到厂 → 维修保养 → 验车 → 开单</span>}
        title={<span translate="no">{t('验车')}</span>}
        actions={can('inspection.edit') && <button className="btn ghost hide-sm" type="button" onClick={() => setParams({ view: 'fleet', upload: '1' }, { replace: true })}><Icon name="folder" />从 Excel 导入验车名单</button>}
        side={<GlassStat title="验车概况" items={[
          { n: n('today'), unit: '辆', label: '今天验车', tone: n('today') ? 'amber' : undefined, onClick: () => toFlow('today'), on: view === 'flow' && tab === 'today' },
          { n: n('book'), unit: '辆', label: '待预约', onClick: () => toFlow('book'), on: view === 'flow' && tab === 'book' },
          { n: n('inspect'), unit: '辆', label: '验车', onClick: () => toFlow('inspect'), on: view === 'flow' && tab === 'inspect' },
          { n: n('retest'), unit: '辆', label: '需复验', tone: n('retest') ? 'red' : undefined, onClick: () => toFlow('retest'), on: view === 'flow' && tab === 'retest' },
        ]} />}
      />
      {view === 'fleet' ? <FleetView insp={rows || []} switcher={switcher} /> : <DarkZone label="验车车辆" bar={<>
        {switcher}
        <DSeg value={(tab || '') as Tab} onChange={(k) => { if (k) pick(k); else { setTab(null); reset(); } }} label="验车阶段" tabs={[
          { k: '' as Tab, l: '全部', n: all.length },
          ...(canMark ? [{ k: 'mark' as Tab, l: '注意名单', n: n('mark'), icon: 'star' }] : []),
          ...(n('notify') ? [{ k: 'notify' as Tab, l: '待通知', n: n('notify') }] : []), { k: 'book', l: '待预约', n: n('book') }, { k: 'booked', l: '已预约', n: n('booked') },
          { k: 'service', l: '维修保养', n: n('service') }, { k: 'inspect', l: '验车', n: n('inspect') },
          ...(n('renew') || tab === 'renew' ? [{ k: 'renew' as Tab, l: '保险 / 路税', n: n('renew') }] : []),
          { k: 'retest', l: '需复验', n: n('retest'), red: true },
        ]} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="车牌、顾客或电话" />
        {lf.button(rows ? list : null)}
        {rows && <ExportList title={exportTitle} file={`inspections-${toBook ? 'to-book-puspakom' : tab || 'all'}`} cols={exportCols} rows={exportRows}
          {...(toBook ? { hint: `只导出待 PUSPAKOM 预约的 ${exportRows.length} 笔（顾客已给日期）`, empty: '没有待 PUSPAKOM 预约的车（都还在等顾客给日期）' } : {})} />}
        {can('inspection.edit') && <LimeAdd onClick={() => setAdd(true)} label="新登记" />}
        {pager}
        {lf.chips}
      </>}>
        {!rows || !wss ? <Loading /> : shown.length === 0 ? <NoMatch q={q.trim()} filtered={lf.filtered} text={tab === 'mark' && !q.trim() && !lf.filtered ? '注意名单还是空的：按车牌左边的星星加进来' : q.trim() || lf.filtered || tab ? '没有符合的车辆' : '没有进行中的验车'} onClear={() => { setQ(''); lf.clear(); reset(); }}>
            {tab && !q.trim() && !lf.filtered && <button className="dbtn wide" type="button" onClick={() => { setTab(null); reset(); }}>看全部车辆</button>}
          </NoMatch> : (
          <><InspRows marks={canMark ? marks : undefined} rows={shown} wsOf={wsOf} sort={sorter.sort} onSort={(k) => { sorter.choose(k); reset(); }} />{more}</>
        )}
      </DarkZone>}
      {add && <AddInspection rows={rows || []} onClose={() => setAdd(false)} />}
    </>
  );
}

const toggleService = (x: InspService[], k: InspService) => SERVICES.map((o) => o.k).filter((o) => (o === k ? !x.includes(o) : x.includes(o)));
/** 勾选服务：新登记和顾客订单共用。locked = 不能取消的那一项 */
function ServicePick({ value, onPick, labelledBy, locked }: { value: InspService[]; onPick: (k: InspService) => void; labelledBy: string; locked?: InspService }) {
  return <div className="svpick" role="group" aria-labelledby={labelledBy}>{SERVICES.map((o) => { const on = value.includes(o.k); return <button key={o.k} type="button" aria-pressed={on} disabled={locked === o.k} className={`choice ${on ? 'on' : ''}`} onClick={() => onPick(o.k)}><span className="svbox" aria-hidden="true">{on && <Icon name="check" size={13} stroke={3} />}</span>{o.label}</button>; })}</div>;
}

function AddInspection({ rows, onClose }: { rows: Inspection[]; onClose: () => void }) {
  const { toast } = useUi();
  const { staff } = useApp();
  const [f, setF] = useState({ plate: '', customer: '', model: '', phone: '', expiry: '', date: '', place: '' });
  // a new inspection starts at step 1 (通知顾客) unless the customer has already been told
  const [told, setTold] = useState(false);
  // 打完车牌：名单里有这辆车就带入顾客、车型、电话、到期日（只补空白的，不盖掉已经填的）
  const [found, setFound] = useState<FleetCar | null>(null);
  const pid = plateKey(f.plate);
  const live = pid ? rows.find((x) => plateKey(x.plate) === pid && stageOf(x) !== 'done') : undefined;
  const lookup = async () => {
    if (pid.length < 3 || found?.id === pid) return;
    const car = await store.get<FleetCar>(`inspFleet/${pid}`).catch(() => null);
    setFound(car);
    if (car) setF((x) => (plateKey(x.plate) !== pid ? x : { ...x, customer: x.customer || car.customer || '', model: x.model || car.model || '', phone: x.phone || car.phone || '', expiry: x.expiry || car.expiry || '' }));
  };
  // 要做什么服务：可多选，至少一样；没选验车就只更新保险 / 路税
  const [sv, setSv] = useState<InspService[]>(['inspection']);
  const insp = sv.includes('inspection');
  const renews = sv.filter((k): k is 'insurance' | 'roadtax' => k !== 'inspection');
  const pick = (k: InspService) => setSv((x) => toggleService(x, k));
  const [cust, setCust] = useState<Customer | null>(null);
  const lastAuto = useRef({ v: '' });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const miss = [!sv.length && '服务', !f.plate.trim() && '车牌', !f.customer.trim() && '顾客公司'].filter(Boolean) as string[];
  const save = async () => {
    await rememberPhone(f.customer, f.phone, staff?.name || '', cust && cust.name === f.customer ? cust : undefined);
    if (!insp) {
      const plate = f.plate.trim().toUpperCase();
      const customerCode = cust && cust.name === f.customer ? cust.code || '' : await customerCodeOf(f.customer);
      const renew = Object.fromEntries(renews.map((k) => [k, 'todo' as const]));
      const q = tiQueue(renew);
      const id = await store.add('inspections', { ...f, expiry: '', plate, services: sv, words: inspWords({ ...f, plate }), customerCode, result: 'unbooked', stage: 'renew', renew, ...q, note: '', attempt: 1, history: [], notified: [], createdAt: now() });
      tiPush(id, q);
      toast(q.ti ? '已登记，会自动送去 TrustInsure 办理' : '已登记，下一步：更新保险 / 路税');
      onClose();
      return;
    }
    const stage: InspStage = f.date ? 'service' : told ? 'book' : 'notify';
    const plate = f.plate.trim().toUpperCase();
    const customerCode = cust && cust.name === f.customer ? cust.code || '' : await customerCodeOf(f.customer);
    await store.add('inspections', { ...f, plate, services: sv, words: inspWords({ ...f, plate }), customerCode, result: f.date ? 'booked' : 'unbooked', stage, note: '', attempt: 1, history: [], notified: [], createdAt: now(), ...(f.date ? { bookedAt: now() } : {}), ...(told && !f.date ? { notified: [{ at: now(), by: staff?.name || '', kind: 'expiry' }] } : {}) });
    if (f.expiry) await saveFleet(plateKey(plate), { plate, customer: f.customer, customerCode, phone: f.phone, model: f.model, expiry: f.expiry, updatedAt: now() }, '登记验车', staff?.name || '');
    // the service worksheet is opened when the car comes in, so nobody is told at registration
    toast(f.date ? '已登记 PUSPAKOM 预约，车会在验车前一两天送到厂' : told ? '已登记，下一步：记录顾客要的日期，再到 PUSPAKOM 预约' : '已登记，下一步：WhatsApp 通知顾客');
    onClose();
  };
  return (
    <Modal title="新登记" sub={insp ? '从第 1 步「通知顾客」开始；验车日期和地点到「预约验车」那一步再填' : sv.length ? '不用验车：登记后直接更新，更新好就开单' : '先选要做的服务'} onClose={onClose}>
      <div className="field"><span className="lbl" id="i-sv">要做什么服务（可多选）*</span>
        <ServicePick value={sv} onPick={pick} labelledBy="i-sv" />
        {insp && renews.length > 0 && <span className="small muted">先验车；记录通过后，再更新保险 / 路税，最后一起开单。</span>}
      </div>
      <div className="grid2">
        <div className="field"><label htmlFor="i-p">车牌 *</label><input id="i-p" className="input" value={f.plate} onChange={(e) => set('plate', e.target.value)} onBlur={lookup} />
          {live ? <span className="small" role="status" style={{ color: 'var(--amber-ink)' }}><span>{`这辆车已有进行中的登记（${stageLabel(live)}）`}</span> <Link to={`/inspections/${live.id}`}>打开那一笔</Link></span>
            : found && found.id === pid && <span className="small muted" role="status">已从顾客名单带入资料，请核对</span>}</div>
        <div className="field"><label htmlFor="i-c">顾客公司 *</label><CustomerInput id="i-c" value={f.customer} onChange={(v) => set('customer', v)} onPick={(c) => { setCust(c); setF((x) => ({ ...x, customer: c.name, phone: phoneAfterPick(c, x.phone, lastAuto.current) })); }} /></div>
        <div className="field"><label htmlFor="i-m">车型</label><input id="i-m" className="input" value={f.model} onChange={(e) => set('model', e.target.value)} /></div>
        <div className="field"><label htmlFor="i-ph">顾客 WhatsApp 电话</label><input id="i-ph" className="input" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="例如：012-345 6789" /></div>
        {insp && <div className="field"><label htmlFor="i-x">验车到期日</label><DateInput id="i-x" value={f.expiry} onChange={(v) => set('expiry', v)} /></div>}
        {insp && <label className="checkrow" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={told} onChange={(e) => setTold(e.target.checked)} />已经通知过顾客（跳过第 1 步）</label>}
      </div>
      <div className="dlgfoot">{miss.length > 0 && <Missing list={miss} />}<button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={miss.length > 0} onClick={save}>登记</ActButton></div>
    </Modal>
  );
}

/** Opens WhatsApp with a ready message; the message is sent by the person, the system only records it. */
export function WhatsAppDialog({ i, onClose, kind: k0, onSent }: { i: Inspection; onClose: () => void; kind?: WaKind; onSent?: (kind: WaKind, phone: string) => Promise<void> }) {
  const s = stageOf(i);
  const def: WaKind = k0 || (renewOnly(i) ? 'renewed' : s === 'notify' ? 'expiry' : s === 'book' ? (failedBefore(i) ? 'fail' : 'expiry') : s === 'service' || s === 'inspect' ? 'booked' : ['renew', 'invoice', 'done'].includes(s) ? 'pass' : 'booked');
  const [kind, setKind] = useState<WaKind>(def);
  const [phone, setPhone] = useState(i.phone || '');
  const [fromAc, setFromAc] = useState(false);
  // 讯息语言跟顾客走，默认用员工的介面语言
  const [lang, setLang] = useState<WaLang>(((getPrefs().lang as WaLang) || 'zh'));
  const { staff, general } = useApp();
  const tpls = general.waTemplates;
  const [text, setText] = useState(waText(i, def, lang, tpls));
  const { notified } = useInspectionActions();
  // no number on this car yet: take the customer's from the AutoCount index (or the one kept in this system)
  useEffect(() => {
    if (i.phone) return;
    let live = true;
    findCustomer(i.customer).then((c) => { const p = customerPhone(c); if (live && p) { setPhone((x) => x || p); setFromAc(true); } });
    return () => { live = false; };
  }, [i.customer, i.phone]);
  const choose = (k: WaKind, l: WaLang = lang) => { setKind(k); setLang(l); setText(waText(i, k, l, tpls)); };
  const ok = phone.replace(/\D/g, '').length >= 9;
  const sending = useRef(false);
  return (
    <Modal title={`WhatsApp · ${i.plate}`} sub={`${i.customer}${i.expiry ? ` · 验车到期 ${fmtDate(i.expiry)}` : ''}`} onClose={onClose}>
      <div className="chips" role="group" aria-label="讯息内容" data-nodirty>{WA_KINDS.filter((x) => (x.k === 'renewed' ? !!i.renew?.insurance || !!i.renew?.roadtax : !renewOnly(i))).map((x) => <button key={x.k} type="button" aria-pressed={kind === x.k} className={`choice ${kind === x.k ? 'on' : ''}`} onClick={() => choose(x.k)}>{x.l}</button>)}</div>
      <div className="field"><label htmlFor="wa-ph">顾客 WhatsApp 电话</label><input id="wa-ph" className="input" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setFromAc(false); }} placeholder="例如：012-345 6789" />{fromAc && <span className="small muted">电话取自顾客资料</span>}</div>
      <div className="field"><span className="lbl">讯息语言</span><div className="chips" role="group" aria-label="讯息语言" data-nodirty>{WA_LANGS.map((x) => <button key={x.k} type="button" aria-pressed={lang === x.k} className={`choice ${lang === x.k ? 'on' : ''}`} onClick={() => choose(kind, x.k)} translate="no">{x.l}</button>)}</div></div>
      <div className="field"><label htmlFor="wa-t">讯息（可以修改）</label><textarea id="wa-t" data-nocaps className="input autogrow" rows={5} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <span className="small muted">按下后会打开 WhatsApp，讯息已经填好，你检查后按发送。系统会记下这次通知。</span>
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <a className={`btn ${ok ? '' : 'disabled'}`} aria-disabled={!ok} href={ok ? waLink(phone, text) : undefined} target="_blank" rel="noreferrer"
          onClick={async (e) => {
            if (!ok || sending.current) { e.preventDefault(); return; }
            sending.current = true;
            try { if (onSent) await onSent(kind, phone); else await notified(i, kind, phone); rememberPhone(i.customer, phone, staff?.name || ''); onClose(); } finally { sending.current = false; }
          }}>用 WhatsApp 发送</a>
      </div>
    </Modal>
  );
}

/** 2: the customer confirmed: which day they want (the clerk books it on the PUSPAKOM website next) */
export function WantDialog({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const { want } = useInspectionActions();
  const [date, setDate] = useState(i.wantDate || '');
  const [note, setNote] = useState(i.wantNote || '');
  const retest = failedBefore(i);
  // 复验的车一定要验，只能加减保险 / 路税
  const [sv, setSv] = useState<InspService[]>(i.services?.length ? i.services : ['inspection']);
  const insp = sv.includes('inspection');
  return (
    <Modal title={`顾客订单 · ${i.plate}`} sub={`${i.customer}${i.expiry ? ` · 验车到期 ${fmtDate(i.expiry)}` : ''}`} onClose={onClose}>
      <div className="field"><span className="lbl" id="w-sv">要做什么服务（可多选）</span><ServicePick value={sv} onPick={(k) => setSv((x) => toggleService(x, k))} labelledBy="w-sv" locked={retest ? 'inspection' : undefined} /></div>
      <div className="grid2">
        {insp && <div className="field"><label htmlFor="w-d">{retest ? '顾客想要的复验日期' : '顾客想要的日期'}</label><DateInput id="w-d" min={today()} autoFocus value={date} onChange={(v) => setDate(v)} /></div>}
        <div className="field"><label htmlFor="w-n">备注（选填）</label><input id="w-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：早上比较方便" /></div>
      </div>
      {insp && i.expiry && date && date > i.expiry && <span className="small" style={{ color: 'var(--amber-ink)' }}>这个日期已经超过验车到期日 {fmtDate(i.expiry)}</span>}
      <span className="small muted">{insp ? '下一步：到 GiCheck 网站预约这个日期，预约好了再记录。' : sv.length ? '不用验车：保存后直接更新，更新好就开单。' : '先选要做的服务'}</span>
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!sv.length || (insp && !date)} onClick={async () => { await want(i, date, note.trim(), sv); onClose(); }}>保存</ActButton></div>
    </Modal>
  );
}

/** 3: booked on the PUSPAKOM website: the confirmed date, place and booking number */
export function BookDialog({ i, onClose, edit, noBooking }: { i: Inspection; onClose: () => void; edit?: boolean; noBooking?: boolean }) {
  const { book, rebook } = useInspectionActions();
  const [date, setDate] = useState((edit && i.date) || i.wantDate || '');
  const [place, setPlace] = useState(i.place || '');
  const retest = failedBefore(i);
  return (
    <Modal title={edit ? `改验车日期 · ${i.plate}` : noBooking ? `不用预约 · ${i.plate}` : `PUSPAKOM 预约好了 · ${i.plate}`} sub={`${i.customer}${i.wantDate ? ` · 顾客要 ${fmtDate(i.wantDate)}` : ''}${i.expiry ? ` · 验车到期 ${fmtDate(i.expiry)}` : ''}`} onClose={onClose}>
      <div className="grid2">
        <div className="field"><label htmlFor="b-d">{noBooking ? (retest ? '复验日期' : '验车日期') : `预约到的${retest ? '复验' : '验车'}日期`}</label><DateInput id="b-d" min={today()} value={date} onChange={(v) => setDate(v)} /></div>
        <div className="field"><label htmlFor="b-p">验车地点（选填）</label><input id="b-p" className="input" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="例如：PUSPAKOM 新山" /></div>
      </div>
      {!edit && i.wantDate && date && date !== i.wantDate && <span className="small" style={{ color: 'var(--amber-ink)' }}>和顾客要的 {fmtDate(i.wantDate)} 不一样，记得通知顾客</span>}
      {i.expiry && date && date > i.expiry && <span className="small" style={{ color: 'var(--amber-ink)' }}>这个日期已经超过验车到期日 {fmtDate(i.expiry)}</span>}
      {noBooking && <span className="small muted">不用在 PUSPAKOM 网站预约，直接记录验车日期，往下一步走。</span>}
      {!edit && !noBooking && <span className="small muted">{retest ? '车已经在厂里，修好后送去复验。' : '车会在验车前一两天送到厂做维修 / 保养；车到了按「车已送到厂」。'}</span>}
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!date} onClick={async () => { if (edit) await rebook(i, date, place.trim()); else await book(i, date, place.trim(), !!noBooking); onClose(); }}>{edit ? '保存' : noBooking ? '确认验车日期' : '确认预约'}</ActButton></div>
    </Modal>
  );
}

/** open = 维修 / 保养还没做完的工作表：提醒一句，不影响记录结果 */
export function ResultDialog({ i, open, onClose }: { i: Inspection; open?: Worksheet; onClose: () => void }) {
  const act = useInspectionActions();
  const { toast } = useUi();
  const [pass, setPass] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  // 登记时选了要更新的，先帮忙勾好；这里还可以改
  const [insurance, setInsurance] = useState(!!i.services?.includes('insurance'));
  const [roadtax, setRoadtax] = useState(!!i.services?.includes('roadtax'));
  const [nextExp, setNextExp] = useState(defaultNextExpiry(i));
  const [reports, setReports] = useState<InspFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = async (files: File[]) => {
    setUploading((x) => x + files.length);
    let done = 0, why = '';
    for (const f of files) {
      try {
        const path = `inspections/${i.id}/${Date.now()}-${f.name.replace(/[^\w.-]/g, '_')}`;
        // 照片和维修照片一样先缩小（最长 1600px），PDF 等文件照原样上传
        const small = await shrink(f);
        const name = small !== f ? f.name.replace(/\.[^.]+$/, '') + '.jpg' : f.name;
        const url = await store.upload(small !== f ? path.replace(/\.[^.]+$/, '') + '.jpg' : path, small);
        setReports((r) => [...r, { url, path: small !== f ? path.replace(/\.[^.]+$/, '') + '.jpg' : path, name, type: small !== f ? 'image/jpeg' : f.type }]);
        done += 1;
      } catch (e) { why = friendlyError(e, '请检查网络后再试'); }
      setUploading((x) => x - 1);
    }
    if (done < files.length) toast(done ? `已上传 ${done} 个文件，${files.length - done} 个失败：${why}` : `文件没有上传成功：${why}`, undefined, 'error');
  };
  const save = async () => {
    if (pass) await act.pass(i, { insurance, roadtax, note: note.trim(), nextExpiry: nextExp });
    else await act.fail(i, { note: note.trim(), reports });
    onClose();
  };
  const toggle = (on: boolean, set: (v: boolean) => void, label: string) => <button type="button" aria-pressed={on} className={`choice ${on ? 'on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => set(!on)}>{on && <Icon name="check" size={13} stroke={3} />}{label}</button>;
  return (
    <Modal title={`记录${failedBefore(i) ? '复验' : '验车'}结果 · ${i.plate}`} sub={`${i.customer} · ${fmtMD(i.date)} · 第 ${i.attempt || 1} 次`} onClose={onClose}>
      <div className="grid2">
        <button type="button" aria-pressed={pass === true} className={`choice ${pass === true ? 'on' : ''}`} style={{ minHeight: 64, ...(pass === true ? { borderColor: 'var(--green)', background: 'var(--green-bg)' } : {}) }} onClick={() => setPass(true)}>通过</button>
        <button type="button" aria-pressed={pass === false} className={`choice ${pass === false ? 'on' : ''}`} style={{ minHeight: 64, ...(pass === false ? { borderColor: 'var(--red)', background: 'var(--red-bg)' } : {}) }} onClick={() => setPass(false)}>不通过</button>
      </div>
      {pass === true && <>
        {open && <span className="small" style={{ color: 'var(--amber-ink)' }}>工作表 {open.no} 还没完成；记录通过后，工作表照常继续做。</span>}
        <div className="field"><span className="lbl">要帮顾客更新保险 / 路税吗？</span>
          <div className="chips">{toggle(insurance, setInsurance, '更新保险')}{toggle(roadtax, setRoadtax, '更新路税')}</div>
          <span className="small muted">{insurance || roadtax ? '下一步先更新保险 / 路税，完成后交给文员开单' : '都不用的话，下一步直接交给文员开单'}</span>
        </div>
        <div className="field"><label htmlFor="res-next">下一次验车到期日</label><DateInput id="res-next" value={nextExp} onChange={(v) => setNextExp(v)} />
          <span className="small muted">默认是这次到期日再加半年，会马上记进顾客名单；开单时还可以再改。</span></div>
        <div className="field"><label htmlFor="res-n">备注（选填）</label><input id="res-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </>}
      {pass === false && <>
        <div className="field"><label htmlFor="res-f">不通过的原因（选填）</label><input id="res-f" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：刹车效能不足" /></div>
        <div className="field"><span className="lbl">不通过报告（照片或 PDF，可多个）</span>
          <div className="entryline">
            {reports.map((r) => <span key={r.path} className="filechip"><a href={r.url} target="_blank" rel="noreferrer"><Icon name="ws" size={14} />{r.name}</a><button type="button" aria-label={`移除 ${r.name}`} onClick={() => setReports(reports.filter((x) => x.path !== r.path))}><Icon name="x" size={12} /></button></span>)}
            <button className="btn ghost sm" type="button" onClick={() => fileRef.current?.click()}><Icon name="camera" size={14} />上传不通过报告</button>
            {uploading > 0 && <span className="small muted">上传中…</span>}
          </div>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { upload(Array.from(e.target.files || [])); e.target.value = ''; }} />
        </div>
        <span className="small muted">{i.worksheetId ? '下一步：文员到 GiCheck 重新预约复验；原本的工作表退回维修中，复验的维修费用合并在同一张单开单。' : '下一步：文员到 GiCheck 重新预约复验；同时通知货仓管理员开维修工作表，维修员进一步维修。'}</span>
      </>}
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={pass === null || uploading > 0 || (pass === true && !nextExp)} onClick={save}>保存结果</ActButton></div>
    </Modal>
  );
}


const money = (v: string) => { const n = Number(v.replace(/[^\d.]/g, '')); return v.trim() && Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined; };
export const fmtRM = (n?: number) => (n === undefined || n === null ? '—' : `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const BILL_FIELDS = [['inspectionFee', '验车费'], ['insurance', '保险'], ['receipt2', '第二张收据'], ['roadtax', '路税'], ['serviceCharge', '服务费'], ['driver', '司机'], ['other', '其他费用']] as const;

/** 开单时不填保险；已经填过的单照样显示，合计才对得上 */
const OLD_BILL: string[] = ['insurance'];

function InvoiceDialog({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const { invoice } = useInspectionActions();
  const { staff } = useApp();
  const [no, setNo] = useState('');
  // 10: the next 验车到期日 (half a year after this one by default) goes to the customer roster
  const ro = renewOnly(i); // 没有验车：不用填下一次验车到期日，也没有验车费
  const [next, setNext] = useState(ro ? '' : defaultNextExpiry(i));
  const fields = BILL_FIELDS.filter(([k]) => !OLD_BILL.includes(k) && !(k === 'inspectionFee' && ro));
  // 验车通过时已经填了下一次到期日：这里不用再填，只显示出来
  const known = !!i.nextExpiry;
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [otherNote, setOtherNote] = useState('');
  const nums = Object.fromEntries(BILL_FIELDS.map(([k]) => [k, money(amt[k] || '')])) as Record<string, number | undefined>;
  const total = Math.round(Object.values(nums).reduce((a: number, b) => a + (b || 0), 0) * 100) / 100;
  const ok = !!no.trim() && (ro || !!next);
  const done = async () => {
    if (!ok) return;
    const billing: InspBilling = { total, by: staff!.name, at: new Date().toISOString() };
    BILL_FIELDS.forEach(([k]) => { if (nums[k] !== undefined) (billing as any)[k] = nums[k]; });
    if (otherNote.trim()) billing.otherNote = otherNote.trim();
    await invoice(i, no.trim(), next, billing);
    onClose();
  };
  return (
    <Modal title={`开单 · ${i.plate}`} sub={ro ? `${i.customer} · ${renewText(i)}` : `${i.customer} · 验车通过${i.history?.length ? ` · ${fmtMD(i.history[i.history.length - 1].date)}` : ''}`} onClose={onClose}>
      <span className="small muted">在 AutoCount 开好单后，填开单号码和收费资料，这笔登记就完成了。</span>
      <div className="grid2">
        <div className="field"><label htmlFor="iv-no">开单号码</label><input id="iv-no" className="input" autoFocus value={no} onChange={(e) => setNo(e.target.value)} placeholder="例如：INV-2026-0123" /></div>
        {ro ? null : known
          ? <div className="field"><span className="lbl">下一次验车到期日</span><span className="num" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>{fmtDate(next)}</span></div>
          : <div className="field"><label htmlFor="iv-next">下一次验车到期日</label><DateInput id="iv-next" value={next} onChange={(v) => setNext(v)} /></div>}
      </div>
      <fieldset className="billset">
        <legend>收费资料（RM，选填）</legend>
        <div className="grid2">
          {fields.map(([k, l]) => (
            <div key={k} className="field"><label htmlFor={`iv-${k}`}>{l}</label>
              <div className="moneyin"><span aria-hidden="true">RM</span><input id={`iv-${k}`} className="input" inputMode="decimal" value={amt[k] || ''} placeholder="0.00"
                onChange={(e) => setAmt({ ...amt, [k]: oneDot(e.target.value) })} /></div></div>
          ))}
        </div>
        <div className="field"><label htmlFor="iv-on">其他是什么（选填）</label><input id="iv-on" className="input" value={otherNote} onChange={(e) => setOtherNote(e.target.value)} placeholder="例如：PUSPAKOM 复验费" /></div>
        <div className="billtotal"><span>合计</span><b className="num">{fmtRM(total)}</b></div>
      </fieldset>
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!ok} onClick={done}>完成开单</ActButton></div>
    </Modal>
  );
}

/** 登记的服务，每一项分开写，翻译才认得 */
export const serviceNames = (i: Inspection) => SERVICES.filter((o) => i.services?.includes(o.k)).map((o, n) => <span key={o.k}>{n > 0 && <span aria-hidden="true"> + </span>}<span>{o.label}</span></span>);

/* Inspections as one row each; a row opens the sheet with the flow, the details and the current step's button. */
function inspInfo(i: Inspection, w: Worksheet | undefined, statuses: ReturnType<typeof useApp>['statuses']) {
  const t0 = today();
  const s = stageOf(i);
  const idx = stageIdx(s);
  const left = expiryLeft(i);
  const dateLeft = i.date ? daysBetween(t0, i.date) : null;
  const red = needsRetest(i);
  const ro = renewOnly(i);
  const ti = s === 'renew' ? tiText(i) : null;
  const when = ti ? `TrustInsure · ${ti.text}` : ro ? renewText(i) : s === 'book' && i.wantDate ? `顾客要 ${fmtMD(i.wantDate)} · 待预约`
    : ['notify', 'book'].includes(s)
    ? (i.expiry ? `到期 ${fmtMD(i.expiry)}${left !== null ? (left < 0 ? ` · 已过期 ${-left} 天` : ` · 还有 ${left} 天`) : ''}` : '没有到期日')
    : i.date && s !== 'done' && !['renew', 'invoice'].includes(s) ? `${fmtMD(i.date)} 验车${dateLeft === 0 ? ' · 今天' : dateLeft !== null && dateLeft > 0 ? ` · 还有 ${dateLeft} 天` : ''}` : '';
  const meta = i.cancelled ? `${fmtMD(i.cancelled.at)} 取消 · ${i.cancelled.by}` : s === 'done' ? `${fmtMD(i.invoicedAt || i.handedAt)} 完成${i.invoiceNo ? ` · ${i.invoiceNo}` : ''}${i.billing?.total ? ` · ${fmtRM(i.billing.total)}` : ''}` : w && ['service', 'inspect'].includes(s) ? `${w.no} · ${statusOf(statuses, w.status).label}` : ro ? `${fmtMD(i.createdAt)} 登记` : (i.notified?.length ? `已 WhatsApp 通知 ${i.notified.length} 次 · ${fmtMD(i.notified[i.notified.length - 1].at)}` : '还没通知顾客');
  const tone = i.cancelled ? 'grey' : red ? 'red' : s === 'done' ? 'green' : (left !== null && left <= 7 && idx < 2) ? 'amber' : 'blue';
  return { s, idx, left, red, when, meta, tone, ro };
}

function InspRows({ marks, rows, wsOf, sort, onSort }: { marks?: Map<string, InspMark>; rows: Inspection[]; wsOf: (i: Inspection) => Worksheet | undefined; sort?: SortState | null; onSort?: (k: string) => void }) {
  const { statuses } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const cur = rows.find((i) => i.id === sel);
  const steps = STAGES.filter((x) => x.k !== 'done');
  const stepsOf = (i: Inspection) => (renewOnly(i) ? steps.filter((x) => x.k === 'renew' || x.k === 'invoice') : steps);
  const at = (i: Inspection) => stepsOf(i).findIndex((x) => x.k === stageOf(i));
  return (
    <>
      <Rows rows={rows} lead={marks ? (i) => <MarkStar i={i} mark={marks.get(i.id)} /> : undefined} label="验车车辆" onOpen={(i) => setSel(i.id)} sort={sort} onSort={onSort}
        tone={(i) => (needsRetest(i) ? 'late' : '')}
        rowLabel={(i) => `${i.plate} ${i.customer}，查看验车流程`}
        cols={[
          { h: '车牌', w: '112px', m: 'main', sk: 'plate', c: (i) => <span className="dplate">{i.plate}</span> },
          { h: '顾客', w: 'minmax(130px, 1.1fr)', m: 'main', cls: 'b', sk: 'customer', c: (i) => <>{i.customer || '—'}{marks?.get(i.id)?.note && <span className="marknote notranslate">{marks.get(i.id)!.note}</span>}</> },
          { h: '阶段', w: 'minmax(170px, 1.4fr)', sk: 'stage', c: (i) => { const f = inspInfo(i, wsOf(i), statuses); return <Dot tone={f.tone}>{stageLabel(i)}{(i.attempt || 1) > 1 ? ` · 第 ${i.attempt} 次` : ''}</Dot>; } },
          { h: '日期', w: 'minmax(190px, 1.4fr)', cls: 'k', sk: 'date', c: (i) => inspInfo(i, wsOf(i), statuses).when || '—' },
          { h: '进度', w: 'minmax(150px, 1.2fr)', m: 'none', cls: 'k', c: (i) => inspInfo(i, wsOf(i), statuses).meta },
          { h: '流程', w: '56px', m: 'side', c: (i) => { const f = inspInfo(i, wsOf(i), statuses); return <b className={`num ${f.red ? 'red' : ''}`}>{f.s === 'done' ? '完成' : `${at(i) + 1}/${stepsOf(i).length}`}</b>; } },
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
            <Steps labels={stepsOf(cur).map((x) => x.short)} cur={f.s === 'done' ? stepsOf(cur).length : at(cur)} red={f.red} />
            <div>
              {marks?.get(cur.id)?.note && <SheetRow k="要注意"><span className="notranslate">{marks.get(cur.id)!.note}</span></SheetRow>}
              {cur.services && <SheetRow k="登记的服务">{serviceNames(cur)}</SheetRow>}
              {f.ro ? <SheetRow k="登记日期">{fmtDate(cur.createdAt.slice(0, 10))}</SheetRow> : <>
              <SheetRow k="到期日">{cur.expiry ? `${fmtDate(cur.expiry)}${f.left !== null ? (f.left < 0 ? ` · 已过期 ${-f.left} 天` : ` · 还有 ${f.left} 天`) : ''}` : '—'}</SheetRow>
              {f.s === 'book' && <SheetRow k="顾客要的日期">{cur.wantDate ? `${fmtDate(cur.wantDate)}${cur.wantNote ? ` · ${cur.wantNote}` : ''}` : '等顾客确认'}</SheetRow>}
              <SheetRow k="验车日期">{cur.date ? `${fmtDate(cur.date)}${cur.place ? ` · ${cur.place}` : ''}` : '还没在 PUSPAKOM 预约'}</SheetRow>
              <SheetRow k="维修 / 保养">{w ? <Link to={`/worksheets/${w.id}`}>{w.no} · {statusOf(statuses, w.status).label}</Link> : '还没开工作表'}</SheetRow>
              <SheetRow k="WhatsApp">{cur.notified?.length ? `已通知 ${cur.notified.length} 次 · 最近 ${fmtMD(cur.notified[cur.notified.length - 1].at)}` : '还没通知顾客'}</SheetRow>
              </>}
              {cur.note && <SheetRow k="备注"><span className="notranslate">{cur.note}</span></SheetRow>}
            </div>
          </Sheet>
        );
      })()}
    </>
  );
}
