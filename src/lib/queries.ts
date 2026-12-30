/* Queries used by more than one screen. Keeping them identical lets screens share one listener
   (see watchShared in store.ts), and each one asks the server only for what is shown. */
import { useEffect, useState } from 'react';
import { prefix, useCount, type Q } from './store';
import { searchToken } from './searchWords';
import { addDays, today } from './utils';

export const ACTIVE_STAGES = ['notify', 'book', 'service', 'inspect', 'renew', 'handover', 'invoice'];
/** Inspections still in the flow (finished ones are never loaded in bulk). */
export const qInspActive: Q = { where: [['stage', 'in', ACTIVE_STAGES]] };
/** Inspections finished in the last `days` days (they stay on the list for 3 days). */
export const qInspDone = (days = 3): Q => ({ where: [['stage', '==', 'done'], ['invoicedAt', '>=', addDays(today(), -days)]] });
/** Roster vehicles due within the reminder window. */
export const qFleetDue = (days: number): Q => ({ where: [['expiry', '<=', addDays(today(), days)]], orderBy: ['expiry', 'asc'] });
export const qClosedSince = (from: string): Q => ({ where: [['status', '==', 'closed'], ['updatedAt', '>=', from]], orderBy: ['updatedAt', 'desc'] });

/* 「本月结案」：首页和工作表页同一种算法 —— 按结案日期（statusSince），以马来西亚时间的月初分界 */
/** 现在是几月（马来西亚时间），例如 2026-12 */
export const myMonth = () => new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 7);
const monthStart = (ym: string) => new Date(`${ym}-01T00:00:00+08:00`).toISOString();
const nextMonth = (ym: string) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
export const qMonthClosed = (ym: string): Q => ({ where: [['status', '==', 'closed'], ['statusSince', '>=', monthStart(ym)], ['statusSince', '<', monthStart(nextMonth(ym))]] });
export const useMonthClosed = () => useCount('worksheets', qMonthClosed(myMonth()));

/** Part search by name or code, at most `n` results per field. */
export const qPartsByName = (text: string, n = 8): Q => ({ where: prefix('nameLower', text), orderBy: ['nameLower', 'asc'], limit: n });
export const qPartsByCode = (text: string, n = 8): Q => ({ where: upperPrefix('code', text), orderBy: ['code', 'asc'], limit: n });
/** 用搜索关键字查（searchWords）：名字中间的字、只打车牌号码也找得到。打太短就不查（回传 null） */
export const qWords = (text: string, n = 20): Q | null => { const w = searchToken(text); return w ? { where: [['words', 'array-contains', w]], limit: n } : null; };
/** 车牌另一种写法：JTA1182 ↔ JTA 1182（资料库只能比对开头，两种都查） */
export const plateAlt = (text: string) => {
  const t = text.trim().toUpperCase();
  const m = t.match(/^([A-Z/]{1,5})\s*(\d.*)$/);
  if (!m) return '';
  const alt = t.includes(' ') ? `${m[1]}${m[2]}` : `${m[1]} ${m[2]}`;
  return alt !== t ? alt : '';
};
/** Prefix match on an upper-case field such as a plate or a code. */
export const upperPrefix = (field: string, text: string) => {
  const t = text.trim().toUpperCase();
  return [[field, '>=', t], [field, '<=', `${t}`]] as Q['where'] & any[];
};

/** Value that only changes after the person stops typing, so a search doesn't run on every key. */
export function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
