/* Right-side sheet for one worksheet: progress and details, plus its next step.
   Used by 看板 and 我的工作 so both behave the same. */
import { CustomerLink } from './CustomerLink';
import { Link } from 'react-router-dom';
import { changeStatus, confirmChecked, handoverBlockersOf, syncHold, waitingCheck } from '../lib/actions';
import { useApp } from '../lib/app';
import { HOLD_STATES, nextStepOf } from '../lib/defaults';
import { locationLabel, needsSite, siteHref, roleLabel, wsTypesLabel, type Worksheet } from '../lib/types';
import { daysSince, fmtDate, statusOf, inShopDays } from '../lib/utils';
import { Icon } from './Icon';
import { Sheet, SheetRow, Steps } from './Sheet';
import { ActButton, useUi } from './ui';
import { useEffect, useState } from 'react';
import { AssignDialog, UrgentButton } from './WsAssign';
import { RemarkField } from './RemarkField';
import { CopyBtn } from './CopyBtn';

const FLOW = ['pending', 'repairing', 'clerk', 'review', 'closed'];
const FLOW_LABEL = ['建表', '维修中', '文员处理', '管理员检查', '结案'];

/** Who may move a worksheet on, and the move itself (same rules as the worksheet page). */
export function useWsActions() {
  const { statuses, staff, role, can } = useApp();
  const { toast } = useUi();
  const canMove = (w: Worksheet) => {
    const s = statusOf(statuses, w.status);
    // 货仓管理员和管理员都可以帮忙「开始维修」（待处理 → 维修中），不受「更新工作状态」权限限制
    // 维修完成：要先由管理员或货仓管理员确认检查完毕，才可以交给文员
    if (waitingCheck(w)) return false;
    return !!nextStepOf(w) && (w.status === 'pending' && (role === 'warehouse' || role === 'admin') || can('ws.status') && (role === 'admin' || s.owner === role || (HOLD_STATES.includes(w.status) && role === 'mechanic')));
  };
  const move = async (w: Worksheet, to: string) => {
    if (w.status === 'repairing' && (await handoverBlockersOf(w.id)).length) { toast('还不能完成维修，先打开工作表处理未完成的事项'); return; }
    // 验车保养工作表：文员要等验车完成，在工作表里开单（填 DO 号码和下次到期日）
    if (w.status === 'clerk' && w.source?.kind === 'inspection') { toast('验车保养工作表请打开工作表开单'); return; }
    if (waitingCheck(w)) { toast('要先由管理员或货仓管理员确认检查完毕，文员才可以开单'); return; }
    const undo = await changeStatus(w, to, staff!, statuses);
    // 开始维修时零件还没齐：自动进入等待零件
    const held = to === 'repairing' ? await syncHold({ ...w, status: 'repairing' }, { partsWaiting: w.waitingParts || 0, pendingConfirm: 0 }, staff!, statuses) : null;
    toast(held ? `已开始，${w.waitingParts} 项零件还没到，自动改为「${statusOf(statuses, held).label}」` : `已改为「${statusOf(statuses, to).label}」，已通知${to === 'repaired' ? '管理员和货仓管理员检查' : roleLabel(statusOf(statuses, to).owner)}`, held ? undefined : undo);
  };
  const canCheck = (w: Worksheet) => waitingCheck(w) && can('ws.check');
  const check = async (w: Worksheet) => {
    const undo = await confirmChecked(w, staff!);
    toast(`${w.no} 已确认检查完毕，已通知文员开单`, undo);
  };
  return { canMove, move, canCheck, check };
}

export function WsSheet({ w, onClose }: { w: Worksheet; onClose: () => void }) {
  const { statuses, fields, can } = useApp();
  const { canMove, move, canCheck, check } = useWsActions();
  const [assigning, setAssigning] = useState(false);
  // 还不能做的步骤先变灰并写原因，不用按了才知道。维修中：查还有哪些零件 / 事项没处理
  const [blocks, setBlocks] = useState<string[]>([]);
  useEffect(() => {
    if (w.status !== 'repairing') { setBlocks([]); return; }
    let on = true;
    handoverBlockersOf(w.id).then((x) => { if (on) setBlocks(x); }).catch(() => undefined);
    return () => { on = false; };
  }, [w.id, w.status, w.updatedAt]);
  const s = statusOf(statuses, w.status);
  // 等待零件 / 等待顾客确认会自动恢复，这里不给手动继续
  const holding = HOLD_STATES.includes(w.status);
  const next = holding ? undefined : nextStepOf(w);
  const nextOwner = next ? statusOf(statuses, next[0]).owner : '';
  const why = w.status === 'clerk' && w.source?.kind === 'inspection' ? '验车保养工作表请打开工作表开单' : blocks.length ? `还不能完成维修：${blocks.join('、')}` : '';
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
        {canCheck(w) && <ActButton className="btn" onClick={() => check(w)}><Icon name="check" />确认检查完毕</ActButton>}
        {waitingCheck(w) && !canCheck(w) && <span className="qnote">等管理员或货仓管理员确认检查完毕，才可以开单</span>}
        {w.status === 'repaired' && w.checked && <span className="qnote">{w.checked.name} 已确认检查完毕</span>}
        {next && !waitingCheck(w) && canMove(w) && why && <span className="qnote">{why}</span>}
        {next && !waitingCheck(w) && canMove(w) && <ActButton className="btn" disabled={!!why} onClick={() => move(w, next[0])}><Icon name="check" />{next[1]}</ActButton>}
        {next && !waitingCheck(w) && !canMove(w) && <span className="qnote">这一步由{roleLabel(nextOwner)}处理</span>}
        {holding && <span className="qnote">{w.status === 'waiting_parts' ? '零件到齐后会自动改回维修中' : '顾客确认后会自动改回维修中'}</span>}
        {!next && !holding && <span className="qnote">这张工作表目前没有可以直接推进的步骤</span>}
        <UrgentButton w={w} className="btn ghost" />
        <Link className="btn ghost" to={`/worksheets/${w.id}`}>打开完整工作表</Link>
      </>}>
      {/* progress through the five steps */}
      <Steps labels={FLOW_LABEL} cur={step} />
      <div>
        <SheetRow k="顾客"><CopyBtn text={w.customer} what="顾客" /><CustomerLink name={w.customer} /></SheetRow>
        {w.plate && <SheetRow k="车牌"><CopyBtn text={w.plate} what="车牌" />{w.plate}</SheetRow>}
        <SheetRow k="维修地点">{locationLabel(w.location)}{needsSite(w.location) && w.site && <a className="linkbtn" href={siteHref(w.site)} target="_blank" rel="noreferrer">导航</a>}</SheetRow>
        <SheetRow k="维修员">{w.assigneeName || '未派工'}{can('ws.assign') && w.status !== 'closed' && <button type="button" className="linkbtn" onClick={() => setAssigning(true)}>更换</button>}</SheetRow>
        <SheetRow k="零件">{w.partsCount || 0} 项{(w.waitingParts || 0) > 0 ? ` · ${w.waitingParts} 项待料` : ''}</SheetRow>
        <SheetRow k="DO 号码"><RemarkField w={w} dark /></SheetRow>
        <SheetRow k="说明"><span className="notranslate">{w.description || '—'}</span></SheetRow>
        {w.source?.label && <SheetRow k="来自">{w.source.label}</SheetRow>}
        <SheetRow k="建立日期">{fmtDate(w.createdAt)} · {w.createdByName || '—'}</SheetRow>
      </div>
      {assigning && <AssignDialog w={w} onClose={() => setAssigning(false)} />}
    </Sheet>
  );
}
