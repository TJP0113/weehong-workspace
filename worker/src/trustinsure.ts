import { nowIso, type Env } from './env';
import { addDoc, getDoc, patchDoc, query } from './firestore';
import { serviceToken } from './google';
import { notifyI18n, renderNotify, type NotifyTemplates } from '../../src/lib/notifyTemplates';
import type { InspFile, InspTrust } from '../../src/lib/types';

/*
 * 和 TRUSTiNSURE 工作台的连接（保险 / 路税）。只有这边主动连过去：
 *   · 有勾「保险」的单进到「更新保险 / 路税」→ 送过去（网页记 ti.state = queued，这里负责送）
 *   · 每 5 分钟问一次进度；那边第 ⑥ 步确认后，收回新到期日和文件，再通知文员开单
 *   · 失败的留在原来的状态，下一次排程自动重试
 * 每个请求用 TRUSTINSURE_SECRET 签名（对方的 WEEHONG_SECRET 要一样）。
 */

export const trustReady = (env: Env) => !!env.TRUSTINSURE_URL?.trim() && !!env.TRUSTINSURE_SECRET?.trim();
const FILE_TRIES = 12; // 文件拿不到：试一个小时就停，请人到那边打开

async function post(env: Env, name: string, body: any) {
  const path = `/api/partner/${name}`;
  const raw = JSON.stringify(body);
  const time = String(Date.now());
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.TRUSTINSURE_SECRET!.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${time}\n${path}\n${raw}`)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  let r: Response;
  try {
    r = await fetch(env.TRUSTINSURE_URL!.trim().replace(/\/+$/, '') + path, { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-partner-time': time, 'x-partner-sign': mac }, signal: AbortSignal.timeout(20_000) });
  } catch { throw new Error('连不上 TrustInsure'); }
  if (!r.ok) {
    const code = ((await r.json().catch(() => ({}))) as any).error || '';
    throw new Error(code === 'BAD_SIGN' ? '两边的密钥不一样' : code === 'PARTNER_NOT_SET' ? 'TrustInsure 还没设定密钥' : r.status === 404 && name !== 'file' ? 'TrustInsure 的网址不对，或还没更新' : `TrustInsure 出错（${code || r.status}）`);
  }
  return r;
}
const call = async (env: Env, name: string, body: any) => (await post(env, name, body)).json() as Promise<any>;

/** 「系统整合」页的测试连接 */
export async function trustPing(env: Env) {
  if (!trustReady(env)) return { configured: false };
  try {
    const j = await call(env, 'ping', {});
    return j?.service === 'trustinsure' ? { configured: true, ok: true } : { configured: true, ok: false, error: '这个网址不是 TrustInsure' };
  } catch (e: any) { return { configured: true, ok: false, error: e.message }; }
}

const patchTi = (env: Env, id: string, d: Partial<InspTrust>) => patchDoc(env, `inspections/${id}`, Object.fromEntries(Object.entries(d).map(([k, v]) => [`ti.${k}`, v])));
/** 出错：原因有变才写，免得每 5 分钟写一次 */
const failed = async (env: Env, i: any, e: any) => {
  const error = String(e?.message || e).slice(0, 160);
  console.error('trustinsure', i.id, error);
  if (i.ti.error !== error) await patchTi(env, i.id, { error }).catch(() => undefined);
};

/** 送出等着送的单。只给一张的编号时只送那一张（网页刚登记完马上送）。 */
export async function trustSend(env: Env, onlyId?: string) {
  if (!trustReady(env)) return { skipped: true };
  const list: any[] = onlyId ? [await getDoc(env, `inspections/${onlyId}`)].filter(Boolean) : await query(env, 'inspections', [['ti.state', 'IN', ['queued', 'cancel']]]);
  let sent = 0;
  for (const i of list) {
    if (!i.ti?.ref) continue;
    try {
      if (i.ti.state === 'cancel') {
        await call(env, 'cancel', { ref: i.ti.ref });
        await patchTi(env, i.id, { state: 'off', error: '' });
      } else if (i.ti.state === 'queued') {
        // 送出之前已经手动更新好、或退回上一步：不用送了
        if (i.stage !== 'renew' || i.renew?.insurance !== 'todo') { await patchTi(env, i.id, { state: 'off', error: '' }); continue; }
        const r = await call(env, 'order', { ref: i.ti.ref, plate: i.plate, customer: i.customer, phone: i.phone || '', model: i.model || '', roadTax: i.renew?.roadtax === 'todo' });
        await patchTi(env, i.id, { state: 'sent', step: r.step || 1, sentAt: nowIso(), error: '' });
        sent++;
      }
    } catch (e) { await failed(env, i, e); }
  }
  return { sent };
}

async function notifyClerk(env: Env, key: string, i: any, vars: Record<string, string>, href: string, tone: string) {
  const tpl: NotifyTemplates = ((await getDoc(env, 'settings/general').catch(() => null)) as any)?.notifyTemplates || {};
  const v = { 车牌: i.plate, 顾客: i.customer, ...vars };
  const tr = (x: string, l: 'en' | 'ms') => (x === '在工作表开单' ? (l === 'en' ? 'Invoice on the job sheet' : 'Buat invois pada helaian kerja')
    : x === '那边已经删除这张单' ? (l === 'en' ? 'The order was deleted there' : 'Pesanan sudah dipadam di sana') : x);
  const t = renderNotify(key, v, tpl), i18n = notifyI18n(key, v, tpl, tr);
  await addDoc(env, 'notifications', { to: 'clerk@role', title: t.title, body: t.body, ...(i18n ? { i18n } : {}), href, tone, kind: 'mine', createdAt: nowIso(), readBy: [], pushed: false });
}

/** 把文件存进系统（Firebase Storage），网址和网页上传的一样带下载代码 */
async function saveFile(env: Env, i: any, f: { id: string; name: string; mime: string }): Promise<InspFile> {
  const r = await post(env, 'file', { ref: i.ti.ref, id: f.id });
  const type = f.mime || r.headers.get('content-type') || 'application/pdf';
  const path = `inspections/${i.id}/ti-${f.id}`;
  const token = crypto.randomUUID();
  const boundary = `wh${crypto.randomUUID()}`;
  const meta = { name: path, contentType: type, contentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, metadata: { firebaseStorageDownloadTokens: token } };
  // 新的 Firebase 项目用 .firebasestorage.app，旧的用 .appspot.com
  const buckets = env.FIREBASE_STORAGE_BUCKET ? [env.FIREBASE_STORAGE_BUCKET] : [`${env.FIREBASE_PROJECT_ID}.firebasestorage.app`, `${env.FIREBASE_PROJECT_ID}.appspot.com`];
  const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`, await r.blob(), `\r\n--${boundary}--`]);
  const access = await serviceToken(env);
  let status = 0;
  for (const bucket of buckets) {
    const up = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o?uploadType=multipart`, { method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': `multipart/related; boundary=${boundary}` }, body });
    status = up.status;
    if (up.status === 404) continue;
    if (up.ok) return { name: f.name, path, type, url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}` };
    break;
  }
  throw new Error(`文件存不进系统（${status}）`);
}

/** 问进度：排程每 5 分钟跑一次 */
export async function trustPoll(env: Env) {
  if (!trustReady(env)) return;
  // files = 结果已经收下，还有文件没拿到
  const list = await query(env, 'inspections', [['ti.state', 'IN', ['sent', 'files']]]);
  for (let n = 0; n < list.length; n += 30) {
    const part = list.slice(n, n + 30);
    let res: any[];
    try { res = (await call(env, 'status', { refs: part.map((i: any) => i.ti.ref) })).list || []; } catch (e) {
      for (const i of part) await failed(env, i, e);
      continue;
    }
    for (const i of part) {
      const r = res.find((x) => x.ref === i.ti.ref);
      if (r) await apply(env, i, r).catch((e) => failed(env, i, e));
    }
  }
}

async function apply(env: Env, i: any, r: any) {
  const base = `/inspections/${i.id}`;
  if (r.state === 'done') {
    if (i.ti.state === 'sent') await finish(env, i, r, base);
    await fetchFiles(env, i, r);
    return;
  }
  if (i.ti.state === 'files') { await patchTi(env, i.id, { state: 'done', error: '' }); return; } // 结果收过了，后来那边又改动：不倒退
  if (r.state === 'lost' || r.state === 'gone') {
    const reason = r.state === 'gone' ? '那边已经删除这张单' : String(r.reason || '').slice(0, 300);
    await patchTi(env, i.id, { state: 'lost', reason, error: '' });
    if (i.stage === 'renew') await notifyClerk(env, 'insp.tiLost', i, { 原因: reason }, base, 'red');
    return;
  }
  if (i.ti.step !== r.step || i.ti.error || !!i.ti.paused !== (r.state === 'paused')) await patchTi(env, i.id, { step: r.step, paused: r.state === 'paused', error: '' });
}

/** 收下结果。先重新读一次，因为文员可能刚好手动按了「已更新」 */
async function finish(env: Env, i: any, r: any, base: string) {
  const cur: any = (await getDoc(env, `inspections/${i.id}`)) || i;
  const patch: Record<string, any> = { 'ti.state': 'files', 'ti.tries': 0, 'ti.step': r.step, 'ti.doneAt': nowIso(), 'ti.expiry': r.expiry || '', 'ti.error': '', 'ti.paused': false };
  const renew = { ...(cur.renew || {}) };
  for (const k of ['insurance', 'roadtax'] as const) {
    if (!renew[k] || (k === 'roadtax' && !r.roadTax)) continue;
    renew[k] = 'done';
    patch[`renew.${k}`] = 'done';
    if (r.expiry) patch[`renew.${k}Expiry`] = r.expiry;
  }
  const waiting = cur.stage === 'renew';
  const left = renew.insurance === 'todo' || renew.roadtax === 'todo';
  if (waiting && !left) patch.stage = 'invoice';
  await patchDoc(env, `inspections/${i.id}`, patch);
  if (!waiting) return;
  if (left) await notifyClerk(env, 'insp.tiNoTax', i, {}, base, 'amber');
  else await notifyClerk(env, 'insp.renewed', i, { 开单提示: cur.worksheetId ? '在工作表开单' : '' }, cur.worksheetId ? `/worksheets/${cur.worksheetId}` : base, 'amber');
}

async function fetchFiles(env: Env, i: any, r: any) {
  const files: InspFile[] = [...(i.ti.files || [])];
  let error = '';
  for (const f of r.files || []) {
    if (files.some((x) => x.path.endsWith(`/ti-${f.id}`))) continue;
    try { files.push(await saveFile(env, i, f)); } catch (e: any) { error = String(e.message || e).slice(0, 160); console.error('trustinsure file', i.id, error); }
  }
  const tries = (i.ti.tries || 0) + 1;
  const stop = !error || tries >= FILE_TRIES;
  await patchTi(env, i.id, { files, tries, state: stop ? 'done' : 'files', error: error ? (stop ? '有文件拿不到，请到 TrustInsure 打开' : error) : '' });
}
