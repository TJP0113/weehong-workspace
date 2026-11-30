import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DarkZone, DSeg, GlassStat, LimeAdd, PageHero } from '../components/glass';
import { useOpenWorksheets } from '../components/Layout';
import { Loading, useUi } from '../components/ui';
import { changeStatus } from '../lib/actions';
import { useApp } from '../lib/app';
import { HOLD_STATES, NEXT_STEP } from '../lib/defaults';
import { isAssignedTo, roleLabel, wsTypesLabel, type StatusDef, type Worksheet } from '../lib/types';
import { daysSince, statusOf, TONES } from '../lib/utils';

export default function Board() {
  const { statuses, general, staff, role, can } = useApp();
  const { toast } = useUi();
  const open = useOpenWorksheets();
  const [filter, setFilter] = useState<'all' | 'mine' | 'late'>('all');
  const [selId, setSelId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [sub, setSub] = useState('all'); // status bar inside the 维修中 column
  const cols = statuses.filter((s) => s.key !== 'closed' && !HOLD_STATES.includes(s.key));
  const colOf = (status: string) => (HOLD_STATES.includes(status) ? 'repairing' : status);
  const all = open || [];
  const isLate = (d: number) => d > general.overdueDays;
  const rows = all.filter((w) => filter === 'all' || (filter === 'mine' ? isAssignedTo(w, staff!.id) || w.createdBy === staff!.id : isLate(daysSince(w.statusSince))));
  const late = all.filter((w) => isLate(daysSince(w.statusSince))).length;
  const n = (keys: string[]) => all.filter((w) => keys.includes(w.status)).length;
  const sel = all.find((w) => w.id === selId) || null;
  const dragged = all.find((w) => w.id === dragId) || null;

  // Same rule as the worksheet page: only the next workflow step, and only by the role that owns it.
  const canMove = (w: Worksheet) => {
    const s = statusOf(statuses, w.status);
    return !!NEXT_STEP[w.status] && can('ws.status') && (role === 'admin' || s.owner === role || (HOLD_STATES.includes(w.status) && role === 'mechanic'));
  };
  // a paused card already sits in 维修中, so only the column after it counts as "next"
  const isNextOf = (w: Worksheet | null, key: string) => !!w && !HOLD_STATES.includes(w.status) && NEXT_STEP[w.status]?.[0] === key;
  const canHold = (w: Worksheet, to: string) => w.status === 'repairing' && can('ws.status') && (role === 'admin' || role === 'mechanic' || (to === 'waiting_parts' ? role === 'warehouse' : role === 'clerk'));

  const move = async (w: Worksheet, to: string) => {
    const undo = await changeStatus(w, to, staff!, statuses);
    toast(`已改为「${statusOf(statuses, to).label}」，已通知${roleLabel(statusOf(statuses, to).owner)}`, undo);
  };
  const dropOn = (key: string) => {
    const w = dragged;
    setDragId(null);
    setOverKey(null);
    if (!w || colOf(w.status) === key) return;
    if (!isNextOf(w, key)) { toast('卡片只能推进到下一栏'); return; }
    if (!canMove(w)) { toast(`这一步需要${roleLabel(statusOf(statuses, NEXT_STEP[w.status][0]).owner)}处理`); return; }
    move(w, key);
  };

  return (
    <>
      <PageHero label="工作表看板"
        kicker={<><span className="datechip">{all.length} 张进行中</span>{late > 0 && <span className="datechip warn">{late} 张超过 {general.overdueDays} 天未推进</span>}</>}
        title={<>工作表<br />看板</>}
        sub="点卡片查看详情并推进；也可以把卡片拖到亮起的一栏。超时会标红"
        actions={can('ws.create') && <Link className="btn" to="/worksheets/new"><Icon name="plus" />新建工作表</Link>}
        side={<GlassStat title="各阶段" items={[
          { n: n(['pending']), label: '待维修' },
          { n: n(['repairing', ...HOLD_STATES]), label: '维修中' },
          { n: n(HOLD_STATES), label: '等待零件 / 顾客', tone: n(HOLD_STATES) ? 'amber' : undefined },
          { n: n(['repaired', 'clerk', 'review']), label: '文员 / 检查' },
        ]}>
          <div className="meter" title="超时比例"><i style={{ width: `${all.length ? (late / all.length) * 100 : 0}%`, background: late ? 'var(--red)' : undefined }} /></div>
          <div className="k" style={{ display: 'flex', justifyContent: 'space-between' }}><span>超时 {late} 张</span><span>共 {all.length} 张</span></div>
        </GlassStat>}
      />
      <DarkZone label="看板" bar={<>
        <DSeg label="筛选" value={filter} onChange={setFilter} tabs={[{ k: 'all', l: '全部', n: all.length }, { k: 'mine', l: '我负责的' }, { k: 'late', l: '超时', n: late, red: true }]} />
        {can('ws.create') && <LimeAdd to="/worksheets/new" label="新建工作表" />}
      </>}>
        {!open ? <Loading /> : (
          <div className="dkanban">
            {cols.map((s) => {
              const inCol = rows.filter((w) => colOf(w.status) === s.key);
              const hasBar = s.key === 'repairing';
              const list = inCol.filter((w) => !hasBar || sub === 'all' || w.status === sub).sort((a, b) => (a.statusSince > b.statusSince ? 1 : -1));
              const barTabs = hasBar ? [{ k: 'all', l: '全部' }, { k: 'repairing', l: statusOf(statuses, 'repairing').label }, ...HOLD_STATES.map((k) => ({ k, l: statusOf(statuses, k).label }))] : [];
              const valid = isNextOf(dragged, s.key);
              return (
                <section key={s.key} aria-label={s.label}
                  className={`dcol ${valid ? 'valid' : ''} ${overKey === s.key ? 'over' : ''}`}
                  onDragOver={(e) => { if (valid) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overKey !== s.key) setOverKey(s.key); } }}
                  onDragLeave={() => { if (overKey === s.key) setOverKey(null); }}
                  onDrop={(e) => { if (valid) { e.preventDefault(); dropOn(s.key); } }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 4px' }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: TONES[s.tone].dot }} />
                    <h3 style={{ fontSize: '0.93rem', color: '#fff' }}>{s.label}</h3>
                    <span className="kd num" style={{ marginLeft: 'auto' }}>{inCol.length}</span>
                  </div>
                  {hasBar && (
                    <div className="colbar" role="tablist" aria-label={`${s.label}的状态`}>
                      {barTabs.map((t) => {
                        const c = t.k === 'all' ? inCol.length : inCol.filter((w) => w.status === t.k).length;
                        return <button key={t.k} type="button" role="tab" aria-selected={sub === t.k} className={`${sub === t.k ? 'on' : ''} ${HOLD_STATES.includes(t.k) && c ? 'hold' : ''}`} onClick={() => setSub(t.k)}>{t.l}<span className="num">{c}</span></button>;
                      })}
                    </div>
                  )}
                  {list.length === 0 && <span className="kd" style={{ padding: '6px 4px' }}>—</span>}
                  {list.map((w) => {
                    const d = daysSince(w.statusSince);
                    return (
                      <button key={w.id} type="button"
                        className={`dkcard ${isLate(d) ? 'alert' : ''} ${dragId === w.id ? 'dragging' : ''}`}
                        draggable={canMove(w)}
                        onDragStart={(e) => { setDragId(w.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', w.id); }}
                        onDragEnd={() => { setDragId(null); setOverKey(null); }}
                        onClick={() => setSelId(w.id)}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                          <span className="dplate">{w.plate || w.machineCode || w.no}</span>
                          <span className="num" style={{ fontWeight: 700, fontSize: '0.87rem', color: isLate(d) ? '#FF8A8F' : 'rgba(241,244,249,0.7)' }}>{d} 天</span>
                        </div>
                        <b style={{ fontSize: '0.93rem', lineHeight: 1.35 }}>{w.customer}</b>
                        <span className="kd ell">{w.model}{w.assigneeName ? ` · ${w.assigneeName}` : ''}</span>
                        {HOLD_STATES.includes(w.status) && <span className="dchip hold">{statusOf(statuses, w.status).label}</span>}
                      </button>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
      </DarkZone>
      {sel && <QuickSheet w={sel} statuses={statuses} late={isLate(daysSince(sel.statusSince))} canMove={canMove(sel)} holds={HOLD_STATES.filter((k) => canHold(sel, k))} onMove={move} onClose={() => setSelId(null)} />}
    </>
  );
}

/** Right-side detail sheet opened from a card: the worksheet's key facts and its next step. */
function QuickSheet({ w, statuses, late, canMove, holds, onMove, onClose }: {
  w: Worksheet; statuses: StatusDef[]; late: boolean; canMove: boolean; holds: string[]; onMove: (w: Worksheet, to: string) => void; onClose: () => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const s = statusOf(statuses, w.status);
  const d = daysSince(w.statusSince);
  const next = NEXT_STEP[w.status];
  const nextOwner = next ? statusOf(statuses, next[0]).owner : '';
  return (
    createPortal(<div className="qov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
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
          {(w.waitingParts || 0) > 0 && w.status !== 'closed' && <span className="dchip">{w.waitingParts} 项待料</span>}
        </div>
        <div>
          <div className="qrow"><span>负责人</span><span>{w.assigneeName || '未派工'}</span></div>
          <div className="qrow"><span>创建人</span><span>{w.createdByName || '—'}</span></div>
          <div className="qrow"><span>说明</span><span>{w.description || '—'}</span></div>
        </div>
        <div className="qfoot">
          {next && canMove && <button className="btn" type="button" onClick={() => onMove(w, next[0])}><Icon name="check" />{next[1]}</button>}
          {holds.map((k) => <button key={k} className="btn ghost" type="button" onClick={() => onMove(w, k)}>{statusOf(statuses, k).label}</button>)}
          {next && !canMove && <span className="qnote">这一步由{roleLabel(nextOwner)}处理</span>}
          {!next && <span className="qnote">这张工作表目前没有可以直接推进的步骤</span>}
          <Link className="btn ghost" to={`/worksheets/${w.id}`}>打开完整工作表</Link>
        </div>
      </aside>
    </div>,
    document.body)
  );
}
