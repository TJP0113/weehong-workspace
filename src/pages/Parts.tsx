import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { GlassStat, PageHero } from '../components/glass';
import { Banner, ExpandList, Loading, Stat, Two, useUi } from '../components/ui';
import { useApp } from '../lib/app';
import { DEMO } from '../lib/firebase';
import { callApi } from '../lib/notify';
import { prefix, useCollection, useCount, useDoc, type Where } from '../lib/store';
import { upperPrefix, useDebounced } from '../lib/queries';
import type { Part } from '../lib/types';
import { isLate, isOpen } from '../lib/purchasing';
import { fmtTime, includesAny } from '../lib/utils';
import { OrdersView, useWarehouse } from './WarehouseOrders';

export function useAutoCountStatus() {
  const s = useDoc<{ autocount?: { configured?: boolean; lastRun?: string; lastSuccess?: string; lastError?: string; counts?: Record<string, number> } }>('settings/integrations');
  return s?.autocount;
}

export function AutoCountBanner() {
  const ac = useAutoCountStatus();
  if (!ac || DEMO) return null;
  if (!ac.configured) return <Banner tone="blue" title="AutoCount 还没连接">零件和机械资料要从 AutoCount 同步。请按部署说明设定 AutoCount 连接。</Banner>;
  if (ac.lastError && (!ac.lastSuccess || ac.lastRun! > ac.lastSuccess)) return <Banner tone="amber" title="AutoCount 同步失败">最后成功同步是 {ac.lastSuccess ? fmtTime(ac.lastSuccess) : '从未'}，零件库存可能不是最新。装有 AutoCount 的电脑可能关机了。（{ac.lastError}）</Banner>;
  return null;
}

export default function Parts() {
  const { positions, can } = useApp();
  const { toast } = useUi();
  const ac = useAutoCountStatus();
  const [tab, setTab] = useState<'all' | 'pos' | 'none'>('all');
  const [q, setQ] = useState('');
  const [more, setMore] = useState(1);
  const [syncing, setSyncing] = useState(false);
  const [params, setParams] = useSearchParams();
  // 供应商订货 is the warehouse's front page; the AutoCount parts list is ?view=parts
  const view = params.get('view') === 'parts' ? 'parts' : 'orders';
  // the list is read 50 at a time and searched on the server; the totals are counts, not reads of every part
  const dq = useDebounced(q.trim());
  const posW: Where[] = tab === 'all' ? [] : [['hasPos', '==', tab === 'pos']];
  const byName = useCollection<Part>(view === 'parts' ? 'parts' : null, dq ? { where: [...posW, ...prefix('nameLower', dq)], orderBy: ['nameLower', 'asc'], limit: 50 * more } : { where: posW, orderBy: ['nameLower', 'asc'], limit: 50 * more });
  const byCode = useCollection<Part>(view === 'parts' && dq ? 'parts' : null, { where: [...posW, ...upperPrefix('code', dq)], orderBy: ['code', 'asc'], limit: 20 });
  const parts = byName && byCode ? [...byName, ...byCode.filter((p) => !byName.some((x) => x.id === p.id))] : null;
  const nAll = useCount(view === 'parts' ? 'parts' : null);
  const nPos = useCount(view === 'parts' ? 'parts' : null, { where: [['hasPos', '==', true]] });
  const nZero = useCount(view === 'parts' ? 'parts' : null, { where: [['stock', '==', 0]] });
  const canMore = !!byName && byName.length >= 50 * more;
  const wh = useWarehouse();
  const orders = wh.orders || [];
  const needN = wh.need?.length || 0;
  const list = parts || [];
  const posName = (p: Part) => (p.groups || []).map((g) => positions.find((x) => x.id === g)?.name).filter(Boolean).join(' · ');
  const sync = async () => {
    setSyncing(true);
    try { const r = await callApi('/api/autocount/sync'); toast(`同步完成：${r.parts ?? 0} 项零件`); } catch (e: any) { toast(e.message); }
    setSyncing(false);
  };
  return (
    <>
      <PageHero label="仓库" photo={false}
        kicker={view === 'orders' ? <span className="datechip">待料零件 → 向供应商订货 → 到货入库 → 通知维修员</span> : <span className="datechip">零件全部来自 AutoCount{ac?.lastSuccess ? ` · 最近同步 ${fmtTime(ac.lastSuccess)}` : ''}</span>}
        title={<>仓库</>}
        sub={view === 'orders' ? '工作表在等的零件会自动列在「需要订货」；到货后会改为已领料并通知维修员' : '前后、左右等位置区分在本系统设定，不会改动 AutoCount'}
        actions={<>
          <div className="seg" role="tablist" aria-label="仓库页面">
            <button type="button" role="tab" aria-selected={view === 'orders'} className={view === 'orders' ? 'on' : ''} onClick={() => setParams({}, { replace: true })}>供应商订货{needN > 0 && <span className="segn">{needN}</span>}</button>
            <button type="button" role="tab" aria-selected={view === 'parts'} className={view === 'parts' ? 'on' : ''} onClick={() => setParams({ view: 'parts' }, { replace: true })}>零件</button>
          </div>
          {view === 'parts' && <button className="btn ghost" type="button" disabled={syncing} onClick={sync}><Icon name="sync" />{syncing ? '同步中…' : '立即同步'}</button>}
          {view === 'parts' && can('settings.edit') && <Link className="btn" to="/settings/positions"><Icon name="set" />设定位置区分</Link>}
        </>}
        left={view === 'parts' ? <AutoCountBanner /> : undefined}
        side={view === 'orders' ? <GlassStat title="订货概况" items={[
          { n: needN, unit: '项', label: '需要订货', tone: needN ? 'amber' : undefined },
          { n: orders.filter((o) => o.status === 'draft').length, unit: '单', label: '待下单' },
          { n: orders.filter(isOpen).length, unit: '单', label: '已下单' },
          { n: orders.filter(isLate).length, unit: '单', label: '逾期未到', tone: orders.some(isLate) ? 'red' : undefined },
        ]} /> : <GlassStat title="零件概况" items={[
          { n: nAll ?? '—', unit: '项', label: 'AutoCount 零件', onClick: () => { setTab('all'); setMore(1); }, on: tab === 'all' },
          { n: nPos ?? '—', unit: '项', label: '已设位置', onClick: () => { setTab('pos'); setMore(1); }, on: tab === 'pos' },
          { n: nZero ?? '—', unit: '项', label: '库存为 0', tone: nZero ? 'amber' : undefined },
        ]} />}
      />
      {view === 'orders' ? <OrdersView data={wh} /> : <section className="card tight">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', padding: '10px 10px 14px' }}>
          <div className="seg" role="tablist">
            {(['all', 'pos', 'none'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setMore(1); }}>{{ all: '全部', pos: '有位置区分', none: '无位置区分' }[k]}</button>)}
          </div>
          <label className="searchbox" style={{ maxWidth: 320, height: 40 }}><Icon name="search" /><input value={q} onChange={(e) => { setQ(e.target.value); setMore(1); }} placeholder="搜索零件名称或编号开头" aria-label="搜索零件" /></label>
        </div>
        {!parts ? <Loading /> : (
          <ExpandList rows={list} cols="minmax(0,2fr) minmax(0,1.3fr) minmax(0,0.8fr)" head={['零件', '位置区分', '库存']}
            sheet={(p) => ({ label: `零件 ${p.name}`, badge: p.code, title: p.name, sub: `库存 ${p.stock ?? '—'} ${p.unit || ''}` })}
            summary={(p) => <>
              <Two a={p.name} />
              <span className="ell">{posName(p) ? <span className="tag">{posName(p)}</span> : <span className="muted small">无</span>}</span>
              <span className="num" style={{ fontWeight: 600, color: p.stock === 0 ? 'var(--amber-ink)' : undefined }}>{p.stock ?? '—'} {p.unit}</span>
            </>}
            detail={(p) => <>
              <dl className="dgrid"><div><dt>规格</dt><dd>{p.spec || '—'}</dd></div><div><dt>单位</dt><dd>{p.unit || '—'}</dd></div><div><dt>快速勾选分类</dt><dd>{p.category || '—'}</dd></div><div><dt>同步时间</dt><dd>{fmtTime(p.syncedAt)}</dd></div></dl>
              {can('settings.edit') && <div className="chips"><Link className="btn ghost sm" to="/settings/positions">设定位置区分</Link></div>}
            </>}
          />
        )}
        <p className="small muted" style={{ margin: '14px 16px 2px' }}>零件只能从 AutoCount 同步，不在本系统新增。位置区分只存在本系统，不会改动 AutoCount 资料。</p>
        {canMore && <button className="btn ghost" type="button" style={{ alignSelf: 'center', margin: '10px auto 0' }} onClick={() => setMore(more + 1)}>显示更多零件</button>}
      </section>}
    </>
  );
}
