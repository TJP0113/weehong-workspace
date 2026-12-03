/* Customer name box: type the start of a name or an AutoCount code and pick from the matches.
   A name not in the list can still be typed in by hand (walk-in customers). */
import { useId, useState } from 'react';
import { useCollection } from '../lib/store';
import { useDebounced } from '../lib/queries';
import { customerPhone, qCustomersByCode, qCustomersByName } from '../lib/customers';
import type { Customer } from '../lib/types';

export function CustomerInput({ id, value, onChange, onPick, disabled, autoFocus }: {
  id?: string; value: string; onChange: (v: string) => void; onPick?: (c: Customer) => void; disabled?: boolean; autoFocus?: boolean;
}) {
  const auto = useId();
  const inputId = id || auto;
  const listId = `${inputId}-list`;
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const dq = useDebounced(value);
  const on = open && dq.trim().length >= 1;
  const byName = useCollection<Customer>(on ? 'customers' : null, qCustomersByName(dq));
  const byCode = useCollection<Customer>(on ? 'customers' : null, qCustomersByCode(dq, 4));
  const list = on ? [...(byName || []), ...(byCode || []).filter((c) => !(byName || []).some((x) => x.id === c.id))].filter((c) => c.active !== false).slice(0, 8) : [];
  // the box already holds exactly this customer: no need to keep the list open
  const exact = list.length === 1 && list[0].name === value;
  const show = on && list.length > 0 && !exact;
  const pick = (c: Customer) => { onChange(c.name); onPick?.(c); setOpen(false); setHi(-1); };
  return (
    <div className="cpick">
      <input id={inputId} className="input" value={value} disabled={disabled} autoFocus={autoFocus} autoComplete="off"
        role="combobox" aria-expanded={show} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={show && hi >= 0 ? `${listId}-${hi}` : undefined}
        placeholder="输入顾客名字或 AutoCount 编号"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % list.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi - 1 + list.length) % list.length); }
          else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); pick(list[hi]); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {show && (
        <ul className="cpick-list" id={listId} role="listbox" aria-label="AutoCount 顾客">
          {list.map((c, i) => {
            const ph = customerPhone(c);
            return (
              <li key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''}
                onMouseDown={(e) => { e.preventDefault(); pick(c); }}>
                <b>{c.name}</b>
                <span className="small muted num">{[c.code, ph].filter(Boolean).join(' · ')}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
