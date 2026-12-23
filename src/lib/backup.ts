/* 备份与还原：整个系统的资料下载成一个 .json 档；系统出问题时上传，回到备份当时的进度。
   正式系统经由后端（服务帐号）分批读写；示范模式直接用浏览器里的资料。 */
import { API_URL, DEMO, auth } from './firebase';
import { callApi } from './notify';
import { demoDump, demoLoad, store } from './store';
import type { Staff } from './types';

export type BackupDoc = { p: string; f: Record<string, any> };
export type BackupFile = { app: 'weehong-workspace'; version: 1; mode: 'firestore' | 'demo'; at: string; by: string; docs: BackupDoc[] };
export type Progress = (text: string, done?: number, total?: number) => void;

// 还原时不动：还原的人自己的帐号、维护模式开关、「上次备份」纪录、手机推送登记
export const isProtected = (p: string, me: string) => p === `users/${me}` || p === 'settings/maintenance' || p === 'settings/backup' || p.startsWith('pushTokens/');

const LABELS: Record<string, string> = {
  worksheets: '工作表', parts: '零件', customers: '顾客', machines: '机械', rentalOrders: '租赁订单', inspections: '验车',
  inspFleet: '验车顾客名单', trips: '运输行程', walkins: '散客电话', notifications: '通知', users: '人员', settings: '设置', counters: '编号计数',
};
/** 每个最上层集合有几笔（子集合算在它的上层里） */
export function summary(file: BackupFile) {
  const m = new Map<string, number>();
  file.docs.forEach((d) => { const k = d.p.split('/')[0]; m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].map(([k, n]) => ({ k, label: LABELS[k] || k, n })).sort((a, b) => b.n - a.n);
}

async function page(id: string, group: boolean, after: string) {
  const token = await auth!.currentUser!.getIdToken();
  const r = await fetch(`${API_URL}/api/backup/page`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ id, group, after }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `读取失败 (${r.status})`);
  return (j as any[]).filter((x) => x.document).map((x) => x.document as { name: string; fields?: any });
}

/** 读出整个系统的资料 */
export async function exportAll(me: Staff, progress: Progress): Promise<BackupFile> {
  const at = new Date().toISOString();
  if (DEMO) {
    const all = demoDump();
    return { app: 'weehong-workspace', version: 1, mode: 'demo', at, by: me.name, docs: Object.entries(all).map(([p, f]) => ({ p, f })) };
  }
  const { top, sub, page: size } = await callApi('/api/backup/collections');
  const seen = new Map<string, BackupDoc>();
  const lists: [string, boolean][] = [...top.map((x: string) => [x, false] as [string, boolean]), ...sub.map((x: string) => [x, true] as [string, boolean])];
  for (let i = 0; i < lists.length; i++) {
    const [id, group] = lists[i];
    let after = '';
    for (;;) {
      const docs = await page(id, group, after);
      docs.forEach((d) => { const p = d.name.split('/documents/')[1]; if (!group || p.split('/').length > 2) seen.set(p, { p, f: d.fields || {} }); });
      progress(`读取中：${LABELS[id] || id}`, i + 1, lists.length);
      if (docs.length < size) break;
      after = docs[docs.length - 1].name;
    }
  }
  const docs = [...seen.values()].sort((a, b) => (a.p < b.p ? -1 : 1));
  return { app: 'weehong-workspace', version: 1, mode: 'firestore', at, by: me.name, docs };
}

const stamp = (iso: string) => { const d = new Date(iso); const z = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`; };
export function download(file: BackupFile, prefix = 'weehong-backup') {
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${prefix}-${stamp(file.at)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** 读取上传的备份档，检查格式 */
export async function readFile(f: File): Promise<BackupFile> {
  let j: any;
  try { j = JSON.parse(await f.text()); } catch { throw new Error('这不是备份档（读不出内容）'); }
  if (j?.app !== 'weehong-workspace' || j?.version !== 1 || !Array.isArray(j.docs)) throw new Error('这不是本系统的备份档');
  if (j.mode !== (DEMO ? 'demo' : 'firestore')) throw new Error(DEMO ? '这是正式系统的备份，示范模式不能还原' : '这是示范模式的备份，不能还原到正式系统');
  return j as BackupFile;
}

/** 还原：先自动下载现在的资料（以防万一），再把资料改回备份当时（备份之后新增的资料会删除） */
export async function restore(file: BackupFile, me: Staff, progress: Progress) {
  progress('先下载现在的资料（以防万一）');
  const now = await exportAll(me, progress);
  download(now, 'weehong-before-restore');
  const keep = new Set(file.docs.map((d) => d.p));
  const set = file.docs.filter((d) => !isProtected(d.p, me.id));
  const del = now.docs.map((d) => d.p).filter((p) => !keep.has(p) && !isProtected(p, me.id));
  if (DEMO) {
    const cur = demoDump();
    const next: Record<string, any> = {};
    Object.entries(cur).forEach(([p, d]) => { if (isProtected(p, me.id)) next[p] = d; });
    set.forEach((d) => { next[d.p] = d.f; });
    demoLoad(next);
    progress('完成', 1, 1);
    return { written: set.length, deleted: del.length };
  }
  // 每批最多 300 笔、约 1 MB，后端一次写入
  const batches: { set: BackupDoc[]; del: string[] }[] = [];
  let cur = { set: [] as BackupDoc[], del: [] as string[] }, size = 0;
  const flush = () => { if (cur.set.length || cur.del.length) batches.push(cur); cur = { set: [], del: [] }; size = 0; };
  set.forEach((d) => { const n = JSON.stringify(d.f).length; if (cur.set.length + cur.del.length >= 300 || size + n > 900_000) flush(); cur.set.push(d); size += n; });
  del.forEach((p) => { if (cur.set.length + cur.del.length >= 300) flush(); cur.del.push(p); });
  flush();
  for (let i = 0; i < batches.length; i++) {
    progress('还原中', i, batches.length);
    await callApi('/api/backup/write', batches[i]);
  }
  progress('完成', batches.length, batches.length);
  return { written: set.length, deleted: del.length };
}

/** 记下最近一次备份（设置里显示给所有管理员看） */
export const markBackup = (file: BackupFile, me: Staff) =>
  store.set('settings/backup', { at: file.at, by: me.id, byName: me.name, count: file.docs.length });
