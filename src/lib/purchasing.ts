/* 仓库 · 供应商订货：待料零件 → 建立订单 → 下单（WhatsApp 供应商）→ 到货入库 → 通知维修员。 */
import { useEffect, useMemo, useState } from 'react';
import { nextNo } from './actions';
import { notify } from './notify';
import { store, watchShared } from './store';
import { assigneesOf, type POItem, type POStatus, type PurchaseOrder, type Role, type Staff, type Tone, type Worksheet, type WsPart } from './types';
import { now, today } from './utils';

export const PO_STATUS: Record<POStatus, { label: string; tone: Tone }> = {
  draft: { label: '待下单', tone: 'amber' },
  ordered: { label: '已下单', tone: 'blue' },
  partial: { label: '部分到货', tone: 'amber' },
  received: { label: '已到货', tone: 'green' },
  cancelled: { label: '已取消', tone: 'grey' },
};
export const isOpen = (o: PurchaseOrder) => o.status === 'ordered' || o.status === 'partial';
export const isLate = (o: PurchaseOrder) => isOpen(o) && !!o.eta && o.eta < today();
export const supplierKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[\/#?]/g, '');
const lineKey = (wsId?: string, partId?: string) => `${wsId}/${partId}`;

export interface WaitingLine { ws: Worksheet; part: WsPart }

const partNames = (ls: { name: string; position?: string }[]) => ls.map((l) => `${l.name}${l.position ? `（${l.position}）` : ''}`).join('、');

/** A worksheet is short of parts: the warehouse is told to order them. */
export async function notifyShort(ws: Pick<Worksheet, 'id' | 'no' | 'plate' | 'customer' | 'machineCode'>, lines: { name: string; position?: string }[]) {
  if (!lines.length) return;
  await notify({ role: 'warehouse' }, `${ws.no} 零件不足，需要订货`, `${partNames(lines)} · ${ws.plate || ws.machineCode || ''} ${ws.customer || ''}`.trim(), '/parts', 'amber');
}

/** Parts for a worksheet have arrived: its mechanics (everyone, if no one is assigned) and the admins are told. */
export async function notifyArrived(ws: Worksheet, lines: { name: string; position?: string }[], left: number) {
  const who: (string | { role: Role })[] = [...(assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' as Role }]), { role: 'admin' }];
  const body = `${partNames(lines)}${left === 0 ? ' · 零件都齐了，可以继续维修' : ` · 还有 ${left} 项待料`}`;
  await Promise.all(who.map((w) => notify(w, `${ws.no} 零件到了`, body, `/worksheets/${ws.id}`, 'green')));
  return ws.assigneeName ? `${ws.assigneeName}和管理员` : '维修员和管理员';
}

/** 待料 part lines of every open worksheet that still has waiting parts. */
export function useWaitingParts(open: Worksheet[] | undefined) {
  const ids = (open || []).filter((w) => (w.waitingParts || 0) > 0).map((w) => w.id).sort().join(',');
  const [map, setMap] = useState<Record<string, WsPart[]>>({});
  useEffect(() => {
    const list = ids.split(',').filter(Boolean);
    const offs = list.map((id) => watchShared<WsPart>(`worksheets/${id}/parts`, { where: [['state', '==', 'waiting']] }, (rows) => setMap((m) => ({ ...m, [id]: rows as WsPart[] }))));
    return () => offs.forEach((off) => off());
  }, [ids]);
  return useMemo<WaitingLine[] | undefined>(() => {
    if (!open) return undefined;
    return open.filter((w) => (w.waitingParts || 0) > 0).flatMap((w) => (map[w.id] || []).map((part) => ({ ws: w, part })));
  }, [open, map]);
}

/** Waiting lines that are not on any order yet (draft or open orders count as ordered). */
export function unordered(lines: WaitingLine[], orders: PurchaseOrder[]) {
  const onOrder = new Set(orders.filter((o) => o.status !== 'cancelled' && o.status !== 'received').flatMap((o) => o.items.filter((i) => i.wsId).map((i) => lineKey(i.wsId, i.partId))));
  return lines.filter((l) => !onOrder.has(lineKey(l.ws.id, l.part.id)));
}
/** The order a waiting line is on, if any. */
export const orderFor = (l: WaitingLine, orders: PurchaseOrder[]) => orders.find((o) => o.status !== 'cancelled' && o.items.some((i) => i.wsId === l.ws.id && i.partId === l.part.id));

export async function createOrder(staff: Staff, o: { supplier: string; phone: string; items: POItem[]; note: string; send: boolean }) {
  const no = await nextNo('PO');
  const t = now();
  const id = await store.add('purchaseOrders', { no, supplier: o.supplier.trim(), phone: o.phone.trim(), items: o.items, eta: '', note: o.note, status: o.send ? 'ordered' : 'draft', createdAt: t, createdBy: staff.name, ...(o.send ? { orderedAt: t } : {}) });
  if (o.supplier.trim()) await store.set(`suppliers/${supplierKey(o.supplier)}`, { name: o.supplier.trim(), ...(o.phone.trim() ? { phone: o.phone.trim() } : {}) }, true);
  return { id, no };
}

export const markOrdered = (o: PurchaseOrder) => store.update(`purchaseOrders/${o.id}`, { status: 'ordered', orderedAt: now() });
/** 预计到货日期, filled in after the supplier replies. */
export const setEta = (o: PurchaseOrder, eta: string) => store.update(`purchaseOrders/${o.id}`, { eta });
export const cancelOrder = (o: PurchaseOrder) => store.update(`purchaseOrders/${o.id}`, { status: 'cancelled' });

/** Records arrivals. Fully arrived lines that belong to a worksheet become 已领料 there, and its mechanics and the admins are told. */
export async function receive(o: PurchaseOrder, got: number[], staff: Staff) {
  const items = o.items.map((it, n) => ({ ...it, received: Math.min(it.qty, (it.received || 0) + (got[n] || 0)) }));
  const done = items.every((it) => (it.received || 0) >= it.qty);
  await store.update(`purchaseOrders/${o.id}`, { items, status: done ? 'received' : 'partial', ...(done ? { receivedAt: now() } : {}) });
  // worksheet lines that are now complete
  const arrived = items.filter((it, n) => it.wsId && it.partId && (it.received || 0) >= it.qty && (o.items[n].received || 0) < it.qty);
  const byWs = new Map<string, POItem[]>();
  const told: string[] = [];
  arrived.forEach((it) => byWs.set(it.wsId!, [...(byWs.get(it.wsId!) || []), it]));
  for (const [wsId, list] of byWs) {
    for (const it of list) await store.update(`worksheets/${wsId}/parts/${it.partId}`, { state: 'issued' });
    const ws = await store.get<Worksheet>(`worksheets/${wsId}`);
    if (!ws) continue;
    const left = Math.max(0, (ws.waitingParts || 0) - list.length);
    await store.update(`worksheets/${wsId}`, { waitingParts: left, updatedAt: now() });
    told.push(`${ws.no} 的${await notifyArrived({ ...ws, id: wsId }, list, left)}`);
  }
  return { done, arrived: arrived.length, told, by: staff.name };
}

export function supplierText(o: { no?: string; supplier: string; items: POItem[]; note?: string }) {
  const lines = o.items.map((it, n) => `${n + 1}. ${it.name}${it.position ? ` ${it.position}` : ''} × ${it.qty}${it.unit ? ` ${it.unit}` : ''}`);
  return `您好 ${o.supplier}，这里是 WEE HONG。${o.no ? `订单 ${o.no}：` : '想订以下零件：'}\n${lines.join('\n')}${o.note ? `\n备注：${o.note}` : ''}\n请确认价钱和交货日期，谢谢！`;
}
