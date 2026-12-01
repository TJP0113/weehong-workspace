/* Worksheet rows shared by 我的工作 and 工作表. Tapping a row opens WsSheet. */
import { useState } from 'react';
import { useApp } from '../lib/app';
import { wsTypesLabel, type Worksheet } from '../lib/types';
import { daysSince, statusOf } from '../lib/utils';
import { Dot, Rows, type Col } from './Rows';
import { WsSheet } from './WsSheet';

export function WsRows({ rows, isLate, label = '工作表' }: { rows: Worksheet[]; isLate: (w: Worksheet) => boolean; label?: string }) {
  const { statuses } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const cur = rows.find((w) => w.id === sel);
  const cols: Col<Worksheet>[] = [
    { h: '车牌 / 代号', w: '136px', m: 'main', c: (w) => <span className="dplate">{w.plate || w.machineCode || w.no}</span> },
    { h: '顾客', w: 'minmax(140px, 1.6fr)', m: 'main', cls: 'b', c: (w) => w.customer || '—' },
    { h: '车型', w: 'minmax(100px, 1.1fr)', m: 'none', cls: 'k', c: (w) => w.model || '—' },
    { h: '类型', w: 'minmax(84px, 0.9fr)', m: 'none', cls: 'k', c: (w) => wsTypesLabel(w) },
    { h: '状态', w: 'minmax(150px, 1.3fr)', c: (w) => { const s = statusOf(statuses, w.status); return <span className="xdot"><Dot tone={isLate(w) ? 'red' : s.tone}>{s.label}</Dot>{(w.waitingParts || 0) > 0 && w.status !== 'closed' && <span className="xmini amber">{w.waitingParts} 待料</span>}</span>; } },
    { h: '天数', w: '64px', m: 'side', c: (w) => <b className={`num ${isLate(w) ? 'red' : ''}`}>{daysSince(w.statusSince) + 1} 天</b> },
    { h: '维修员', w: 'minmax(84px, 0.9fr)', cls: 'k', c: (w) => w.assigneeName || '未派工' },
  ];
  return (
    <>
      <Rows rows={rows} cols={cols} label={label} onOpen={(w) => setSel(w.id)} tone={(w) => (isLate(w) ? 'late' : '')} rowLabel={(w) => `${w.plate || w.machineCode || w.no} ${w.customer || ''}，查看进度`} />
      {cur && <WsSheet w={cur} onClose={() => setSel(null)} />}
    </>
  );
}
