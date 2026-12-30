import { t } from '../lib/i18n';
import { urgentFirst } from '../lib/actions';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DarkZone, DSearch, DSeg, GlassStat, LimeAdd, NoMatch, PageHero, usePaged } from '../components/glass';
import { useListFilter } from '../lib/useListFilter';
import { useWsSort, WsRows } from '../components/WsRows';
import { Loading } from '../components/ui';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { useCollection } from '../lib/store';
import { useMonthClosed } from '../lib/queries';
import { assigneesOf, WS_TYPES, wsTypesOf, type Staff, type Worksheet } from '../lib/types';
import { addDays, daysSince, includesAny, today } from '../lib/utils';
import { DONE_KEEP_DAYS } from '../lib/defaults';

export default function Worksheets() {
  const { can, general, staff, statuses } = useApp();
  const [tab, setTab] = useBackState<'open' | 'closed'>('ws.tab', 'open');
  const [q, setQ] = useBackState('ws.q', '');
  const openRows = useCollection<Worksheet>('worksheets', { where: [['status', '!=', 'closed']] });
  // 已结案：只列近 3 天结案的（更早的用顶部搜索或顾客页找）
  const closedRows = useCollection<Worksheet>(tab === 'closed' ? 'worksheets' : null, { where: [['status', '==', 'closed'], ['updatedAt', '>=', addDays(today(), -DONE_KEEP_DAYS)]], orderBy: ['updatedAt', 'desc'] });
  const monthClosed = useMonthClosed();
  const rows = tab === 'open' ? openRows : closedRows;
  const list = (rows || []).filter((w) => includesAny([w.no, w.plate, w.customer, w.model, w.serial], q)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  // system order: urgent ones first
  const ordered = urgentFirst(list);
  const sorter = useWsSort('worksheets');
  // 维修员：派给我的排第一，其他按名字；没派工的另外一项
  const people = useCollection<Staff>('users', { where: [['active', '==', true]] });
  const ids = [...new Set((rows || []).flatMap((w) => assigneesOf(w)))];
  const nameOf = (id: string) => (people || []).find((p) => p.id === id)?.name || '';
  const mech = [...(staff && ids.includes(staff.id) ? [{ v: staff.id, l: '我' }] : []), ...ids.filter((id) => id !== staff?.id && nameOf(id)).map((id) => ({ v: id, l: nameOf(id) })).sort((a, b) => a.l.localeCompare(b.l))];
  const lf = useListFilter<Worksheet>('worksheets', sorter, [
    { k: 'status', l: '状态', opts: statuses.filter((s) => s.key !== 'closed').map((s) => ({ v: s.key, l: s.label })), test: (w, v) => w.status === v },
    { k: 'type', l: '类型', opts: WS_TYPES.map((x) => ({ v: x.key, l: x.label })), test: (w, v) => wsTypesOf(w).includes(v as any) },
    { k: 'who', l: '维修员', opts: [...mech, { v: '-', l: '未派工' }], test: (w, v) => (v === '-' ? !assigneesOf(w).length : assigneesOf(w).includes(v)) },
    { k: 'flag', l: '标记', opts: [{ v: 'urgent', l: '紧急' }, { v: 'parts', l: '有零件待料' }], test: (w, v) => (v === 'urgent' ? !!w.urgent : !!w.waitingParts) },
  ], () => reset());
  const { shown, pager, more: moreBtn, reset } = usePaged(lf.apply(ordered), 'ws.page');
  const o = openRows || [];
  return (
    <>
      <PageHero label="工作表"
        title={<span translate="no">{t('工作表')}</span>}
        side={<GlassStat title="概况" items={[
          { n: o.length, unit: '张', label: '进行中', onClick: () => { setTab('open'); reset(); }, on: tab === 'open' },
          { n: o.filter((w) => w.waitingParts).length, unit: '张', label: '有零件待料', tone: o.some((w) => w.waitingParts) ? 'amber' : undefined },
          { n: monthClosed ?? '—', unit: '张', label: '本月结案', onClick: () => { setTab('closed'); reset(); }, on: tab === 'closed' },
        ]} />}
      />
      <DarkZone label="工作表列表" bar={<>
        <DSeg value={tab} onChange={(k) => { setTab(k); reset(); }} tabs={[{ k: 'open', l: '进行中', n: o.length }, { k: 'closed', l: `近 ${DONE_KEEP_DAYS} 天结案` }]} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="搜索车牌、顾客、工作表号" />
        {lf.button(rows ? ordered : null)}
        {can('ws.create') && <LimeAdd to="/worksheets/new" label="新建工作表" />}
        {pager}
        {lf.chips}
      </>}>
        {!rows ? <Loading /> : shown.length === 0 ? <NoMatch q={q.trim()} filtered={lf.filtered} onClear={() => { setQ(''); lf.clear(); reset(); }}
          text={(rows.length > 0 && (q.trim() || lf.filtered)) ? (list.length > 0 && tab === 'closed' ? `近 ${DONE_KEEP_DAYS} 天有 ${list.length} 张结案的工作表，但不符合现在的筛选` : '没有符合搜索和筛选的工作表') : tab === 'closed' ? `近 ${DONE_KEEP_DAYS} 天没有结案的工作表` : '没有进行中的工作表'} /> : (
          <><WsRows rows={shown} sort={sorter.sort} onSort={(k) => { sorter.choose(k); reset(); }} />{moreBtn}</>
        )}
        {tab === 'closed' && <p className="kd small" style={{ margin: '12px 0 0' }}>结案超过 {DONE_KEEP_DAYS} 天的工作表不在这里列出，资料都还在：用最上面的搜索（车牌、单号、顾客），或打开顾客页查看。</p>}
      </DarkZone>
    </>
  );
}
