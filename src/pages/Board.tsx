import { useEffect, useState } from 'react';
import { UrgentTag } from '../components/WsAssign';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DarkZone, DSeg, GlassStat, LimeAdd, PageHero } from '../components/glass';
import { useOpenWorksheets } from '../components/Layout';
import { Loading, useUi } from '../components/ui';
import { useWsActions, WsSheet } from '../components/WsSheet';
import { changeStatus, urgentFirst } from '../lib/actions';
import { useApp } from '../lib/app';
import { HOLD_STATES, nextStepOf } from '../lib/defaults';
import { isAssignedTo, roleLabel, wsTypesLabel, type StatusDef, type Worksheet } from '../lib/types';
import { daysSince, statusOf, TONES, inShopDays } from '../lib/utils';

export default function Board() {
  const { statuses, staff, role, can, fields } = useApp();
  const { toast } = useUi();
  const open = useOpenWorksheets();
  const [filter, setFilter] = useState<'all' | 'mine'>('all');
  const [selId, setSelId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const cols = statuses.filter((s) => s.key !== 'closed' && !HOLD_STATES.includes(s.key));
  const colOf = (status: string) => (HOLD_STATES.includes(status) ? 'repairing' : status);
  const all = open || [];
  const rows = all.filter((w) => filter === 'all' || isAssignedTo(w, staff!.id) || w.createdBy === staff!.id);
  const n = (keys: string[]) => all.filter((w) => keys.includes(w.status)).length;
  const sel = all.find((w) => w.id === selId) || null;
  const dragged = all.find((w) => w.id === dragId) || null;

  // Same rule as the worksheet page: only the next workflow step, and only by the role that owns it.
  const { canMove, move } = useWsActions();
  // a paused card already sits in 维修中, so only the column after it counts as "next"
  const isNextOf = (w: Worksheet | null, key: string) => !!w && !HOLD_STATES.includes(w.status) && nextStepOf(w)?.[0] === key;

  const dropOn = (key: string) => {
    const w = dragged;
    setDragId(null);
    setOverKey(null);
    if (!w || colOf(w.status) === key) return;
    if (!isNextOf(w, key)) { toast('卡片只能推进到下一栏'); return; }
    if (!canMove(w)) { toast(`这一步需要${roleLabel(statusOf(statuses, nextStepOf(w)![0]).owner)}处理`); return; }
    move(w, key);
  };

  return (
    <>
      <PageHero label="工作表看板"
        kicker={<span className="datechip">{all.length} 张进行中</span>}
        title={<>工作表<br />看板</>}
        sub="点卡片查看详情并推进；也可以把卡片拖到亮起的一栏"
        side={<GlassStat title="各阶段" items={[
          { n: n(['pending']), label: '待维修' },
          { n: n(['repairing', ...HOLD_STATES]), label: '维修中' },
          { n: n(HOLD_STATES), label: '等待零件 / 顾客', tone: n(HOLD_STATES) ? 'amber' : undefined },
          { n: n(['repaired', 'clerk', 'review']), label: '文员 / 检查' },
        ]} />}
      />
      <DarkZone label="看板" bar={<>
        <DSeg label="筛选" value={filter} onChange={setFilter} tabs={[{ k: 'all', l: '全部', n: all.length }, { k: 'mine', l: '我负责的' }]} />
        {can('ws.create') && <LimeAdd to="/worksheets/new" label="新建工作表" />}
      </>}>
        {!open ? <Loading /> : (
          <div className="dkanban">
            {cols.map((s) => {
              const inCol = rows.filter((w) => colOf(w.status) === s.key);
              // 维修中 also holds 等待零件 / 等待顾客确认 cards (they carry a tag); no sub-filter inside the column
              // urgent ones on top, then the longest waiting
              const list = urgentFirst([...inCol].sort((a, b) => (a.statusSince > b.statusSince ? 1 : -1)));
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
                  {list.length === 0 && <span className="kd" style={{ padding: '6px 4px' }}>—</span>}
                  {list.map((w) => {
                    return (
                      <button key={w.id} type="button"
                        className={`dkcard ${dragId === w.id ? 'dragging' : ''} ${w.urgent ? 'urgent' : ''}`}
                        draggable={canMove(w)}
                        onDragStart={(e) => { setDragId(w.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', w.id); }}
                        onDragEnd={() => { setDragId(null); setOverKey(null); }}
                        onClick={() => setSelId(w.id)}>
                        {/* 进厂天数 is shown in the slide-out sheet */}
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><span className="dplate">{w.plate || w.machineCode || w.no}</span>{w.urgent && <UrgentTag dark />}</span>
                        <b style={{ fontSize: '0.93rem', lineHeight: 1.35 }}>{w.customer}</b>
                        <span className="kd ell">{w.model} · {w.assigneeName ? <span>{w.assigneeName}</span> : <span style={{ color: '#FFD27A' }}>未派工</span>}</span>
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
      {sel && <WsSheet w={sel} onClose={() => setSelId(null)} />}
    </>
  );
}
