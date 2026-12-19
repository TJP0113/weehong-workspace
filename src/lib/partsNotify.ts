/* 零件流程：开工作表后仓库准备零件（缺货就订货）→ 备好后通知维修员来领取 → 维修员领取。
   待料 → 通知仓库；已备好 → 通知这张工作表的维修员（没派工就通知全部维修员）。 */
import { notifyT } from './notify';
import { assigneesOf, type Role, type Worksheet } from './types';

const partNames = (ls: { name: string; position?: string }[]) => ls.map((l) => `${l.name}${l.position ? `（${l.position}）` : ''}`).join('、');

/** 零件待料：通知仓库准备 / 订货。 */
export async function notifyShort(ws: Pick<Worksheet, 'id' | 'no' | 'plate' | 'customer' | 'machineCode'>, lines: { name: string; position?: string }[]) {
  if (!lines.length) return;
  await notifyT({ role: 'warehouse' }, 'parts.short', { 工作表号: ws.no, 车牌: ws.plate || ws.machineCode || '', 顾客: ws.customer || '', 零件: partNames(lines) }, `/worksheets/${ws.id}`, 'amber');
}

/** 零件已备好：通知这张工作表的维修员（没派工就通知全部维修员）到仓库领取。 */
export async function notifyReady(ws: Worksheet, lines: { name: string; position?: string }[], waitingLeft: number) {
  if (!lines.length) return '';
  const who: (string | { role: Role })[] = assigneesOf(ws).length ? assigneesOf(ws) : [{ role: 'mechanic' as Role }];
  const vars = { 工作表号: ws.no, 车牌: ws.plate || ws.machineCode || ws.model || '', 顾客: ws.customer || '', 车型: ws.model || '', 零件: partNames(lines), 零件进度: waitingLeft === 0 ? '零件都备好了' : `还有 ${waitingLeft} 项待料` };
  await Promise.all(who.map((w) => notifyT(w, 'parts.ready', vars, `/worksheets/${ws.id}`, 'green')));
  return ws.assigneeName || '维修员';
}
