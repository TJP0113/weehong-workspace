/* 验车流程：
   1 到期前 3 个礼拜 CLERK 通知顾客 → 2 顾客确认要验车和想要的日期 → CLERK 到 PUSPAKOM 网站预约
   → 3 记录预约好的日期 → 4 车在验车前一两天送到厂（员工按「车已送到厂」）→ 维修 / 保养 → 5 送去验车
   → 6 CLERK 记录结果：7 通过 →（要的话更新保险 / 路税）→ CLERK 开单，同时记下一次到期日（10）
   8 不通过 → CLERK 重新到 PUSPAKOM 预约复验，维修员同时进一步维修 → 9 复验。 */
import type { Inspection, InspStage, Tone } from './types';
import { daysBetween, fmtDate, today } from './utils';

/** The inspection booking site (GiCheck). An old saved puspakom.com.my address counts as not set. */
export const bookingUrl = (u?: string) => (!u || /puspakom\.com\.my/i.test(u) ? 'https://gicheck.my/' : u);

export const STAGES: { k: InspStage; label: string; short: string; tone: Tone }[] = [
  { k: 'notify', label: '通知顾客', short: '待通知', tone: 'amber' },
  { k: 'book', label: '预约验车', short: '待预约', tone: 'amber' },
  { k: 'service', label: '维修 / 保养', short: '维修保养中', tone: 'blue' },
  { k: 'inspect', label: '验车', short: '验车', tone: 'blue' },
  { k: 'renew', label: '更新保险 / 路税', short: '更新保险路税', tone: 'blue' },
  { k: 'invoice', label: '开单', short: '待开单', tone: 'amber' },
  { k: 'done', label: '已完成', short: '已完成', tone: 'green' },
];
export const stageIdx = (k: InspStage) => STAGES.findIndex((s) => s.k === k);
export const stageDef = (k: InspStage) => STAGES[Math.max(0, stageIdx(k))];

/** Older records only have `result`; map them onto the stages. */
export function stageOf(i: Inspection): InspStage {
  if (i.stage === 'handover') return 'invoice'; // the 完成交车 step was removed: straight to 开单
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
  if (s === 'book') return `${i.wantDate ? '待 PUSPAKOM 预约' : '等顾客确认日期'}${failedBefore(i) ? '（复验）' : ''}`;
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
  { k: 'expiry', l: '到期提醒' }, { k: 'booked', l: '确认预约' }, { k: 'pass', l: '验车通过' }, { k: 'fail', l: '验车不通过' },
];
export type WaLang = 'zh' | 'en' | 'ms';
export const WA_LANGS: { k: WaLang; l: string }[] = [{ k: 'zh', l: '中文' }, { k: 'en', l: 'English' }, { k: 'ms', l: 'Bahasa Melayu' }];
/** The customer message, in the language the customer reads (not the staff member's screen language). */
export function waText(i: Inspection, kind: WaKind, lang: WaLang = 'zh') {
  const last = (i.history || [])[i.history ? i.history.length - 1 : 0];
  const place = i.place ? ` (${i.place})` : '';
  if (lang === 'en') {
    const hi = `Hello ${i.customer}, this is WEE HONG. `;
    switch (kind) {
      case 'expiry': return `${hi}The PUSPAKOM inspection for your vehicle ${i.plate} is due on ${fmtDate(i.expiry)}. Which day would you like to book? Please send the vehicle to our workshop for repair / service first; we will take it for inspection after the service.`;
      case 'booked': return `${hi}${i.plate} is booked for PUSPAKOM inspection on ${fmtDate(i.date)}${place}. Please send the vehicle to our workshop one or two days before for repair / service; we will take it for inspection after that.`;
      case 'pass': return `${hi}${i.plate} has passed the inspection. We will let you know when it is ready for collection. Thank you!`;
      case 'fail': return `${hi}${i.plate} did not pass the inspection this time${last?.note ? `. Reason: ${last.note}` : ''}. We will do further repairs and book a retest, and let you know the date once it is confirmed.`;
    }
  }
  if (lang === 'ms') {
    const hi = `Hai ${i.customer}, ini WEE HONG. `;
    switch (kind) {
      case 'expiry': return `${hi}Pemeriksaan PUSPAKOM untuk kenderaan ${i.plate} tamat pada ${fmtDate(i.expiry)}. Hari apa anda mahu tempah? Sila hantar kenderaan ke bengkel kami untuk pembaikan / servis dahulu; selepas servis kami akan bawa untuk pemeriksaan.`;
      case 'booked': return `${hi}${i.plate} sudah ditempah untuk pemeriksaan PUSPAKOM pada ${fmtDate(i.date)}${place}. Sila hantar kenderaan ke bengkel kami sehari dua sebelum itu untuk pembaikan / servis; selepas itu kami akan bawa untuk pemeriksaan.`;
      case 'pass': return `${hi}${i.plate} telah lulus pemeriksaan. Kami akan maklumkan bila boleh diambil. Terima kasih!`;
      case 'fail': return `${hi}${i.plate} tidak lulus pemeriksaan kali ini${last?.note ? `. Sebab: ${last.note}` : ''}. Kami akan buat pembaikan lanjut dan tempah pemeriksaan semula, dan maklumkan tarikhnya bila sudah sah.`;
    }
  }
  const hi = `您好 ${i.customer}，这里是 WEE HONG。`;
  switch (kind) {
    case 'expiry': return `${hi}您的车辆 ${i.plate} 验车（PUSPAKOM）到期日是 ${fmtDate(i.expiry)}。请问您想约哪一天验车？验车前请先把车送到我们工厂做维修 / 保养，保养好后我们再送去验车。`;
    case 'booked': return `${hi}${i.plate} 已在 PUSPAKOM 预约 ${fmtDate(i.date)} 验车${i.place ? `（${i.place}）` : ''}。请在验车前一两天把车送到我们工厂做维修 / 保养，保养好后我们再送去验车。`;
    case 'pass': return `${hi}${i.plate} 验车已经通过。我们会通知您取车时间，谢谢！`;
    case 'fail': return `${hi}${i.plate} 这次验车不通过${last?.note ? `，原因：${last.note}` : ''}。我们会先进一步维修，再帮您预约复验，日期确定后会通知您。`;
  }
}
