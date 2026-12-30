import { checkEntriesFor } from './partTemplates';
import { wsWords } from './searchWords';
import { notifyShort } from './partsNotify';
import { customerCodeOf } from './customers';
import { callApi, notifyT } from './notify';
import { DEMO } from './firebase';
import { fetchAll, store } from './store';
import { assigneesOf, needsSite, type WsLocation, type FieldDef, type Role, type Staff, type StatusDef, type Worksheet, type WorksheetType, type WsEntry, type WsPart } from './types';
import { now, pad, statusOf } from './utils';

export async function nextNo(prefix: 'JS' | 'RO' | 'T' | 'PO') {
  const d = new Date();
  const y = d.getFullYear();
  if (prefix === 'JS') {
    // 工作表号：JS + 年(两位) + 月 + 当月流水号，例如 JS2612-01（每个月从 01 开始）
    const ym = `${String(y).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
    const n = await store.nextNumber(`JS-${ym}`);
    return `JS${ym}-${String(n).padStart(2, '0')}`;
  }
  const n = await store.nextNumber(`${prefix}-${y}`);
  return prefix === 'T' ? `T-${y}-${pad(n)}` : `${prefix}-${y}-${pad(n)}`;
}

const byRole = (fields: FieldDef[], values: Record<string, string>, role: string) => {
  const f = fields.find((x) => x.role === role);
  // 去掉前后空格：顾客名多一个空格，顾客页就找不到这张工作表
  return f ? (values[f.id] || '').trim() : '';
};

export async function createWorksheet(opts: {
  staff: Staff; fields: FieldDef[]; values: Record<string, string>; types: WorksheetType[]; description?: string;
  parts: Omit<WsPart, 'id'>[]; source?: Worksheet['source']; machineCode?: string; assignees?: Staff[]; vehicleType?: string; location?: WsLocation; site?: string;
  /** 工作表本身一存好就呼叫；之后的记录或通知失败时，画面才知道不能再建一张 */
  onMade?: (id: string) => void;
}) {
  const { staff, fields, values } = opts;
  const no = await nextNo('JS');
  const t = now();
  const customerCode = await customerCodeOf(byRole(fields, values, 'customer'));
  const wsData = {
    no, type: opts.types[0], types: opts.types, status: 'pending', statusSince: t, fields: values,
    plate: byRole(fields, values, 'plate'), customer: byRole(fields, values, 'customer'), location: opts.location || 'shop', site: needsSite(opts.location) ? (opts.site || '').trim() : '', vehicleType: opts.vehicleType || '', customerLower: byRole(fields, values, 'customer').toLowerCase(), customerCode, model: byRole(fields, values, 'model'),
    serial: byRole(fields, values, 'serial'), mileage: byRole(fields, values, 'mileage'),
    description: opts.description || '', createdBy: staff.id, createdByName: staff.name, createdAt: t, updatedAt: t,
    assignee: opts.assignees?.[0]?.id || null, assignees: (opts.assignees || []).map((a) => a.id), assigneeName: (opts.assignees || []).map((a) => a.name).join('、') || null,
    source: opts.source || null, machineCode: opts.machineCode || null,
    partsCount: opts.parts.length, waitingParts: opts.parts.filter((p) => p.state === 'waiting').length, photos: [],
  };
  const id = await store.add('worksheets', { ...wsData, words: wsWords(wsData) } as any);
  opts.onMade?.(id);
  await Promise.all(opts.parts.map((p) => store.add(`worksheets/${id}/parts`, p)));
  await store.add(`worksheets/${id}/logs`, { to: 'pending', by: staff.id, byName: staff.name, at: t });
  // the fault / request box: one line = one job (维修事项); times a millisecond apart keep the typed order
  const jobs = jobLines(opts.description || '');
  for (let i = 0; i < jobs.length; i++) await store.add(`worksheets/${id}/entries`, { text: jobs[i], by: staff.id, byName: staff.name, role: staff.role, at: new Date(Date.parse(t) + i).toISOString() });
  // 验车保养工作表不再自动加「验车服务（PUSPAKOM）」维修事项（验车流程在验车页跟进）
  // 验车保养：加一条「CHECK LIGHTING」维修事项，维修员检查所有灯（✓ 有坏的要换 / ✗ 全部正常）
  const checks = checkEntriesFor(opts.types);
  for (let i = 0; i < checks.length; i++) await store.add(`worksheets/${id}/entries`, { ...checks[i], by: staff.id, byName: staff.name, role: staff.role, at: new Date(Date.parse(t) + jobs.length + 1 + i).toISOString() });
  const who: (string | { role: Role })[] = opts.assignees?.length ? opts.assignees.map((a) => a.id) : [{ role: 'mechanic' }];
  await Promise.all(who.map((w) => notifyT(w, 'ws.new', { 工作表号: no, 车牌: byRole(fields, values, 'plate') || opts.machineCode || byRole(fields, values, 'model'), 顾客: byRole(fields, values, 'customer'), 车型: byRole(fields, values, 'model') }, `/worksheets/${id}`)));
  await notifyShort({ id, no, plate: byRole(fields, values, 'plate'), customer: byRole(fields, values, 'customer'), machineCode: opts.machineCode }, opts.parts.filter((p) => p.state === 'waiting'));
  return id;
}

/** 交给文员之前要做完的事：零件要齐、维修事项都要打勾或打叉、要问顾客的都已确认。返回还没做完的项目。 */
export function handoverBlockers(parts: Pick<WsPart, 'state'>[], entries: Pick<WsEntry, 'text' | 'need' | 'confirm'>[]) {
  const partsWaiting = parts.filter((p) => p.state === 'waiting').length;
  const partsReady = parts.filter((p) => p.state === 'ready').length;
  const undecided = entries.filter((x) => x.text && !x.need).length;
  const pending = entries.filter((x) => x.confirm === 'pending').length;
  return [
    partsWaiting > 0 && `${partsWaiting} 项零件还没到`,
    partsReady > 0 && `${partsReady} 项零件还没领取`,
    undecided > 0 && `${undecided} 项维修事项还没打勾或打叉`,
    pending > 0 && `${pending} 项维修事项待顾客确认`,
  ].filter(Boolean) as string[];
}

/** 一次读取（看板、我的工作推进前用，不常驻监听） */
function readOnce<T>(path: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    let done = false;
    const stop = store.watch<T>(path, undefined, (rows) => { if (done) return; done = true; resolve(rows as T[]); setTimeout(() => stop(), 0); }, reject);
  });
}
export async function handoverBlockersOf(wsId: string) {
  const [parts, entries] = await Promise.all([readOnce<WsPart>(`worksheets/${wsId}/parts`), readOnce<WsEntry>(`worksheets/${wsId}/entries`)]);
  return handoverBlockers(parts, entries);
}

/** 等待状态全自动：维修中、等待零件、等待顾客确认三者之间，按零件和维修事项自己切换。
 *  有零件待料 → 等待零件；零件齐了但有事项待顾客确认 → 等待顾客确认；都没有 → 维修中。
 *  零件的通知另外发（缺货通知仓库、到货通知维修员），这里切到/离开等待零件时不重复通知。
 *  返回切换后的状态，没变就返回 null。 */
export async function syncHold(ws: Worksheet, c: { partsWaiting: number; pendingConfirm: number }, staff: Staff, statuses: StatusDef[], note?: string) {
  if (!['repairing', 'waiting_parts', 'waiting_customer'].includes(ws.status)) return null;
  const to = c.partsWaiting > 0 ? 'waiting_parts' : c.pendingConfirm > 0 ? 'waiting_customer' : 'repairing';
  if (to === ws.status) return null;
  const quiet = to === 'waiting_parts' || ws.status === 'waiting_parts';
  const why = note || (to === 'waiting_parts' ? `${c.partsWaiting} 项零件待料` : to === 'waiting_customer' ? '有维修事项要等顾客确认' : ws.status === 'waiting_parts' ? '零件已到齐' : '顾客已确认');
  await changeStatus(ws, to, staff, statuses, why, quiet);
  return to;
}

/** 通知范本里工作表的变数 */
export const wsVars = (ws: Partial<Pick<Worksheet, 'no' | 'plate' | 'customer' | 'model' | 'machineCode'>>) => ({ 工作表号: ws.no, 车牌: ws.plate || ws.machineCode || ws.model || '', 顾客: ws.customer || '', 车型: ws.model || '' });

export async function changeStatus(ws: Worksheet, to: string, staff: Staff, statuses: StatusDef[], note?: string, quiet = false) {
  const t = now();
  const patch: any = { status: to, statusSince: t, updatedAt: t };
  // 每次进入「维修完成」都要重新确认检查（例如被退回维修员后再修好）
  if (to === 'repaired') patch.checked = null;
  if (to === 'repairing' && !assigneesOf(ws).length && staff.role === 'mechanic') { patch.assignee = staff.id; patch.assignees = [staff.id]; patch.assigneeName = staff.name; }
  await store.update(`worksheets/${ws.id}`, patch);
  await store.add(`worksheets/${ws.id}/logs`, { from: ws.status, to, by: staff.id, byName: staff.name, at: t, note: note || '' });
  const s = statusOf(statuses, to);
  const mechs = patch.assignees || assigneesOf(ws);
  // 维修完成先交管理员和货仓管理员检查，确认后才通知文员开单（confirmChecked）
  const targets: (string | { role: Role })[] = to === 'repaired' ? [{ role: 'admin' }, { role: 'warehouse' }]
    : s.owner === 'mechanic' && mechs.length ? mechs.filter((id: string) => id !== staff.id) : [{ role: s.owner }];
  if (to !== 'closed' && !quiet) {
    await Promise.all(targets.map((t) => notifyT(t, to === 'repaired' ? 'ws.repaired' : 'ws.status', { ...wsVars(ws), 操作的人: staff.name, 状态: s.label }, `/worksheets/${ws.id}`, s.tone)));
  }
  return () => undoStatus(ws, staff, !!patch.assignees);
}

// 撤销：只有上一步真的改了维修员（维修员自己接单）才把维修员改回去；
// 不然会被资料库当成「改了维修员指派」，没有那个权限的文员 / 维修员撤销会失败
async function undoStatus(ws: Worksheet, staff: Staff, restoreAssignees: boolean) {
  await store.update(`worksheets/${ws.id}`, { status: ws.status, statusSince: ws.statusSince, updatedAt: now(), ...(restoreAssignees ? { assignee: ws.assignee || null, assignees: ws.assignees || [], assigneeName: ws.assigneeName || null } : {}) });
  await store.add(`worksheets/${ws.id}/logs`, { to: ws.status, by: staff.id, byName: staff.name, at: now(), note: '撤销上一步' });
}

/** 维修完成后由管理员或货仓管理员确认工作表检查完毕，再通知文员开单。回传撤销。 */
export async function confirmChecked(ws: Worksheet, staff: Staff) {
  const t = now();
  await store.update(`worksheets/${ws.id}`, { checked: { by: staff.id, name: staff.name, at: t }, updatedAt: t });
  await logChange(ws.id, staff, '确认工作表检查完毕');
  await notifyT({ role: 'clerk' }, 'ws.checked', { ...wsVars(ws), 操作的人: staff.name }, `/worksheets/${ws.id}`, 'green');
  return async () => {
    await store.update(`worksheets/${ws.id}`, { checked: null, updatedAt: now() });
    await logChange(ws.id, staff, '撤销确认检查完毕');
  };
}

/** 等管理员或货仓管理员确认检查完毕（文员这时还不能开单） */
export const waitingCheck = (w: Pick<Worksheet, 'status' | 'checked'>) => w.status === 'repaired' && !w.checked;

export type ReviewBack = 'mechanic' | 'warehouse' | 'clerk';
/** 管理员检查退回给谁、回到哪个状态。退回货仓 = 回到「维修完成 · 待检查」，货仓处理好（例如零件漏写）再确认检查完毕。 */
export const REVIEW_BACK: Record<ReviewBack, { label: string; status: string }> = {
  mechanic: { label: '维修员', status: 'repairing' }, warehouse: { label: '货仓', status: 'repaired' }, clerk: { label: '文员', status: 'clerk' },
};
/** 管理员检查：通过就结案；不通过就退回给维修员、货仓或文员。 */
export async function review(ws: Worksheet, staff: Staff, pass: boolean, note: string, back: ReviewBack = 'mechanic') {
  const t = now();
  const to = pass ? 'closed' : REVIEW_BACK[back].status;
  await store.update(`worksheets/${ws.id}`, { status: to, statusSince: t, updatedAt: t, review: { result: pass ? 'pass' : 'reject', note, by: staff.name, at: t, ...(pass ? {} : { to: back }) }, ...(to === 'repaired' ? { checked: null } : {}), ...(pass ? { archived: false } : {}) });
  await store.add(`worksheets/${ws.id}/logs`, { from: ws.status, to, by: staff.id, byName: staff.name, at: t, note: pass ? '检查通过，结案' : `退回${REVIEW_BACK[back].label}：${note}` });
  if (pass && ws.type === 'maintenance' && ws.machineCode) {
    const d = new Date(); d.setMonth(d.getMonth() + 1);
    await store.update(`machines/${ws.machineCode}`, { nextMaintenance: d.toISOString().slice(0, 10) });
  }
  if (!pass) {
    const who: (string | { role: Role })[] = back !== 'mechanic' ? [{ role: back }] : assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' }];
    await Promise.all(who.map((w) => notifyT(w, 'ws.returned', { ...wsVars(ws), 操作的人: staff.name, 原因: note || '管理员检查不通过' }, `/worksheets/${ws.id}`, 'red')));
  }
}

/** 文员（或管理员）在「维修完成 / 文员处理中」发现还有问题：退回维修员继续修，原因必填。 */
export async function returnToMechanic(ws: Worksheet, staff: Staff, note: string) {
  const t = now();
  await store.update(`worksheets/${ws.id}`, { status: 'repairing', statusSince: t, updatedAt: t });
  await store.add(`worksheets/${ws.id}/logs`, { from: ws.status, to: 'repairing', by: staff.id, byName: staff.name, at: t, note: `退回维修员：${note}` });
  const who: (string | { role: Role })[] = assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' }];
  await Promise.all(who.map((w) => notifyT(w, 'ws.returned', { ...wsVars(ws), 操作的人: staff.name, 原因: note }, `/worksheets/${ws.id}`, 'red')));
}

/** The fault / request text split into jobs: one per non-empty line, list markers (1. - •) dropped. */
export const jobLines = (s: string) => s.split(/\r?\n/).map((l) => l.replace(/^\s*(?:\d+[.)、]|[-•*·])\s*/, '').trim()).filter(Boolean);

/** ✓ needs repair / ✗ not needed for one job; picking the same mark again clears it. */
export async function setNeed(ws: Worksheet, e: WsEntry, v: 'yes' | 'no', staff: Staff) {
  const next = e.need === v ? null : v;
  await store.update(`worksheets/${ws.id}/entries/${e.id}`, { need: next, needBy: next ? staff.name : null, needAt: next ? now() : null });
  await logChange(ws.id, staff, `「${e.text.slice(0, 24)}」${next === 'yes' ? '✓ 需要维修' : next === 'no' ? '✗ 不需要维修' : '取消判断'}`);
  // CHECK LIGHTING（或旧的逐项检查）打 ✓：有灯坏了，通知货仓处理缺的零件
  if (next === 'yes' && (e.tpl === 'inspection:CHECK LIGHTING' || e.tpl?.startsWith('check:'))) await notifyT({ role: 'warehouse' }, 'ws.lighting', { ...wsVars(ws), 项目: e.text.replace('CHECK LIGHTING · ', '') }, `/worksheets/${ws.id}`, 'amber');
}

/** One line in a worksheet's 变更记录: who changed what (status changes are logged by changeStatus). */
export async function logChange(wsId: string, staff: Pick<Staff, 'id' | 'name'>, text: string) {
  await store.add(`worksheets/${wsId}/logs`, { kind: 'change', text, by: staff.id, byName: staff.name, at: now() });
}
const short = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n)}…` : s);

export async function addEntry(wsId: string, staff: Staff, text: string, photos: { url: string; path: string }[] = [], needConfirm = false) {
  const t = now();
  await store.add(`worksheets/${wsId}/entries`, { text, photos, ...(needConfirm ? { confirm: 'pending' } : {}), by: staff.id, byName: staff.name, role: staff.role, at: t });
  await store.update(`worksheets/${wsId}`, { updatedAt: t });
  await logChange(wsId, staff, `新增维修事项「${short(text || '照片')}」${needConfirm ? '（需顾客确认）' : ''}`);
}

export async function editEntry(wsId: string, entryId: string, text: string, photos: { url: string; path: string }[], staff?: Staff) {
  const t = now();
  await store.update(`worksheets/${wsId}/entries/${entryId}`, { text, photos, editedAt: t });
  await store.update(`worksheets/${wsId}`, { updatedAt: t });
  if (staff) await logChange(wsId, staff, `修改维修事项「${short(text || '照片')}」`);
}

export async function recountParts(wsId: string, parts: WsPart[]) {
  await store.update(`worksheets/${wsId}`, { partsCount: parts.length, waitingParts: parts.filter((p) => p.state === 'waiting').length, updatedAt: now() });
}

export async function addPhoto(ws: Worksheet, staff: Staff, file: File) {
  const path = `worksheets/${ws.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
  const small = await shrink(file);
  const url = await store.upload(path, small);
  const photos = [...(ws.photos || []), { url, path, at: now(), by: staff.name, byId: staff.id }];
  await store.update(`worksheets/${ws.id}`, { photos, updatedAt: now() });
  await logChange(ws.id, staff, '上传维修照片');
  return { url, path };
}

/** Removes one photo from the job sheet, its work notes and storage (server does it; storage can't be deleted from the browser). */
export async function deleteWsPhoto(ws: Worksheet, entries: WsEntry[], staff: Staff, path: string) {
  if (!DEMO) { await callApi('/api/ws/photo/delete', { wsId: ws.id, path }); return; }
  await store.update(`worksheets/${ws.id}`, { photos: (ws.photos || []).filter((p) => p.path !== path), updatedAt: now() });
  for (const e of entries) if ((e.photos || []).some((p) => p.path === path)) await store.update(`worksheets/${ws.id}/entries/${e.id}`, { photos: e.photos!.filter((p) => p.path !== path) });
  await logChange(ws.id, staff, '删除一张维修照片');
}

/** Phone photos are large; resize to max 1600px before upload. */
export async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.82));
  } catch {
    return file;
  }
}

/** Change who repairs this worksheet. Mechanics newly added are notified. */
export async function setAssignees(ws: Worksheet, mechs: Staff[], staff?: Staff) {
  const before = assigneesOf(ws);
  const ids = mechs.map((m) => m.id);
  const names = mechs.map((m) => m.name).join('、');
  await store.update(`worksheets/${ws.id}`, { assignee: ids[0] || null, assignees: ids, assigneeName: names || null, updatedAt: now() });
  if (staff) await logChange(ws.id, staff, names ? `维修员：${ws.assigneeName || '未派工'} → ${names}` : `取消派工（原本 ${ws.assigneeName || '—'}）`);
  const added = ids.filter((id) => !before.includes(id));
  await Promise.all(added.map((id) => notifyT(id, 'ws.assigned', { ...wsVars(ws), 紧急标记: ws.urgent ? '（紧急）' : '' }, `/worksheets/${ws.id}`, ws.urgent ? 'red' : 'blue')));
  return { before };
}

/** Mark a worksheet urgent (or not). Its mechanics — or all mechanics when nobody is assigned — and the admin are told. */
export async function setUrgent(ws: Worksheet, on: boolean, staff: Staff) {
  await store.update(`worksheets/${ws.id}`, { urgent: on, urgentBy: on ? staff.name : null, urgentAt: on ? now() : null, updatedAt: now() });
  await logChange(ws.id, staff, on ? '标为紧急' : '取消紧急');
  if (!on) return;
  const who: (string | { role: Role })[] = assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' }];
  // the admins hear about it too, unless an admin marked it
  await Promise.all([...who, ...(staff.role === 'admin' ? [] : [{ role: 'admin' as Role }])].map((w) => notifyT(w, 'ws.urgent', { ...wsVars(ws), 操作的人: staff.name }, `/worksheets/${ws.id}`, 'red')));
}

/** Urgent worksheets first, everything else keeps its order. */
export const urgentFirst = <T extends { urgent?: boolean }>(l: T[]) => [...l.filter((w) => w.urgent), ...l.filter((w) => !w.urgent)];

/** 管理员永久删除工作表：维修事项、零件、记录、打印设定、照片一起删；验车单和租赁订单解除连结。 */
export async function deleteWorksheet(ws: Worksheet, step?: (msg: string) => void) {
  const id = ws.id;
  step?.('正在找这张工作表的资料…');
  const subs = ['entries', 'parts', 'logs', 'print'];
  const [lists, insp, orders] = await Promise.all([
    Promise.all(subs.map((s) => fetchAll<any>(`worksheets/${id}/${s}`))),
    fetchAll<any>('inspections', { where: [['worksheetId', '==', id]] }),
    fetchAll<any>('rentalOrders', { where: [['worksheetId', '==', id]] }),
  ]);
  const photos = new Set<string>();
  (ws.photos || []).forEach((p) => p.path && photos.add(p.path));
  (lists[0] as WsEntry[]).forEach((e) => (e.photos || []).forEach((p) => p.path && photos.add(p.path)));
  const total = lists.reduce((n, l) => n + l.length, 0) + photos.size + insp.length + orders.length + 1;
  let n = 0;
  const tick = () => step?.(`正在删除… ${++n} / ${total}`);
  // 照片删不掉（例如储存规则还没发布）不影响删除工作表
  for (const p of photos) { await store.removeFile(p).catch(() => undefined); tick(); }
  for (const i of insp) { await store.update(`inspections/${i.id}`, { worksheetId: '' }); tick(); }
  for (const o of orders) { await store.update(`rentalOrders/${o.id}`, { worksheetId: '' }); tick(); }
  for (let k = 0; k < subs.length; k++) for (const d of lists[k]) { await store.remove(`worksheets/${id}/${subs[k]}/${d.id}`); tick(); }
  await store.remove(`worksheets/${id}`); tick();
}
