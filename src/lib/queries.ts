/* Queries used by more than one screen. Keeping them identical lets screens share one listener
   (see watchShared in store.ts), and each one asks the server only for what is shown. */
import { useEffect, useState } from 'react';
import { prefix, type Q } from './store';
import { addDays, today } from './utils';

export const ACTIVE_STAGES = ['notify', 'book', 'service', 'inspect', 'renew', 'handover', 'invoice'];
/** Inspections still in the flow (finished ones are never loaded in bulk). */
export const qInspActive: Q = { where: [['stage', 'in', ACTIVE_STAGES]] };
/** Inspections finished in the last `days` days (they stay on the list for 3 days). */
export const qInspDone = (days = 3): Q => ({ where: [['stage', '==', 'done'], ['invoicedAt', '>=', addDays(today(), -days)]] });
/** Roster vehicles due within the reminder window. */
export const qFleetDue = (days: number): Q => ({ where: [['expiry', '<=', addDays(today(), days)]], orderBy: ['expiry', 'asc'] });
export const qPOActive: Q = { where: [['status', 'in', ['draft', 'ordered', 'partial']]] };
export const qPORecent = (days = 30): Q => ({ where: [['status', '==', 'received'], ['receivedAt', '>=', addDays(today(), -days)]] });
export const qClosedSince = (from: string): Q => ({ where: [['status', '==', 'closed'], ['updatedAt', '>=', from]], orderBy: ['updatedAt', 'desc'] });

/** Part search by name or code, at most `n` results per field. */
export const qPartsByName = (text: string, n = 8): Q => ({ where: prefix('nameLower', text), orderBy: ['nameLower', 'asc'], limit: n });
export const qPartsByCode = (text: string, n = 8): Q => ({ where: upperPrefix('code', text), orderBy: ['code', 'asc'], limit: n });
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
