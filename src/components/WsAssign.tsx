/* Who repairs a worksheet, and whether it is urgent. Used on the worksheet page and in its slide-out sheet. */
import { useMemo, useState } from 'react';
import { setAssignees, setUrgent } from '../lib/actions';
import { useApp } from '../lib/app';
import { useCollection } from '../lib/store';
import { assigneesOf, type Staff, type Worksheet } from '../lib/types';
import { Icon } from './Icon';
import { Modal, useUi } from './ui';

/** Red 紧急 label. `dark` for the dark list area and the board. */
export const UrgentTag = ({ dark }: { dark?: boolean }) => <span className={`urgtag ${dark ? 'dark' : ''}`}><Icon name="warn" size={12} stroke={2.6} />紧急</span>;

export function useUrgent() {
  const { staff, can } = useApp();
  const { toast } = useUi();
  const allowed = can('ws.assign');
  const toggle = async (w: Worksheet) => {
    const on = !w.urgent;
    await setUrgent(w, on, staff!);
    toast(on ? `${w.no} 已标为紧急，已通知维修员` : `${w.no} 已取消紧急`, () => setUrgent({ ...w, urgent: on }, !on, staff!));
  };
  return { allowed, toggle };
}

export function UrgentButton({ w, className = 'btn ghost sm' }: { w: Worksheet; className?: string }) {
  const { allowed, toggle } = useUrgent();
  if (!allowed || w.status === 'closed') return null;
  return (
    <button className={`${className} ${w.urgent ? '' : 'urgbtn'}`} type="button" aria-pressed={!!w.urgent} onClick={() => toggle(w)}>
      <Icon name="warn" />{w.urgent ? '取消紧急' : '标为紧急'}
    </button>
  );
}

/** People a worksheet can be given to: active mechanics first, then the admins. */
export function useAssignable() {
  const people = useCollection<Staff>('users', { where: [['role', 'in', ['mechanic', 'admin']], ['active', '==', true]] });
  return useMemo(() => people && [...people].sort((a, b) => (a.role === 'admin' ? 1 : 0) - (b.role === 'admin' ? 1 : 0)), [people]);
}

/** Multi-pick chips; admins carry a small 管理员 tag so they stand apart from the mechanics. */
export function AssigneeChips({ people, sel, onChange, label }: { people: Staff[] | null | undefined; sel: string[]; onChange: (ids: string[]) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {(people || []).map((m) => {
        const on = sel.includes(m.id);
        return (
          <button key={m.id} type="button" aria-pressed={on} className={`choice ${on ? 'on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={() => onChange(on ? sel.filter((x) => x !== m.id) : [...sel, m.id])}>
            {on && <Icon name="check" size={13} stroke={3} />}{m.name}{m.role === 'admin' && <span className="choice-role">管理员</span>}
          </button>
        );
      })}
    </div>
  );
}

export function AssignDialog({ w, onClose }: { w: Worksheet; onClose: () => void }) {
  const { toast } = useUi();
  const { staff } = useApp();
  const mechanics = useAssignable();
  const [sel, setSel] = useState<string[]>(assigneesOf(w));
  const [busy, setBusy] = useState(false);
  const before = assigneesOf(w);
  const same = sel.length === before.length && sel.every((x) => before.includes(x));
  const save = async () => {
    setBusy(true);
    const mechs = (mechanics || []).filter((m) => sel.includes(m.id));
    // keep the order people were picked in, so the first one stays the main mechanic
    mechs.sort((a, b) => sel.indexOf(a.id) - sel.indexOf(b.id));
    await setAssignees(w, mechs, staff!);
    const added = mechs.filter((m) => !before.includes(m.id));
    toast(mechs.length ? `维修员改为 ${mechs.map((m) => m.name).join('、')}${added.length ? `，已通知 ${added.map((m) => m.name).join('、')}` : ''}` : '已取消派工');
    onClose();
  };
  return (
    <Modal title="更换维修员" sub={`${w.no} · ${w.plate || w.machineCode || w.model || ''}`} onClose={onClose}>
      <div className="field"><span className="lbl">维修员（可多选）</span>
        <AssigneeChips people={mechanics} sel={sel} onChange={setSel} label="维修员，可多选" />
        {mechanics && mechanics.length === 0 && <span className="small muted">还没有维修员账号，请在「设置 · 人员与权限」新增</span>}
        <span className="small muted">{sel.length ? '新加入的人会收到通知' : '不选任何人 = 取消派工，所有维修员都看得到这张单'}</span>
      </div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy || same} onClick={save}>{busy ? '保存中…' : '保存'}</button>
      </div>
    </Modal>
  );
}
