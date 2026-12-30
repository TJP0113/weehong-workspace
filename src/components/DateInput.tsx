/* 日期输入：一律显示 DD/MM/YYYY（浏览器自带的日期框会跟电脑的地区设定，常变成 MM/DD/YYYY）。
   可以直接打数字（斜线会自动补上），也可以按右边的日历图标点选。存进系统的还是 YYYY-MM-DD。 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

const toDmy = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
/** 打字时自动补斜线：0912 → 09/12，09122026 → 09/12/2026；自己打斜线的，个位数补 0：9/12/2026 → 09/12/2026。
    pad = false：正在删字，先不要补 0 */
function mask(s: string, pad = true) {
  const p = s.replace(/[-.\s]/g, '/').split('/').map((x) => x.replace(/\D/g, ''));
  let dd = p[0] || '', mm = p[1] || '', yy = p.slice(2).join('');
  if (dd.length > 2) { mm = dd.slice(2) + mm; dd = dd.slice(0, 2); } else if (pad && dd.length === 1 && p.length > 1) dd = `0${dd}`;
  if (mm.length > 2) { yy = mm.slice(2) + yy; mm = mm.slice(0, 2); } else if (pad && mm.length === 1 && p.length > 2) mm = `0${mm}`;
  return [dd, mm, yy.slice(0, 4)].filter(Boolean).join('/');
}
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
    const v = mask(raw, raw.length > draft.length);
    setDraft(v);
    if (!v) { setBad(''); onChange(''); return; }
    if (v.length < 10) { setBad(''); return; }
    const iso = toIso(v);
    if (!iso) { setBad('没有这个日期'); return; }
    const why = check(iso);
    setBad(why);
    if (!why) onChange(iso);
  };
  /** 离开输入框：年份只打两个字的补成 20xx；还没打完的提醒，不要悄悄改回旧的 */
  const leave = () => {
    focused.current = false;
    if (bad || !draft) return;
    const full = mask(draft).replace(/^(\d{2}\/\d{2})\/(\d{2})$/, '$1/20$2');
    if (toIso(full)) { if (full !== draft || toIso(full) !== value) type(full); return; }
    const old = toDmy(value);
    setDraft(old || draft);
    setBad(old ? `日期没有打完，已改回 ${old}` : '日期还没打完，例如 09/12/2026');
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
        onBlur={leave} />
      <button type="button" className="dateinp-btn" aria-label="打开日历" disabled={disabled} onClick={open}><Icon name="cal" size={17} /></button>
      <input ref={picker} type="date" className="dateinp-native" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max}
        onChange={(e) => { setDraft(toDmy(e.target.value)); setBad(''); onChange(e.target.value); }} />
      {bad && <span className="dateinp-err" id={id ? `${id}-err` : undefined} role="alert">{bad}</span>}
    </div>
  );
}
