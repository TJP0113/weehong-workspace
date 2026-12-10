/* DO 号码 on a worksheet: shown as text, edited in place. Every change goes to the 变更记录.
   The person who fills it in is saved too: their name goes on the Job Sheet's clerk signature line. */
import { useRef, useState } from 'react';
import { CopyBtn } from './CopyBtn';
import { logChange } from '../lib/actions';
import { useApp } from '../lib/app';
import { store } from '../lib/store';
import type { Worksheet } from '../lib/types';
import { now } from '../lib/utils';
import { useUi } from './ui';

export function RemarkField({ w, dark }: { w: Worksheet; dark?: boolean }) {
  const { staff, role } = useApp();
  const { toast } = useUi();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(w.remark || '');
  const cancelled = useRef(false);
  // DO 号码只有管理员或文员可以填写（名字会印在 Job Sheet 的文员栏）
  const canEdit = !!staff && (role === 'admin' || role === 'clerk') && w.status !== 'closed';
  const save = async () => {
    const t = v.trim();
    setEdit(false);
    if (t === (w.remark || '')) return;
    const by = t ? { remarkBy: staff!.name, remarkById: staff!.id, remarkAt: now() } : { remarkBy: '', remarkById: '', remarkAt: '' };
    await store.update(`worksheets/${w.id}`, { remark: t, ...by, updatedAt: now() });
    await logChange(w.id, staff!, `DO 号码：${w.remark || '—'} → ${t || '—'}`);
    toast('已保存 DO 号码', () => store.update(`worksheets/${w.id}`, { remark: w.remark || '', remarkBy: w.remarkBy || '', remarkById: w.remarkById || '', remarkAt: w.remarkAt || '' }));
  };
  // 打完离开输入栏就自动保存；按 Enter 也一样，按 Esc 取消
  if (edit) return (
    <div className="remarkedit">
      <input className={`input ${dark ? 'dark' : ''}`} autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="例如：DO 2612 0001" aria-label="DO 号码" aria-describedby="do-hint"
        onFocus={() => { cancelled.current = false; }}
        onBlur={() => { if (cancelled.current) { setEdit(false); return; } save(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); } }} />
      <span id="do-hint" className="autosavehint">打完自动保存</span>
    </div>
  );
  return (
    <span className="remarkview">
      <span style={{ overflowWrap: 'anywhere' }}><CopyBtn text={w.remark} what="DO 号码" />{w.remark || '—'}{w.remark && w.remarkBy ? <span className="muted small">　填写人：{w.remarkBy}</span> : null}</span>
      {canEdit && <button type="button" className="linkbtn" onClick={() => { setV(w.remark || ''); setEdit(true); }}>{w.remark ? '修改' : '填写'}</button>}
    </span>
  );
}
