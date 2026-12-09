import type { Maintenance, Staff } from './types';
import { store } from './store';
import { fmtDate, localDate } from './utils';

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
/** 「今天 14:00」「明天 09:00」「12月12日 09:00」 */
export function whenLabel(iso: string) {
  const d = new Date(iso);
  if (isNaN(+d)) return iso;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date())) / 864e5);
  return `${diff === 0 ? '今天' : diff === 1 ? '明天' : fmtDate(localDate(d))} ${hm(d)}`;
}

export async function setMaintenance(on: boolean, staff: Staff, message: string, until: string) {
  const data: Maintenance = { on, message: message.trim(), until: until || '', by: staff.id, byName: staff.name, at: new Date().toISOString() };
  await store.set('settings/maintenance', data);
}
