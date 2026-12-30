/* 仓库：零件资料。零件在本系统自己管理（不从 AutoCount 同步、不记库存）。 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { UomManager } from '../components/UomManager';
import { SpecManager } from '../components/SpecManager';
import { DarkZone, DSearch, DSeg, GlassStat, LimeAdd, NoMatch, PageHero } from '../components/glass';
import { PartForm } from '../components/PartForm';
import { Rows } from '../components/Rows';
import { useListFilter } from '../lib/useListFilter';
import { useSort } from '../lib/useSort';
import { Sheet, SheetRow } from '../components/Sheet';
import { ActButton, Loading, useUi } from '../components/ui';
import { useApp } from '../lib/app';
import { prefix, store, useCollection, useCount, useDoc, type Where } from '../lib/store';
import { qWords, upperPrefix, useDebounced } from '../lib/queries';
import { useBackState } from '../lib/useBackState';
import type { Part } from '../lib/types';
import { fmtTime, includesAny, now } from '../lib/utils';
import { SEED_PARTS, seedPart } from '../lib/seedParts';

type Tab = 'all' | 'pos' | 'none';

export default function Parts() {
  const { positions, can, staff } = useApp();
  const { toast, confirm } = useUi();
  const edit = can('parts.edit');
  const [uomOpen, setUomOpen] = useState(false);
  const [specOpen, setSpecOpen] = useState(false);
  const [tab, setTab] = useBackState<Tab>('parts.tab', 'all');
  const [q, setQ] = useBackState('parts.q', '');
  const [more, setMore] = useBackState('parts.more', 1);
  const [sel, setSel] = useState<string | null>(null);
  const [form, setForm] = useState<Part | 'new' | null>(null);
  // the list is read 50 at a time and searched on the server; the totals are counts, not reads of every part
  const dq = useDebounced(q.trim());
  const posW: Where[] = tab === 'all' ? [] : [['hasPos', '==', tab === 'pos']];
  const byName = useCollection<Part>('parts', dq ? { where: [...posW, ...prefix('nameLower', dq)], orderBy: ['nameLower', 'asc'], limit: 50 * more } : { where: posW, orderBy: ['nameLower', 'asc'], limit: 50 * more });
  const byCode = useCollection<Part>(dq ? 'parts' : null, { where: [...posW, ...upperPrefix('code', dq)], orderBy: ['code', 'asc'], limit: 20 });
  const wq = dq ? qWords(dq, 50) : null;
  const byWord = useCollection<Part>(wq ? 'parts' : null, wq || {});
  const wordHits = (byWord || []).filter((p) => (tab === 'all' || !!p.hasPos === (tab === 'pos')) && includesAny([p.name, p.code], dq));
  const parts = byName && (byCode || !dq) ? [...new Map([...byName, ...(byCode || []), ...wordHits].map((p) => [p.id, p])).values()] : null;
  const nAll = useCount('parts', undefined, byName?.length); // refreshed when the list changes (add, delete, import)
  const nPos = useCount('parts', { where: [['hasPos', '==', true]] }, byName?.length);
  const canMore = !!byName && byName.length >= 50 * more;
  const sorter = useSort<Part>('parts', [
    { k: 'name', l: '零件名称', v: (p) => p.name },
    { k: 'category', l: '分类', v: (p) => p.category },
    { k: 'pos', l: '位置区分', v: (p) => (p.groups || []).length },
    { k: 'unit', l: '单位', v: (p) => p.unit },
    { k: 'code', l: '编号', v: (p) => p.code },
    { k: 'updated', l: '最后修改', v: (p) => p.updatedAt, dir: 'desc' },
  ]);
  const lf = useListFilter<Part>('parts', sorter, []);
  const list = lf.apply(parts || []);
  // 从全局搜索点进来的零件（?part=编号）：不在目前这 50 笔里也打得开
  const picked = useDoc<Part>(sel ? `parts/${sel}` : null);
  const cur = list.find((p) => p.id === sel) || (picked && picked.id === sel ? picked : undefined);
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const id = params.get('part');
    if (!id) return;
    setSel(id);
    const p = new URLSearchParams(params);
    p.delete('part');
    setParams(p, { replace: true }); // 打开就把参数拿掉，按返回才不会又打开
  }, [params, setParams]);
  const posName = (p: Part) => (p.groups || []).map((g) => positions.find((x) => x.id === g)?.name).filter(Boolean).join(' · ');
  const [importing, setImporting] = useState(false);
  const importSeed = async () => {
    setImporting(true);
    try { await Promise.all(SEED_PARTS.map((sp) => store.set(`parts/${sp[0]}`, { ...seedPart(sp), updatedAt: now(), updatedBy: staff!.name }))); } finally { setImporting(false); }
    toast(`已导入 ${SEED_PARTS.length} 项零件，可以再按「+」新增或点开修改`);
  };
  const remove = async (p: Part) => {
    if (!(await confirm({ title: `删除零件「${p.name}」？`, body: '已经加入工作表的零件行不受影响，只是以后不能再选这个零件。', ok: '删除', danger: true }))) return;
    await store.remove(`parts/${p.id}`);
    setSel(null);
    toast(`已删除 ${p.name}`);
  };
  return (
    <>
      <PageHero label="货仓" photo={false}
        title={<>货仓</>}
        sub="零件在工作表里按「加入零件」添加；前后、左右等位置在加入时选择"
        actions={<>
          {edit && <button className="btn ghost" type="button" onClick={() => setUomOpen(true)}>常用单位</button>}
          {edit && <button className="btn ghost" type="button" onClick={() => setSpecOpen(true)}>默认清单规格</button>}
          {can('settings.edit') && <Link className="btn ghost" to="/settings/positions">设定位置区分</Link>}
        </>}
        side={<GlassStat title="零件概况" items={[
          { n: nAll ?? '—', unit: '项', label: '零件', onClick: () => { setTab('all'); setMore(1); }, on: tab === 'all' },
          { n: nPos ?? '—', unit: '项', label: '有位置区分', onClick: () => { setTab('pos'); setMore(1); }, on: tab === 'pos' },
          { n: nAll != null && nPos != null ? nAll - nPos : '—', unit: '项', label: '无位置区分', onClick: () => { setTab('none'); setMore(1); }, on: tab === 'none' },
        ]} />}
      />
      <DarkZone label="零件" bar={<>
        <DSeg value={tab} onChange={(k) => { setTab(k); setMore(1); }} label="零件筛选" tabs={[{ k: 'all', l: '全部', n: nAll ?? undefined }, { k: 'pos', l: '有位置区分' }, { k: 'none', l: '无位置区分' }]} />
        <DSearch value={q} onChange={(v) => { setQ(v); setMore(1); }} placeholder="搜索零件名称或编号" />
        {lf.button(parts)}
        {edit && <LimeAdd onClick={() => setForm('new')} label="新增零件" />}
        {lf.chips}
      </>}>
        {!parts ? <Loading /> : list.length === 0 ? (
          <div className="col" style={{ gap: 12, alignItems: 'flex-start' }}>
            <NoMatch q={dq} filtered={dq ? tab !== 'all' : false} text={<>{dq ? `找不到「${dq}」。` : '还没有零件。'}{edit && ' 按「+」新增零件。'}</>} onClear={() => { setQ(''); setTab('all'); setMore(1); }} />
            {/* first start on the real database: bring in the part names already in use */}
            {edit && !dq && tab === 'all' && nAll === 0 && (
              <button className="btn" type="button" disabled={importing} onClick={importSeed}>{importing ? '导入中…' : `导入现有零件清单（${SEED_PARTS.length} 项）`}</button>
            )}
          </div>
        ) : (
          <Rows rows={list} label="零件" onOpen={(p) => setSel(p.id)} sort={sorter.sort} onSort={sorter.choose} resetKey={`${tab}|${dq}`} rowLabel={(p) => `${p.name}，查看零件`}
            cols={[
              { h: '零件', w: 'minmax(200px, 2fr)', m: 'main', cls: 'b', sk: 'name', c: (p) => p.name },
              { h: '分类', w: 'minmax(120px, 1fr)', cls: 'k', sk: 'category', c: (p) => p.category || '不分类' },
              { h: '位置区分', w: 'minmax(140px, 1.2fr)', sk: 'pos', c: (p) => (posName(p) ? <span className="xmini">{posName(p)}</span> : <span className="kd">—</span>) },
              { h: '单位', w: '70px', m: 'side', cls: 'k', sk: 'unit', c: (p) => p.unit || '—' },
              // 谁最后改过这个零件、什么时候
              { h: '最后修改', w: 'minmax(170px, 1.3fr)', sk: 'updated', c: (p) => (p.updatedAt ? <span className="lastmod"><span>{p.updatedBy || '—'}</span><span className="kd">{fmtTime(p.updatedAt)}</span></span> : <span className="kd">—</span>) },
            ]} />
        )}
        {canMore && <button className="btn ghost" type="button" style={{ alignSelf: 'center' }} onClick={() => setMore(more + 1)}>显示更多零件</button>}
      </DarkZone>
      {cur && (
        <Sheet label={`零件 ${cur.name}`} title={cur.name} sub={cur.code} onClose={() => setSel(null)}
          chips={<><span className="dchip">{cur.category || '不分类'}</span>{posName(cur) && <span className="dchip">{posName(cur)}</span>}</>}
          foot={edit ? <>
            <button className="btn" type="button" onClick={() => setForm(cur)}>修改</button>
            <ActButton className="btn ghost" busyText={null} style={{ color: '#FF8A8F' }} onClick={() => remove(cur)}>删除</ActButton>
          </> : undefined}>
          <div>
            <SheetRow k="编号">{cur.code || '—'}</SheetRow>
            <SheetRow k="单位">{cur.unit || '—'}</SheetRow>
            <SheetRow k="规格">{cur.spec || '—'}</SheetRow>
            <SheetRow k="分类">{cur.category || '不分类'}</SheetRow>
            <SheetRow k="位置区分">{posName(cur) || '无，直接加入'}</SheetRow>
            {cur.updatedAt && <SheetRow k="最后修改">{cur.updatedBy ? `${cur.updatedBy} · ` : ''}{fmtTime(cur.updatedAt)}</SheetRow>}
          </div>
        </Sheet>
      )}
      {form && <PartForm part={form === 'new' ? undefined : form} initialName={form === 'new' ? q.trim() : ''} onClose={() => setForm(null)} onSaved={(p) => setSel(p.id)} />}
      {uomOpen && <UomManager onClose={() => setUomOpen(false)} />}
      {specOpen && <SpecManager onClose={() => setSpecOpen(false)} />}
    </>
  );
}
