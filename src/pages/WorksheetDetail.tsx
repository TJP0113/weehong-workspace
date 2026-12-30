import { useCallback, useEffect, useRef, useState } from 'react';
import { wsWords } from '../lib/searchWords';

/* The floating 下一步 bar covers the bottom of the page: keep its real height (it changes with the
   language and the number of buttons) in --abh, so the page leaves that much room under the last card. */
function useBarSpace() {
  const ro = useRef<ResizeObserver | null>(null);
  return useCallback((el: HTMLElement | null) => {
    ro.current?.disconnect();
    const root = document.documentElement;
    if (!el) { root.style.removeProperty('--abh'); return; }
    const set = () => root.style.setProperty('--abh', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    ro.current = new ResizeObserver(set);
    ro.current.observe(el);
  }, []);
}
import { customerCodeOf } from '../lib/customers';
import { CustomerLink } from '../components/CustomerLink';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AddPartDialog, type NewLine } from '../components/AddPartDialog';
import type { TplService } from '../components/PartTemplatePanel';
import { checkEntriesFor, TPL_GROUPS, tplGroupsFor } from '../lib/partTemplates';
import { FieldInput } from '../components/FieldInput';
import { Icon } from '../components/Icon';
import { useIsPhone } from '../components/glass';
import { BackButton } from '../components/BackButton';
import { shareOut } from '../lib/share';
import { tr } from '../lib/autoTranslate';
import { HeroVehicle } from '../components/TruckArt';
import { RemarkField } from '../components/RemarkField';
import { CopyBtn } from '../components/CopyBtn';
import { VehicleDialog } from '../components/VehiclePicker';
import { vehicleDef, vehicleFor } from '../lib/vehicles';
import { AssignDialog, UrgentButton } from '../components/WsAssign';
import { ActButton, Empty, ExpandList, Loading, Modal, Pill, useUi } from '../components/ui';
import { friendlyError } from '../lib/friendlyError';
import { leaveOverlays } from '../lib/overlays';
import { stageLabel, stageOf } from '../lib/inspection';
import { addEntry, addPhoto, changeStatus, confirmChecked, waitingCheck, returnToMechanic, deleteWorksheet, deleteWsPhoto, editEntry, handoverBlockers, syncHold, logChange, recountParts, review, REVIEW_BACK, setNeed, type ReviewBack } from '../lib/actions';
import { useSort } from '../lib/useSort';
import { useApp } from '../lib/app';
import { HOLD_STATES, nextStepOf } from '../lib/defaults';
import { store, useCollection, useDoc } from '../lib/store';
import { notifyReady, notifyShort } from '../lib/partsNotify';
import { PhotoViewer, type ViewerPhoto } from '../components/PhotoViewer';
import { EditPartDialog } from '../components/EditPartDialog';
import { locationLabel, needsSite, siteHref, siteLabel, WS_TYPES, wsTypeLabel, type WorksheetType, type WsLocation, roleLabel, wsTypesLabel, wsTypesOf, type Inspection, type Worksheet, type WsEntry, type WsLog, type WsPart } from '../lib/types';
import { fmtDate, fmtTime, now, statusOf, inShopDays } from '../lib/utils';

type EntryPhoto = { url: string; path: string };

const FLOW = ['pending', 'repairing', 'clerk', 'review', 'closed'];
const PART_STATE: Record<WsPart['state'], [string, 'amber' | 'blue' | 'green']> = { waiting: ['待料', 'amber'], ready: ['待领取', 'blue'], issued: ['已领料', 'green'] };
const FLOW_LABEL = ['建表', '维修中', '文员处理', '管理员检查', '结案'];

export default function WorksheetDetail() {
  const { id } = useParams();
  const ws = useDoc<Worksheet>(`worksheets/${id}`);
  // 从验车服务开的工作表：文员要等验车完成，才在工作表开单
  const insp = useDoc<Inspection>(ws?.source?.kind === 'inspection' ? `inspections/${ws.source.id}` : null);
  const barSpace = useBarSpace();
  const partsRaw = useCollection<WsPart>(`worksheets/${id}/parts`);
  const partSort = useSort<WsPart>('ws-parts', [
    { k: 'name', l: '零件名称', v: (p) => `${p.name} ${p.position || ''}` },
    { k: 'qty', l: '数量', v: (p) => p.qty },
    { k: 'state', l: '状态（待料在前）', v: (p) => (p.state === 'waiting' ? 0 : 1) },
  ]);
  const parts = partsRaw && partSort.apply(partsRaw);
  // jobs in the order they were written (the first is the first thing the customer asked for)
  const entries = useCollection<WsEntry>(`worksheets/${id}/entries`, { orderBy: ['at', 'asc'] });
  // 变更记录：先显示最新 5 项，每按一次「显示更早的」多显示 15 项（只向服务器要要显示的那几项）
  const [logShown, setLogShown] = useState(5);
  const nav = useNavigate();
  const logs = useCollection<WsLog>(`worksheets/${id}/logs`, { orderBy: ['at', 'desc'], limit: logShown + 15 });
  const { staff, role, can, statuses, fields } = useApp();
  const [deleting, setDeleting] = useState(false);
  const { toast, confirm } = useUi();
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [editInfo, setEditInfo] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [picking, setPicking] = useState(false);
  const [editSite, setEditSite] = useState(false);
  const [siteVal, setSiteVal] = useState('');
  const siteCancel = useRef(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [reviewNote, setReviewNote] = useState('');
  const [backOpen, setBackOpen] = useState(false);
  const [retOpen, setRetOpen] = useState(false);
  const phone = useIsPhone();
  const [backNote, setBackNote] = useState('');
  const [invoicing, setInvoicing] = useState(false);
  const [editTypes, setEditTypes] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // where the next picked photo goes: the new 维修事项, the one being edited, or only the gallery
  const photoTarget = useRef<'draft' | 'edit' | 'gallery'>('gallery');
  const [draftPhotos, setDraftPhotos] = useState<EntryPhoto[]>([]);
  const [needConfirm, setNeedConfirm] = useState(false);
  // 新增维修事项时锁住：连按两下（或连按 Enter）不会加两条
  const sendLock = useRef(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editPhotos, setEditPhotos] = useState<EntryPhoto[]>([]);
  const [editPart, setEditPart] = useState<WsPart | null>(null);
  const [viewer, setViewer] = useState<{ photos: ViewerPhoto[]; start: number } | null>(null);

  if (ws === undefined) return <Loading />;
  if (ws === null) return <Empty title="找不到这张工作表" action={<Link className="btn ghost sm" to="/worksheets">回到工作表</Link>} />;

  const s = statusOf(statuses, ws.status);
  const closed = ws.status === 'closed';
  const vehicle = vehicleFor(ws);
  // anyone who may edit the worksheet details may change its picture
  const canPick = !closed && can('ws.create');
  const flow = FLOW;
  const flowIdx = Math.max(0, flow.indexOf(HOLD_STATES.includes(ws.status) ? 'repairing' : ws.status === 'repaired' ? 'clerk' : ws.status));
  const partsWaiting = (parts || []).filter((p) => p.state === 'waiting').length;
  const waitingList = (parts || []).filter((p) => p.state === 'waiting');
  const readyList = (parts || []).filter((p) => p.state === 'ready');
  // 领取零件：维修员（这张单的或任何维修员）、管理员、仓库都可以登记
  const canCollect = !closed && (role === 'mechanic' || can('ws.parts'));
  const pendingConfirm = (entries || []).filter((x) => x.confirm === 'pending').length;
  const undecided = (entries || []).filter((x) => x.text && !x.need).length;
  // 等待零件 / 等待顾客确认会自己恢复；只有等的东西已经没了（例如旧资料）才给手动继续的按钮
  const holdOpen = (ws.status === 'waiting_parts' && partsWaiting > 0) || (ws.status === 'waiting_customer' && pendingConfirm > 0);
  const next = holdOpen ? undefined : nextStepOf(ws);
  const nextOwner = next ? statusOf(statuses, next[0]).owner : null;
  // 货仓管理员和管理员都可以帮忙「开始维修」（待处理 → 维修中），不受「更新工作状态」权限限制
  const canNext = !!next && (ws.status === 'pending' && (role === 'warehouse' || role === 'admin') || can('ws.status') && (role === 'admin' || s.owner === role || (HOLD_STATES.includes(ws.status) && role === 'mechanic')));
  const enabled = fields.filter((f) => f.enabled);
  const canEditField = (fid: string) => !closed && (role === 'admin' || (fields.find((f) => f.id === fid)?.editors || []).includes(role!));

  const doNext = async () => {
    if (!next || blocked) return;
    // 验车保养工作表：验车完成后，文员在这里开单（DO 号码 + 下次验车到期日），再交管理员检查
    if (inspClerk) { setInvoicing(true); return; }
    const undo = await changeStatus(ws, next[0], staff!, statuses);
    // 开始维修时零件还没齐 / 有事项要问顾客：直接进入对应的等待状态
    const held = next[0] === 'repairing' ? await syncHold({ ...ws, status: 'repairing' }, { partsWaiting, pendingConfirm }, staff!, statuses) : null;
    toast(held ? `已开始，${partsWaiting ? `${partsWaiting} 项零件还没到` : '有事项要等顾客确认'}，自动改为「${statusOf(statuses, held).label}」` : `已改为「${statusOf(statuses, next[0]).label}」，已通知${notifyWho}`, held ? undefined : undo);
  };
  // 加入零件（「加入零件」对话框和默认零件清单共用）：写入、重算、记录、缺货通知、自动切换等待零件
  const addParts = async (ls: NewLine[]) => {
    if (!parts) return;
    await Promise.all(ls.map((l) => store.add(`worksheets/${ws.id}/parts`, l)));
    await recountParts(ws.id, [...parts, ...ls.map((l, i) => ({ ...l, id: `n${i}` }))]);
    await logChange(ws.id, staff!, `加入零件 ${ls.map((l) => `${l.name}${l.position ? `（${l.position}）` : ''} ×${l.qty}`).join('、')}`);
    const short = ls.filter((l) => l.state === 'waiting');
    const ready = ls.filter((l) => l.state === 'ready');
    await notifyShort(ws, short);
    await notifyReady(ws, ready, partsWaiting + short.length);
    await syncHold(ws, { partsWaiting: partsWaiting + short.length, pendingConfirm }, staff!, statuses);
    toast(`已加入 ${ls.length} 行零件${short.length ? `，${short.length} 行待料，已通知货仓` : ''}${ready.length ? `，${ready.length} 行已备好，已通知维修员领取` : ''}`);
  };
  // 零件流程：待料 →（仓库）已备好，通知维修员领取 →（维修员）已领取。一次可以改一项或多项
  const setPartState = async (list: WsPart[], st: WsPart['state']) => {
    if (!parts || !list.length) return;
    const ids = new Set(list.map((x) => x.id));
    const t = new Date().toISOString();
    const extra = st === 'ready' ? { readyAt: t, readyBy: staff!.name } : st === 'issued' ? { issuedAt: t, issuedBy: staff!.name } : {};
    await Promise.all(list.map((p) => store.update(`worksheets/${ws.id}/parts/${p.id}`, { state: st, ...extra })));
    const after = parts.map((x) => (ids.has(x.id) ? { ...x, state: st } : x));
    await recountParts(ws.id, after);
    const label = st === 'waiting' ? '待料' : st === 'ready' ? '已备好' : '已领取';
    await logChange(ws.id, staff!, `${list.map((p) => `${p.name}${p.position ? `（${p.position}）` : ''}`).join('、')} 标为${label}`);
    const left = after.filter((x) => x.state === 'waiting').length;
    await autoHold(ws, { partsWaiting: left, pendingConfirm });
    const what = list.length === 1 ? list[0].name : `${list.length} 项零件`;
    if (st === 'waiting') { await notifyShort(ws, list); toast(`${what} 标为待料，已通知货仓`); }
    else if (st === 'ready') { const who = await notifyReady(ws, list, left); toast(`${what} 已备好，已通知${who}来领取`); }
    else toast(`${what} 已领取`);
  };
  // 默认零件清单：零件走 addParts；服务事项加入维修事项（还没判断，由维修员打 ✓ / ✗）
  const addFromTemplate = async (ls: NewLine[], svcs: TplService[]) => {
    if (svcs.length) {
      const t = new Date().toISOString();
      // 时间各加 1 毫秒，维修事项照清单顺序排
      await Promise.all(svcs.map((x, i) => store.add(`worksheets/${ws.id}/entries`, { text: x.text, photos: [], by: staff!.id, byName: staff!.name, role: staff!.role, at: new Date(Date.parse(t) + i).toISOString(), tpl: x.tpl })));
      await store.update(`worksheets/${ws.id}`, { updatedAt: t });
      await logChange(ws.id, staff!, `从默认清单加入维修事项 ${svcs.map((x) => x.text).join('、')}`);
    }
    if (ls.length) await addParts(ls);
    if (svcs.length && !ls.length) toast(`已加入 ${svcs.length} 项到维修事项`);
  };
  // 零件或维修事项有变动后，自动切换 维修中 / 等待零件 / 等待顾客确认
  const autoHold = async (w: typeof ws, c: { partsWaiting: number; pendingConfirm: number }) => {
    const to = await syncHold(w, c, staff!, statuses);
    if (to) toast(`工作表自动改为「${statusOf(statuses, to).label}」`);
    return to;
  };
  const inspClerk = ws.status === 'clerk' && ws.source?.kind === 'inspection';
  const inspPassed = !!insp && ['invoice', 'done'].includes(stageOf(insp));
  // 维修完成：管理员或货仓管理员先确认工作表检查完毕，文员才可以开单
  const waitCheck = waitingCheck(ws);
  const canCheck = waitCheck && can('ws.check');
  const doCheck = async () => {
    const undo = await confirmChecked(ws, staff!);
    toast('已确认检查完毕，已通知文员开单', undo);
  };
  const blockers = ws.status === 'repairing' && next ? handoverBlockers(parts || [], entries || [])
    : inspClerk && !inspPassed ? [insp ? `等验车完成（目前：${stageLabel(insp)}）` : '等验车完成']
    : waitCheck ? ['等管理员或货仓管理员确认检查完毕'] : [];
  const blockedTitle = inspClerk || waitCheck ? '还不能开单：' : '还不能完成维修：';
  // 维修完成先通知管理员和货仓管理员检查（见 changeStatus）
  const notifyWho = next?.[0] === 'repaired' ? '管理员和货仓管理员检查' : roleLabel(nextOwner || '');
  const blocked = blockers.length > 0;
  // 文员在「维修完成 / 文员处理中」发现还有问题，可以退回维修员
  const canBack = (ws.status === 'repaired' || ws.status === 'clerk') && (role === 'clerk' || role === 'admin') && can('ws.status');
  const doBack = async () => {
    if (!backNote.trim()) { toast('退回请写上原因'); return; }
    await returnToMechanic(ws, staff!, backNote.trim());
    setBackOpen(false); setBackNote('');
    toast('已退回给维修员');
  };
  const doReview = async (pass: boolean, back: ReviewBack = 'mechanic') => {
    if (pass && !(await confirm({ title: `确认结案 ${ws.no}？`, body: '结案后工作表不能再修改，PDF 会存到 Google Drive。', ok: '确认结案' }))) return;
    if (!pass && !reviewNote.trim()) { toast('退回请写上原因'); return; }
    await review(ws, staff!, pass, reviewNote.trim(), back);
    setReviewNote('');
    setRetOpen(false);
    toast(pass ? '已结案' : `已退回给${REVIEW_BACK[back].label}`);
  };
  // 出场 / 拖车地点：离开输入栏就自动保存，没改就不存
  const saveSite = async () => {
    setEditSite(false);
    const t = siteVal.trim(), old = ws.site || '';
    if (t === old) return;
    await store.update(`worksheets/${ws.id}`, { site: t, updatedAt: new Date().toISOString() });
    await logChange(ws.id, staff!, `${siteLabel(ws.location)}：${t || '—'}`);
    toast(`已保存${siteLabel(ws.location)}`, () => store.update(`worksheets/${ws.id}`, { site: old }));
  };
  const setLocation = async (to: WsLocation) => {
    if (to === (ws.location || 'shop')) return;
    await store.update(`worksheets/${ws.id}`, { location: to, updatedAt: new Date().toISOString() });
    await logChange(ws.id, staff!, `维修地点：${locationLabel(ws.location)} → ${locationLabel(to)}`);
    toast(`已改为${locationLabel(to)}`, async () => { await store.update(`worksheets/${ws.id}`, { location: ws.location || 'shop' }); });
    if (needsSite(to) && !ws.site) { setSiteVal(''); setEditSite(true); }
  };
  const saveInfo = async () => {
    // 必填的资料（建立工作表时要填的）不能在这里被清空；本来就空的旧资料不挡
    const lost = enabled.filter((f) => f.required && canEditField(f.id) && vals[f.id] !== undefined && !vals[f.id].trim() && (ws.fields?.[f.id] || '').trim());
    if (lost.length) { toast(`还没填：${lost.map((f) => tr(f.label)).join('、')}`, undefined, 'error'); return; }
    const merged = { ...ws.fields, ...vals };
    const diff = fields.filter((f) => (ws.fields?.[f.id] || '') !== (merged[f.id] || '')).map((f) => `${f.label}：${ws.fields?.[f.id] || '—'} → ${merged[f.id] || '—'}`);
    const byRole = (r: string) => { const f = fields.find((x) => x.role === r); return f ? (merged[f.id] || '').trim() : ''; };
    await store.update(`worksheets/${ws.id}`, { fields: merged, plate: byRole('plate'), customer: byRole('customer'), customerLower: byRole('customer').toLowerCase(), customerCode: await customerCodeOf(byRole('customer')), model: byRole('model'), serial: byRole('serial'), mileage: byRole('mileage'), words: wsWords({ no: ws.no, plate: byRole('plate'), customer: byRole('customer'), model: byRole('model'), serial: byRole('serial') }), updatedAt: new Date().toISOString() });
    if (diff.length) await logChange(ws.id, staff!, `修改资料 · ${diff.join('；')}`);
    setEditInfo(false);
    setVals({});
    toast('已保存资料');
  };
  const send = async () => {
    if (sendLock.current || (!text.trim() && !draftPhotos.length)) return;
    sendLock.current = true;
    setSending(true);
    try { await sendNow(); } finally { sendLock.current = false; setSending(false); }
  };
  const sendNow = async () => {
    await addEntry(ws.id, staff!, text.trim(), draftPhotos, needConfirm);
    setText('');
    setDraftPhotos([]);
    if (needConfirm) {
      setNeedConfirm(false);
      if (ws.status === 'repairing') {
        const undo = await changeStatus(ws, 'waiting_customer', staff!, statuses, '有维修事项要等顾客确认');
        toast(`已加入，工作表改为「${statusOf(statuses, 'waiting_customer').label}」，已通知${roleLabel(statusOf(statuses, 'waiting_customer').owner)}`, undo);
      } else toast('已加入，等顾客确认');
    }
  };
  const canAnswer = !closed && (role === 'admin' || role === 'clerk' || role === 'mechanic');
  const answer = async (e: WsEntry, ok: boolean) => {
    await store.update(`worksheets/${ws.id}/entries/${e.id}`, { confirm: ok ? 'yes' : 'no', confirmBy: staff!.name, confirmAt: new Date().toISOString() });
    await logChange(ws.id, staff!, `记录顾客${ok ? '同意' : '不同意'}「${e.text.slice(0, 24)}」`);
    const stillPending = (entries || []).some((x) => x.id !== e.id && x.confirm === 'pending');
    const to = !stillPending ? await syncHold(ws, { partsWaiting, pendingConfirm: 0 }, staff!, statuses) : null;
    toast(to ? `已记录顾客${ok ? '同意' : '不同意'}，所有事项都已确认，自动改为「${statusOf(statuses, to).label}」` : `已记录顾客${ok ? '同意' : '不同意'}`);
  };
  const canJudge = !closed && can('ws.entry');
  // delete a work note (author or admin, like 修改); undo puts it back as it was, photos included
  const removeEntry = async (e: WsEntry) => {
    if (!(await confirm({ title: '删除这条维修事项？', body: `「${e.text.slice(0, 40)}${e.text.length > 40 ? '…' : ''}」${e.photos?.length ? `和 ${e.photos.length} 张照片` : ''}会从工作表拿掉。`, ok: '删除', danger: true }))) return;
    const { id: eid, ...data } = e;
    await store.remove(`worksheets/${ws.id}/entries/${eid}`);
    await logChange(ws.id, staff!, `删除维修事项「${e.text.slice(0, 24)}${e.text.length > 24 ? '…' : ''}」`);
    // the last note still waiting for the customer is gone: the worksheet no longer waits for the customer
    const stillPending = (entries || []).some((x) => x.id !== eid && x.confirm === 'pending');
    const to = e.confirm === 'pending' && !stillPending ? await syncHold(ws, { partsWaiting, pendingConfirm: 0 }, staff!, statuses, '要顾客确认的事项已删除') : null;
    toast(to ? `已删除，没有事项要等顾客确认，自动改为「${statusOf(statuses, to).label}」` : '已删除这条维修事项', async () => {
      await store.set(`worksheets/${ws.id}/entries/${eid}`, data);
      if (to) await syncHold({ ...ws, status: to }, { partsWaiting, pendingConfirm: 1 }, staff!, statuses, '恢复删除的维修事项');
    });
  };
  const pickPhoto = (target: 'draft' | 'edit' | 'gallery') => { photoTarget.current = target; fileRef.current?.click(); };
  const onPhotos = async (files: File[]) => {
    if (!files.length) return;
    if (!navigator.onLine) { toast('现在没有网络，照片要等连上网后再上传'); return; }
    const target = photoTarget.current;
    setUploading((n) => n + files.length);
    let cur = ws, done = 0, why = '';
    for (const f of files) {
      try {
        const ph = await addPhoto(cur, staff!, f);
        cur = { ...cur, photos: [...(cur.photos || []), { ...ph, at: new Date().toISOString(), by: staff!.name, byId: staff!.id }] };
        if (target === 'draft') setDraftPhotos((x) => [...x, ph]);
        if (target === 'edit') setEditPhotos((x) => [...x, ph]);
        done += 1;
      } catch (e) { why = friendlyError(e, '请检查网络后再试'); }
      setUploading((n) => n - 1);
    }
    const bad = files.length - done;
    if (bad) toast(done ? `已上传 ${done} 张，${bad} 张失败：${why}` : `照片没有上传成功：${why}`, undefined, 'error');
    else if (target === 'gallery') toast(done > 1 ? `已上传 ${done} 张照片` : '照片已上传');
  };
  // 上传的人或管理员可以删照片（结案后不能）；系统和 Storage 里的那份一起删掉
  const canDelPhoto = (p: { by?: string; byId?: string }) => !closed && (role === 'admin' || (p.byId ? p.byId === staff!.id : p.by === staff!.name)); // 旧照片没有账号，才看名字
  const delPhoto = async (p: { path: string; at?: string; by?: string }) => {
    const used = (entries || []).some((e) => (e.photos || []).some((x) => x.path === p.path));
    if (!(await confirm({ title: '删除这张照片？', body: `照片会从工作表${used ? '和维修事项' : ''}拿掉，删除后不能复原。`, ok: '删除', danger: true }))) return;
    try { await deleteWsPhoto(ws, entries || [], staff!, p.path); toast('已删除照片'); } catch (e) { toast(friendlyError(e, '没有删除成功，请再试一次'), undefined, 'error'); }
  };
  const canEditEntry = (e: WsEntry) => !closed && (e.by === staff!.id || role === 'admin');
  const startEdit = (e: WsEntry) => { setEditId(e.id); setEditText(e.text); setEditPhotos(e.photos || []); };
  const saveEdit = async () => {
    if (!editId) return;
    if (!editText.trim() && !editPhotos.length) { toast('维修事项不能是空的'); return; }
    await editEntry(ws.id, editId, editText.trim(), editPhotos, staff!);
    setEditId(null);
    toast('已修改维修事项');
  };
  // 存到 Drive 满三个月的照片，系统里已删掉：改成一格「在 Drive」，点了打开这张工作表的 Drive 文件夹
  const purged = new Set((ws.photos || []).filter((p) => p.purged).map((p) => p.path));
  const inDrive = (label: string) => (
    <a className="indrive" href={ws.driveUrl || undefined} target="_blank" rel="noreferrer" title="这张照片已存到 Google Drive">
      <Icon name="folder" size={16} /><span>{label}</span>
    </a>
  );
  // 点缩图：在本页全屏放大，可以左右滑看同一组的其他照片
  const openViewer = (list: { url: string; path: string; at?: string }[], path: string) => {
    const shown = list.filter((x) => !purged.has(x.path));
    setViewer({ photos: shown.map((x) => ({ url: x.url, alt: '维修照片', caption: x.at ? fmtTime(x.at) : undefined })), start: Math.max(0, shown.findIndex((x) => x.path === path)) });
  };
  const thumbs = (list: EntryPhoto[], onRemove?: (p: EntryPhoto) => void) => list.map((p) => (
    <span key={p.path} className="ethumb">
      {purged.has(p.path) ? inDrive('Drive') : <button type="button" className="thumbbtn" aria-label="放大查看照片" onClick={() => openViewer(list, p.path)}><img src={p.url} alt="维修照片" /></button>}
      {onRemove && <button type="button" aria-label="移除这张照片" onClick={() => onRemove(p)}><Icon name="x" size={12} stroke={2.6} /></button>}
    </span>
  ));

  const nextBlock = (
    <div className="card" style={{ border: '1px solid var(--line)', gap: 10 }}>
      <span className="k">下一步</span>
      {ws.status === 'review' && can('ws.review') ? (
        <>
          <textarea className="input" rows={2} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="检查意见（退回时必填）" aria-label="检查意见" id="review-note" />
          {/* stacked: the sidebar is narrow, and the labels are long in English / Malay */}
          <div className="col revbtns" style={{ gap: 8 }}>
            <ActButton className="btn" busyText={null} onClick={() => doReview(true)}><Icon name="check" />检查通过，结案</ActButton>
            <ActButton className="btn ghost" onClick={() => doReview(false, 'mechanic')}>退回维修员</ActButton>
            <ActButton className="btn ghost" onClick={() => doReview(false, 'warehouse')}>退回货仓</ActButton>
            <ActButton className="btn ghost" onClick={() => doReview(false, 'clerk')}>退回文员</ActButton>
          </div>
        </>
      ) : canCheck ? (
        <>
          <ActButton className="btn big" onClick={doCheck}><Icon name="check" />确认检查完毕</ActButton>
          <span className="small muted">确认后会通知文员开单</span>
        </>
      ) : closed ? (
        <span>已结案{ws.review ? ` · ${ws.review.by} ${fmtDate(ws.review.at)}` : ''}</span>
      ) : canNext ? (
        <>
          <ActButton className="btn big" disabled={blocked} onClick={doNext}>{inspClerk ? '开单，交管理员检查' : next![1]}</ActButton>
          {blocked ? <div className="blockers"><span>{blockedTitle}</span>{blockers.map((b) => <b key={b}>{b}</b>)}</div>
            : nextOwner && <span className="small muted">{ws.status === 'repaired' && ws.checked ? `${ws.checked.name} 已确认检查完毕 · ` : ''}会通知{notifyWho}（手机和电脑弹窗）</span>}
        </>
      ) : (
        holdOpen ? <span className="muted small">{ws.status === 'waiting_parts' ? `${partsWaiting} 项零件还没到，到齐后会自动改回维修中` : `${pendingConfirm} 项维修事项待顾客确认，确认后会自动改回维修中`}</span>
          : <span className="muted small">目前由{roleLabel(s.owner)}处理</span>
      )}
    </div>
  );

  // 分享给同事：工作表号、车牌、状态 + 链接（对方要登录才看得到）
  const shareWs = async () => {
    const text = [`${tr('工作表')} ${ws.no}`, [ws.plate, ws.customer, ws.model].filter(Boolean).join(' · '), `${tr('状态')}: ${tr(s.label)}`].filter(Boolean).join('\n');
    const r = await shareOut({ title: `${tr('工作表')} ${ws.no}`, text, url: `${location.origin}/worksheets/${ws.id}` });
    if (r === 'copied') toast('已复制工作表链接，可以贴到 WhatsApp');
    else if (r === 'failed') toast('分享失败，请复制网址', undefined, 'error');
  };

  return (
    <>
      <div className="wshead noprint">
        <BackButton fallback="/worksheets" />
        <span className="gchip num cphead">{ws.no}<CopyBtn text={ws.no} what="工作表号" /></span>
        {canPick && !closed
          ? <button type="button" className="gchip" onClick={() => setEditTypes(true)} title="按一下添加或修改工作表类型"><Icon name="edit" size={14} />{wsTypesLabel(ws)}</button>
          : <span className="gchip">{wsTypesLabel(ws)}</span>}
        {ws.urgent && <span className="gchip urgent" title={ws.urgentBy ? `${ws.urgentBy} ${fmtDate(ws.urgentAt)} 标为紧急` : undefined}><Icon name="warn" size={14} stroke={2.4} />紧急</span>}
        <span className="gchip dark"><i style={{ background: `var(--${s.tone})` }} />{s.label}</span>
        {canPick
          ? <LocationPick value={ws.location || 'shop'} onPick={setLocation} />
          : <span className={`gchip loc ${needsSite(ws.location) ? 'onsite' : ''}`}><Icon name={needsSite(ws.location) ? 'route' : 'wrench'} size={14} />{locationLabel(ws.location)}</span>}
        {ws.source && (ws.source.kind === 'inspection' || can('rent.view')
          ? <Link className="gchip" to={ws.source.kind === 'inspection' ? `/inspections/${ws.source.id}` : `/rentals/${ws.machineCode || ''}`}><Icon name={ws.source.kind === 'inspection' ? 'insp' : 'rent'} size={14} />{ws.source.label}</Link>
          : <span className="gchip"><Icon name="rent" size={14} />{ws.source.label}</span>)}
        {/* 手机：紧急、打印、Drive 收进「⋯」，顶部只剩两行 */}
        <details className="wsmore onlyphone-b">
          <summary className="iconbtn" aria-label="更多操作"><Icon name="more" stroke={3.4} size={20} /></summary>
          <div className="menu" onClick={(e) => { (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}>
            <UrgentButton w={ws} />
            <button className="btn ghost sm" type="button" onClick={shareWs}><Icon name="share" />分享工作表</button>
            <a className="btn ghost sm" href={`/worksheets/${ws.id}/print`} onClick={(e) => { e.preventDefault(); nav(`/worksheets/${ws.id}/print`); }}><Icon name="print" />打印 / PDF</a>
            {ws.driveUrl && <a className="btn ghost sm" href={ws.driveUrl} target="_blank" rel="noreferrer"><Icon name="folder" />Google Drive 文件夹</a>}
            {role === 'admin' && <button className="btn ghost sm danger" type="button" onClick={() => setDeleting(true)}><Icon name="trash" />删除工作表</button>}
          </div>
        </details>
        <span className="wsacts" style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <UrgentButton w={ws} className="gbtn" />
          <button className="iconbtn" type="button" onClick={shareWs} aria-label="分享工作表" title="分享工作表"><Icon name="share" /></button>
          <a className="iconbtn" href={`/worksheets/${ws.id}/print`} onClick={(e) => { e.preventDefault(); nav(`/worksheets/${ws.id}/print`); }} aria-label="打印 / PDF" title="打印 / PDF"><Icon name="print" /></a>
          {ws.driveUrl && <a className="iconbtn" href={ws.driveUrl} target="_blank" rel="noreferrer" aria-label="Google Drive 文件夹" title="Google Drive 文件夹"><Icon name="folder" /></a>}
          {role === 'admin' && <button className="iconbtn danger" type="button" onClick={() => setDeleting(true)} aria-label="删除工作表" title="删除工作表"><Icon name="trash" /></button>}
        </span>
        {deleting && <DeleteWsDialog ws={ws} onClose={() => setDeleting(false)} onDone={() => nav('/worksheets', { replace: true })} />}
      </div>

      <section className="hero" aria-label="工作表概要">
        <div className="hero-text">
          <span className="k">{ws.customer && <><CustomerLink name={ws.customer} />{' · '}</>}{/* 每一段不拆开，只在「·」之间换行，免得名字被拆成一字一行 */}
            {[ws.model, `建立于 ${fmtDate(ws.createdAt)}`, ws.createdByName].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}<span className="nobr">{x}</span></span>)}</span>
          <h1 className={`plate-big ${ws.plate ? '' : 'noplate'}`}>{ws.plate ? ws.plate.split(/\s+/).map((x, i) => <span key={i} className="pl">{x}</span>) : (ws.model || ws.no)}</h1>
          <div className="chips">
            {can('ws.assign') && !closed
              ? <button type="button" className="infochip edit" onClick={() => setAssigning(true)} aria-label={`维修员：${ws.assigneeName || '未派工'}，更换维修员`}><span>维修员</span><b>{ws.assigneeName || '未派工'}<Icon name="edit" size={13} /></b></button>
              : <div className="infochip"><span>维修员</span><b>{ws.assigneeName || '未派工'}</b></div>}
            <div className="infochip"><span>{closed ? '在厂' : '进厂'}</span><b>{closed ? '' : '第 '}{inShopDays(ws, fields)} 天</b></div>
            <div className={`infochip ${ws.waitingParts ? 'amber' : ''}`}><span>零件</span><b>{parts?.length ?? 0} 项{ws.waitingParts ? ` · ${ws.waitingParts} 待料` : ''}</b></div>
            <div className="infochip"><span>维修事项</span><b>{entries?.length ?? 0} 条</b></div>
          </div>
        </div>
        {/* the picked picture, or one guessed from the model; a machine with nothing to go on gets none rather than a wrong one */}
        {(vehicle || canPick) && <HeroVehicle v={vehicle} onChange={canPick ? () => setPicking(true) : undefined} />}
      </section>

      <section className="card flow" aria-label="工作表流程">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><b>流程</b><span className="k num">{Math.min(flowIdx + 1, flow.length)} / {flow.length}</span></div>
        <ol>
          {flow.map((k, i) => {
            const cur = i === flowIdx && !closed;
            const done = i < flowIdx || closed;
            return <li key={k} className={cur ? 'cur' : done ? 'done' : ''} aria-current={cur ? 'step' : undefined}><i /><span>{FLOW_LABEL[FLOW.indexOf(k)]}</span></li>;
          })}
        </ol>
      </section>

      <div className="row wsbody">
        <div className="col grow wsmain" style={{ gap: 20 }}>

          <section className="card tight o-parts" aria-labelledby="parts-h">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 12px 10px' }}>
              <h2 id="parts-h" style={{ flex: 'none', margin: 0 }}>零件清单</h2>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {(parts?.length || 0) > 1 && partSort.pill}
                {can('ws.parts') && !closed && waitingList.length > 0 && <ActButton className="btn ghost sm" onClick={() => setPartState(waitingList, 'ready')}><Icon name="check" />全部已备好（{waitingList.length}）</ActButton>}
                {canCollect && readyList.length > 0 && <ActButton className="btn sm" onClick={() => setPartState(readyList, 'issued')}><Icon name="check" />全部已领取（{readyList.length}）</ActButton>}
                {can('ws.parts') && !closed && <button className="btn ghost sm" type="button" onClick={() => setAdding(true)}><Icon name="plus" />加入零件</button>}
              </div>
            </div>
            {!parts ? <Loading /> : (
              <ExpandList rows={parts} cols="minmax(0,2.2fr) minmax(0,0.7fr) minmax(0,0.8fr)" head={['零件 · 位置', '数量', '状态']} sortKeys={['name', 'qty', 'state']} sort={partSort.sort} onSort={partSort.choose}
                sheet={(p) => ({ label: `零件 ${p.name}`, badge: p.code, title: p.name, sub: `${p.position ? `${p.position} · ` : ''}${p.qty} ${p.unit || ''}`, chips: <span className={`dchip ${p.state === 'waiting' ? 'hold' : ''}`}>{PART_STATE[p.state || 'issued'][0]}</span> })}
                empty={<div className="pempty"><span className="muted">还没有零件</span>{can('ws.parts') && !closed && tplGroupsFor(wsTypesOf(ws)).length > 0 && <button className="btn sm" type="button" onClick={() => setAdding(true)}><Icon name="plus" />从默认清单加入</button>}</div>}
                summary={(p) => <>
                  <span className="pname"><span className="pname-top"><span className="ell" style={{ fontWeight: 500 }}>{p.name}</span>{p.position && <span className="tag">{p.position}</span>}</span>{p.note && <span className="pname-note ell notranslate">{p.note}</span>}</span>
                  <span><span className="num">{p.qty}</span>{p.unit ? <> <span>{p.unit}</span></> : null}</span>
                  <span><Pill tone={PART_STATE[p.state || 'issued'][1]}>{PART_STATE[p.state || 'issued'][0]}</Pill></span>
                </>}
                detail={(p) => <>
                  <dl className="dgrid"><div><dt>编号</dt><dd>{p.code || '—'}</dd></div>{p.note && <div><dt>型号 / 序号 · 备注</dt><dd className="notranslate">{p.note}</dd></div>}
                    <div><dt>进度</dt><dd>{p.state === 'waiting' ? '货仓准备中（缺货会去订货）；备好后会通知维修员来领取' : p.state === 'ready' ? `${p.readyBy ? `${p.readyBy} ` : ''}已备好，等维修员到货仓领取` : `已领取${p.issuedBy ? ` · ${p.issuedBy}` : ''}`}</dd></div></dl>
                  {!closed && canCollect && !can('ws.parts') && p.state === 'ready' && <div className="chips"><ActButton className="btn sm" onClick={() => setPartState([p], 'issued')}><Icon name="check" />我已领取</ActButton></div>}
                  {can('ws.parts') && !closed && (
                    <div className="chips">
                      <button className="btn ghost sm" type="button" onClick={() => setEditPart(p)}><Icon name="edit" />修改零件</button>
                      {p.state === 'waiting' && <ActButton className="btn sm" onClick={() => setPartState([p], 'ready')}>已备好，通知领取</ActButton>}
                      {p.state === 'ready' && <ActButton className="btn ghost sm" onClick={() => setPartState([p], 'issued')}>维修员已领取</ActButton>}
                      {p.state !== 'waiting' && <ActButton className="btn ghost sm" onClick={() => setPartState([p], 'waiting')}>改回待料</ActButton>}
                      <ActButton className="btn ghost sm" onClick={async () => {
                        await store.remove(`worksheets/${ws.id}/parts/${p.id}`);
                        const left = parts.filter((x) => x.id !== p.id);
                        await recountParts(ws.id, left);
                        await logChange(ws.id, staff!, `移除零件 ${p.name}`);
                        const to = await autoHold(ws, { partsWaiting: left.filter((x) => x.state === 'waiting').length, pendingConfirm });
                        toast(`已移除 ${p.name}`, async () => {
                          const { id: _i, ...rest } = p;
                          await store.add(`worksheets/${ws.id}/parts`, rest);
                          await recountParts(ws.id, parts);
                          // 移除时如果已自动改回「维修中」，放回待料零件要一起改回「等待零件」
                          if (to) await syncHold({ ...ws, status: to || ws.status }, { partsWaiting, pendingConfirm }, staff!, statuses);
                        });
                      }}>移除</ActButton>
                    </div>
                  )}
                </>}
              />
            )}
          </section>

          <section className="card o-entries" aria-labelledby="log-h">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><h2 id="log-h">维修事项</h2>{pendingConfirm > 0 && <span className="tag amber">{pendingConfirm} 项待顾客确认</span>}{undecided > 0 && <span className="tag">{undecided} 项还没判断要不要修</span>}</div>
            {can('ws.entry') && !closed && (
              <form className="entryform" onSubmit={(e) => { e.preventDefault(); send(); }}>
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="输入维修事项…" aria-label="新增维修事项" />
                {thumbs(draftPhotos, (p) => setDraftPhotos((x) => x.filter((y) => y.path !== p.path)))}
                {uploading > 0 && photoTarget.current === 'draft' && <span className="small muted">上传中…</span>}
                <button className="iconbtn" type="button" aria-label="拍照或上传照片，放在这条维修事项" onClick={() => pickPhoto('draft')}><Icon name="camera" /></button>
                <button className={`btn sm confirmtoggle ${needConfirm ? 'on' : ''}`} type="button" aria-pressed={needConfirm} title="这条维修事项要先问过顾客" onClick={() => setNeedConfirm(!needConfirm)}>{needConfirm && <Icon name="check" size={13} stroke={3} />}需顾客确认</button>
                <button className="btn" type="submit" disabled={sending || uploading > 0 || (!text.trim() && !draftPhotos.length)}>{sending ? '保存中…' : '新增'}</button>
              </form>
            )}
            {!entries ? <Loading n={2} /> : entries.length === 0 ? <p className="muted">还没有维修事项</p> : entries.filter((e) => !e.tpl?.startsWith('check:')).map((e) => (
              <article key={e.id} className={`sub job ${e.need === 'no' ? 'notneeded' : e.need === 'yes' ? 'needed' : ''}`} style={{ display: 'flex', gap: 12 }}>
                <div className="col" style={{ gap: 6, flex: 1, minWidth: 0 }}>
                  {/* 维修事项本身是重点，放最上面；谁写的、什么时候写的放在下面小字 */}
                  <div className="jobtop">
                    {editId !== e.id && (
                      <div className="entryline jobtext">
                        {e.text && <p className="notranslate">{e.text}</p>}
                        {thumbs(e.photos || [])}
                      </div>
                    )}
                    {editId !== e.id && (canJudge || e.need || canEditEntry(e)) && (
                      // all of a job's buttons sit together top-right: ✓ / ✗ first, then edit and delete
                      <span className="jobacts" role="group" aria-label={`「${e.text.slice(0, 20)}」要不要维修`}>
                        {canJudge ? <>
                          <button type="button" className={`needbtn yes ${e.need === 'yes' ? 'on' : ''}`} aria-pressed={e.need === 'yes'} aria-label="需要维修" title="需要维修" onClick={() => setNeed(ws, e, 'yes', staff!)}><Icon name="check" size={16} stroke={3} />要修</button>
                          <button type="button" className={`needbtn no ${e.need === 'no' ? 'on' : ''}`} aria-pressed={e.need === 'no'} aria-label="不需要维修" title="不需要维修" onClick={() => setNeed(ws, e, 'no', staff!)}><Icon name="x" size={16} stroke={3} />不用修</button>
                        </> : e.need && <span className={`needbtn ${e.need} on`}><Icon name={e.need === 'yes' ? 'check' : 'x'} size={16} stroke={3} />{e.need === 'yes' ? '要修' : '不用修'}</span>}
                        {canEditEntry(e) && <>
                          <button className="iconbtn sm" type="button" onClick={() => startEdit(e)} aria-label={`修改这条维修事项：${e.text.slice(0, 20)}`} title="修改"><Icon name="edit" /></button>
                          <button className="iconbtn sm del" type="button" onClick={() => removeEntry(e)} aria-label={`删除这条维修事项：${e.text.slice(0, 20)}`} title="删除"><Icon name="trash" /></button>
                        </>}
                      </span>
                    )}
                  </div>
                  {editId === e.id && (
                    <div className="col" style={{ gap: 8 }}>
                      <textarea className="input" rows={2} value={editText} onChange={(x) => setEditText(x.target.value)} aria-label="修改维修事项" autoFocus />
                      <div className="entryline">
                        {thumbs(editPhotos, (p) => setEditPhotos((x) => x.filter((y) => y.path !== p.path)))}
                        <button className="iconbtn" type="button" aria-label="加照片到这条维修事项" onClick={() => pickPhoto('edit')}><Icon name="camera" /></button>
                        {uploading > 0 && photoTarget.current === 'edit' && <span className="small muted">上传中…</span>}
                      </div>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button className="btn ghost sm" type="button" onClick={() => setEditId(null)}>取消</button>
                        <ActButton className="btn sm" disabled={uploading > 0} onClick={saveEdit}>保存</ActButton>
                      </div>
                    </div>
                  )}
                  <span className="small muted jobmeta">{e.byName} · {roleLabel(e.role)} · {fmtTime(e.at)}{e.editedAt ? ' · 已修改' : ''}{e.need ? `　${e.need === 'yes' ? '✓' : '✗'} ${e.needBy} · ${fmtTime(e.needAt)}` : ''}</span>
                  {e.confirm && editId !== e.id && (
                    <div className="confirmrow">
                      <span className={`tag ${e.confirm === 'pending' ? 'amber' : e.confirm === 'yes' ? 'green' : 'red'}`}>{e.confirm === 'pending' ? '待顾客确认' : e.confirm === 'yes' ? '顾客已同意' : '顾客不同意'}</span>
                      {e.confirm !== 'pending' && <span className="small muted">{e.confirmBy} · {fmtTime(e.confirmAt)}</span>}
                      {e.confirm === 'pending' && canAnswer && <>
                        <ActButton className="btn sm" onClick={() => answer(e, true)}><Icon name="check" size={14} />顾客同意</ActButton>
                        <ActButton className="btn ghost sm" onClick={() => answer(e, false)}>顾客不同意</ActButton>
                      </>}
                    </div>
                  )}
                </div>
              </article>
            ))}
            {entries && checkGroupsOf(entries).map((g) => <CheckGroup key={g.key} name={g.name} items={g.items} canJudge={canJudge} onJudge={(e, v) => setNeed(ws, e, v, staff!)} />)}
          </section>

          <section className="card o-log" aria-labelledby="st-h">
            <h2 id="st-h">变更记录</h2>
            {/* 最新 5 项；更早的每次展开 15 项 */}
            <ul className="loglist">
              {(logs || []).slice(0, logShown).map((l) => (
                <li key={l.id} className={l.kind === 'change' ? '' : 'st'}>
                  <span className="muted num">{fmtTime(l.at)}</span>
                  <span className="who">{l.byName}</span>
                  {l.kind === 'change'
                    ? <span className="what">{l.text}</span>
                    : <span className="what">{l.from ? `${statusOf(statuses, l.from).label} → ` : '状态：'}<b>{statusOf(statuses, l.to || '').label}</b>{l.note && <> · <span>{l.note === '检查通过，结案' ? '检查通过' : l.note}</span></>}</span>}
                </li>
              ))}
            </ul>
            {((logs || []).length > logShown || logShown > 5) && (
              <div className="chips">
                {(logs || []).length > logShown && (
                  <button type="button" className="btn ghost sm" onClick={() => setLogShown(logShown + 15)}>
                    <Icon name="down" />显示更早的 {Math.min(15, (logs || []).length - logShown)} 项
                  </button>
                )}
                {logShown > 5 && <button type="button" className="btn ghost sm" onClick={() => setLogShown(5)}><Icon name="up" />收起</button>}
              </div>
            )}
            {ws.review && <div className="sub small"><b>检查结果：</b>{ws.review.result === 'pass' ? '通过' : `退回${REVIEW_BACK[ws.review.to || 'mechanic'].label}`}{ws.review.note && <> · <span className="notranslate">{ws.review.note}</span></>} · {ws.review.by}</div>}
          </section>
        </div>

        <aside className="col aside wsaside" style={{ gap: 16 }}>
          {needsSite(ws.location) && (
            <section className="card sitecard o-site" aria-labelledby="site-h">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <h2 id="site-h">{siteLabel(ws.location)}</h2>
                {canPick && !editSite && <button className="iconbtn sm" type="button" aria-label={`修改${siteLabel(ws.location)}`} title="修改" onClick={() => { setSiteVal(ws.site || ''); setEditSite(true); }}><Icon name="edit" /></button>}
              </div>
              {editSite ? (
                <div className="col" style={{ gap: 8 }}>
                  <textarea className="input" rows={2} autoFocus value={siteVal} onChange={(e) => setSiteVal(e.target.value)} aria-label="出场地址 / 地图链接" aria-describedby="site-hint" placeholder="填地址，或贴上 Google Maps / Waze 链接"
                    onFocus={() => { siteCancel.current = false; }}
                    onBlur={() => { if (siteCancel.current) { setEditSite(false); return; } saveSite(); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') { siteCancel.current = true; e.currentTarget.blur(); } }} />
                  <span id="site-hint" className="autosavehint">打完自动保存</span>
                </div>
              ) : ws.site ? <>
                <p style={{ margin: 0, overflowWrap: 'anywhere' }}>{/^https?:\/\//.test(ws.site.trim()) ? '地图链接' : <span className="notranslate">{ws.site}</span>}</p>
                <a className="btn" href={siteHref(ws.site)} target="_blank" rel="noreferrer"><Icon name="route" />导航去这里</a>
              </> : <p className="muted" style={{ margin: 0 }}>还没填地址</p>}
            </section>
          )}
          <section className="card o-car" aria-labelledby="car-h">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h2 id="car-h">车辆资料</h2>
              {ws.plate && <span className="plate">{ws.plate}</span>}
            </div>
            {editInfo ? (
              <div className="col" style={{ gap: 12 }}>
                {enabled.map((f) => <FieldInput key={f.id} f={f} value={vals[f.id] ?? ws.fields[f.id] ?? ''} disabled={!canEditField(f.id)} onChange={(v) => setVals({ ...vals, [f.id]: v })} />)}
                <div style={{ display: 'flex', gap: 8 }}><button className="btn ghost sm" type="button" onClick={() => { setEditInfo(false); setVals({}); }}>取消</button><ActButton className="btn sm" onClick={saveInfo}>保存</ActButton></div>
              </div>
            ) : (
              <dl className="kv">
                {enabled.map((f) => <div key={f.id} className={f.role === 'customer' ? 'full' : ''}><dt>{f.label}</dt><dd className="num">{ws.fields[f.id] ? `${f.type === 'date' ? fmtDate(ws.fields[f.id]) : ws.fields[f.id]}${f.unit ? ` ${f.unit}` : ''}` : '—'}{f.type !== 'date' && f.type !== 'number' && <CopyBtn text={ws.fields[f.id]} what={f.label} />}</dd></div>)}
              </dl>
            )}
            <dl className="kv"><div className="full"><dt>DO 号码</dt><dd><RemarkField w={ws} /></dd></div></dl>
            <div className="chips">
              {!editInfo && enabled.some((f) => canEditField(f.id)) && <button className="btn ghost sm" type="button" onClick={() => { setVals({}); setEditInfo(true); }}><Icon name="edit" />修改资料</button>}
              {/* 手机版顶部不显示车辆图片，所以在这里放更换按钮 */}
              {canPick && <button className="btn ghost sm onlyphone" type="button" onClick={() => setPicking(true)}><Icon name="camera" />更换车辆图片</button>}
              <a className="btn ghost sm" href={`/worksheets/${ws.id}/print`} onClick={(e) => { e.preventDefault(); nav(`/worksheets/${ws.id}/print`); }}><Icon name="print" />打印 / PDF</a>
              {ws.plate && <Link className="btn ghost sm" to={`/search?q=${encodeURIComponent(ws.plate)}`}><Icon name="clock" />历史维修</Link>}
            </div>
          </section>
            <section className="card o-photos" aria-labelledby="ph-h" style={{ gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 id="ph-h">维修照片 <span className="muted" style={{ fontWeight: 400 }}>({ws.photos?.length || 0})</span></h2>
              {ws.driveUrl && <a className="small" href={ws.driveUrl} target="_blank" rel="noreferrer">在 Google Drive 查看</a>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {(ws.photos || []).map((p) => (
                <span key={p.path} className="gphoto">
                  {p.purged ? <span className="indrive-tile">{inDrive('已存到 Drive')}</span> : <button type="button" className="thumbbtn" aria-label={`放大查看维修照片 ${fmtTime(p.at)}`} onClick={() => openViewer(ws.photos || [], p.path)}><img src={p.url} alt={`维修照片 ${fmtTime(p.at)}`} /></button>}
                  {canDelPhoto(p) && <button type="button" aria-label="删除这张照片" title="删除这张照片" onClick={() => delPhoto(p)}><Icon name="x" size={13} stroke={2.6} /></button>}
                </span>
              ))}
              {!closed && <button type="button" aria-label="拍照或上传照片" onClick={() => pickPhoto('gallery')} style={{ aspectRatio: '4 / 3', borderRadius: 10, border: '1px dashed var(--line)', background: 'transparent', color: 'var(--ink3)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><Icon name="camera" size={20} /></button>}
            </div>
            {!closed && !(ws.photos || []).length && <span className="small muted">还没有照片。按相机拍照或上传，修好前后的样子都可以记下来。</span>}
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onPhotos(Array.from(e.target.files || [])); e.target.value = ''; }} />
          </section>
          {!canNext && !canCheck && <div className="o-next">{nextBlock}</div>}
        </aside>
      </div>
      {/* 还不能交：只留一条细的提示，不挡内容；可以交了才出现大按钮 */}
      {/* 手机：结案和退回固定在底部，单手按得到，不用捲到最下面 */}
      {ws.status === 'review' && can('ws.review') && phone && (
        <div className="actionbar noprint" role="region" aria-label="下一步" ref={barSpace}>
          <button className="btn ghost" type="button" onClick={() => setRetOpen(true)}><Icon name="undo" />退回</button>
          <ActButton className="btn" busyText={null} onClick={() => doReview(true)}><Icon name="check" />检查通过，结案</ActButton>
        </div>
      )}
      {retOpen && (
        <Modal title={`退回 ${ws.no}`} sub="写上原因，再选退回给谁；对方会收到通知。" onClose={() => { setRetOpen(false); setReviewNote(''); }}>
          <div className="field">
            <label htmlFor="ret-note">退回原因 *</label>
            <textarea id="ret-note" className="input" rows={3} autoFocus value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="例如：刹车还有声" />
          </div>
          <div className="dlgfoot retwho">
            {(['mechanic', 'warehouse', 'clerk'] as ReviewBack[]).map((k) => <ActButton key={k} className="btn ghost" disabled={!reviewNote.trim()} onClick={() => doReview(false, k)}>退回{REVIEW_BACK[k].label}</ActButton>)}
          </div>
        </Modal>
      )}
      {canCheck && !closed && (
        <div className="actionbar noprint" role="region" aria-label="下一步" ref={barSpace}>
          <span className="hint">维修完成，确认工作表检查完毕后会通知文员开单</span>
          {canBack && <button className="btn ghost" type="button" onClick={() => setBackOpen(true)}><Icon name="undo" />退回维修员</button>}
          <ActButton className="btn" onClick={doCheck}><Icon name="check" />确认检查完毕</ActButton>
        </div>
      )}
      {canNext && !canCheck && !closed && blocked && (
        <div className="actionbar slim noprint" role="status" aria-label="下一步" ref={barSpace}>
          <span className="hint blockers"><span>{blockedTitle}</span>{blockers.map((b) => <b key={b}>{b}</b>)}</span>
          {canBack && <button className="btn ghost" type="button" onClick={() => setBackOpen(true)}><Icon name="undo" />退回维修员</button>}
        </div>
      )}
      {canNext && !canCheck && !closed && !blocked && (
        <div className="actionbar noprint" role="region" aria-label="下一步" ref={barSpace}>
          {<span className="hint">{ws.status === 'repaired' && ws.checked ? `${ws.checked.name} 已确认检查完毕 · ` : ''}{nextOwner ? `按下去会通知${notifyWho}（手机和电脑弹窗）` : '下一步'}</span>}
          {canBack && <button className="btn ghost" type="button" onClick={() => setBackOpen(true)}><Icon name="undo" />退回维修员</button>}
          <ActButton className="btn" disabled={blocked} onClick={doNext}>{inspClerk ? '开单，交管理员检查' : next![1]}<Icon name="right" /></ActButton>
        </div>
      )}
      {backOpen && (
        <Modal title={`把 ${ws.no} 退回维修员？`} sub="会改回「维修中」，并通知维修员。" onClose={() => { setBackOpen(false); setBackNote(''); }}>
          <div className="field">
            <label htmlFor="back-note">退回原因（必填）</label>
            <textarea id="back-note" className="input" rows={3} autoFocus value={backNote} onChange={(e) => setBackNote(e.target.value)} placeholder="例如：刹车还有声" />
          </div>
          <div className="dlgfoot">
            <button className="btn ghost" type="button" onClick={() => { setBackOpen(false); setBackNote(''); }}>取消</button>
            <ActButton className="btn" disabled={!backNote.trim()} onClick={doBack}>退回维修员</ActButton>
          </div>
        </Modal>
      )}
      {editPart && <EditPartDialog wsId={ws.id} p={editPart} staff={staff!} onClose={() => setEditPart(null)} />}
      {viewer && <PhotoViewer photos={viewer.photos} start={viewer.start} onClose={() => setViewer(null)} />}
      {assigning && <AssignDialog w={ws} onClose={() => setAssigning(false)} />}
      {picking && <VehicleDialog value={ws.vehicleType || vehicle?.k || ''} onClose={() => setPicking(false)} onSave={async (k) => { await store.update(`worksheets/${ws.id}`, { vehicleType: k }); await logChange(ws.id, staff!, `车辆图片改为${vehicleDef(k)?.label || '自动'}`); toast(k ? '已更换车辆图片' : '已改回自动图片'); }} />}
      {editTypes && <TypesDialog ws={ws} entries={entries || []} onClose={() => setEditTypes(false)} />}
      {invoicing && insp && <InspInvoiceDialog ws={ws} i={insp} onClose={() => setInvoicing(false)} onDone={async () => {
        setInvoicing(false);
        await changeStatus(ws, 'review', staff!, statuses, '已开单');
        toast('已开单，交管理员检查；验车的单请到验车流程另外开');
      }} />}
      {adding && parts && <AddPartDialog title={`${ws.no} · ${ws.plate || ws.model || ''}`} onClose={() => setAdding(false)} onAdd={addParts}
        tpl={{ types: wsTypesOf(ws), parts, entries: entries || [], onAdd: addFromTemplate }} />}
    </>
  );
}

/** 维修地点：按一下打开三个选项，直接选要的那一个 */
function LocationPick({ value, onPick }: { value: WsLocation; onPick: (to: WsLocation) => Promise<void> }) {
  const { toast } = useUi();
  const ref = useRef<HTMLDetailsElement>(null);
  const icon = (l: WsLocation) => (needsSite(l) ? 'route' : 'wrench');
  const shut = () => { if (ref.current?.open) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } };
  useEffect(() => {
    // 点别的地方或按 Esc 就收起来
    const out = (e: PointerEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') shut(); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key); };
  }, []);
  return (
    <details className="locpick" ref={ref}>
      <summary className={`gchip loc ${needsSite(value) ? 'onsite' : ''}`} aria-label={`维修地点：${locationLabel(value)}`} title="选维修地点"><Icon name={icon(value)} size={14} />{locationLabel(value)}<Icon name="down" size={12} /></summary>
      <div className="menu" role="group" aria-label="维修地点">
        {(['shop', 'onsite', 'towing'] as WsLocation[]).map((l) => (
          <button key={l} type="button" className="btn ghost sm" aria-pressed={l === value} onClick={() => { shut(); onPick(l).catch((e) => toast(friendlyError(e), undefined, 'error')); }}>
            <Icon name={icon(l)} />{locationLabel(l)}{l === value && <Icon name="check" size={14} stroke={3} />}
          </button>
        ))}
      </div>
    </details>
  );
}

/** 验车保养工作表开单：只开保养 / 维修的单（DO 号码存到工作表）。验车的单分开算，在验车流程「开单 / 完成」另外开。 */
function InspInvoiceDialog({ ws, i, onClose, onDone }: { ws: Worksheet; i: Inspection; onClose: () => void; onDone: () => Promise<void> }) {
  const { staff } = useApp();
  const [no, setNo] = useState(ws.remark || '');
  const ok = !!no.trim();
  const done = async () => {
    if (!ok) return;
    const t = no.trim();
    if (t !== (ws.remark || '')) {
      await store.update(`worksheets/${ws.id}`, { remark: t, remarkBy: staff!.name, remarkById: staff!.id, remarkAt: now() });
      await logChange(ws.id, staff!, `DO 号码：${ws.remark || '—'} → ${t}`);
    }
    await onDone();
  };
  return (
    <Modal title={`开单 · ${ws.no}`} sub={`${i.plate} · ${i.customer} · 验车已通过`} onClose={onClose}>
      <span className="small muted">在 AutoCount 开好保养 / 维修的单后填 DO 号码，工作表会交给管理员检查。</span>
      <div className="field"><label htmlFor="ii-no">DO 号码</label><input id="ii-no" className="input" autoFocus value={no} onChange={(e) => setNo(e.target.value)} placeholder="例如：DO 2612 0001" onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.closest('.dialog')?.querySelector('[data-save]') as HTMLButtonElement | null)?.click()} /></div>
      <span className="small muted">验车的单分开算：请到验车流程按「开单 / 完成」另外开（收费资料、下一次到期日都在那里填）。</span>
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" data-save disabled={!ok} onClick={done}>开单，交管理员检查</ActButton></div>
    </Modal>
  );
}

/** 检查事项（tpl 以 check:组: 开头，例如 CHECK LIGHTING）按组收起来，只显示「已检查 x / n」。以后有类似的检查组也自动这样显示。 */
function checkGroupsOf(entries: WsEntry[]) {
  const map = new Map<string, WsEntry[]>();
  entries.forEach((e) => { if (e.tpl?.startsWith('check:')) { const k = e.tpl.split(':')[1]; map.set(k, [...(map.get(k) || []), e]); } });
  return [...map.entries()].map(([key, items]) => ({ key, items, name: TPL_GROUPS.find((g) => g.key === key)?.name || key.toUpperCase() }));
}

function CheckGroup({ name, items, canJudge, onJudge }: { name: string; items: WsEntry[]; canJudge: boolean; onJudge: (e: WsEntry, v: 'yes' | 'no') => void }) {
  const [open, setOpen] = useState(false);
  const done = items.filter((e) => e.need).length;
  const broken = items.filter((e) => e.need === 'yes').length;
  const label = (e: WsEntry) => e.text.replace(`${name} · `, '');
  return (
    <div className={`sub checkgrp ${done === items.length ? 'done' : ''}`}>
      <button type="button" className="checkgrp-h" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{name}</b>
        <span className="small">已检查 {done} / {items.length}</span>
        {broken > 0 && <span className="tag amber">{`${broken} 项坏了要换`}</span>}
        <Icon name={open ? 'up' : 'down'} size={14} />
      </button>
      {open && (
        <ul className="checklist">
          {items.map((e) => (
            <li key={e.id} className={e.need === 'yes' ? 'bad' : e.need === 'no' ? 'ok' : ''}>
              <span className="checklist-text"><span className="checklist-name">{label(e)}</span>{e.need && <span className="small muted">{e.need === 'yes' ? '坏了要换' : '正常'} · {e.needBy}</span>}</span>
              {canJudge ? (
                <span className="jobacts" role="group" aria-label={`${label(e)} 检查结果`}>
                  <button type="button" className={`needbtn yes ${e.need === 'yes' ? 'on' : ''}`} aria-pressed={e.need === 'yes'} aria-label={`${label(e)}：坏了要换`} onClick={() => onJudge(e, 'yes')}><Icon name="check" size={16} stroke={3} />坏了要换</button>
                  <button type="button" className={`needbtn no ${e.need === 'no' ? 'on' : ''}`} aria-pressed={e.need === 'no'} aria-label={`${label(e)}：正常`} onClick={() => onJudge(e, 'no')}><Icon name="x" size={16} stroke={3} />正常</button>
                </span>
              ) : !e.need && <span className="small muted">未检查</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 建好以后添加或修改工作表类型。加上「验车保养」时，补上验车服务和 CHECK LIGHTING 检查事项（已有的不重复加）。 */
function TypesDialog({ ws, entries, onClose }: { ws: Worksheet; entries: WsEntry[]; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const before = wsTypesOf(ws);
  const [types, setTypes] = useState<WorksheetType[]>(before);
  const toggle = (k: WorksheetType) => setTypes((x) => (x.includes(k) ? x.filter((y) => y !== k) : WS_TYPES.map((t) => t.key).filter((y) => y === k || x.includes(y))));
  const same = types.length === before.length && types.every((t) => before.includes(t));
  const save = async () => {
    if (!types.length || same) return;
    const t = new Date().toISOString();
    await store.update(`worksheets/${ws.id}`, { types, type: types[0], updatedAt: t });
    await logChange(ws.id, staff!, `工作表类型：${before.map(wsTypeLabel).join(' + ')} → ${types.map(wsTypeLabel).join(' + ')}`);
    let added = 0;
    if (types.includes('inspection') && !before.includes('inspection')) {
      const have = new Set(entries.map((e) => e.tpl).filter(Boolean));
      const extra = checkEntriesFor(types).filter((x) => !have.has(x.tpl));
      await Promise.all(extra.map((x, i) => store.add(`worksheets/${ws.id}/entries`, { ...x, photos: [], by: staff!.id, byName: staff!.name, role: staff!.role, at: new Date(Date.parse(t) + i).toISOString() })));
      added = extra.length;
    }
    toast(added ? `已改为${types.map(wsTypeLabel).join(' + ')}，并加入 ${added} 条检查事项` : `已改为${types.map(wsTypeLabel).join(' + ')}`);
    onClose();
  };
  return (
    <Modal title="工作表类型" sub={`${ws.no} · 可多选`} onClose={onClose}>
      <div className="grid-auto typegrid" role="group" aria-label="工作表类型，可多选">
        {WS_TYPES.map((t) => {
          const on = types.includes(t.key);
          return (
            <button key={t.key} type="button" role="checkbox" aria-checked={on} className={`choice ${on ? 'on' : ''}`} onClick={() => toggle(t.key)} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 14, minHeight: 72, textAlign: 'left' }}>
              <span className={`check ${on ? 'on' : ''}`} style={{ marginTop: 2 }}>{on && <Icon name="check" size={13} stroke={3.5} />}</span>
              <span className="col" style={{ gap: 4 }}><b>{t.label}</b><span className="small muted" style={{ fontWeight: 400 }}>{t.hint}</span></span>
            </button>
          );
        })}
      </div>
      {types.length === 0 ? <span className="small" style={{ color: 'var(--amber-ink)' }}>至少选一种类型</span>
        : types.includes('inspection') && !before.includes('inspection') && <span className="small muted">加上验车保养会同时加入「验车服务」维修事项。</span>}
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!types.length || same} onClick={save}>保存</ActButton></div>
    </Modal>
  );
}

/** 管理员永久删除工作表：输入单号确认，免得按错 */
function DeleteWsDialog({ ws, onClose, onDone }: { ws: Worksheet; onClose: () => void; onDone: () => void }) {
  const { toast } = useUi();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const match = typed.trim().toUpperCase() === ws.no.toUpperCase();
  const go = async () => {
    setErr('');
    try {
      await deleteWorksheet(ws, setBusy);
      toast(`已删除工作表 ${ws.no}`);
      await leaveOverlays();
      onDone();
    } catch (e) { setBusy(''); setErr(friendlyError(e, '没有删除成功，请再试一次')); }
  };
  return (
    <Modal title={`删除工作表 ${ws.no}？`} sub="维修事项、零件、修改记录和照片会一起删除，删除后不能复原。" onClose={busy ? () => undefined : onClose}>
      <div className="field">
        <label htmlFor="del-no">输入单号 {ws.no} 确认</label>
        <input id="del-no" className="input num" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={ws.no} disabled={!!busy} />
      </div>
      {err && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>{err}</span>}
      {busy && <span className="small" role="status">{busy}</span>}
      <div className="dlgfoot">
        <button className="btn ghost" type="button" disabled={!!busy} onClick={onClose}>取消</button>
        <button className="btn danger" type="button" disabled={!match || !!busy} onClick={go}><Icon name="trash" />永久删除</button>
      </div>
    </Modal>
  );
}
