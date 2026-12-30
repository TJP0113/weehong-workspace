import { useState } from 'react';
import { ListInput } from '../../components/ListInput';
import { Icon } from '../../components/Icon';
import { ActButton, Loading, Modal, useUi } from '../../components/ui';
import { now } from '../../lib/utils';
import { useApp } from '../../lib/app';
import { store, useCollection, useCount } from '../../lib/store';
import { qPartsByName, useDebounced } from '../../lib/queries';
import type { Part, PositionGroup } from '../../lib/types';
import { includesAny, uid } from '../../lib/utils';
import { ReadOnlyNote } from './Settings';

export default function Positions() {
  const { positions, general, can, staff } = useApp();
  // 改了位置或分类，也记下是谁改的（仓库列表的「最后修改」）
  const stamp = () => ({ updatedAt: now(), updatedBy: staff!.name });
  const { toast, confirm } = useUi();
  const edit = can('settings.edit');
  const [q, setQ] = useState('');
  // parts that already have positions, or what the search finds — never the whole AutoCount list
  const dq = useDebounced(q.trim());
  const withPos = useCollection<Part>(dq ? null : 'parts', { where: [['hasPos', '==', true]], orderBy: ['nameLower', 'asc'], limit: 200 });
  const found = useCollection<Part>(dq ? 'parts' : null, qPartsByName(dq, 40));
  const parts = dq ? found : withPos;
  const [g, setG] = useState<PositionGroup | null>(null);
  const saveGroups = async (list: PositionGroup[]) => { await store.set('settings/positions', { list }); toast('已保存'); };
  const toggle = async (p: Part, gid: string) => {
    const on = (p.groups || []).includes(gid);
    const groups = on ? (p.groups || []).filter((x) => x !== gid) : [...(p.groups || []), gid];
    const prev = { groups: p.groups || [], hasPos: (p.groups || []).length > 0 };
    await store.update(`parts/${p.id}`, { groups, hasPos: groups.length > 0, ...stamp() });
    toast(`已保存 · ${p.name}`, () => store.update(`parts/${p.id}`, { ...prev, ...stamp() }));
  };
  const setCat = async (p: Part, category: string) => {
    const prev = p.category || '';
    await store.update(`parts/${p.id}`, { category, ...stamp() });
    toast(`已保存 · ${p.name}`, () => store.update(`parts/${p.id}`, { category: prev, ...stamp() }));
  };
  const combos = (p: Part) => {
    let c: string[][] = [[]];
    (p.groups || []).forEach((id) => { const gr = positions.find((x) => x.id === id); if (gr) c = c.flatMap((x) => gr.options.map((o) => [...x, o])); });
    return (p.groups || []).length ? c.map((x) => x.join('')).join('、') : '无需选择';
  };
  const list = parts || [];
  const cols = `minmax(0,1.6fr) repeat(${positions.length}, 72px) minmax(0,1fr)`;
  // on a phone the table scrolls sideways instead of squeezing the part names to one character a line
  const minW = 170 + positions.length * 84 + 150;
  return (
    <>
      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
          <div className="col" style={{ gap: 6 }}><h2>位置选项组</h2><p className="small muted" style={{ margin: 0 }}>零件要区分前后、左右时在这里设定选项组，再到货仓给零件选用。</p></div>
          {edit && <button className="btn" type="button" onClick={() => setG({ id: uid(), name: '', options: [] })}><Icon name="plus" />新增选项组</button>}
        </div>
        {!edit && <ReadOnlyNote />}
        <div className="grid-auto">
          {positions.map((x) => (
            <div key={x.id} className="sub col" style={{ gap: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><b>{x.name}</b>{edit && <button className="iconbtn" type="button" aria-label={`编辑 ${x.name}`} onClick={() => setG(x)}><Icon name="edit" size={14} /></button>}</div>
              <div className="chips">{x.options.map((o) => <span key={o} className="tag">{o}</span>)}</div>
              <span className="small muted">{x.en ? `${x.en} · ` : ''}用于 <GroupCount id={x.id} /> 个零件</span>
            </div>
          ))}
        </div>
      </section>
      <section className="card tight">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, padding: '12px 12px 14px' }}>
          <div className="col" style={{ gap: 6 }}><h2>为零件设定位置和分类</h2><p className="small muted" style={{ margin: 0 }}>勾选后，加入这个零件时就要选位置。分类用于新建工作表的快速勾选。</p></div>
          <label className="searchbox" style={{ maxWidth: 280, height: 40 }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索零件，设定其他零件的位置" aria-label="搜索零件" /></label>
        </div>
        {!parts ? <Loading /> : (
          <div className="xscroll">
            <div className="lhead" style={{ gridTemplateColumns: cols, minWidth: minW }}><span>零件 · 加入时可选</span>{positions.map((x) => <span key={x.id} style={{ textAlign: 'center' }}>{x.name}</span>)}<span>快速勾选分类</span></div>
            {list.map((p) => (
              <div key={p.id} className="lrow" style={{ minWidth: minW, display: 'grid', gridTemplateColumns: cols, gap: 12, alignItems: 'center', padding: '8px 14px' }}>
                <span className="two"><b className="ell">{p.name}</b><span className="ell">{combos(p)}</span></span>
                {positions.map((x) => { const on = (p.groups || []).includes(x.id); return <button key={x.id} type="button" role="checkbox" aria-checked={on} aria-label={`${p.name} ${x.name}`} disabled={!edit} onClick={() => toggle(p, x.id)} className={`check ${on ? 'on' : ''}`} style={{ width: 40, height: 40, borderRadius: 10, justifySelf: 'center', cursor: edit ? 'pointer' : 'default' }}>{on && <Icon name="check" size={14} stroke={3} />}</button>; })}
                <select className="input" style={{ height: 40 }} aria-label={`${p.name} 分类`} disabled={!edit} value={p.category || ''} onChange={(e) => setCat(p, e.target.value)}><option value="">不分类</option>{general.partCategories.map((c) => <option key={c}>{c}</option>)}</select>
              </div>
            ))}
          </div>
        )}
      </section>
      {g && (
        <Modal title={positions.some((x) => x.id === g.id) ? '编辑选项组' : '新增选项组'} onClose={() => setG(null)}>
          <div className="field"><label htmlFor="gn">名称 *</label><input id="gn" className="input" value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} placeholder="例如：内 / 外" /></div>
          <div className="field"><label htmlFor="ge">英文（选填，打印用）</label><input id="ge" className="input" value={g.en || ''} onChange={(e) => setG({ ...g, en: e.target.value })} placeholder="例如：Inner / Outer" /></div>
          <div className="field"><label htmlFor="go">选项（用逗号分开，至少两个）*</label><ListInput id="go" className="input" value={g.options} onChange={(options) => setG({ ...g, options })} placeholder="内，外" /></div>
          <div className="dlgfoot split">
            {positions.some((x) => x.id === g.id) ? <ActButton className="btn ghost danger" busyText={null} onClick={async () => {
              if (!(await confirm({ title: `删除「${g.name}」？`, body: '用这个选项组的零件，加入工作表时不会再问位置；已经在工作表里的零件不变。', ok: '删除', danger: true }))) return;
              const prev = positions;
              await store.set('settings/positions', { list: positions.filter((x) => x.id !== g.id) });
              toast(`已删除 ${g.name}`, () => store.set('settings/positions', { list: prev }));
              setG(null);
            }}>删除这个选项组</ActButton> : <span />}
            <div style={{ display: 'flex', gap: 10 }}><button className="btn ghost" type="button" onClick={() => setG(null)}>取消</button><ActButton className="btn" disabled={!g.name.trim() || g.options.length < 2} onClick={async () => { await saveGroups(positions.some((x) => x.id === g.id) ? positions.map((x) => (x.id === g.id ? g : x)) : [...positions, g]); setG(null); }}>保存</ActButton></div>
          </div>
        </Modal>
      )}
    </>
  );
}

/** How many parts use a position group (a count, not a read of every part). */
function GroupCount({ id }: { id: string }) {
  const n = useCount('parts', { where: [['groups', 'array-contains', id]] });
  return <>{n ?? '…'}</>;
}
