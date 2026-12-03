/* 验车流程：到期前 3 个礼拜通知顾客 → 顾客预定验车日期 → 车送到厂（当天开保养工作表）→ 维修/保养 → 验车 → 通过（更新保险/路税 → 完成交车 → 开单）
   或不通过（上传 Fail Report → 预定下次验车 → 再维修 → 再验车）。 */
import type { Inspection, InspStage, Tone } from './types';
import { daysBetween, fmtDate, today } from './utils';

export const STAGES: { k: InspStage; label: string; short: string; tone: Tone }[] = [
  { k: 'notify', label: '通知顾客', short: '待通知', tone: 'amber' },
  { k: 'book', label: '顾客预定日期', short: '待预定', tone: 'amber' },
  { k: 'service', label: '维修 / 保养', short: '维修保养中', tone: 'blue' },
  { k: 'inspect', label: '验车', short: '验车', tone: 'blue' },
  { k: 'renew', label: '更新保险 / 路税', short: '更新保险路税', tone: 'blue' },
  { k: 'handover', label: '完成交车', short: '待交车', tone: 'blue' },
  { k: 'invoice', label: '开单', short: '待开单', tone: 'amber' },
  { k: 'done', label: '已完成', short: '已完成', tone: 'green' },
];
export const stageIdx = (k: InspStage) => STAGES.findIndex((s) => s.k === k);
export const stageDef = (k: InspStage) => STAGES[Math.max(0, stageIdx(k))];

/** Older records only have `result`; map them onto the stages. */
export function stageOf(i: Inspection): InspStage {
  if (i.stage) return i.stage;
  if (i.result === 'pass') return 'done';
  if (i.result === 'booked') return 'service';
  return 'book';
}
export const failedBefore = (i: Inspection) => (i.history || []).some((h) => h.result === 'fail');
export const needsRetest = (i: Inspection) => failedBefore(i) && !['renew', 'handover', 'invoice', 'done'].includes(stageOf(i));
/** Stage label, with 验车 split into 待送验 / 验车中 and retests marked. */
export function stageLabel(i: Inspection) {
  const s = stageOf(i);
  if (s === 'inspect') return `${failedBefore(i) ? '复验' : '验车'} · ${i.sentAt ? '验车中' : '待送验'}`;
  if (s === 'book' && failedBefore(i)) return '待预定复验';
  if (s === 'service' && !i.receivedAt && !i.worksheetId && !failedBefore(i)) return '等车到厂';
  return stageDef(s).short;
}
export const expiryLeft = (i: Inspection) => (i.expiry ? daysBetween(today(), i.expiry) : null);

/* ---------- WhatsApp ---------- */
/** Malaysian numbers: 012-345 6789 → 60123456789. */
export function waNumber(phone: string) {
  let d = (phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `6${d}`;
  return d;
}
export const waLink = (phone: string, text: string) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;

export type WaKind = 'expiry' | 'booked' | 'pass' | 'fail';
export const WA_KINDS: { k: WaKind; l: string }[] = [
  { k: 'expiry', l: '到期提醒' }, { k: 'booked', l: '确认预定' }, { k: 'pass', l: '验车通过' }, { k: 'fail', l: '验车不通过' },
];
export function waText(i: Inspection, kind: WaKind) {
  const hi = `您好 ${i.customer}，这里是 WEE HONG。`;
  const last = (i.history || [])[i.history ? i.history.length - 1 : 0];
  switch (kind) {
    case 'expiry': return `${hi}您的车辆 ${i.plate} 验车（PUSPAKOM）到期日是 ${fmtDate(i.expiry)}。请问您想预定哪一天验车？验车前请先把车送到我们工厂做维修 / 保养，保养好后我们再送去验车。`;
    case 'booked': return `${hi}${i.plate} 已预定 ${fmtDate(i.date)} 验车${i.place ? `（${i.place}）` : ''}。请在验车日期之前把车送到我们工厂做维修 / 保养，保养好后我们再送去验车。`;
    case 'pass': return `${hi}${i.plate} 验车已经通过。我们会通知您取车时间，谢谢！`;
    case 'fail': return `${hi}${i.plate} 这次验车不通过，原因：${last?.note || '—'}。我们会先维修，下次验车日期：${i.date ? fmtDate(i.date) : '待定'}。`;
  }
}
