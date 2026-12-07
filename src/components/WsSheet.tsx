/* Right-side sheet for one worksheet: progress and details, plus its next step.
   Used by 看板 and 我的工作 so both behave the same. */
import { CustomerLink } from './CustomerLink';
import { Link } from 'react-router-dom';
import { changeStatus, handoverBlockersOf } from '../lib/actions';
import { useApp } from '../lib/app';
import { HOLD_STATES, NEXT_STEP } from '../lib/defaults';
import { locationLabel, siteHref, roleLabel, wsTypesLabel, type Worksheet } from '../lib/types';
import { daysSince, fmtDate, statusOf, inShopDays } from '../lib/utils';
import { Icon } from './Icon';
import { Sheet, SheetRow, Steps } from './Sheet';
import { useUi } from './ui';
import { useState } from 'react';
import { AssignDialog, UrgentButton } from './WsAssign';
import { RemarkField } from './RemarkField';

const FLOW = ['pending', 'repairing', 'clerk', 'review', 'closed'];
const FLOW_LABEL = ['建表', '维修中', '文员处理', '管理员检查', '结案'];

/** Who may move a worksheet on, and the move itself (same rules as the worksheet page). */
export function useWsActions() {
  const { statuses, staff, role, can } = useApp();
  const { toast } = useUi();
  const canMove = (w: Worksheet) => {
    const s = statusOf(statuses, w.status);
    return !!NEXT_STEP[w.status] && can('ws.status') && (role === 'admin' || s.owner === role || (HOLD_STATES.includes(w.status) && role === 'mechanic'));
  };
  // 这里只看得到待料数量：有零件待料才显示「等待零件」；等待顾客确认在完整工作表里按维修事项判断
  const canHold = (w: Worksheet, to: string) => w.status === 'repairing' && to === 'waiting_parts' && (w.waitingParts || 0) > 0 && can('ws.status') && (role === 'admin' || role === 'mechanic' || role === 'warehouse');
  const move = async (w: Worksheet, to: string) => {
    if (to === 'repaired' && (await handoverBlockersOf(w.id)).length) { toast('还不能交给文员，先打开工作表处理未完成的事项'); return; }
    const undo = await changeStatus(w, to, staff!, statuses);
    toast(`已改为「${statusOf(statuses, to).label}」，已通知${roleLabel(statusOf(statuses, to).owner)}`, undo);
  };
  return { canMove, canHold, move };
}

export function WsSheet({ w, onClose }: { w: Worksheet; onClose: () => void }) {
  const { statuses, fields, can } = useApp();
  const { canMove, canHold, move } = useWsActions();
  const [assigning, setAssigning] = useState(false);
  const s = statusOf(statuses, w.status);
  const next = NEXT_STEP[w.status];
  const nextOwner = next ? statusOf(statuses, next[0]).owner : '';
  const holds = HOLD_STATES.filter((k) => canHold(w, k));
  const step = Math.max(0, FLOW.indexOf(HOLD_STATES.includes(w.status) ? 'repairing' : w.status === 'repaired' ? 'clerk' : w.status));
  return (
    <Sheet label={`工作表 ${w.no}`} onClose={onClose} badge={w.plate || w.machineCode || w.no} title={w.customer || '—'} sub={`${w.no}${w.model ? ` · ${w.model}` : ''}`}
      chips={<>
        {w.urgent && <span className="dchip urgent">紧急</span>}
        <span className="dchip">{s.label}</span>
        <span className="dchip">进厂第 {inShopDays(w, fields)} 天</span>
        <span className="dchip">{wsTypesLabel(w)}</span>
        {(w.waitingParts || 0) > 0 && w.status !== 'closed' && <span className="dchip hold">{w.waitingParts} 项待料</span>}
      </>}
      foot={<>
        {next && canMove(w) && <button className="btn" type="button" onClick={() => move(w, next[0])}><Icon name="check" />{next[1]}</button>}
        {holds.map((k) => <button key={k} className="btn ghost" type="button" onClick={() => move(w, k)}>{statusOf(statuses, k).label}</button>)}
        {next && !canMove(w) && <span className="qnote">这一步由{roleLabel(nextOwner)}处理</span>}
        {!next && <span className="qnote">这张工作表目前没有可以直接推进的步骤</span>}
        <UrgentButton w={w} className="btn ghost" />
        <Link className="btn ghost" to={`/worksheets/${w.id}`}>打开完整工作表</Link>
      </>}>
      {/* progress through the five steps */}
      <Steps labels={FLOW_LABEL} cur={step} />
      <div>
        <SheetRow k="顾客"><CustomerLink name={w.customer} /></SheetRow>
        <SheetRow k="维修地点">{locationLabel(w.location)}{w.location === 'onsite' && w.site && <a className="linkbtn" href={siteHref(w.site)} target="_blank" rel="noreferrer">导航</a>}</SheetRow>
        <SheetRow k="维修员">{w.assigneeName || '未派工'}{can('ws.assign') && w.status !== 'closed' && <button type="button" className="linkbtn" onClick={() => setAssigning(true)}>更换</button>}</SheetRow>
        <SheetRow k="零件">{w.partsCount || 0} 项{(w.waitingParts || 0) > 0 ? ` · ${w.waitingParts} 项待料` : ''}</SheetRow>
        <SheetRow k="备注"><RemarkField w={w} dark /></SheetRow>
        <SheetRow k="说明">{w.description || '—'}</SheetRow>
        {w.source?.label && <SheetRow k="来自">{w.source.label}</SheetRow>}
        <SheetRow k="建立日期">{fmtDate(w.createdAt)} · {w.createdByName || '—'}</SheetRow>
      </div>
      {assigning && <AssignDialog w={w} onClose={() => setAssigning(false)} />}
    </Sheet>
  );
}
