/* 验车顾客名单：Excel 上传车牌和到期日；到期前 3 个礼拜（21 天），管理员可以用 WhatsApp 通知顾客，通知后自动进入验车流程。还没到 21 天的也可以随时通知或直接预约。 */
import { useEffect, useRef, useState } from 'react';
import { inspWords } from '../lib/searchWords';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DateInput } from '../components/DateInput';
import { DarkZone, DSearch, DSeg, NoMatch, Pager, useIsPhone, usePaged } from '../components/glass';
import { Rows } from '../components/Rows';
import { useListFilter } from '../lib/useListFilter';
import { useSort } from '../lib/useSort';
import { Sheet, SheetRow } from '../components/Sheet';
import { ActButton, Loading, Modal, useUi } from '../components/ui';
import { useBackState } from '../lib/useBackState';
import { friendlyError } from '../lib/friendlyError';
import { useApp } from '../lib/app';
import { bookToCars, dueCars, NOTIFY_DAYS, plateKey, readBook, readSheet, rowsToCars, saveFleet, TEMPLATE_CSV, type FleetCar, type ParsedCar } from '../lib/fleet';
import { renewOnly, stageLabel, stageOf } from '../lib/inspection';
import { store, useCollection, useCount, useDoc } from '../lib/store';
import { customerCodeOf, customerPhone, findCustomer, phoneAfterPick, rememberPhone } from '../lib/customers';
import { CustomerInput } from '../components/CustomerInput';
import { plateAlt, qFleetDue, qWords, upperPrefix, useDebounced } from '../lib/queries';
import type { Customer, Inspection } from '../lib/types';
import { daysBetween, fmtDate, fmtMD, fmtTime, includesAny, now, today } from '../lib/utils';
import { WhatsAppDialog } from './Inspections';

/** 搜索时每种查法最多读几辆；合并、排序后才分页 */
const FOUND_MAX = 200;

type F = 'due' | 'all' | 'flow';

/** Vehicles that are inside the 14-day window and not yet in the inspection flow. */
export function FleetView({ insp, switcher }: { insp: Inspection[]; switcher: JSX.Element }) {
  const { role, can, staff } = useApp();
  const { toast, confirm } = useUi();
  const nav = useNavigate();
  const [f, setF] = useBackState<F>('fleet.f', 'due');
  const [params, setParams] = useSearchParams();
  const [upload, setUploadRaw] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  // 「从 Excel 导入名单」按钮带 upload=1 进来，全局搜索带 car=JWA6889 进来：打开后马上从网址拿掉，按返回才不会又打开
  useEffect(() => {
    const car = params.get('car'), up = params.get('upload') === '1';
    if (!car && !up) return;
    if (up) setUploadRaw(true);
    if (car) setSel(car);
    const p = new URLSearchParams(params);
    p.delete('car'); p.delete('upload');
    setParams(p, { replace: true });
  }, [params, setParams]);
  const setUpload = (v: boolean) => { setUploadRaw(v); if (!v) setVer((n) => n + 1); };
  const [q, setQ] = useBackState('fleet.q', '');
  // 全部名单：每页 10 辆，翻到哪一页才多读那一页
  const [more, setMore] = useBackState('fleet.more', 1);
  const dq = useDebounced(q.trim());
  const phone = useIsPhone();
  // three small queries instead of the whole roster:
  const dueRows = useCollection<FleetCar>('inspFleet', qFleetDue(NOTIFY_DAYS));
  const flowPlates = [...new Set(insp.filter((i) => stageOf(i) !== 'done' && !renewOnly(i)).map((i) => i.plate))].sort();
  const flow1 = useCollection<FleetCar>(f === 'flow' && flowPlates.length ? 'inspFleet' : null, { where: [['plate', 'in', flowPlates.slice(0, 30)]] });
  const flow2 = useCollection<FleetCar>(f === 'flow' && flowPlates.length > 30 ? 'inspFleet' : null, { where: [['plate', 'in', flowPlates.slice(30, 60)]] });
  const thisYear = Number(today().slice(0, 4));
  const sorter = useSort<FleetCar>('insp-fleet', [
    { k: 'expiry', l: '到期日', v: (c) => c.expiry },
    { k: 'plate', l: '车牌', v: (c) => c.plate },
    { k: 'customer', l: '顾客', v: (c) => c.customer },
    { k: 'model', l: '车型', v: (c) => c.model },
    { k: 'notified', l: '最近通知', v: (c) => (c.notified?.length ? c.notified[c.notified.length - 1].at : ''), dir: 'desc' },
  ]);
  // 按到期的年份 / 月份看（像旧名单每个月一张）；只选月份时用今年。资料库按这个范围读，所以一次只能选一项、不显示笔数
  const lf = useListFilter<FleetCar>('insp-fleet', sorter, [
    { k: 'year', l: '到期年份', single: true, noCount: true, opts: [thisYear - 2, thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => ({ v: String(y), l: `${y} 年` })), test: (c, v) => (c.expiry || '').startsWith(v) },
    { k: 'month', l: '到期月份', single: true, noCount: true, opts: Array.from({ length: 12 }, (_, i) => ({ v: String(i + 1).padStart(2, '0'), l: `${i + 1} 月` })), test: (c, v) => (c.expiry || '').slice(5, 7) === v },
  ], (s) => { if (s.year?.length || s.month?.length) setF('all'); reset(); });
  const year = lf.sel.year?.[0] || '';
  const month = lf.sel.month?.[0] || '';
  const yy = year || (month ? String(thisYear) : '');
  const range = yy ? (month ? [`${yy}-${month}-01`, Number(month) === 12 ? `${Number(yy) + 1}-01-01` : `${yy}-${String(Number(month) + 1).padStart(2, '0')}-01`] : [`${yy}-01-01`, `${Number(yy) + 1}-01-01`]) : null;
  // 全部名单一页一页读时，次序一定要由资料库排：先读前 N 辆再在画面倒过来排，每一页都会是同一批车。
  // 到期日、车牌每辆都有，资料库可以直接排；其他栏位（可能空白、大小写不一）读整份名单排好再分页。
  const sortKey = sorter.sort?.k || 'expiry';
  const dbSort = sortKey === 'expiry' || sortKey === 'plate';
  const loadMode = f === 'all' && !range && !dq && dbSort;
  const allRows = useCollection<FleetCar>(f === 'all' ? 'inspFleet' : null, range ? { where: [['expiry', '>=', range[0]], ['expiry', '<', range[1]]], orderBy: ['expiry', 'asc'], limit: 600 } : dq ? { where: upperPrefix('plate', dq), orderBy: ['plate', 'asc'], limit: FOUND_MAX } : loadMode ? { orderBy: [sortKey, sorter.sort?.dir || 'asc'], limit: 10 * more } : { orderBy: ['expiry', 'asc'] });
  // 全部名单里搜索：资料库只能比对开头，所以车牌、顾客、电话各查一次再合并（以前只查车牌，打顾客名字找不到）
  const byText = f === 'all' && !range && !!dq;
  const custRows = useCollection<FleetCar>(byText ? 'inspFleet' : null, { where: upperPrefix('customer', dq), orderBy: ['customer', 'asc'], limit: FOUND_MAX });
  // 导入的 Excel 不一定是全大写：再查一次「每个字首大写」（Ezen Engineering）
  const titleQ = dq.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
  const custRows2 = useCollection<FleetCar>(byText && titleQ !== dq.toUpperCase() ? 'inspFleet' : null, { where: [['customer', '>=', titleQ], ['customer', '<=', `${titleQ}\uf8ff`]], orderBy: ['customer', 'asc'], limit: FOUND_MAX });
  const phoneRows = useCollection<FleetCar>(byText && /^[\d+]/.test(dq) ? 'inspFleet' : null, { where: [['phone', '>=', dq], ['phone', '<=', `${dq}\uf8ff`]], orderBy: ['phone', 'asc'], limit: FOUND_MAX });
  // 车牌另一种写法（JWA6889 ↔ JWA 6889）、名字中间的字、只打车牌号码（6889）
  const alt = byText ? plateAlt(dq) : '';
  const altRows = useCollection<FleetCar>(alt ? 'inspFleet' : null, { where: upperPrefix('plate', alt), orderBy: ['plate', 'asc'], limit: FOUND_MAX });
  const wq = byText ? qWords(dq, FOUND_MAX) : null;
  const wordRows = useCollection<FleetCar>(wq ? 'inspFleet' : null, wq || {});
  const allFound = byText ? (allRows && custRows ? [...new Map([...allRows, ...custRows, ...(custRows2 || []), ...(phoneRows || []), ...(altRows || []), ...(wordRows || []).filter((c) => includesAny([c.plate, c.customer, c.phone, c.model], dq))].map((c) => [c.id, c])).values()] : null) : allRows;
  // 上传完、加一辆完都重新数一次（不然要等一分钟才更新）
  const [ver, setVer] = useState(0);
  const total = useCount('inspFleet', undefined, ver);
  const cars = f === 'due' ? dueRows : f === 'flow' ? (flowPlates.length ? (flow1 && flow2 ? [...flow1, ...flow2] : null) : []) : allFound;
  const [edit, setEdit] = useState<FleetCar | 'new' | null>(null);
  const [wa, setWa] = useState<FleetCar | null>(null);
  const t0 = today();
  const activeOf = (c: FleetCar) => insp.find((i) => plateKey(i.plate) === c.id && stageOf(i) !== 'done' && !renewOnly(i));
  const all = cars || [];
  const due = dueCars(dueRows || [], insp);
  const inRange = (c: FleetCar) => !range || (c.expiry >= range[0] && c.expiry < range[1]);
  const list = (f === 'due' ? due : f === 'flow' ? all.filter((c) => activeOf(c)) : all).filter((c) => inRange(c) && ((f === 'all' && !range) || includesAny([c.plate, c.customer, c.phone, c.model], q)));
  const sortedList = lf.apply(list);
  const { shown: paged, pager, more: moreBtn, reset: resetPaged } = usePaged(sortedList, 'fleet.page');
  const reset = () => { resetPaged(); setMore(1); };
  // 换排序方式或方向（下拉、箭头、表头都算）就回到第一页
  const sortNow = `${sorter.sort?.k || ''}|${sorter.sort?.dir || ''}`;
  const sortWas = useRef(sortNow);
  useEffect(() => { if (sortWas.current !== sortNow) { sortWas.current = sortNow; reset(); } }, [sortNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = loadMode ? list.slice((more - 1) * 10, more * 10) : paged;
  // 名单数目一分钟才更新一次（刚导入完可能还是旧数字）：这一页读满了就一定还有下一页
  const loadPages = Math.max(more, (allRows?.length || 0) >= 10 * more ? more + 1 : more, Math.ceil((total || 0) / 10));
  // whoever handles inspections (admins and clerks by default) sends the WhatsApp
  const isAdmin = can('inspection.edit');
  const listed = [...shown, ...all].find((c) => c.id === sel);
  const linked = useDoc<FleetCar>(sel && !listed ? `inspFleet/${sel}` : null);
  const selCar = listed || linked || undefined;
  // 打错的资料：从顾客名单删掉这辆车（验车流程里的记录不受影响）；提示里可以撤销
  const removeCar = async (c: FleetCar) => {
    if (!(await confirm({ title: `删除 ${c.plate}？`, body: `从验车顾客名单删除这辆车（${c.customer || '没有顾客名'}）。验车流程里的记录不会删除。`, ok: '删除', danger: true }))) return;
    const { id, ...data } = c;
    await store.remove(`inspFleet/${id}`);
    setSel(null);
    setVer((n) => n + 1);
    toast(`已删除 ${c.plate}`, async () => { await store.set(`inspFleet/${id}`, data); setVer((n) => n + 1); });
  };
  const statusText = (c: FleetCar) => {
    const left = daysBetween(t0, c.expiry);
    const act = activeOf(c);
    const last = c.notified?.length ? c.notified[c.notified.length - 1] : null;
    return act ? `流程中 · ${stageLabel(act)}` : c.cancelledFor && c.cancelledFor === c.expiry ? '这次验车已取消' : last ? `已通知 ${fmtMD(last.at)}` : left <= NOTIFY_DAYS ? (isAdmin ? '待通知' : '等文员 / 管理员通知') : '可提前预约';
  };

  // 加进验车流程，从「预约验车」那一步开始；不管还有多久到期都可以（21 天只是提醒的时间，不是限制）
  const enterFlow = async (c: FleetCar, phone: string, notified: FleetCar['notified'] = []) =>
    store.add('inspections', { plate: c.plate, customer: c.customer, words: inspWords({ ...c, phone }), customerCode: c.customerCode || await customerCodeOf(c.customer), model: c.model || '', phone, expiry: c.expiry, date: '', place: '', result: 'unbooked', stage: 'book', note: '', attempt: 1, history: [], notified, createdAt: now() });
  const sent = (c: FleetCar) => async (kind: string, phone: string) => {
    const mark = { at: now(), by: staff!.name, kind };
    await enterFlow(c, phone, [mark]);
    await store.update(`inspFleet/${c.id}`, { phone, notified: [...(c.notified || []), mark], updatedAt: now() });
    toast(`已通知 ${c.plate}，已加入验车流程（等顾客确认日期）`);
  };
  // 顾客自己来约：不用先发 WhatsApp，直接打开这辆车的流程填日期
  const booking = useRef(false);
  const [busy, setBusy] = useState(false);
  const book = async (c: FleetCar) => {
    if (booking.current) return;
    booking.current = true; setBusy(true);
    try {
      const id = await enterFlow(c, c.phone || '');
      toast(`${c.plate} 已加入验车流程，下一步：记录顾客要的日期`);
      nav(`/inspections/${id}`);
    } catch (e) { toast(friendlyError(e), undefined, 'error'); }
    booking.current = false; setBusy(false);
  };
  const template = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }));
    a.download = '验车顾客名单范本.csv';
    a.click();
  };

  return (
    <>
      <DarkZone label="验车顾客名单" bar={<>
        {switcher}
        <DSeg value={f} onChange={(k) => { setF(k); setMore(1); reset(); }} label="名单筛选" tabs={[{ k: 'due', l: `${NOTIFY_DAYS} 天内到期`, n: due.length, red: true }, { k: 'flow', l: '流程中', n: flowPlates.length }, { k: 'all', l: '全部名单', n: total ?? undefined }]} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="车牌、顾客或电话" />
        {lf.button(cars ? list : null)}
        {can('inspection.edit') && <button className="dbtn wide" type="button" onClick={() => setEdit('new')}>加一辆</button>}
        {loadMode ? !phone && <Pager page={more - 1} pages={loadPages} onChange={(p) => setMore(p + 1)} /> : pager}
        {lf.chips}
      </>}>
      {!cars ? <Loading /> : shown.length === 0 ? (
        <NoMatch q={q.trim()} filtered={lf.filtered} onClear={() => { setQ(''); lf.clear(); setMore(1); reset(); }} text={total === 0 ? '名单还是空的。按上方「从 Excel 导入验车名单」导入车牌和验车到期日。' : range ? '这段时间没有到期的车辆' : f === 'due' ? `没有 ${NOTIFY_DAYS} 天内到期、还没通知的车辆` : '没有符合的车辆'}>
          {total !== 0 && f !== 'all' && <button className="dbtn wide" type="button" onClick={() => { setF('all'); setMore(1); reset(); }}>{q.trim() ? '在全部名单里找' : '看全部名单'}</button>}
        </NoMatch>
      ) : (
        <Rows rows={shown} label="验车顾客名单" onOpen={(c) => setSel(c.id)} sort={sorter.sort} onSort={(k) => { sorter.choose(k); reset(); }} rowLabel={(c) => `${c.plate} ${c.customer || ''}，查看资料`}
          tone={(c) => { const left = daysBetween(t0, c.expiry); return activeOf(c) ? '' : left < 0 ? 'late' : left <= NOTIFY_DAYS ? 'warn' : ''; }}
          cols={[
            { h: '车牌', w: '112px', m: 'main', sk: 'plate', c: (c) => <span className="dplate">{c.plate}</span> },
            { h: '顾客', w: 'minmax(140px, 1.4fr)', m: 'main', cls: 'b', sk: 'customer', c: (c) => c.customer || '—' },
            { h: '车型', w: 'minmax(90px, 0.9fr)', m: 'none', cls: 'k', sk: 'model', c: (c) => c.model || '—' },
            { h: 'WhatsApp', w: 'minmax(110px, 0.9fr)', m: 'none', cls: 'k', c: (c) => c.phone || '—' },
            { h: '到期日', w: '104px', sk: 'expiry', c: (c) => fmtDate(c.expiry) },
            { h: '剩余', w: '112px', m: 'side', sk: 'expiry', c: (c) => { const left = daysBetween(t0, c.expiry); return <b className={`num ${left < 0 ? 'red' : left <= NOTIFY_DAYS && !activeOf(c) ? 'amber-t' : ''}`}>{left < 0 ? `过期 ${-left} 天` : left === 0 ? '今天' : `${left} 天`}</b>; } },
            { h: '状态', w: 'minmax(140px, 1.2fr)', cls: 'k', c: (c) => <span className="col" style={{ gap: 2 }}><span>{statusText(c)}</span>{c.note && <span className="small notranslate" style={{ opacity: 0.75 }}>{c.note}</span>}</span> },
          ]} />
      )}
      {loadMode ? phone && <Pager page={more - 1} pages={loadPages} onChange={(p) => setMore(p + 1)} bottom /> : moreBtn}
      </DarkZone>
      {selCar && (() => {
        const c = selCar;
        const left = daysBetween(t0, c.expiry);
        const act = activeOf(c);
        const open = left <= NOTIFY_DAYS;
        return (
          <Sheet label={`验车名单 ${c.plate}`} badge={c.plate} title={c.customer || '—'} sub={[c.model, c.phone].filter(Boolean).join(' · ') || undefined} onClose={() => setSel(null)}
            chips={<>
              <span className={`dchip ${left < 0 ? 'red' : open && !act ? 'hold' : ''}`}>{left < 0 ? `已过期 ${-left} 天` : left === 0 ? '今天到期' : `还有 ${left} 天到期`}</span>
              <span className="dchip">{statusText(c)}</span>
            </>}
            foot={<>
              {act ? <Link className="btn" to={`/inspections/${act.id}`}>查看验车流程</Link>
                : isAdmin ? <>
                  {/* 快到期的先通知顾客；还早的多半是顾客自己来约，所以预约排前面 */}
                  {open && <button className="btn" type="button" onClick={() => { setSel(null); setWa(c); }}><Icon name="bell" size={16} />WhatsApp 通知顾客</button>}
                  <button className={`btn ${open ? 'ghost' : ''}`} type="button" disabled={busy} onClick={() => book(c)}><Icon name="cal" size={16} />预约验车</button>
                  {!open && <button className="btn ghost" type="button" onClick={() => { setSel(null); setWa(c); }}><Icon name="bell" size={16} />WhatsApp 通知顾客</button>}
                </> : <span className="qnote">由文员 / 管理员通知顾客和预约</span>}
              {can('inspection.edit') && <button className="btn ghost" type="button" onClick={() => { setSel(null); setEdit(c); }}><Icon name="edit" size={16} />修改资料</button>}
              {can('inspection.edit') && <button className="btn ghost danger" type="button" onClick={() => removeCar(c)}><Icon name="trash" size={16} />删除</button>}
            </>}>
            <div>
              <SheetRow k="验车到期">{fmtDate(c.expiry)}</SheetRow>
              <SheetRow k="WhatsApp">{c.phone || '—'}</SheetRow>
              <SheetRow k="车型">{c.model || '—'}</SheetRow>
              {c.note && <SheetRow k="备注"><span className="notranslate">{c.note}</span></SheetRow>}
              <SheetRow k="通知记录">{c.notified?.length ? c.notified.map((n) => `${fmtMD(n.at)} ${n.by || ''}`).join('、') : '还没通知过'}</SheetRow>
              {act && <SheetRow k="验车流程">{stageLabel(act)}</SheetRow>}
              {/* 这辆车怎么进到名单的：这个功能加入前就在名单里的车没有记录 */}
              <SheetRow k="加入名单">{c.added ? [c.added.via, c.added.by, c.added.at && fmtTime(c.added.at)].filter(Boolean).join(' · ') : `没有记录${c.importedAt ? `（${fmtDate(c.importedAt)} 已在名单）` : ''}`}</SheetRow>
              {c.changed && (!c.added || c.changed.at !== c.added.at) && <SheetRow k="最后更新">{[c.changed.via, c.changed.by, fmtTime(c.changed.at)].filter(Boolean).join(' · ')}</SheetRow>}
            </div>
          </Sheet>
        );
      })()}
      {upload && <UploadDialog onClose={() => setUpload(false)} onTemplate={template} />}
      {edit && <EditCar car={edit === 'new' ? null : edit} onClose={() => { setEdit(null); setVer((n) => n + 1); }} />}
      {wa && <WhatsAppDialog i={{ id: '', plate: wa.plate, customer: wa.customer, model: wa.model, phone: wa.phone, expiry: wa.expiry, result: 'unbooked', stage: 'notify', attempt: 1, createdAt: '' }} kind="expiry" onSent={sent(wa)} onClose={() => setWa(null)} />}
    </>
  );
}

function UploadDialog({ onClose, onTemplate }: { onClose: () => void; onTemplate: () => void }) {
  const { toast } = useUi();
  const { staff } = useApp();
  const ref = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  // 导入到第几辆（几十辆要等一会儿，让人看得到进度）
  const [done, setDone] = useState(0);
  const [res, setRes] = useState<{ cars: ParsedCar[]; errors: { row: number; msg: string }[] } | null>(null);
  // only the plates in this file are looked up (1 read each), not the whole roster
  const [known, setKnown] = useState(new Map<string, FleetCar>());
  const pick = async (file?: File) => {
    if (!file) return;
    setName(file.name);
    setBusy(true);
    try {
      // .xlsx 读整本（例如 JAN–DEC 每个月一张）；CSV 只有一张
      const parsed = /\.xlsx$/i.test(file.name) ? bookToCars(await readBook(file)) : rowsToCars(await readSheet(file));
      const found = new Map<string, FleetCar>();
      for (let i = 0; i < parsed.cars.length; i += 50) {
        const got = await Promise.all(parsed.cars.slice(i, i + 50).map((c) => store.get<FleetCar>(`inspFleet/${plateKey(c.plate)}`)));
        got.forEach((g) => { if (g) found.set(g.id, g); });
      }
      setKnown(found);
      setRes(parsed);
    } catch (e) { setRes({ cars: [], errors: [{ row: 0, msg: friendlyError(e, '读不到这个文件') }] }); }
    setBusy(false);
  };
  const fresh = res ? res.cars.filter((c) => !known.has(plateKey(c.plate))) : [];
  const changed = res ? res.cars.filter((c) => { const k = known.get(plateKey(c.plate)); return k && (k.expiry !== c.expiry || (c.customer && k.customer !== c.customer) || (c.phone && k.phone !== c.phone)); }) : [];
  const save = async () => {
    if (!res) return;
    setDone(0);
    const t = now();
    // each customer name in the file is looked up once in the AutoCount index: its code, and its phone for rows without one
    const names = [...new Set(res.cars.map((c) => c.customer.trim()).filter(Boolean))];
    const acc = new Map<string, Customer | null>();
    for (let i = 0; i < names.length; i += 20) {
      const got = await Promise.all(names.slice(i, i + 20).map((n) => findCustomer(n)));
      got.forEach((g, j) => acc.set(names[i + j], g));
    }
    for (const c of res.cars) {
      const id = plateKey(c.plate);
      const old = known.get(id);
      const ac = acc.get(c.customer.trim()) || null;
      // empty cells in the file keep what we already have
      // 旧名单里「WA 07/12」这种通知记录也一起存（已经有的不重复）
      const had = old?.notified || [];
      const notified = [...had, ...(c.notified || []).filter((n) => !had.some((h) => h.at.slice(0, 10) === n.at.slice(0, 10)))];
      await saveFleet(id, { plate: c.plate, customer: c.customer || old?.customer || '', customerCode: ac?.code || old?.customerCode || '', phone: c.phone || old?.phone || customerPhone(ac) || '', model: c.model || old?.model || '', expiry: c.expiry, note: c.note || old?.note || '', notified, updatedAt: t, ...(old ? {} : { importedAt: t }) }, `Excel 导入${name ? `（${name}）` : ''}`, staff?.name || '', old || null);
      setDone((n) => n + 1);
    }
    toast(`已导入 ${res.cars.length} 辆：新增 ${fresh.length}，更新 ${changed.length}`);
    onClose();
  };
  return (
    <Modal title="从 Excel 导入验车名单" sub="Excel（.xlsx）或 CSV。同一车牌再上传会更新到期日，不会重复。" onClose={onClose} wide>
      <div className="sub small col" style={{ gap: 6, padding: 14 }}>
        <b>表头要有：车牌、验车到期日</b>
        <span className="muted">可以另外加：顾客公司、WhatsApp 电话、车型、CONTACT、REMARKS。日期可以写 2026-12-15 或 15/12/2026。</span>
        <span className="muted">公司的「INSPECTION」名单可以直接上传：每个月一张工作表会全部读；同一天到期只写在第一行的，下面几行沿用；CONTACT 写「WA 07/12」的记成那天已通知，其他字当备注。</span>
        <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} type="button" onClick={onTemplate}>下载范本</button>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn" type="button" disabled={busy} onClick={() => ref.current?.click()}><Icon name="plus" />选择文件</button>
        <span className="small muted">{busy ? '读取中…' : name || '还没选文件'}</span>
        <input ref={ref} type="file" data-nodirty hidden accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {res && (
        <>
          <div className="chips">
            <span className="tag green">读到 {res.cars.length} 辆</span>
            <span className="tag">新增 {fresh.length}</span>
            <span className="tag">更新 {changed.length}</span>
            {res.errors.length > 0 && <span className="tag red">{res.errors.length} 行有问题，会跳过</span>}
          </div>
          {res.errors.length > 0 && <div className="sub small col" style={{ gap: 2, padding: 12, maxHeight: 120, overflow: 'auto' }}>{res.errors.map((e, n) => <span key={n} style={{ color: 'var(--red-ink)' }}>{e.row ? `第 ${e.row} 行：` : ''}{e.msg}</span>)}</div>}
          {res.cars.length > 0 && (
            <div style={{ maxHeight: 260, overflow: 'auto' }}>
              <table className="mini">
                <thead><tr><th>车牌</th><th>顾客</th><th>电话</th><th>到期日</th><th>通知 / 备注</th><th /></tr></thead>
                <tbody>{res.cars.slice(0, 200).map((c) => { const k = known.get(plateKey(c.plate)); return <tr key={c.plate}><td><b>{c.plate}</b></td><td>{c.customer || k?.customer || '—'}</td><td className="num">{c.phone || k?.phone || '—'}</td><td className="num">{c.expiry}</td><td className="small">{[c.notified?.length ? `已通知 ${c.notified.map((n) => n.at.slice(5, 10).split('-').reverse().join('/')).join('、')}` : '', c.note].filter(Boolean).join(' · ') || '—'}</td><td className="small muted">{!k ? '新增' : k.expiry !== c.expiry ? `原 ${k.expiry}` : ''}</td></tr>; })}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={busy || !res?.cars.length} busyText={`已导入 ${done}／${res?.cars.length || 0}`} onClick={save}>导入 {res?.cars.length || ''} 辆</ActButton></div>
    </Modal>
  );
}

function EditCar({ car, onClose }: { car: FleetCar | null; onClose: () => void }) {
  const { toast, confirm } = useUi();
  const { role, staff } = useApp();
  const lastAuto = useRef({ v: '' });
  const [f, setF] = useState({ plate: car?.plate || '', customer: car?.customer || '', phone: car?.phone || '', model: car?.model || '', expiry: car?.expiry || '', note: car?.note || '' });
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    const id = plateKey(f.plate);
    const plate = f.plate.trim().toUpperCase();
    if (!car || car.id !== id) {
      // 名单一个车牌一笔：已经有的先问，不要悄悄盖掉别人的资料
      const ex = await store.get<FleetCar>(`inspFleet/${id}`);
      if (ex && !(await confirm({ title: `${plate} 已经在名单里`, body: `${ex.customer || '—'} · ${fmtDate(ex.expiry)}`, ok: '用现在填的更新那一笔', cancel: '回去修改' }))) return;
    }
    // 改了车牌就是新的一笔：记下原来的车牌，免得以后看到「名单里没有的车」不知道从哪来
    const via = !car ? '加一辆' : car.id !== id ? `改车牌（原 ${car.plate}）` : '修改资料';
    await saveFleet(id, { ...f, plate, customerCode: await customerCodeOf(f.customer), updatedAt: now(), ...(car ? {} : { importedAt: now(), notified: [] }), ...(car && car.id !== id ? { notified: car.notified || [], added: { ...(car.added || { via: '没有记录', by: '', at: car.importedAt || '' }) } } : {}) }, via, staff?.name || '', car && car.id === id ? car : car ? null : undefined);
    // 新的存好了才删旧的：中途断网也不会整笔不见
    if (car && car.id !== id) await store.remove(`inspFleet/${car.id}`);
    rememberPhone(f.customer, f.phone, staff?.name || '');
    toast('已保存');
    onClose();
  };
  return (
    <Modal title={car ? `修改 ${car.plate}` : '加一辆到名单'} onClose={onClose}>
      <div className="grid2">
        <div className="field"><label htmlFor="fc-p">车牌 *</label><input id="fc-p" className="input" value={f.plate} onChange={(e) => set('plate', e.target.value)} /></div>
        <div className="field"><label htmlFor="fc-x">验车到期日 *</label><DateInput id="fc-x" value={f.expiry} onChange={(v) => set('expiry', v)} /></div>
        <div className="field"><label htmlFor="fc-c">顾客公司</label><CustomerInput id="fc-c" value={f.customer} onChange={(v) => set('customer', v)} onPick={(c) => setF((x) => ({ ...x, customer: c.name, phone: phoneAfterPick(c, x.phone, lastAuto.current) }))} /></div>
        <div className="field"><label htmlFor="fc-ph">WhatsApp 电话</label><input id="fc-ph" className="input" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></div>
        <div className="field"><label htmlFor="fc-m">车型</label><input id="fc-m" className="input" value={f.model} onChange={(e) => set('model', e.target.value)} /></div>
        <div className="field"><label htmlFor="fc-n">备注</label><input id="fc-n" className="input" value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="例如：顾客自己预约" /></div>
      </div>
      <div className="dlgfoot split">
        {car && role === 'admin' ? <button className="btn ghost" type="button" style={{ color: 'var(--red-ink)' }} onClick={async () => { if (await confirm({ title: `从名单删除 ${car.plate}？`, body: '只是从名单拿掉，已经进行中的验车不受影响。', ok: '删除', danger: true })) { await store.remove(`inspFleet/${car.id}`); toast('已删除'); onClose(); } }}>删除</button> : <span />}
        <div style={{ display: 'flex', gap: 10 }}><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!plateKey(f.plate) || !f.expiry} onClick={save}>保存</ActButton></div>
      </div>
    </Modal>
  );
}
