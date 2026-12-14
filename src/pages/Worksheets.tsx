import { useState } from 'react';
import { t } from '../lib/i18n';
import { urgentFirst } from '../lib/actions';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DarkZone, DSearch, DSeg, FSelect, GlassStat, LimeAdd, PageHero, usePaged } from '../components/glass';
import { useWsSort, WsRows } from '../components/WsRows';
import { Loading } from '../components/ui';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { useCollection, useCount } from '../lib/store';
import { WS_TYPES, wsTypesOf, type Worksheet } from '../lib/types';
import { addDays, daysSince, includesAny, today } from '../lib/utils';
import { DONE_KEEP_DAYS } from '../lib/defaults';

export default function Worksheets() {
  const { can, general } = useApp();
  const [tab, setTab] = useBackState<'open' | 'closed'>('ws.tab', 'open');
  const [q, setQ] = useState('');
  const [typeF, setTypeF] = useState('');
  const openRows = useCollection<Worksheet>('worksheets', { where: [['status', '!=', 'closed']] });
  // 已结案：只列近 3 天结案的（更早的用顶部搜索或顾客页找）
  const closedRows = useCollection<Worksheet>(tab === 'closed' ? 'worksheets' : null, { where: [['status', '==', 'closed'], ['updatedAt', '>=', addDays(today(), -DONE_KEEP_DAYS)]], orderBy: ['updatedAt', 'desc'] });
  const monthClosed = useCount('worksheets', { where: [['status', '==', 'closed'], ['updatedAt', '>=', `${new Date().toISOString().slice(0, 7)}-01`]] });
  const rows = tab === 'open' ? openRows : closedRows;
  const list = (rows || []).filter((w) => (!typeF || wsTypesOf(w).includes(typeF as any)) && includesAny([w.no, w.plate, w.customer, w.model, w.serial], q)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  // system order: urgent ones first
  const ordered = urgentFirst(list);
  const sorter = useWsSort('worksheets');
  const { shown, pager, more: moreBtn, reset } = usePaged(sorter.apply(ordered), 20, '张');
  const month = today().slice(0, 7);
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
        <FSelect label="类型" value={typeF} onChange={(v) => { setTypeF(v); reset(); }} all="全部类型" options={WS_TYPES.map((t) => ({ v: t.key, l: t.label }))} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="搜索车牌、顾客、工作表号" />
        {sorter.pill}
        {can('ws.create') && <LimeAdd to="/worksheets/new" label="新建工作表" />}
        {pager}
      </>}>
        {!rows ? <Loading /> : shown.length === 0 ? <p className="kd" style={{ margin: 0 }}>{tab === 'closed' ? `近 ${DONE_KEEP_DAYS} 天没有结案的工作表` : '没有符合的工作表'}</p> : (
          <><WsRows rows={shown} sort={sorter.sort} onSort={(k) => { sorter.choose(k); reset(); }} />{moreBtn}</>
        )}
        {tab === 'closed' && <p className="kd small" style={{ margin: '12px 0 0' }}>结案超过 {DONE_KEEP_DAYS} 天的工作表不在这里列出，资料都还在：用最上面的搜索（车牌、单号、顾客），或打开顾客页查看。</p>}
      </DarkZone>
    </>
  );
}
