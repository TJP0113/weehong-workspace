/* Worksheet rows shared by 我的工作 and 工作表. Tapping a row opens WsSheet. */
import { useState } from 'react';
import { useApp } from '../lib/app';
import { wsTypeLabel, wsTypesLabel, wsTypesOf, type Worksheet } from '../lib/types';
import { daysSince, fmtDate, statusOf, inShopDays } from '../lib/utils';
import { Dot, Rows, type Col } from './Rows';
import { useSort, type SortState } from '../lib/useSort';
import { WsSheet } from './WsSheet';
import { UrgentTag } from './WsAssign';

/** Sort options for worksheet lists (工作表 page, 我的工作). Status sorts by the flow order. */
export function useWsSort(id: string) {
  const { statuses, fields } = useApp();
  return useSort<Worksheet>(id, [
    { k: 'days', l: '进厂天数', v: (w) => inShopDays(w, fields), dir: 'desc' },
    { k: 'created', l: '建表日期', v: (w) => w.createdAt, dir: 'desc' },
    { k: 'no', l: '工作表号', v: (w) => w.no, dir: 'desc' },
    { k: 'plate', l: '车牌 / 代号', v: (w) => w.plate || w.machineCode || w.no },
    { k: 'customer', l: '顾客', v: (w) => w.customer },
    { k: 'model', l: '车型', v: (w) => w.model },
    { k: 'type', l: '类型', v: (w) => wsTypesLabel(w) },
    { k: 'status', l: '状态', v: (w) => Math.max(0, statuses.findIndex((s) => s.key === w.status)) },
    { k: 'mech', l: '维修员', v: (w) => w.assigneeName },
  ]);
}

export function WsRows({ rows, label = '工作表', sort, onSort, noCustomer }: { rows: Worksheet[]; label?: string; sort?: SortState | null; onSort?: (k: string) => void; /** on a customer's own page the name is the same on every row */ noCustomer?: boolean }) {
  const { statuses, fields } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const cur = rows.find((w) => w.id === sel);
  const all: Col<Worksheet>[] = [
    { h: '车牌 / 代号', w: '136px', m: 'main', sk: 'plate', c: (w) => <span className="dplate">{w.plate || w.machineCode || w.no}</span> },
    { h: '顾客', w: 'minmax(140px, 1.6fr)', m: 'main', cls: 'b', sk: 'customer', c: (w) => w.customer || '—' },
    { h: '车型', w: 'minmax(100px, 1.1fr)', m: 'none', cls: 'k', sk: 'model', c: (w) => w.model || '—' },
    { h: '类型', w: 'minmax(84px, 0.9fr)', m: 'none', cls: 'k', sk: 'type', c: (w) => <span className="xtypes">{wsTypesOf(w).map((t, i) => <span key={t}>{i > 0 && ' + '}<span>{wsTypeLabel(t)}</span></span>)}</span> },
    { h: '状态', w: 'minmax(150px, 1.3fr)', sk: 'status', c: (w) => {
      const s = statusOf(statuses, w.status);
      const n = w.status !== 'closed' ? w.waitingParts || 0 : 0;
      // 状态本身是「等待零件」时，数量直接跟在状态后面；其他状态有零件待料才另外标一个小标签
      return <span className="xstat-row"><Dot tone={s.tone} still={w.status === 'waiting_parts'}>{s.label}{n > 0 && w.status === 'waiting_parts' && <b className="xcount" title={`${n} 项待料`}>{n}</b>}</Dot>{n > 0 && w.status !== 'waiting_parts' && <span className="xmini amber">{n} 待料</span>}{w.location === 'onsite' && <span className="xmini">出场</span>}{w.location === 'towing' && <span className="xmini">拖车</span>}</span>; } },
    { h: '进厂', w: '64px', m: 'side', sk: 'days', c: (w) => <b className="num">{inShopDays(w, fields)} 天</b> },
    { h: '维修员', w: 'minmax(84px, 0.9fr)', cls: 'k', sk: 'mech', c: (w) => <span className="xmech">{w.urgent && w.status !== 'closed' && <UrgentTag dark />}<span>{w.assigneeName || '未派工'}</span></span> },
    { h: '建表日期', w: '96px', cls: 'k', sk: 'created', c: (w) => <span className="num">{fmtDate(w.createdAt)}</span> },
  ];
  // the 建表日期 column only shows on a customer's page (history), where the customer column is dropped instead
  const cols = noCustomer ? all.filter((c) => c.sk !== 'customer').map((c) => (c.sk === 'model' ? { ...c, m: 'main' as const, cls: 'b' } : c)) : all.filter((c) => c.sk !== 'created');
  return (
    <>
      <Rows rows={rows} cols={cols} label={label} tone={(w) => (w.urgent && w.status !== 'closed' ? 'urgent' : w.status === 'repaired' ? 'done' : undefined)} sort={sort} onSort={onSort} onOpen={(w) => setSel(w.id)} rowLabel={(w) => `${w.plate || w.machineCode || w.no} ${w.customer || ''}，查看进度`} />
      {cur && <WsSheet w={cur} onClose={() => setSel(null)} />}
    </>
  );
}
