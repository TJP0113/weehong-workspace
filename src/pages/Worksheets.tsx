import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DarkZone, DSearch, DSeg, FSelect, GlassStat, LimeAdd, PageHero, usePaged } from '../components/glass';
import { WsRows } from '../components/WsRows';
import { Loading } from '../components/ui';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { useCollection, useCount } from '../lib/store';
import { WS_TYPES, wsTypesOf, type Worksheet } from '../lib/types';
import { daysSince, includesAny, today } from '../lib/utils';

export default function Worksheets() {
  const { can, general } = useApp();
  const [tab, setTab] = useBackState<'open' | 'closed'>('ws.tab', 'open');
  const [q, setQ] = useState('');
  const [typeF, setTypeF] = useState('');
  const openRows = useCollection<Worksheet>('worksheets', { where: [['status', '!=', 'closed']] });
  // closed worksheets: only read when that tab is open, newest 48 first (older ones via 显示更多 or search)
  const [more, setMore] = useState(1);
  const closedRows = useCollection<Worksheet>(tab === 'closed' ? 'worksheets' : null, { where: [['status', '==', 'closed']], orderBy: ['updatedAt', 'desc'], limit: 48 * more });
  const monthClosed = useCount('worksheets', { where: [['status', '==', 'closed'], ['updatedAt', '>=', `${new Date().toISOString().slice(0, 7)}-01`]] });
  const rows = tab === 'open' ? openRows : closedRows;
  const list = (rows || []).filter((w) => (!typeF || wsTypesOf(w).includes(typeF as any)) && includesAny([w.no, w.plate, w.customer, w.model, w.serial], q)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const { shown, pager, reset } = usePaged(list, 20);
  const isLate = (w: Worksheet) => w.status !== 'closed' && daysSince(w.statusSince) > general.overdueDays;
  const month = today().slice(0, 7);
  const o = openRows || [];
  return (
    <>
      <PageHero label="工作表"
        kicker={<span className="datechip">点一行查看进度和下一步</span>}
        title={<>全部<br />工作表</>}
        actions={can('ws.create') && <Link className="btn" to="/worksheets/new"><Icon name="plus" />新建工作表</Link>}
        side={<GlassStat title="概况" items={[
          { n: o.length, unit: '张', label: '进行中', onClick: () => { setTab('open'); reset(); }, on: tab === 'open' },
          { n: o.filter((w) => w.waitingParts).length, unit: '张', label: '有零件待料', tone: o.some((w) => w.waitingParts) ? 'amber' : undefined },
          { n: o.filter(isLate).length, unit: '张', label: '超时', tone: o.some(isLate) ? 'red' : undefined },
          { n: monthClosed ?? '—', unit: '张', label: '本月结案', onClick: () => { setTab('closed'); reset(); }, on: tab === 'closed' },
        ]} />}
      />
      <DarkZone label="工作表列表" bar={<>
        <DSeg value={tab} onChange={(k) => { setTab(k); reset(); }} tabs={[{ k: 'open', l: '进行中', n: o.length }, { k: 'closed', l: '已结案' }]} />
        <FSelect label="类型" value={typeF} onChange={(v) => { setTypeF(v); reset(); }} all="全部类型" options={WS_TYPES.map((t) => ({ v: t.key, l: t.label }))} />
        <DSearch value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="搜索车牌、顾客、工作表号" />
        {can('ws.create') && <LimeAdd to="/worksheets/new" label="新建工作表" />}
        {pager}
        {tab === 'closed' && (closedRows?.length || 0) >= 48 * more && <button className="dbtn wide" type="button" onClick={() => setMore(more + 1)}>读取更早的</button>}
      </>}>
        {!rows ? <Loading /> : shown.length === 0 ? <p className="kd" style={{ margin: 0 }}>没有符合的工作表</p> : (
          <WsRows rows={shown} isLate={isLate} />
        )}
      </DarkZone>
    </>
  );
}
