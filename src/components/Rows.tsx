/* One-row-per-item list used on every page (the board keeps its columns). Tapping a row opens
   the slide-out Sheet. On phones each row folds into two lines: `main` + `side` on top, the
   `sub` columns underneath, `none` columns hidden. */
import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface Col<T> {
  h: ReactNode;
  /** CSS grid width, e.g. '120px' or 'minmax(140px, 1.4fr)'. */
  w: string;
  c: (r: T) => ReactNode;
  /** Phone layout: first line left / first line right / second line / hidden. Default 'sub'. */
  m?: 'main' | 'side' | 'sub' | 'none';
  /** b = bold, k = quiet, r = right-aligned. */
  cls?: string;
}

export function Rows<T extends { id: string }>({ rows, cols, onOpen, label, tone, rowLabel }: {
  rows: T[];
  cols: Col<T>[];
  onOpen: (r: T) => void;
  label: string;
  /** Extra class for a row: 'late' (red edge), 'warn' (amber edge), 'dim'. */
  tone?: (r: T) => string | undefined;
  /** Screen-reader name of a row's button. */
  rowLabel?: (r: T) => string;
}) {
  const grid = { gridTemplateColumns: `${cols.map((c) => c.w).join(' ')} 20px` };
  return (
    <div className="xrows" role="table" aria-label={label}>
      <div className="xrow xhead" role="row" style={grid}>{cols.map((c, i) => <span key={i} role="columnheader" className={`xc ${c.cls?.includes('r') ? 'r' : ''}`}>{c.h}</span>)}<span /></div>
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
export const Dot = ({ tone, children }: { tone: string; children: ReactNode }) => <span className="xdot"><i style={{ background: `var(--${tone})` }} />{children}</span>;
