/* 零件流程：开工作表后仓库准备零件（缺货就订货）→ 备好后通知维修员来领取 → 维修员领取。
   待料 → 通知仓库；已备好 → 通知这张工作表的维修员（没派工就通知全部维修员）。 */
import { notify } from './notify';
import { assigneesOf, type Role, type Worksheet } from './types';

const partNames = (ls: { name: string; position?: string }[]) => ls.map((l) => `${l.name}${l.position ? `（${l.position}）` : ''}`).join('、');

/** 零件待料：通知仓库准备 / 订货。 */
export async function notifyShort(ws: Pick<Worksheet, 'id' | 'no' | 'plate' | 'customer' | 'machineCode'>, lines: { name: string; position?: string }[]) {
  if (!lines.length) return;
  await notify({ role: 'warehouse' }, `${ws.no} 零件不足，需要订货`, `${partNames(lines)} · ${ws.plate || ws.machineCode || ''} ${ws.customer || ''} · 备好后在工作表标为已备好`.trim(), `/worksheets/${ws.id}`, 'amber');
}

/** 零件已备好：通知这张工作表的维修员（没派工就通知全部维修员）到仓库领取。 */
export async function notifyReady(ws: Worksheet, lines: { name: string; position?: string }[], waitingLeft: number) {
  if (!lines.length) return '';
  const who: (string | { role: Role })[] = assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' as Role }];
  const body = `${partNames(lines)}${waitingLeft === 0 ? ' · 零件都备好了' : ` · 还有 ${waitingLeft} 项待料`}`;
  await Promise.all(who.map((w) => notify(w, `${ws.no} 零件已备好，请到仓库领取`, body, `/worksheets/${ws.id}`, 'green')));
  return ws.assigneeName || '维修员';
}
