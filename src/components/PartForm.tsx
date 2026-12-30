/* Add or edit a part. Parts are kept in this system (not synced from AutoCount). */
import { useState } from 'react';
import { searchWords } from '../lib/searchWords';
import { useApp } from '../lib/app';
import { friendlyError } from '../lib/friendlyError';
import { store } from '../lib/store';
import type { Part } from '../lib/types';
import { now } from '../lib/utils';
import { Icon } from './Icon';
import { UomInput } from './UomInput';
import { catKey, TPL_CATEGORIES } from '../lib/partTemplates';
import { Modal, useUi } from './ui';

const safeId = (s: string) => s.trim().replace(/[\/\s]+/g, '-');

/** Saves a part and returns it (with its id). A part without a code gets one made up, P-xxxx. */
export async function savePart(p: Partial<Part> & { name: string }, by: string, id?: string): Promise<Part> {
  const name = p.name.trim();
  const groups = p.groups || [];
  const data = {
    name, nameLower: name.toLowerCase(), words: searchWords(name, p.code), code: (p.code || '').trim(), spec: (p.spec || '').trim(), unit: (p.unit || '').trim(),
    category: p.category || '', groups, hasPos: groups.length > 0, updatedAt: now(), updatedBy: by,
  };
  if (id) {
    // 改编号：文件编号不变（旧工作表的连结不会断），只检查新编号没有别的零件在用
    if (data.code && safeId(data.code) !== id && (await store.get(`parts/${safeId(data.code)}`))) throw new Error(`编号 ${data.code} 已经有零件在用`);
    if (!data.code) data.code = id; // 清空了就用回自动编号
    await store.update(`parts/${id}`, data);
    return { ...data, id } as Part;
  }
  const newId = data.code ? safeId(data.code) : `P-${Date.now().toString(36).toUpperCase()}`;
  if (data.code && (await store.get(`parts/${newId}`))) throw new Error(`编号 ${data.code} 已经有零件在用`);
  const row = { ...data, code: data.code || newId };
  await store.set(`parts/${newId}`, row);
  return { ...row, id: newId } as Part;
}

export function PartForm({ part, initialName = '', onClose, onSaved }: { part?: Part; initialName?: string; onClose: () => void; onSaved?: (p: Part) => void }) {
  const { general, positions, staff } = useApp();
  const { toast } = useUi();
  const [f, setF] = useState<Partial<Part>>(part ? { ...part } : { name: initialName, category: '', groups: [] });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof Part, v: unknown) => setF({ ...f, [k]: v });
  const groups = f.groups || [];
  // 分类就是默认清单的组：选了分类，这个零件会出现在对应工作表类型的「默认清单」里
  const extra = [...general.partCategories, ...(f.category ? [f.category] : [])].filter((c) => !TPL_CATEGORIES.includes(catKey(c)));
  const cats = [...TPL_CATEGORIES, ...new Set(extra)];
  const isCat = (c: string) => catKey(f.category) === catKey(c);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const saved = await savePart({ ...f, name: f.name || '' }, staff!.name, part?.id);
      toast(part ? `已修改 ${saved.name}` : `已新增零件 ${saved.name}`);
      onSaved?.(saved);
      onClose();
    } catch (e) { setErr(friendlyError(e)); }
    setBusy(false);
  };
  return (
    <Modal title={part ? '修改零件' : '新增零件'} sub="零件资料只在本系统，不会改动 AutoCount" onClose={onClose}>
      <div className="field"><label htmlFor="pf-name">零件名称 *</label><input id="pf-name" className="input" autoFocus value={f.name || ''} onChange={(e) => set('name', e.target.value)} placeholder="例如：Brake Shoes / Disc Pad" /></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <div className="field"><label htmlFor="pf-code">零件编号（选填）</label><input id="pf-code" className="input" value={f.code || ''} onChange={(e) => set('code', e.target.value)} placeholder="不填会自动编号" /></div>
        <div className="field"><label htmlFor="pf-unit">单位</label><UomInput id="pf-unit" value={f.unit || ''} onChange={(v) => set('unit', v)} label="单位" /></div>
      </div>
      <div className="field"><label htmlFor="pf-spec">规格（选填）</label><input id="pf-spec" className="input" value={f.spec || ''} onChange={(e) => set('spec', e.target.value)} /></div>
      <div className="field"><span className="lbl">分类</span>
        <div className="chips" role="radiogroup" aria-label="分类">
          <button type="button" role="radio" aria-checked={!f.category} className={`choice ${!f.category ? 'on' : ''}`} onClick={() => set('category', '')}>不分类</button>
          {cats.map((c) => <button key={c} type="button" role="radio" aria-checked={isCat(c)} className={`choice ${isCat(c) ? 'on' : ''}`} onClick={() => set('category', c)}>{c}</button>)}
        </div>
        <span className="small muted">选了分类，这个零件会出现在对应工作表的「默认清单」里，例如 REPAIR 会出现在维修工作表。</span>
      </div>
      <div className="field"><span className="lbl">位置区分（加入工作表时要选哪个位置）</span>
        <div className="chips" role="group" aria-label="位置区分，可多选">
          {positions.map((g) => { const on = groups.includes(g.id); return <button key={g.id} type="button" aria-pressed={on} className={`choice ${on ? 'on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => set('groups', on ? groups.filter((x) => x !== g.id) : [...groups, g.id])}>{on && <Icon name="check" size={13} stroke={3} />}{g.name}</button>; })}
          {positions.length === 0 && <span className="small muted">还没有位置选项组，可以在「设置 · 零件位置」新增</span>}
        </div>
      </div>
      {err && <span className="small" style={{ color: 'var(--red-ink)' }}>{err}</span>}
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy || !(f.name || '').trim()} onClick={save}>{busy ? '保存中…' : part ? '保存' : '新增零件'}</button>
      </div>
    </Modal>
  );
}
