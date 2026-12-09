/* 顾客精简索引（customers）：AutoCount 同步过来的编号、名字、电话，只读。
   本系统只自己存一样东西：WhatsApp 电话（phoneOwn），给 AutoCount 没有电话或电话不对的顾客用，不回写 AutoCount。
   名单不整个载入，只在打字时按名字或编号的开头搜，每次最多几笔。 */
import { prefix, store, type Q } from './store';
import { upperPrefix } from './queries';
import type { Customer } from './types';
import { now } from './utils';

export const qCustomersByName = (text: string, n = 8): Q => ({ where: prefix('nameLower', text), orderBy: ['nameLower', 'asc'], limit: n });
export const qCustomersByCode = (text: string, n = 8): Q => ({ where: upperPrefix('code', text), orderBy: ['code', 'asc'], limit: n });

/** The WhatsApp number to use: the one kept in this system first, then AutoCount's. */
export const customerPhone = (c?: Customer | null) => (c?.phoneOwn || c?.phone || '').trim();
const digits = (s: string) => (s || '').replace(/\D/g, '').replace(/^6?0/, '');

/** One customer by name, ignoring upper / lower case (输入全部大写后，打的名字和 AutoCount 的大小写可能不同). */
export function findCustomer(name: string): Promise<Customer | null> {
  const n = (name || '').trim();
  if (!n) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    let off: (() => void) | undefined;
    const finish = (c: Customer | null) => { if (done) return; done = true; resolve(c); setTimeout(() => off?.(), 0); };
    try {
      off = store.watch<Customer>('customers', { where: [['nameLower', '==', n.toLowerCase()]], limit: 1 }, (rows) => finish(rows[0] || null), () => finish(null));
    } catch { finish(null); }
    setTimeout(() => finish(null), 5000);
  });
}

/** AutoCount code for a customer name ('' for walk-ins and names not in the AutoCount list). Saved on worksheets,
 *  inspections, the roster and rental orders, so the customer page still finds them if AutoCount renames the customer.
 *  Answers are kept for the session, so saving many records for one customer reads the index once. */
const codeCache = new Map<string, string>();
export async function customerCodeOf(name?: string): Promise<string> {
  const n = (name || '').trim();
  if (!n || n === '本公司') return '';
  if (codeCache.has(n)) return codeCache.get(n)!;
  const c = await findCustomer(n);
  const code = c?.code || '';
  codeCache.set(n, code);
  return code;
}

/** After someone types a WhatsApp number for a customer: keep it on the customer when it differs from what we have,
 *  so next time it fills itself in. Customers not in the AutoCount list are skipped. */
export async function rememberPhone(name: string, phone: string, by: string, known?: Customer | null) {
  if (digits(phone).length < 8) return;
  try {
    const c = known !== undefined ? known : await findCustomer(name);
    if (!c || digits(customerPhone(c)) === digits(phone)) return;
    await store.update(`customers/${c.id}`, { phoneOwn: phone.trim(), phoneOwnBy: by, phoneOwnAt: now() });
  } catch { /* not important enough to stop the save */ }
}

/** Phone to show after picking a customer in a form: the customer's own number; if it has none, keep what was
 *  typed by hand but drop a number that only came from the previously picked customer. */
export function phoneAfterPick(c: Customer, current: string, lastAuto: { v: string }) {
  const p = customerPhone(c);
  const next = p || (current && current !== lastAuto.v ? current : '');
  lastAuto.v = p;
  return next;
}
