/* 单位（UOM）输入：可以直接打，也可以按右边的箭头从仓库设定的常用单位里点选 */
import { useEffect, useId, useRef, useState } from 'react';
import { useApp } from '../lib/app';
import { Icon } from './Icon';

export function UomInput({ value, onChange, id, label = '单位 UOM' }: { value: string; onChange: (v: string) => void; id?: string; label?: string }) {
  const { uoms } = useApp();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lid = useId();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="uom" ref={box}>
      <input id={id} className="input" value={value} aria-label={label} autoComplete="off"
        onChange={(e) => onChange(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
      <button type="button" className="uom-btn" aria-label="选常用单位" aria-expanded={open} aria-controls={lid} onClick={() => setOpen(!open)}><Icon name="down" size={14} /></button>
      {open && (
        <div className="uom-pop" id={lid} role="listbox" aria-label="常用单位">
          {uoms.map((u) => (
            <button key={u} type="button" role="option" aria-selected={u === value} className={`uom-opt ${u === value ? 'on' : ''}`} onClick={() => { onChange(u); setOpen(false); }}>{u}</button>
          ))}
        </div>
      )}
    </div>
  );
}
