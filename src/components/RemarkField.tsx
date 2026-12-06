/* 备注 on a worksheet (e.g. the DO number): shown as text, edited in place. Every change goes to the 变更记录. */
import { useState } from 'react';
import { logChange } from '../lib/actions';
import { useApp } from '../lib/app';
import { store } from '../lib/store';
import type { Worksheet } from '../lib/types';
import { now } from '../lib/utils';
import { useUi } from './ui';

export function RemarkField({ w, dark }: { w: Worksheet; dark?: boolean }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(w.remark || '');
  const canEdit = !!staff && w.status !== 'closed';
  const save = async () => {
    const t = v.trim();
    setEdit(false);
    if (t === (w.remark || '')) return;
    await store.update(`worksheets/${w.id}`, { remark: t, updatedAt: now() });
    await logChange(w.id, staff!, `备注：${w.remark || '—'} → ${t || '—'}`);
    toast('已保存备注', () => store.update(`worksheets/${w.id}`, { remark: w.remark || '' }));
  };
  if (edit) return (
    <form className="remarkedit" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input className={`input ${dark ? 'dark' : ''}`} autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="例如：DO 号码" aria-label="备注" onKeyDown={(e) => e.key === 'Escape' && setEdit(false)} />
      <button className="btn sm" type="submit">保存</button>
    </form>
  );
  return (
    <span className="remarkview">
      <span style={{ overflowWrap: 'anywhere' }}>{w.remark || '—'}</span>
      {canEdit && <button type="button" className="linkbtn" onClick={() => { setV(w.remark || ''); setEdit(true); }}>{w.remark ? '修改' : '填写'}</button>}
    </span>
  );
}
