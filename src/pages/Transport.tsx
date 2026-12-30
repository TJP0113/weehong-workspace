import { useEffect, useState } from 'react';
import { DONE_KEEP_DAYS } from '../lib/defaults';
import { t } from '../lib/i18n';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DateInput } from '../components/DateInput';
import { DarkZone, DSeg, GlassStat, LimeAdd, NoMatch, PageHero } from '../components/glass';
import { Dot, Rows } from '../components/Rows';
import { useListFilter } from '../lib/useListFilter';
import { useSort } from '../lib/useSort';
import { Sheet } from '../components/Sheet';
import { ActButton, Loading, Missing, Modal, useUi } from '../components/ui';
import { nextNo } from '../lib/actions';
import { tr } from '../lib/autoTranslate';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { notifyT } from '../lib/notify';
import { store, useCollection, useDoc } from '../lib/store';
import type { Staff, Tone, Trip, TripStop } from '../lib/types';
import { addDays, daysFrom, fmtMD, fmtTime, fmtWeekday, mapsDirUrl, now, today } from '../lib/utils';

const ST: Record<Trip['status'], [string, Tone]> = { planned: ['待出发', 'grey'], active: ['进行中', 'blue'], done: ['已完成', 'green'], cancelled: ['已取消', 'grey'] };
/** 还要去的行程（不算已完成、已取消） */
const live = (x: Trip) => x.status === 'planned' || x.status === 'active';
const KINDS = ['取货', '送货', '交机', '换机', '回收机械', '现场保养', '送验车', '其他'];

export default function Transport() {
  const { general, can, staff } = useApp();
  const { toast, confirm } = useUi();
  const [params, setParams] = useSearchParams();
  const t0 = today();
  const [tab, setTab] = useBackState<'week' | 'today' | 'done'>('trip.tab', 'week');
  const trips = useCollection<Trip>('trips', tab === 'done' ? { where: [['status', 'in', ['done', 'cancelled']], ['date', '>=', addDays(t0, -DONE_KEEP_DAYS)]], orderBy: ['date', 'desc'] } : { where: [['date', '>=', tab === 'today' ? t0 : addDays(t0, -1)], ['date', '<=', tab === 'today' ? t0 : addDays(t0, 7)]] });
  // 过了日期还没完成的也要看得到（只查还没完成的，不用另外的索引）
  const openTrips = useCollection<Trip>(tab === 'done' ? null : 'trips', { where: [['status', 'in', ['planned', 'active']]] });
  const [sel, setSel] = useState<string | null>(null);
  // 从首页、搜索、日历或通知点进来的那一趟：不在目前这个分页里也要打得开
  const picked = useDoc<Trip>(sel ? `trips/${sel}` : null);
  const [newTrip, setNewTrip] = useState<TripStop | null | false>(false);
  const [addStop, setAddStop] = useState(false);
  const [editTrip, setEditTrip] = useState(false);
  const [editStop, setEditStop] = useState<number | null>(null);

  useEffect(() => {
    if (params.get('new')) {
      setNewTrip({ kind: params.get('new') || '其他', place: params.get('place') || '', address: params.get('address') || '', task: params.get('task') || '', contact: '' });
      setParams({}, { replace: true });
    } else if (params.get('trip')) {
      setSel(params.get('trip'));
      setParams({}, { replace: true }); // 打开就把参数拿掉，按返回才不会又打开
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const overdue = (x: Trip) => live(x) && x.date < t0;
  const all = tab === 'done' ? trips || [] : [...new Map([...(trips || []), ...(openTrips || []).filter(overdue)].map((x) => [x.id, x])).values()];
  const list = all.filter((x) => tab === 'done' || live(x)).sort((a, b) => (a.date + (a.time || '') > b.date + (b.time || '') ? 1 : -1));
  const sorter = useSort<Trip>('trips', [
    { k: 'date', l: '日期', v: (x) => `${x.date} ${x.time || ''}` },
    { k: 'title', l: '行程', v: (x) => x.title },
    { k: 'status', l: '状态', v: (x) => ({ planned: 0, active: 1, done: 2, cancelled: 3 } as Record<string, number>)[x.status] },
    { k: 'driver', l: '负责员工', v: (x) => x.driverName },
    { k: 'vehicle', l: '车辆', v: (x) => x.vehicle },
  ]);
  const lf = useListFilter<Trip>('trips', sorter, [
    { k: 'status', l: '状态', opts: Object.entries(ST).map(([v, [l]]) => ({ v, l })), test: (x, v) => x.status === v },
  ]);
  const cur = list.find((x) => x.id === sel) || (picked && picked.id === sel ? picked : undefined);
  const edit = can('transport.edit');
  const save = (stops: TripStop[]) => store.update(`trips/${cur!.id}`, { stops });
  const move = (i: number, d: number) => {
    const s = [...cur!.stops];
    const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j], s[i]];
    save(s);
  };
  const isDriver = cur && cur.driver === staff!.id;
  // 取消行程：不删资料，状态改成「已取消」；已经指派的员工会收到通知
  const cancelTrip = async (x: Trip) => {
    if (!(await confirm({ title: `取消行程 ${x.no}？`, body: x.driverName ? `行程会从清单和日历拿掉，并通知 ${x.driverName} 不用去。` : '行程会从清单和日历拿掉。', ok: '取消行程', cancel: '不取消', danger: true }))) return;
    await store.update(`trips/${x.id}`, { status: 'cancelled', cancelled: { by: staff!.name, at: now() } });
    if (x.driver && x.driver !== staff!.id) await notifyT(x.driver, 'trip.cancel', { 行程号: x.no, 行程标题: x.title, 日期: fmtMD(x.date), 时间: x.time }, `/transport?trip=${x.id}`, 'amber', 'trip');
    setSel(null);
    toast(`已取消行程 ${x.no}`, () => restoreTrip(x, x.status));
  };
  const restoreTrip = async (x: Trip, status: Trip['status']) => {
    await store.update(`trips/${x.id}`, { status, cancelled: null });
    if (x.driver && x.driver !== staff!.id) await notifyT(x.driver, 'trip.resend', { 行程号: x.no, 行程标题: x.title, 日期: fmtMD(x.date), 时间: x.time, 地点数: x.stops.length }, `/transport?trip=${x.id}`, 'blue', 'trip');
  };

  return (
    <>
      <PageHero label="交通运输"
        title={<span translate="no">{t('运输')}</span>}
        sub="安排员工去多个地点取货、送货、交机或现场保养，按顺序用 Google Maps 导航"
        side={<GlassStat title={tab === 'done' ? '已完成行程' : tab === 'today' ? '今天' : '接下来 7 天'} items={[
          { n: list.filter((x) => x.status !== 'cancelled').length, unit: '趟', label: '行程' },
          { n: list.filter((x) => x.status === 'active').length, unit: '趟', label: '进行中' },
          { n: list.filter((x) => x.date === t0).length, unit: '趟', label: '今天' },
          { n: list.reduce((a, x) => a + x.stops.length, 0), label: '要去的地点' },
        ]} />}
      />
      <DarkZone label="行程" bar={<>
        <DSeg value={tab} onChange={(k) => { setTab(k); setSel(null); }} tabs={[{ k: 'week', l: '接下来 7 天' }, { k: 'today', l: '今天' }, { k: 'done', l: `近 ${DONE_KEEP_DAYS} 天完成` }]} />
        {lf.button(trips ? list : null)}
        {edit && <LimeAdd onClick={() => setNewTrip(null)} label="新增行程" />}
        {lf.chips}
      </>}>
        {!trips ? <Loading /> : lf.apply(list).length === 0 ? (
          <NoMatch filtered={lf.filtered} onClear={lf.clear} text={lf.filtered ? '没有符合的行程' : tab === 'done' ? `近 ${DONE_KEEP_DAYS} 天没有完成的行程` : edit ? '没有行程。按「新增行程」安排员工去取货或送货。' : '没有行程'} />
        ) : (
          <Rows rows={lf.apply(list)} label="行程" onOpen={(x) => setSel(x.id)} sort={sorter.sort} onSort={sorter.choose} tone={(x) => (live(x) ? '' : 'dim')} rowLabel={(x) => `${x.no} ${x.title}，查看路线`}
            cols={[
              { h: '日期', w: '168px', m: 'side', cls: 'k', sk: 'date', c: (x) => <>{fmtMD(x.date)} <span>{x.date === t0 ? '今天' : fmtWeekday(x.date)}</span>{x.time ? ` ${x.time}` : ''}{overdue(x) && <> <span className="late">已过期 {-daysFrom(x.date)} 天</span></>}</> },
              { h: '行程', w: 'minmax(180px, 1.8fr)', m: 'main', cls: 'b wrap2 notranslate', sk: 'title', c: (x) => x.title },
              { h: '状态', w: 'minmax(90px, 0.7fr)', sk: 'status', c: (x) => <Dot tone={ST[x.status][1]}>{ST[x.status][0]}</Dot> },
              { h: '负责员工', w: 'minmax(90px, 0.8fr)', cls: 'k', sk: 'driver', c: (x) => x.driverName || '未指派' },
              { h: '车辆', w: 'minmax(90px, 0.8fr)', m: 'none', cls: 'k', sk: 'vehicle', c: (x) => x.vehicle || '—' },
              { h: '地点', w: 'minmax(80px, 0.6fr)', cls: 'k', c: (x) => `${x.stops.filter((st) => st.done).length}/${x.stops.length} 个地点` },
            ]} />
        )}
      </DarkZone>

      {cur && (
        <Sheet label={`行程 ${cur.no}`} badge={cur.no} title={<span className="notranslate">{cur.title}</span>} sub={<>{fmtMD(cur.date)} <span>{fmtWeekday(cur.date)}</span>{cur.time ? <> · <span>{cur.time} 出发</span></> : ''}</>} onClose={() => setSel(null)}
          chips={<>{overdue(cur) && <span className="dchip late">已过期 {-daysFrom(cur.date)} 天</span>}<span className="dchip">{ST[cur.status][0]}</span><span className="dchip">{cur.driverName || '未指派'}</span>{cur.vehicle && <span className="dchip">{cur.vehicle}</span>}</>}
          foot={<>
            <a className="btn" href={mapsDirUrl(general.depotAddress, cur.stops.filter((st) => !st.done).map((st) => st.address))} target="_blank" rel="noreferrer"><Icon name="ext" />Google Maps 路线</a>
            {(isDriver || edit) && cur.status === 'planned' && <ActButton className="btn ghost" onClick={() => store.update(`trips/${cur.id}`, { status: 'active' })}>出发</ActButton>}
            {(isDriver || edit) && cur.status === 'active' && <ActButton className="btn ghost" onClick={async () => { await store.update(`trips/${cur.id}`, { status: 'done' }); toast('行程已完成', () => store.update(`trips/${cur.id}`, { status: 'active' })); }}>整趟完成</ActButton>}
            {edit && live(cur) && cur.driver && <ActButton className="btn ghost" busyText="发送中…" onClick={async () => { await notifyT(cur.driver!, 'trip.resend', { 行程号: cur.no, 行程标题: cur.title, 日期: fmtMD(cur.date), 时间: cur.time, 地点数: cur.stops.length }, `/transport?trip=${cur.id}`, 'blue', 'trip'); toast(`已发送给 ${cur.driverName}`); }}>发送给 {cur.driverName}</ActButton>}
            {edit && cur.status === 'cancelled' && <ActButton className="btn ghost" onClick={async () => { await restoreTrip(cur, 'planned'); toast(`已恢复行程 ${cur.no}`); }}>恢复行程</ActButton>}
          </>}>
          <div className="qsec">
            <h3>路线 · {cur.stops.length} 个地点 · 从 {general.depotAddress} 出发</h3>
            <ol className="qstops">
              {cur.stops.map((st, i) => (
                <li key={i} className={st.done ? 'done' : ''}>
                  <span className="qn">{st.done ? <Icon name="check" size={14} stroke={3} /> : i + 1}</span>
                  <div className="col" style={{ flex: 1, gap: 4, minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}><span className="tag">{st.kind}</span><b className="notranslate">{st.place}</b></div>
                    {st.task && <span className="small notranslate">{st.task}</span>}
                    <span className="small muted notranslate">{st.address}{st.contact ? ` · ${st.contact}` : ''}</span>
                    {(isDriver || edit) && live(cur) && <ActButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }} busyText={null} onClick={() => save(cur.stops.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}>{st.done ? '改回未完成' : '这一站完成'}</ActButton>}
                  </div>
                  {edit && live(cur) && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, auto)', gap: 4, alignSelf: 'flex-start' }}>
                      <button className="iconbtn sm" type="button" aria-label={`修改 ${st.place}`} onClick={() => setEditStop(i)}><Icon name="edit" /></button>
                      <button className="iconbtn sm" type="button" aria-label={`上移 ${st.place}`} onClick={() => move(i, -1)}><Icon name="up" /></button>
                      <button className="iconbtn sm" type="button" aria-label={`下移 ${st.place}`} onClick={() => move(i, 1)}><Icon name="down" /></button>
                      <button className="iconbtn sm" type="button" aria-label={`移除 ${st.place}`} onClick={() => { const prev = cur.stops; save(cur.stops.filter((_, j) => j !== i)); toast(`已移除 ${st.place}`, () => save(prev)); }}><Icon name="trash" /></button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {edit && live(cur) && <button className="btn ghost" style={{ borderStyle: 'dashed' }} type="button" onClick={() => setAddStop(true)}><Icon name="plus" />新增地点</button>}
            {edit && live(cur) && <div className="chips">
              <button className="btn ghost" type="button" onClick={() => setEditTrip(true)}><Icon name="edit" size={16} />修改行程</button>
              <ActButton className="btn ghost danger" busyText={null} onClick={() => cancelTrip(cur)}>取消行程</ActButton>
            </div>}
            {cur.stops.length > 9 && <span className="small" style={{ color: '#FFD27A' }}>Google Maps 一次最多导航 9 个中途地点，超过的请分成两趟。</span>}
            {edit && live(cur) && cur.stops.length > 1 && <span className="qnote">用箭头调整顺序，Google Maps 会按这个顺序导航。</span>}
            {live(cur) && <span className="qnote">行程会自动加入 Google 日历。</span>}
            {cur.cancelled && <span className="qnote">{`${cur.cancelled.by} 在 ${fmtTime(cur.cancelled.at)} 取消了这趟行程`}</span>}
          </div>
        </Sheet>
      )}
      {newTrip !== false && <TripDialog first={newTrip} onClose={() => setNewTrip(false)} onCreated={(id) => { setTab('week'); setSel(id); }} />}
      {editTrip && cur && <TripDialog trip={cur} first={null} onClose={() => setEditTrip(false)} onCreated={() => undefined} />}
      {addStop && cur && <StopDialog onClose={() => setAddStop(false)} onSave={(s) => save([...cur.stops, s])} />}
      {editStop !== null && cur?.stops[editStop] && <StopDialog stop={cur.stops[editStop]} onClose={() => setEditStop(null)} onSave={(s) => save(cur.stops.map((x, j) => (j === editStop ? { ...x, ...s } : x)))} />}
    </>
  );
}

function StopFields({ s, set, need }: { s: TripStop; set: (s: TripStop) => void; need?: boolean }) {
  return (
    <div className="grid2">
      <div className="field" style={{ gridColumn: '1 / -1' }}><span className="lbl">类型</span><div className="chips">{KINDS.map((k) => <button key={k} type="button" className={`choice ${s.kind === k ? 'on' : ''}`} aria-pressed={s.kind === k} onClick={() => set({ ...s, kind: k })}>{k}</button>)}</div></div>
      <div className="field"><label htmlFor="s-p">地点名称{need ? ' *' : ''}</label><input id="s-p" className="input" value={s.place} onChange={(e) => set({ ...s, place: e.target.value })} placeholder="例如：大成机械" /></div>
      <div className="field"><label htmlFor="s-a">地址（Google Maps 用）{need ? ' *' : ''}</label><input id="s-a" className="input" value={s.address} onChange={(e) => set({ ...s, address: e.target.value })} placeholder="例如：Skudai, Johor" /></div>
      <div className="field"><label htmlFor="s-t">要做什么</label><input id="s-t" className="input" value={s.task || ''} onChange={(e) => set({ ...s, task: e.target.value })} /></div>
      <div className="field"><label htmlFor="s-c">联络人 / 电话</label><input id="s-c" className="input" value={s.contact || ''} onChange={(e) => set({ ...s, contact: e.target.value })} /></div>
    </div>
  );
}

function StopDialog({ stop, onClose, onSave }: { /** 有就是修改这个地点 */ stop?: TripStop; onClose: () => void; onSave: (s: TripStop) => Promise<unknown> }) {
  const [s, set] = useState<TripStop>(stop || { kind: '取货', place: '', address: '', task: '', contact: '' });
  return (
    <Modal title={stop ? '修改地点' : '新增地点'} onClose={onClose} wide>
      <StopFields s={s} set={set} need />
      <div className="dlgfoot"><Missing list={[!s.place.trim() && '地点名称', !s.address.trim() && '地址'].filter(Boolean) as string[]} /><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!s.place.trim() || !s.address.trim()} onClick={async () => { await onSave(s); onClose(); }}>{stop ? '保存' : '加入路线'}</ActButton></div>
    </Modal>
  );
}

function TripDialog({ trip, first, onClose, onCreated }: { /** 有就是修改这趟行程 */ trip?: Trip; first: TripStop | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { general, staff } = useApp();
  const { toast } = useUi();
  const users = useCollection<Staff>('users', { where: [['active', '==', true]] });
  const [f, setF] = useState(trip ? { date: trip.date, time: trip.time || '', title: trip.title, driver: trip.driver || '', vehicle: trip.vehicle || '' } : { date: today(), time: '09:00', title: first ? `${tr(first.kind)} · ${first.place}` : '', driver: '', vehicle: general.vehicles[0] || '' });
  const [stop, setStop] = useState<TripStop>(first ? { ...first, task: tr(first.task || '') } : { kind: '取货', place: '', address: '', task: '', contact: '' });
  const save = async () => {
    const d = users?.find((u) => u.id === f.driver);
    if (trip) {
      const who = f.driver === (trip.driver || '') ? { driver: trip.driver || null, driverName: trip.driverName || null } : { driver: d?.id || null, driverName: d?.name || null };
      await store.update(`trips/${trip.id}`, { ...f, ...who });
      const v = { 行程号: trip.no, 行程标题: f.title, 日期: fmtMD(f.date), 时间: f.time, 地点数: trip.stops.length };
      const moved = who.driver !== (trip.driver || null);
      const changed = f.date !== trip.date || f.time !== (trip.time || '') || f.title !== trip.title || f.vehicle !== (trip.vehicle || '');
      // 换了人：新的收到「新行程」，原本的收到「不用去了」；没换人就通知有更改
      if (moved && trip.driver && trip.driver !== staff!.id) await notifyT(trip.driver, 'trip.cancel', { 行程号: trip.no, 行程标题: trip.title, 日期: fmtMD(trip.date), 时间: trip.time }, '/transport', 'amber', 'trip');
      if (who.driver && (moved || changed) && who.driver !== staff!.id) await notifyT(who.driver, moved ? 'trip.new' : 'trip.edit', v, `/transport?trip=${trip.id}`, 'blue', 'trip');
      toast(who.driver && (moved || changed) && who.driver !== staff!.id ? `已保存，已通知 ${who.driverName}` : '已保存');
      onClose();
      return;
    }
    const no = await nextNo('T');
    const id = await store.add('trips', { no, ...f, driver: d?.id || null, driverName: d?.name || null, status: 'planned', stops: stop.place ? [stop] : [], createdAt: now() });
    if (d) await notifyT(d.id, 'trip.new', { 行程号: no, 行程标题: f.title, 日期: fmtMD(f.date), 时间: f.time, 地点数: stop.place ? 1 : 0 }, `/transport?trip=${id}`, 'blue', 'trip');
    toast(d ? `已建立行程，已通知 ${d.name}` : '已建立行程');
    onCreated(id);
    onClose();
  };
  return (
    <Modal title={trip ? `修改行程 ${trip.no}` : '新增行程'} sub={trip ? undefined : '之后可以再加更多地点'} onClose={onClose} wide>
      <div className="grid2">
        <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="t-t">行程名称 *</label><input id="t-t" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="例如：取零件 + 士乃现场保养" /></div>
        <div className="field"><label htmlFor="t-d">日期 *</label><DateInput id="t-d" value={f.date} onChange={(v) => setF({ ...f, date: v })} /></div>
        <div className="field"><label htmlFor="t-h">出发时间</label><input id="t-h" type="time" className="input" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
        <div className="field"><label htmlFor="t-dr">负责员工</label><select id="t-dr" className="input" value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })}><option value="">稍后指派</option>{trip?.driver && !(users || []).some((u) => u.id === trip.driver) && <option value={trip.driver}>{trip.driverName}</option>}{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div className="field"><label htmlFor="t-v">车辆</label>{general.vehicles.length ? <select id="t-v" className="input" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })}>{[...new Set([...(trip ? [f.vehicle] : []), ...general.vehicles])].map((v) => <option key={v} value={v}>{v || '—'}</option>)}</select> : <input id="t-v" className="input" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} placeholder="可在“设置 · 公司资料”加入车辆" />}</div>
      </div>
      {!trip && <><h3>第一个地点</h3>
      <StopFields s={stop} set={setStop} /></>}
      <div className="dlgfoot"><Missing list={[!f.title.trim() && '行程名称', !f.date && '日期'].filter(Boolean) as string[]} /><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!f.title.trim() || !f.date} onClick={save}>{trip ? '保存' : '建立行程'}</ActButton></div>
    </Modal>
  );
}
