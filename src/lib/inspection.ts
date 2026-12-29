/* 验车流程：
   1 到期前 3 个礼拜 CLERK 通知顾客 → 2 顾客确认要验车和想要的日期 → CLERK 到 PUSPAKOM 网站预约
   → 3 记录预约好的日期 → 4 车在验车前一两天送到厂（员工按「车已送到厂」）→ 维修 / 保养 → 5 送去验车
   → 6 CLERK 记录结果：7 通过 →（要的话更新保险 / 路税）→ CLERK 开单，同时记下一次到期日（10）
   8 不通过 → CLERK 重新到 PUSPAKOM 预约复验，维修员同时进一步维修 → 9 复验。 */
import type { Inspection, InspTrust, InspService, InspStage, Tone } from './types';
import { addMonths, daysBetween, fmtDate, today } from './utils';

/** The inspection booking site (GiCheck). An old saved puspakom.com.my address counts as not set. */
export const bookingUrl = (u?: string) => (!u || /puspakom\.com\.my/i.test(u) ? 'https://gicheck.my/' : u);

/** 验车当天要出示的 QR Code：设置里填了网址就开那一页，没填就开预约网站 */
export const qrUrl = (g: { gicheckQrUrl?: string; puspakomUrl?: string }) => g.gicheckQrUrl?.trim() || bookingUrl(g.puspakomUrl);

export const STAGES: { k: InspStage; label: string; short: string; tone: Tone }[] = [
  { k: 'notify', label: '通知顾客', short: '待通知', tone: 'amber' },
  { k: 'book', label: '预约验车', short: '待预约', tone: 'amber' },
  { k: 'service', label: '维修 / 保养', short: '维修保养中', tone: 'blue' },
  { k: 'inspect', label: '验车', short: '验车', tone: 'blue' },
  { k: 'renew', label: '更新保险 / 路税', short: '更新保险路税', tone: 'blue' },
  { k: 'invoice', label: '开单 / 完成', short: '待开单', tone: 'amber' },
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
/** 登记时可以选的服务（可多选） */
export const SERVICES: { k: InspService; label: string; short: string }[] = [
  { k: 'inspection', label: '验车检查', short: '验车' },
  { k: 'insurance', label: '更新保险', short: '更新保险' },
  { k: 'roadtax', label: '更新路税', short: '更新路税' },
];
/** 只更新保险 / 路税、没有验车：不走通知、预约、送厂、验车，登记后直接更新 → 开单 */
export const renewOnly = (i: Pick<Inspection, 'services'>) => !!i.services?.length && !i.services.includes('inspection');
/** 「更新保险 / 路税」这一步的进度：保险已更新 · 路税待更新 */
export const renewText = (i: Pick<Inspection, 'renew'>) => (['insurance', 'roadtax'] as const).filter((k) => i.renew?.[k])
  .map((k) => `${k === 'insurance' ? '保险' : '路税'}${i.renew![k] === 'done' ? '已更新' : '待更新'}`).join(' · ');

/* ---------- TrustInsure（保险 / 路税代办） ---------- */
/** 有保险要更新才送去 TrustInsure（只办保险，或保险 + 路税）；只办路税的自己处理 */
export const tiQueue = (renew?: Inspection['renew']): { ti?: InspTrust } => (renew?.insurance === 'todo' ? { ti: { state: 'queued', ref: crypto.randomUUID() } } : {});
/** 还可以送（旧的单、或那边不办了想再送一次） */
export const tiCanSend = (i: Inspection) => stageOf(i) === 'renew' && i.renew?.insurance === 'todo' && (!i.ti || ['off', 'lost'].includes(i.ti.state));
const TI_STEPS = ['通知和估价', '管理员确认估价', '处理保单', '确认保单', '填到期日', '管理员审核', '发给顾客', '付款完成'];
/** 现在的进度，一句话；null = 没有送过 */
export function tiText(i: Inspection): { text: string; tone: Tone; note?: string } | null {
  const x = i.ti;
  if (!x || x.state === 'off') return null;
  if (x.state === 'queued') return { text: '等待送出', tone: x.error ? 'amber' : 'blue', note: x.error || '几分钟内会自动送出' };
  if (x.state === 'cancel') return { text: '正在通知取消', tone: x.error ? 'amber' : 'grey', note: x.error };
  if (x.state === 'lost') return { text: '没有办成', tone: 'red', note: x.reason || '顾客不要' };
  if (x.state === 'sent') return { text: x.paused ? '那边暂停了' : `第 ${x.step || 1} 步 · ${TI_STEPS[(x.step || 1) - 1] || ''}`, tone: x.paused || x.error ? 'amber' : 'blue', note: x.error };
  return { text: '已办好', tone: 'green', note: x.error || (x.state === 'files' ? '正在下载文件' : undefined) };
}

export const failedBefore = (i: Inspection) => (i.history || []).some((h) => h.result === 'fail');
export const needsRetest = (i: Inspection) => failedBefore(i) && !['renew', 'handover', 'invoice', 'done'].includes(stageOf(i));
/** Stage label, with 验车 split into 待送验 / 验车中 and retests marked. */
export function stageLabel(i: Inspection) {
  const s = stageOf(i);
  if (i.cancelled) return '已取消';
  if (s === 'inspect') return `${failedBefore(i) ? '复验' : '验车'} · ${i.sentAt ? '验车中' : '待送验'}`;
  if (s === 'book') return `${i.wantDate ? '待 PUSPAKOM 预约' : '等顾客确认日期'}${failedBefore(i) ? '（复验）' : ''}`;
  if (s === 'service' && !i.receivedAt && !i.worksheetId && !failedBefore(i)) return '等车到厂';
  if (s === 'renew' && renewOnly(i) && i.services!.length === 1) return i.services![0] === 'insurance' ? '更新保险' : '更新路税';
  return stageDef(s).short;
}
/** 下一次验车到期日的默认值：这次的到期日再加半年（没有到期日就用验车日期 / 今天） */
export const defaultNextExpiry = (i: Pick<Inspection, 'nextExpiry' | 'expiry' | 'date'>) => i.nextExpiry || addMonths(i.expiry || i.date || today(), 6);
export const expiryLeft = (i: Inspection) => (i.expiry ? daysBetween(today(), i.expiry) : null);

/* ---------- WhatsApp ---------- */
/** Malaysian numbers: 012-345 6789 → 60123456789. */
export function waNumber(phone: string) {
  let d = (phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `6${d}`;
  return d;
}
export const waLink = (phone: string, text: string) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;

export type WaKind = 'expiry' | 'booked' | 'pass' | 'fail' | 'renewed';
export const WA_KINDS: { k: WaKind; l: string }[] = [
  { k: 'expiry', l: '到期提醒' }, { k: 'booked', l: '确认预约' }, { k: 'pass', l: '验车通过' }, { k: 'fail', l: '验车不通过' }, { k: 'renewed', l: '保险 / 路税已更新' },
];
export type WaLang = 'zh' | 'en' | 'ms';
export const WA_LANGS: { k: WaLang; l: string }[] = [{ k: 'zh', l: '中文' }, { k: 'en', l: 'English' }, { k: 'ms', l: 'Bahasa Melayu' }];
/* 讯息范本：管理员可在「设置 · 讯息范本」修改；用标记代入资料。
   {place} 和 {reason} 没资料时整段（连括号 / 标点）不出现。 */
export const WA_TAGS: { k: string; l: string }[] = [
  { k: 'customer', l: '顾客名称' }, { k: 'plate', l: '车牌' }, { k: 'expiry', l: '验车到期日' },
  { k: 'date', l: '预约的验车日' }, { k: 'place', l: '验车地点' }, { k: 'reason', l: '不通过原因' }, { k: 'service', l: '更新的项目' },
];
export const WA_DEFAULTS: Record<WaLang, Record<WaKind, string>> = {
  zh: {
    expiry: '您好 {customer}，这里是 WEE HONG。您的车辆 {plate} 验车（PUSPAKOM）到期日是 {expiry}。请问您想约哪一天验车？验车前请先把车送到我们工厂做维修 / 保养，保养好后我们再送去验车。',
    booked: '您好 {customer}，这里是 WEE HONG。{plate} 已在 PUSPAKOM 预约 {date} 验车{place}。请在验车前一两天把车送到我们工厂做维修 / 保养，保养好后我们再送去验车。',
    pass: '您好 {customer}，这里是 WEE HONG。{plate} 验车已经通过。我们会通知您取车时间，谢谢！',
    fail: '您好 {customer}，这里是 WEE HONG。{plate} 这次验车不通过{reason}。我们会先进一步维修，再帮您预约复验，日期确定后会通知您。',
    renewed: '您好 {customer}，这里是 WEE HONG。{plate} 的{service}已经更新好了，谢谢！',
  },
  en: {
    expiry: 'Hello {customer}, this is WEE HONG. The PUSPAKOM inspection for your vehicle {plate} is due on {expiry}. Which day would you like to book? Please send the vehicle to our workshop for repair / service first; we will take it for inspection after the service.',
    booked: 'Hello {customer}, this is WEE HONG. {plate} is booked for PUSPAKOM inspection on {date}{place}. Please send the vehicle to our workshop one or two days before for repair / service; we will take it for inspection after that.',
    pass: 'Hello {customer}, this is WEE HONG. {plate} has passed the inspection. We will let you know when it is ready for collection. Thank you!',
    fail: 'Hello {customer}, this is WEE HONG. {plate} did not pass the inspection this time{reason}. We will do further repairs and book a retest, and let you know the date once it is confirmed.',
    renewed: 'Hello {customer}, this is WEE HONG. We have renewed the {service} for {plate}. Thank you!',
  },
  ms: {
    expiry: 'Hai {customer}, ini WEE HONG. Pemeriksaan PUSPAKOM untuk kenderaan {plate} tamat pada {expiry}. Hari apa anda mahu tempah? Sila hantar kenderaan ke bengkel kami untuk pembaikan / servis dahulu; selepas servis kami akan bawa untuk pemeriksaan.',
    booked: 'Hai {customer}, ini WEE HONG. {plate} sudah ditempah untuk pemeriksaan PUSPAKOM pada {date}{place}. Sila hantar kenderaan ke bengkel kami sehari dua sebelum itu untuk pembaikan / servis; selepas itu kami akan bawa untuk pemeriksaan.',
    pass: 'Hai {customer}, ini WEE HONG. {plate} telah lulus pemeriksaan. Kami akan maklumkan bila boleh diambil. Terima kasih!',
    fail: 'Hai {customer}, ini WEE HONG. {plate} tidak lulus pemeriksaan kali ini{reason}. Kami akan buat pembaikan lanjut dan tempah pemeriksaan semula, dan maklumkan tarikhnya bila sudah sah.',
    renewed: 'Hai {customer}, ini WEE HONG. Pembaharuan {service} untuk {plate} sudah siap. Terima kasih!',
  },
};
export type WaTemplates = Partial<Record<`${WaKind}.${WaLang}`, string>>;
export const waTemplate = (kind: WaKind, lang: WaLang, t?: WaTemplates) => (t?.[`${kind}.${lang}`]?.trim() ? t[`${kind}.${lang}`]! : WA_DEFAULTS[lang][kind]);

/** Puts the inspection's details into a template. */
export function waFill(tpl: string, i: Pick<Inspection, 'customer' | 'plate' | 'expiry' | 'date' | 'place' | 'history' | 'renew'>, lang: WaLang) {
  const last = (i.history || [])[i.history ? i.history.length - 1 : 0];
  const names = { zh: ['保险', '路税', '和'], en: ['insurance', 'road tax', ' and '], ms: ['insurans', 'cukai jalan', ' dan '] }[lang];
  const done = [i.renew?.insurance && names[0], i.renew?.roadtax && names[1]].filter(Boolean).join(names[2]);
  const v: Record<string, string> = {
    service: done || names.slice(0, 2).join(' / '),
    customer: i.customer || '', plate: i.plate || '', expiry: i.expiry ? fmtDate(i.expiry) : '', date: i.date ? fmtDate(i.date) : '',
    place: i.place ? (lang === 'zh' ? `（${i.place}）` : ` (${i.place})`) : '',
    reason: last?.note ? (lang === 'zh' ? `，原因：${last.note}` : lang === 'ms' ? `. Sebab: ${last.note}` : `. Reason: ${last.note}`) : '',
  };
  return tpl.replace(/\{(customer|plate|expiry|date|place|reason|service)\}/gi, (_, k: string) => v[k.toLowerCase()]);
}

/** The customer message, in the language the customer reads (not the staff member's screen language). */
export function waText(i: Inspection, kind: WaKind, lang: WaLang = 'zh', t?: WaTemplates) {
  return waFill(waTemplate(kind, lang, t), i, lang);
}
