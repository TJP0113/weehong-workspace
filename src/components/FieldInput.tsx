import type { FieldDef } from '../lib/types';
import { CustomerInput } from './CustomerInput';
import { DateInput } from './DateInput';

export function FieldInput({ f, value, onChange, disabled, onBlur }: { f: FieldDef; value: string; onChange: (v: string) => void; disabled?: boolean; onBlur?: () => void }) {
  const id = `f-${f.id}`;
  return (
    <div className="field">
      {/* 名称单独一个 span，翻译才对得上整个名称（不然会变成「Machines 型号」） */}
      <label htmlFor={id}><span>{f.label}</span>{f.required ? ' *' : ''}{f.unit ? <span>（{f.unit}）</span> : ''}</label>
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
            value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
        </>
      )}
    </div>
  );
}
