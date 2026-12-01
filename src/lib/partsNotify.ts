/* Parts on a worksheet: short → the warehouse is told; arrived (marked 已领料) → its mechanics and the admins are told. */
import { notify } from './notify';
import { assigneesOf, type Role, type Worksheet } from './types';

const partNames = (ls: { name: string; position?: string }[]) => ls.map((l) => `${l.name}${l.position ? `（${l.position}）` : ''}`).join('、');

/** A worksheet is short of parts: the warehouse is told to order them. */
export async function notifyShort(ws: Pick<Worksheet, 'id' | 'no' | 'plate' | 'customer' | 'machineCode'>, lines: { name: string; position?: string }[]) {
  if (!lines.length) return;
  await notify({ role: 'warehouse' }, `${ws.no} 零件不足，需要订货`, `${partNames(lines)} · ${ws.plate || ws.machineCode || ''} ${ws.customer || ''} · 到货后在工作表标为已领料`.trim(), `/worksheets/${ws.id}`, 'amber');
}

/** Parts for a worksheet have arrived: its mechanics (everyone, if no one is assigned) and the admins are told. */
export async function notifyArrived(ws: Worksheet, lines: { name: string; position?: string }[], left: number) {
  const who: (string | { role: Role })[] = [...(assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' as Role }]), { role: 'admin' }];
  const body = `${partNames(lines)}${left === 0 ? ' · 零件都齐了，可以继续维修' : ` · 还有 ${left} 项待料`}`;
  await Promise.all(who.map((w) => notify(w, `${ws.no} 零件到了`, body, `/worksheets/${ws.id}`, 'green')));
  return ws.assigneeName ? `${ws.assigneeName}和管理员` : '维修员和管理员';
}
