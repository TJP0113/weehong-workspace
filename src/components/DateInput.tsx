/* 日期输入：一律显示 DD/MM/YYYY（浏览器自带的日期框会跟电脑的地区设定，常变成 MM/DD/YYYY）。
   可以直接打数字（斜线会自动补上），也可以按右边的日历图标点选。存进系统的还是 YYYY-MM-DD。 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

const toDmy = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
/** 打字时自动补斜线：0912 → 09/12，09122026 → 09/12/2026 */
const mask = (s: string) => { const d = s.replace(/\D/g, '').slice(0, 8); return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/'); };
function toIso(dmy: string) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dmy);
  if (!m) return null;
  const [, dd, mm, yy] = m;
  const d = new Date(Number(yy), Number(mm) - 1, Number(dd));
  if (d.getFullYear() !== Number(yy) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd)) return null;
  return `${yy}-${mm}-${dd}`;
}

export function DateInput({ id, value, onChange, min, max, autoFocus, disabled, label }: {
  id?: string; value: string; onChange: (v: string) => void; min?: string; max?: string; autoFocus?: boolean; disabled?: boolean; label?: string;
}) {
  const [draft, setDraft] = useState(toDmy(value));
  const [bad, setBad] = useState('');
  const focused = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!focused.current) { setDraft(toDmy(value)); setBad(''); } }, [value]);

  const check = (iso: string) => (min && iso < min ? `不能早于 ${toDmy(min)}` : max && iso > max ? `不能晚于 ${toDmy(max)}` : '');
  const type = (raw: string) => {
    const v = mask(raw);
    setDraft(v);
    if (!v) { setBad(''); onChange(''); return; }
    if (v.length < 10) { setBad(''); return; }
    const iso = toIso(v);
    if (!iso) { setBad('没有这个日期'); return; }
    const why = check(iso);
    setBad(why);
    if (!why) onChange(iso);
  };
  const open = () => {
    const p = picker.current;
    if (!p) return;
    try { p.showPicker(); } catch { p.focus(); p.click(); }
  };
  return (
    <div className={`dateinp ${bad ? 'bad' : ''}`}>
      <input id={id} className="input" inputMode="numeric" placeholder="DD/MM/YYYY" autoComplete="off" autoFocus={autoFocus} disabled={disabled}
        aria-label={label} aria-invalid={!!bad} aria-describedby={bad && id ? `${id}-err` : undefined}
        value={draft} onChange={(e) => type(e.target.value)}
        onFocus={() => { focused.current = true; }}
        onBlur={() => { focused.current = false; if (!bad && draft && draft.length < 10) { setDraft(toDmy(value)); } }} />
      <button type="button" className="dateinp-btn" aria-label="打开日历" disabled={disabled} onClick={open}><Icon name="cal" size={17} /></button>
      <input ref={picker} type="date" className="dateinp-native" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max}
        onChange={(e) => { setDraft(toDmy(e.target.value)); setBad(''); onChange(e.target.value); }} />
      {bad && <span className="dateinp-err" id={id ? `${id}-err` : undefined} role="alert">{bad}</span>}
    </div>
  );
}
