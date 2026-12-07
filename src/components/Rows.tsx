/* One-row-per-item list used on every page (the board keeps its columns). Tapping a row opens
   the slide-out Sheet. On phones each row folds into two lines: `main` + `side` on top, the
   `sub` columns underneath, `none` columns hidden. */
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { SortState } from '../lib/useSort';

export interface Col<T> {
  h: ReactNode;
  /** CSS grid width, e.g. '120px' or 'minmax(140px, 1.4fr)'. */
  w: string;
  c: (r: T) => ReactNode;
  /** Phone layout: first line left / first line right / second line / hidden. Default 'sub'. */
  m?: 'main' | 'side' | 'sub' | 'none';
  /** b = bold, k = quiet, r = right-aligned. */
  cls?: string;
  /** sort key (a key of the page's useSort options): the header becomes a sort button */
  sk?: string;
}

export function Rows<T extends { id: string }>({ rows, cols, onOpen, label, tone, rowLabel, sort, onSort }: {
  rows: T[];
  cols: Col<T>[];
  onOpen: (r: T) => void;
  label: string;
  /** Extra class for a row: 'late' (red edge), 'warn' (amber edge), 'dim'. */
  tone?: (r: T) => string | undefined;
  /** Screen-reader name of a row's button. */
  rowLabel?: (r: T) => string;
  /** current sort and the picker from useSort: headers with `sk` sort the list */
  sort?: SortState | null;
  onSort?: (k: string) => void;
}) {
  const grid = { gridTemplateColumns: `${cols.map((c) => c.w).join(' ')} 20px` };
  return (
    <div className="xrows" role="table" aria-label={label}>
      <div className="xrow xhead" role="row" style={grid}>
        {cols.map((c, i) => {
          const on = !!sort && !!c.sk && sort.k === c.sk;
          return (
            <span key={i} role="columnheader" aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={`xc ${c.cls?.includes('r') ? 'r' : ''}`}>
              {c.sk && onSort ? (
                <button type="button" className={`xsort ${on ? 'on' : ''}`} onClick={() => onSort(c.sk!)} title="按这一栏排序，再按一次反过来">
                  {c.h}<Icon name={on ? (sort!.dir === 'asc' ? 'up' : 'down') : 'sort'} size={12} stroke={on ? 2.6 : 2} />
                </button>
              ) : c.h}
            </span>
          );
        })}
        <span />
      </div>
      {rows.map((r) => (
        <button key={r.id} type="button" role="row" className={`xrow ${tone?.(r) || ''}`} style={grid} onClick={() => onOpen(r)} aria-label={rowLabel?.(r)}>
          {cols.map((c, i) => <span key={i} role="cell" className={`xc m-${c.m || 'sub'} ${c.cls || ''}`}>{c.c(r)}</span>)}
          <i className="xbr" aria-hidden="true" />
          <span className="xgo" aria-hidden="true"><Icon name="right" size={16} /></span>
        </button>
      ))}
    </div>
  );
}

/** Coloured dot + text, for a status cell. */
// 完成（绿色）或传入 still 时圆点只保留静止光圈，不呼吸闪烁
export const Dot = ({ tone, still, children }: { tone: string; still?: boolean; children: ReactNode }) => <span className="xdot"><i className={still || tone === 'green' ? 'still' : undefined} style={{ background: `var(--${tone})` }} />{children}</span>;
