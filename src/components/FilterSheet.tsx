/* 列表的「筛选」按钮：排序和其他筛选收在同一个面板（电脑从右边滑出，手机从下方滑上）。
   有改过排序（不是自己的默认）或有筛选时，按钮显示数字，一眼看出现在不是全部资料。 */
import { useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import type { Dir, SortOpt, SortState } from '../lib/useSort';

export interface Sorter<T> {
  sort: SortState | null;
  opts: SortOpt<T>[];
  mine: SortState | null;
  isDefault: boolean;
  canSave: boolean;
  choose: (k: string) => void;
  setDir: (d: Dir) => void;
  saveDefault: () => void;
  reset: () => void;
}

export function FilterButton<T>({ sorter, children, active = 0, onClear, label = '筛选与排序' }: {
  sorter: Sorter<T>;
  /** 其他筛选栏位（选填） */
  children?: ReactNode;
  /** 现在有几个筛选在用（不算排序） */
  active?: number;
  onClear?: () => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const n = active + (sorter.isDefault ? 0 : 1);
  const s = sorter.sort;
  const pickKey = (k: string) => { if (k !== (s?.k || '')) sorter.choose(k); };
  const star = (k: string) => ((sorter.mine?.k || '') === k ? <span title="我的默认"><Icon name="star" size={13} style={{ fill: "currentColor" }} /><span className="sr">我的默认</span></span> : null);
  return (
    <>
      <button className={`fpill ffilter ${n ? 'on' : ''}`} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="sort" size={15} />{label}{n > 0 && <b className="fcount" aria-label={`${n} 项`}>{n}</b>}
      </button>
      {open && (
        <Sheet label={label} title={label} onClose={() => setOpen(false)}
          foot={<>
            <button className="btn ghost" type="button" disabled={!n} onClick={() => { sorter.reset(); onClear?.(); }}>清除</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}><Icon name="check" />完成</button>
          </>}>
          {children && <div className="fsec">{children}</div>}
          <fieldset className="fsec">
            <legend>排序方式</legend>
            <div className="fopts" role="radiogroup" aria-label="排序方式">
              {[{ k: '', l: '默认排序' }, ...sorter.opts].map((o) => {
                const on = (s?.k || '') === o.k;
                return (
                  <button key={o.k || '-'} type="button" role="radio" aria-checked={on} className={`fopt ${on ? 'on' : ''}`} onClick={() => pickKey(o.k)}>
                    <span>{o.l}</span>{star(o.k)}{on && <Icon name="check" size={16} stroke={2.6} />}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {s && (
            <fieldset className="fsec">
              <legend>顺序</legend>
              <div className="fdir" role="radiogroup" aria-label="顺序">
                {(['asc', 'desc'] as const).map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={s.dir === d} className={`fopt ${s.dir === d ? 'on' : ''}`} onClick={() => sorter.setDir(d)}>
                    <Icon name={d === 'asc' ? 'up' : 'down'} size={15} stroke={2.2} /><span>{d === 'asc' ? '由小到大 / 由旧到新' : '由大到小 / 由新到旧'}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {sorter.canSave && (
            <div className="fsec">
              {sorter.isDefault
                ? <p className="kd" style={{ margin: 0 }}><Icon name="star" size={14} style={{ fill: 'currentColor', verticalAlign: '-2px' }} /> 这是你的默认排序，换电脑、手机也一样</p>
                : <button className="btn ghost" type="button" onClick={sorter.saveDefault}><Icon name="star" size={16} />把这个排序设为我的默认</button>}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
