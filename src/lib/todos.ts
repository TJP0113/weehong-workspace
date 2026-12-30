/* 「要处理」：每个角色现在该做的事。首页的清单和导航上的红点数字都用这一份，两边才会一致。 */
import { useMemo } from 'react';
import { useOpenWorksheets } from '../components/Layout';
import { waitingCheck } from './actions';
import { useApp } from './app';
import { dueCars, NOTIFY_DAYS, type FleetCar } from './fleet';
import { expiryLeft, failedBefore, renewOnly, stageLabel, stageOf } from './inspection';
import { qFleetDue, qInspActive } from './queries';
import { useCollection } from './store';
import { assigneesOf, isAssignedTo, type Inspection, type Machine, type RentalOrder, type Tone, type Trip, type Worksheet } from './types';
import { daysBetween, fmtMD, inShopDays, statusOf, today } from './utils';

/* 验车：顾客给了日期、还没在 PUSPAKOM 预约好的车（CLERK 要去网站预约） */
const toBook = (list: Inspection[]): Todo[] => list.filter((i) => stageOf(i) === 'book' && !!i.wantDate).map((i) => ({
  tone: 'amber', tag: 'PUSPAKOM 预约', title: `${i.plate} · ${i.customer}`, sub: `顾客要 ${fmtMD(i.wantDate)}${failedBefore(i) ? '复验' : '验车'} · 到 GiCheck 网站预约，预约好了记录日期`, cta: '去预约', href: `/inspections/${i.id}`,
}));

export interface Todo { tone: Tone; tag: string; title: string; sub: string; cta: string; href: string; wsId?: string }

/** null = 还在载入 */
export function useTodos(): { todos: Todo[]; summary: string } | null {
  const { staff, role, statuses, fields, can } = useApp();
  const open = useOpenWorksheets();
  const insp = useCollection<Inspection>('inspections', qInspActive);
  const fleet = useCollection<FleetCar>(can('inspection.edit') ? 'inspFleet' : null, qFleetDue(NOTIFY_DAYS));
  const orders = useCollection<RentalOrder>('rentalOrders', { where: [['step', '<=', 3]] });
  const trips = useCollection<Trip>('trips', { where: [['date', '==', today()]] });
  const machines = useCollection<Machine>('machines', { where: [['status', '==', 'rented']] });
  return useMemo(() => {
    if (!staff || !open || !insp || !orders || !trips || !machines) return null;
    const t0 = today();
    const st = (k: string) => statusOf(statuses, k);
    const ws = (w: Worksheet, cta: string, tone: Tone = 'blue', tag?: string): Todo => ({
      tone, tag: tag || st(w.status).label, title: `${w.no} · ${w.plate || w.model || ''}`,
      sub: `${w.customer || ''} · ${st(w.status).label} · 进厂第 ${inShopDays(w, fields)} 天${w.waitingParts ? ' · 有零件待料' : ''}`, cta, href: `/worksheets/${w.id}`, wsId: w.id,
    });
    const todos: Todo[] = [];
    // 工作表开好了、但没连回订单或验车单（例如刚好断网）：也算开过，免得再开一张
    const hasWs = (kind: string, id: string, skip = false) => !skip && open.some((w) => w.source?.kind === kind && w.source.id === id);
    const inspToday = insp.filter((i) => i.date === t0 && ['service', 'inspect'].includes(stageOf(i)));
    const myTrips = trips.filter((x) => (x.status === 'planned' || x.status === 'active') && (x.driver === staff!.id || role === 'admin' || role === 'clerk'));
    if (role === 'mechanic') {
      const mine = open.filter((w) => ['pending', 'repairing', 'waiting_parts'].includes(w.status) && (!assigneesOf(w).length || isAssignedTo(w, staff!.id)));
      mine.sort((a, b) => (a.status === 'repairing' ? -1 : 1) - (b.status === 'repairing' ? -1 : 1));
      const soon = insp.filter((i) => i.date && daysBetween(t0, i.date) <= 1 && mine.some((w) => w.id === i.worksheetId));
      soon.forEach((i) => { const w = mine.find((x) => x.id === i.worksheetId)!; todos.push({ ...ws(w, '继续维修', 'amber', '注意'), sub: `${fmtMD(i.date)} 验车，要在之前完成` }); });
      mine.filter((w) => !soon.some((i) => i.worksheetId === w.id)).forEach((w) => todos.push(ws(w, w.status === 'pending' ? '开始维修' : '继续维修', 'blue')));
      myTrips.filter((x) => x.driver === staff!.id).forEach((x) => todos.push({ tone: 'blue', tag: '行程', title: `${x.no} · ${x.title}`, sub: `${x.stops.length} 个地点 · ${x.vehicle || ''}`, cta: '打开路线', href: `/transport?trip=${x.id}` }));
    } else if (role === 'warehouse') {
      // worksheets with parts still to come: the warehouse marks them 已领料 when they arrive
      const waiting = open.filter((w) => w.status === 'waiting_parts' || (w.waitingParts || 0) > 0);
      // the service worksheet is opened on the day the car comes in (a retest car is already here)
      // after a failed test the repair starts while the retest is being booked (stage 'book')
      const unbooked = insp.filter((i) => !i.worksheetId && !hasWs('inspection', i.id, failedBefore(i)) && ((stageOf(i) === 'service' && (!!i.receivedAt || failedBefore(i))) || (stageOf(i) === 'book' && failedBefore(i))));
      const pre = orders.filter((o) => o.step === 1 && !o.worksheetId && !hasWs('rental', o.id));
      pre.forEach((o) => todos.push({ tone: 'amber', tag: '新', title: `${o.machineCode} 出租前检查`, sub: `${o.no} · ${o.client} · 需要开工作表`, cta: '新建工作表', href: `/worksheets/new?rental=${o.id}` }));
      unbooked.forEach((i) => todos.push({ tone: 'amber', tag: '验车', title: `${i.plate} · ${i.customer}`, sub: failedBefore(i) ? `验车不通过，要进一步维修${i.date ? ` · ${fmtMD(i.date)} 复验` : ' · 复验日期待预约'}` : `车已送到厂 · ${fmtMD(i.date)} 验车`, cta: `开${failedBefore(i) ? '维修' : '保养'}工作表`, href: `/worksheets/new?inspection=${i.id}` }));
      waiting.forEach((w) => todos.push(ws(w, '查看待料零件', 'amber', '待料')));
      // 待维修的单货仓也可以帮忙按「开始维修」
      open.filter((w) => w.status === 'pending').forEach((w) => todos.push(ws(w, '开始维修', 'blue')));
      if (can('ws.check')) open.filter(waitingCheck).forEach((w) => todos.push(ws(w, '检查工作表', 'amber', '待检查')));
    } else if (role === 'clerk') {
      // 维修完成的要等管理员或货仓管理员确认检查完毕，才轮到文员开单
      const mine = open.filter((w) => w.status === 'clerk' || (w.status === 'repaired' && !waitingCheck(w)));
      inspToday.forEach((i) => todos.push({ tone: 'amber', tag: '今天验车', title: `${i.plate} · ${i.customer}`, sub: stageLabel(i), cta: '打开验车', href: `/inspections/${i.id}` }));
      todos.push(...toBook(insp));
      dueCars(fleet || [], insp || []).forEach((c) => { const d = daysBetween(t0, c.expiry); todos.push({ tone: d < 0 ? 'red' : 'amber', tag: '验车到期', title: `${c.plate} · ${c.customer}`, sub: `${fmtMD(c.expiry)} ${d < 0 ? `已过期 ${-d} 天` : `到期，还有 ${d} 天`} · WhatsApp 通知顾客来保养 / 验车`, cta: '通知顾客', href: `/inspections?view=fleet&car=${c.id}` }); });
      insp.filter((i) => stageOf(i) === 'notify' && (expiryLeft(i) ?? 999) <= NOTIFY_DAYS).forEach((i) => todos.push({ tone: 'amber', tag: '验车到期', title: `${i.plate} · ${i.customer}`, sub: `${fmtMD(i.expiry)} 到期 · 用 WhatsApp 通知顾客`, cta: '通知顾客', href: `/inspections/${i.id}` }));
      insp.filter((i) => ['renew', 'invoice'].includes(stageOf(i))).forEach((i) => todos.push({ tone: stageOf(i) === 'invoice' ? 'amber' : 'blue', tag: renewOnly(i) ? '保险 / 路税' : '验车通过', title: `${i.plate} · ${i.customer}`, sub: stageLabel(i), cta: '处理', href: `/inspections/${i.id}` }));
      mine.forEach((w) => todos.push(ws(w, '处理工作表', w.status === 'repaired' ? 'amber' : 'blue')));
      orders.filter((o) => o.step === 2).forEach((o) => todos.push({ tone: 'blue', tag: '租赁', title: `${o.no} · ${o.machineCode} 交机`, sub: `${o.client} · ${fmtMD(o.start)} 交机 · 开单并安排运输`, cta: '处理订单', href: `/rentals/${o.machineCode}` }));
      // 过了到期日还没续租 / 归还的也要列，排前面、标红
      const ending = machines.filter((m) => m.status === 'rented' && m.rentEnd && daysBetween(t0, m.rentEnd) <= 7).sort((a, b) => (a.rentEnd! > b.rentEnd! ? 1 : -1));
      ending.forEach((m) => {
        const d = daysBetween(t0, m.rentEnd!);
        todos.push(d < 0 ? { tone: 'red', tag: '过期', title: `${m.code} 租期 ${fmtMD(m.rentEnd)} 已过期`, sub: `${m.client} · 已过期 ${-d} 天，请问顾客续租或归还`, cta: '续租', href: `/rentals/${m.code}` }
          : { tone: 'amber', tag: '到期', title: `${m.code} 租期 ${fmtMD(m.rentEnd)} 到期`, sub: `${m.client} · 可问顾客是否续租`, cta: '续租', href: `/rentals/${m.code}` });
      });
    } else {
      const toReview = open.filter((w) => w.status === 'review');
      toReview.forEach((w) => todos.push(ws(w, '开始检查', 'amber')));
      open.filter(waitingCheck).forEach((w) => todos.push(ws(w, '检查工作表', 'amber', '待检查')));
      // worksheets an admin took on themselves sit in their list like a mechanic's
      open.filter((w) => ['pending', 'repairing', 'waiting_parts'].includes(w.status) && isAssignedTo(w, staff!.id)).forEach((w) => todos.push(ws(w, w.status === 'pending' ? '开始维修' : '继续维修', w.urgent ? 'red' : 'blue')));
      dueCars(fleet || [], insp || []).forEach((c) => { const d = daysBetween(t0, c.expiry); todos.push({ tone: d < 0 ? 'red' : 'amber', tag: '验车到期', title: `${c.plate} · ${c.customer}`, sub: `${fmtMD(c.expiry)} ${d < 0 ? `已过期 ${-d} 天` : `到期，还有 ${d} 天`} · WhatsApp 通知顾客来保养 / 验车`, cta: '通知顾客', href: `/inspections?view=fleet&car=${c.id}` }); });
      todos.push(...toBook(insp));
      orders.filter((o) => o.step === 1 && !o.mechanic).forEach((o) => todos.push({ tone: 'blue', tag: '订单', title: `${o.no} · ${o.client}`, sub: '还没委派维修员', cta: '委派', href: `/rentals/${o.machineCode}` }));
    }
    return { todos, summary: todos.length ? `有 ${todos.length} 件事要处理` : '目前没有待处理的事' };
  }, [open, insp, fleet, orders, trips, machines, role, staff, statuses, fields, can]);
}
