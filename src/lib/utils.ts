import { tr } from './autoTranslate';
import type { StatusDef, Tone } from './types';

export const now = () => new Date().toISOString();
/** 只留数字和一个小数点（金额、数量输入框用） */
export const oneDot = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
export const today = () => localDate(new Date());
export const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return localDate(d); };
export const addMonths = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setMonth(d.getMonth() + n); return localDate(d); };
export const daysBetween = (a: string, b: string) => Math.round((new Date(b.slice(0, 10) + 'T00:00:00').getTime() - new Date(a.slice(0, 10) + 'T00:00:00').getTime()) / 864e5);
/** 离今天还有几天（过了是负数） */
export const daysFrom = (iso: string) => daysBetween(today(), iso);
export const daysSince = (iso?: string) => (iso ? Math.max(0, daysBetween(iso.slice(0, 10), today())) : 0);

const WD = ['日', '一', '二', '三', '四', '五', '六'];
/** 日期一律显示 DD/MM/YYYY（马来西亚习惯）。接受 ISO 时间或 yyyy-mm-dd */
export const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
/** 以前显示「12月9日」，现在全系统统一 DD/MM/YYYY */
export const fmtMD = (iso?: string) => fmtDate(iso);
export const fmtWeekday = (iso: string) => `星期${WD[new Date(iso.slice(0, 10) + 'T00:00:00').getDay()]}`;
export const fmtTime = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const diff = daysBetween(localDate(d), today());
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  return `${fmtDate(localDate(d))} ${hm}`;
};
export const relDay = (iso?: string) => {
  if (!iso) return '';
  const n = daysBetween(today(), iso);
  if (n === 0) return '今天';
  if (n === 1) return '明天';
  if (n === -1) return '昨天';
  return n > 0 ? `${n} 天后` : `${-n} 天前`;
};

export const TONES: Record<Tone, { bg: string; ink: string; dot: string }> = {
  blue: { bg: 'var(--blue-bg)', ink: 'var(--blue-ink)', dot: 'var(--blue)' },
  green: { bg: 'var(--green-bg)', ink: 'var(--green-ink)', dot: 'var(--green)' },
  amber: { bg: 'var(--amber-bg)', ink: 'var(--amber-ink)', dot: 'var(--amber)' },
  red: { bg: 'var(--red-bg)', ink: 'var(--red-ink)', dot: 'var(--red)' },
  grey: { bg: 'var(--grey-bg)', ink: 'var(--grey-ink)', dot: 'var(--grey)' },
};
export const statusOf = (statuses: StatusDef[], key?: string): StatusDef =>
  statuses.find((s) => s.key === key) ?? { key: key || '', label: key || '—', tone: 'grey', owner: 'admin' };

export const mapsDirUrl = (origin: string, stops: string[], destination = origin) => {
  const e = encodeURIComponent;
  const wp = stops.slice(0, 9).map(e).join('%7C');
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${e(origin)}&destination=${e(destination)}${wp ? `&waypoints=${wp}` : ''}`;
};

export const uid = () => Math.random().toString(36).slice(2, 10);
export const initial = (name?: string) => (name || '?').slice(0, 1);
export const pad = (n: number, w = 4) => String(n).padStart(w, '0');
const flat = (x: string) => x.toLowerCase().replace(/\s+/g, '');
const HAN = /[\u3400-\u9fff]/;
/** 搜索：也比对画面上显示的翻译（例如顾客存的是「本公司」，英文画面显示 Own，打 own 也找得到）。 */
export const includesAny = (hay: (string | undefined)[], q: string) => {
  const s = flat(q.trim());
  if (!s) return true;
  // 车牌、电话不管有没有空格 / 横线：JWA6889 找得到 JWA 6889，0123384512 找得到 012-338 4512
  const c = HAN.test(s) ? '' : s.replace(/[^a-z0-9]/g, '');
  return hay.some((h) => !!h && (flat(h).includes(s) || (c.length >= 3 && flat(h).replace(/[^a-z0-9]/g, '').includes(c)) || (!HAN.test(s) && HAN.test(h) && flat(tr(h)).includes(s))));
};

/** 进厂天数: from the worksheet's 送修日期 (the field marked as "date" in settings; the day it was
 *  created if empty) to today, or to the day it was closed. The first day counts as day 1. */
export function inShopDays(w: { fields?: Record<string, string>; createdAt?: string; status?: string; statusSince?: string }, fields: { id: string; role?: string }[]) {
  const f = fields.find((x) => x.role === 'date');
  const start = (f && w.fields?.[f.id]) || w.createdAt;
  if (!start) return 1;
  const end = w.status === 'closed' && w.statusSince ? w.statusSince.slice(0, 10) : today();
  return Math.max(0, daysBetween(start.slice(0, 10), end)) + 1;
}
