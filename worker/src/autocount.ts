import { nowIso, type Env } from './env';
import { searchWords } from '../../src/lib/searchWords';
import { listAll, patchDoc, upsertMany } from './firestore';

/*
 * AutoCount sync through AOTG (AutoCount On The Go) Web API.
 *
 * ⚠ AutoCount only publishes the full AOTG endpoint list on its own Swagger page. The paths, the login body
 * and the field names below are best guesses; once you have the AOTG documentation, adjust the three
 * AUTOCOUNT_*_PATH variables in wrangler.toml and, if needed, the `pick(...)` field names here.
 */

const pick = (o: any, ...keys: string[]) => { for (const k of keys) if (o?.[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
const rows = (j: any): any[] => (Array.isArray(j) ? j : j?.data || j?.Data || j?.items || j?.Items || j?.result || j?.Result || []);
const safeId = (s: string) => s.replace(/\//g, '_').trim();

async function login(env: Env): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (env.AUTOCOUNT_API_KEY) headers['ApiKey'] = env.AUTOCOUNT_API_KEY;
  if (!env.AUTOCOUNT_AUTH_PATH) return headers;
  const r = await fetch(env.AUTOCOUNT_BASE_URL! + env.AUTOCOUNT_AUTH_PATH, {
    method: 'POST', headers,
    body: JSON.stringify({ ApiKey: env.AUTOCOUNT_API_KEY, apiKey: env.AUTOCOUNT_API_KEY, UserName: env.AUTOCOUNT_USERNAME, userName: env.AUTOCOUNT_USERNAME, Password: env.AUTOCOUNT_PASSWORD, password: env.AUTOCOUNT_PASSWORD }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`AOTG 登录失败 (${r.status})`);
  const token = pick(j, 'AccessToken', 'accessToken', 'access_token', 'token', 'Token') || pick(j?.data || {}, 'AccessToken', 'accessToken', 'token');
  if (!token) throw new Error('AOTG 登录没有返回 AccessToken');
  return { ...headers, authorization: `Bearer ${token}` };
}

async function getList(env: Env, path: string, headers: Record<string, string>) {
  const r = await fetch(env.AUTOCOUNT_BASE_URL! + path, { headers });
  if (!r.ok) throw new Error(`AOTG ${path} → ${r.status}`);
  return rows(await r.json());
}

export async function syncAutoCount(env: Env) {
  const status = (s: Record<string, any>) => patchDoc(env, 'settings/integrations', Object.fromEntries(Object.entries(s).map(([k, v]) => [`autocount.${k}`, v])));
  if (!env.AUTOCOUNT_BASE_URL) { await status({ configured: false }); return { skipped: true }; }
  const t = nowIso();
  try {
    const headers = await login(env);
    const machineGroups = (env.AUTOCOUNT_MACHINE_GROUPS || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
    const items = await getList(env, env.AUTOCOUNT_ITEMS_PATH!, headers);
    // Parts are kept in the system itself (not synced); only machines and customers come from AutoCount.
    const machinesIn: any[] = [];
    for (const it of items) {
      const code = String(pick(it, 'ItemCode', 'itemCode', 'code') || '').trim();
      if (!code) continue;
      const group = String(pick(it, 'ItemGroup', 'itemGroup', 'GroupCode') || '').toUpperCase();
      const name = String(pick(it, 'Description', 'description', 'ItemName', 'name') || code);
      if (machineGroups.includes(group)) machinesIn.push({ it, code, name });
    }
    // Only items that changed since the last sync are written (a fingerprint per item is kept in KV):
    // re-writing every unchanged machine every 15 minutes would cost a write each time.
    const prev: Record<string, string> = JSON.parse((await env.KV.get('autocount_hashes')) || '{}');
    const next: Record<string, string> = {};
    const changed = (list: { path: string; data: any }[]) => list.filter(({ path, data }) => {
      const { syncedAt: _s, ...rest } = data;
      const h = fingerprint(rest);
      next[path] = h;
      return prev[path] !== h;
    });

    // Machines: keep the system's own fields (status, location, rental) and set defaults for new ones.
    // A machine is new if it was never synced before (no fingerprint), so no read of every machine is needed.
    const known = Object.keys(prev).length > 0;
    const existing = new Set(known ? Object.keys(prev).filter((p) => p.startsWith('machines/')).map((p) => p.slice(9)) : (await listAll(env, 'machines')).map((m: any) => m.id));
    const machineWrites = changed(machinesIn.map(({ it, code, name }) => {
      const supplier = String(pick(it, 'MainSupplier', 'SupplierName', 'CreditorName', 'supplier') || '');
      const data: any = {
        code, name,
        kind: String(pick(it, 'ItemType', 'ItemCategory', 'Category', 'Brand') || '机械'),
        serial: String(pick(it, 'SerialNo', 'SerialNumber', 'Remark1', 'serial') || ''),
        provider: supplier ? 'supplier' : 'own', supplierName: supplier, syncedAt: t,
      };
      if (!existing.has(safeId(code))) Object.assign(data, { status: 'idle', location: '公司场地', client: '', rentStart: '', rentEnd: '', rate: '', nextMaintenance: '' });
      return { path: `machines/${safeId(code)}`, data };
    }));
    await upsertMany(env, machineWrites);

    // Customers: a slim read-only index (AutoCount code, name, phone) for search and WhatsApp numbers.
    // Addresses, credit terms and balances stay in AutoCount. Only changed debtors are written; a debtor that
    // is gone or set inactive in AutoCount is marked inactive (not deleted, so a WhatsApp number kept here survives).
    let customers = 0;
    let customerWrites = 0;
    if (env.AUTOCOUNT_DEBTORS_PATH) {
      const debtors = await getList(env, env.AUTOCOUNT_DEBTORS_PATH, headers);
      const isActive = (d: any) => { const v = pick(d, 'IsActive', 'isActive', 'Active', 'active'); return v === undefined || v === true || /^(t|true|y|yes|1)$/i.test(String(v)); };
      const phoneOf = (d: any) => String(pick(d, 'Mobile', 'MobileNo', 'Phone1', 'Phone', 'phone', 'Phone2') || '').trim();
      const list = debtors.filter(isActive).map((d: any) => ({
        code: String(pick(d, 'AccNo', 'DebtorCode', 'code') || '').trim(),
        name: String(pick(d, 'CompanyName', 'Name', 'name') || '').trim(),
        phone: phoneOf(d),
      })).filter((d) => d.code && d.name);
      const writes = changed(list.map((d) => ({ path: `customers/${safeId(d.code)}`, data: { code: d.code.toUpperCase(), name: d.name, nameLower: d.name.toLowerCase(), words: searchWords(d.name, d.code.toUpperCase()), phone: d.phone, active: true, syncedAt: t } })));
      // gone from AutoCount (or inactive): only when the list came back non-empty, so an API hiccup can't hide everyone
      const gone = list.length ? Object.keys(prev).filter((p) => p.startsWith('customers/') && !(p in next)) : [];
      if (!list.length) Object.keys(prev).filter((p) => p.startsWith('customers/')).forEach((p) => { next[p] = prev[p]; });
      await upsertMany(env, [...writes, ...gone.map((path) => ({ path, data: { active: false, syncedAt: t } }))]);
      customers = list.length;
      customerWrites = writes.length + gone.length;
    }
    await env.KV.put('autocount_hashes', JSON.stringify(next));
    const counts = { machines: machinesIn.length, customers, written: machineWrites.length + customerWrites };
    await status({ configured: true, lastRun: t, lastSuccess: t, lastError: '', counts });
    return counts;
  } catch (e: any) {
    await status({ configured: true, lastRun: t, lastError: String(e.message || e).slice(0, 200) });
    throw e;
  }
}

/** Short stable fingerprint of an item's synced fields. */
function fingerprint(o: Record<string, any>) {
  const str = JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + str.length.toString(36);
}
