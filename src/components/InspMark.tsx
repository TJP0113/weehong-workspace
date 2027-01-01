/* 验车「注意名单」：员工给某一辆车打星，可以写一句备注。只有自己看得到（users/{自己}/marks/{验车单 id}）。 */
import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { ActButton, Modal, useUi } from './ui';
import { useApp } from '../lib/app';
import { store, useCollection } from '../lib/store';
import type { InspMark, Inspection } from '../lib/types';
import { now } from '../lib/utils';

/** 自己的注意名单；没有验车登记权限的人没有这个功能 */
export function useInspMarks() {
  const { staff, can } = useApp();
  const on = can('inspection.edit') && !!staff;
  const rows = useCollection<InspMark>(on ? `users/${staff!.id}/marks` : null, { orderBy: ['at', 'desc'], limit: 300 });
  return { on, marks: useMemo(() => new Map((rows || []).map((m) => [m.id, m])), [rows]) };
}

export function MarkStar({ i, mark, className = '' }: { i: Pick<Inspection, 'id' | 'plate' | 'customer'>; mark?: InspMark; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`markstar ${mark ? 'on' : ''} ${className}`} aria-pressed={!!mark} onClick={() => setOpen(true)}
        aria-label={mark ? `${i.plate} 在注意名单，修改` : `${i.plate} 加入注意名单`} title={mark ? mark.note || '在注意名单' : '加入注意名单'}>
        <Icon name="star" size={18} stroke={1.8} style={mark ? { fill: 'currentColor' } : undefined} />
      </button>
      {open && <MarkDialog i={i} mark={mark} onClose={() => setOpen(false)} />}
    </>
  );
}

function MarkDialog({ i, mark, onClose }: { i: Pick<Inspection, 'id' | 'plate' | 'customer'>; mark?: InspMark; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const [note, setNote] = useState(mark?.note || '');
  const path = `users/${staff!.id}/marks/${i.id}`;
  const save = async () => {
    await store.set(path, { note: note.trim(), at: mark?.at || now() });
    if (mark) toast('已保存'); else toast(`${i.plate} 已加入注意名单`, () => store.remove(path));
    onClose();
  };
  const remove = async () => {
    await store.remove(path);
    toast(`${i.plate} 已从注意名单拿掉`, () => store.set(path, { note: mark!.note || '', at: mark!.at }));
    onClose();
  };
  return (
    <Modal title={mark ? `注意名单 · ${i.plate}` : `加入注意名单 · ${i.plate}`} sub={i.customer} onClose={onClose}>
      <div className="field"><label htmlFor="mk-n">要注意什么（选填）</label>
        <textarea id="mk-n" className="input" rows={3} maxLength={200} data-nocaps value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：送验前先打电话" />
        <span className="small muted">只有你自己看得到</span></div>
      <div className="dlgfoot">
        {mark && <ActButton className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={remove}>拿掉</ActButton>}
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <ActButton className="btn" onClick={save}>{mark ? '保存' : '加入'}</ActButton>
      </div>
    </Modal>
  );
}
