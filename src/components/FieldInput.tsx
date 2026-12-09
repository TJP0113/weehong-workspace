import type { FieldDef } from '../lib/types';
import { CustomerInput } from './CustomerInput';
import { DateInput } from './DateInput';

export function FieldInput({ f, value, onChange, disabled }: { f: FieldDef; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const id = `f-${f.id}`;
  return (
    <div className="field">
      <label htmlFor={id}>{f.label}{f.required ? ' *' : ''}{f.unit ? `（${f.unit}）` : ''}</label>
      {f.type === 'select' ? (
        <select id={id} className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">请选择</option>
          {(f.options || []).map((o) => <option key={o}>{o}</option>)}
        </select>
      ) : f.type === 'customer' ? (
        // customer names are searched in the AutoCount index as you type (the list is never loaded whole)
        <CustomerInput id={id} value={value} disabled={disabled} onChange={onChange} />
      ) : f.type === 'date' ? (
        <DateInput id={id} value={value} disabled={disabled} onChange={onChange} />
      ) : (
        <>
          <input id={id} className="input" disabled={disabled}
            type="text" inputMode={f.type === 'number' ? 'numeric' : undefined}
            value={value} onChange={(e) => onChange(e.target.value)} />
        </>
      )}
    </div>
  );
}
