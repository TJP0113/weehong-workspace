/* Right-side sheet for one worksheet: progress and details, plus its next step.
   Used by 看板 and 我的工作 so both behave the same. */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { changeStatus } from '../lib/actions';
import { useApp } from '../lib/app';
import { HOLD_STATES, NEXT_STEP } from '../lib/defaults';
import { roleLabel, wsTypesLabel, type Worksheet } from '../lib/types';
import { daysSince, fmtDate, statusOf } from '../lib/utils';
import { Icon } from './Icon';
import { useUi } from './ui';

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
  const canHold = (w: Worksheet, to: string) => w.status === 'repairing' && can('ws.status') && (role === 'admin' || role === 'mechanic' || (to === 'waiting_parts' ? role === 'warehouse' : role === 'clerk'));
  const move = async (w: Worksheet, to: string) => {
    const undo = await changeStatus(w, to, staff!, statuses);
    toast(`已改为「${statusOf(statuses, to).label}」，已通知${roleLabel(statusOf(statuses, to).owner)}`, undo);
  };
  return { canMove, canHold, move };
}

export function WsSheet({ w, onClose }: { w: Worksheet; onClose: () => void }) {
  const { statuses, general } = useApp();
  const { canMove, canHold, move } = useWsActions();
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const s = statusOf(statuses, w.status);
  const d = daysSince(w.statusSince);
  const late = d > general.overdueDays;
  const next = NEXT_STEP[w.status];
  const nextOwner = next ? statusOf(statuses, next[0]).owner : '';
  const holds = HOLD_STATES.filter((k) => canHold(w, k));
  const step = Math.max(0, FLOW.indexOf(HOLD_STATES.includes(w.status) ? 'repairing' : w.status === 'repaired' ? 'clerk' : w.status));
  return createPortal(
    <div className="qov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="qsheet" role="dialog" aria-modal="true" aria-label={`工作表 ${w.no}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span className="dplate">{w.plate || w.machineCode || w.no}</span>
          <button className="iconbtn" type="button" aria-label="关闭" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="col" style={{ gap: 4 }}>
          <b style={{ fontSize: '1.35rem', lineHeight: 1.25 }}>{w.customer || '—'}</b>
          <span className="kd">{w.no}{w.model ? ` · ${w.model}` : ''}</span>
        </div>
        <div className="chips" style={{ gap: 6 }}>
          <span className="dchip">{s.label}</span>
          <span className={`dchip ${late ? 'red' : ''}`}>第 {d + 1} 天{late ? ' · 超时' : ''}</span>
          <span className="dchip">{wsTypesLabel(w)}</span>
          {(w.waitingParts || 0) > 0 && w.status !== 'closed' && <span className="dchip hold">{w.waitingParts} 项待料</span>}
        </div>
        {/* progress through the five steps */}
        <div className="qflow" aria-label={`流程 ${step + 1} / ${FLOW.length}`}>
          {FLOW_LABEL.map((l, i) => <div key={l} className={i < step ? 'done' : i === step ? 'cur' : ''}><i /><span>{l}</span></div>)}
        </div>
        <div>
          <div className="qrow"><span>维修员</span><span>{w.assigneeName || '未派工'}</span></div>
          <div className="qrow"><span>零件</span><span>{w.partsCount || 0} 项{(w.waitingParts || 0) > 0 ? ` · ${w.waitingParts} 项待料` : ''}</span></div>
          <div className="qrow"><span>说明</span><span>{w.description || '—'}</span></div>
          {w.source?.label && <div className="qrow"><span>来自</span><span>{w.source.label}</span></div>}
          <div className="qrow"><span>建立</span><span>{fmtDate(w.createdAt)} · {w.createdByName || '—'}</span></div>
        </div>
        <div className="qfoot">
          {next && canMove(w) && <button className="btn" type="button" onClick={() => move(w, next[0])}><Icon name="check" />{next[1]}</button>}
          {holds.map((k) => <button key={k} className="btn ghost" type="button" onClick={() => move(w, k)}>{statusOf(statuses, k).label}</button>)}
          {next && !canMove(w) && <span className="qnote">这一步由{roleLabel(nextOwner)}处理</span>}
          {!next && <span className="qnote">这张工作表目前没有可以直接推进的步骤</span>}
          <Link className="btn ghost" to={`/worksheets/${w.id}`}>打开完整工作表</Link>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
