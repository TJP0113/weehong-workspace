import { useMemo, useState } from 'react';
import { useApp } from '../lib/app';
import { useCollection } from '../lib/store';
import { qPartsByCode, qPartsByName, useDebounced } from '../lib/queries';
import type { Part, WsPart } from '../lib/types';
import { includesAny } from '../lib/utils';
import { Icon } from './Icon';
import { PartForm } from './PartForm';
import { Modal } from './ui';

export type NewLine = Omit<WsPart, 'id'>;

type Group = { id: string; name?: string; en?: string; options: string[] };

/** Key in `sel` holding the picked combinations when a part has two or more position groups. */
const COMBO = '__combo';
const groupsOf = (part: Part, groups: Group[]) => (part.groups || []).map((g) => groups.find((x) => x.id === g)).filter(Boolean) as Group[];
/** English word for an option, taken from the group's "Front / Rear" style English name. */
const enOf = (g: Group, o: string) => { const en = (g.en || '').split('/').map((x) => x.trim()); return en.length === g.options.length ? en[g.options.indexOf(o)].toUpperCase() : ''; };
function combosOf(gs: Group[]) {
  let c: string[][] = [[]];
  gs.forEach((g) => { c = c.flatMap((x) => g.options.map((o) => [...x, o])); });
  return c;
}
const comboKey = (c: string[]) => c.join('|');
const comboLabel = (gs: Group[], c: string[]) => ({ zh: c.join(''), en: c.map((o, i) => enOf(gs[i], o)).filter(Boolean).join(' ') });

/** Builds the lines for one part. One group: every chosen option is a line. Two or more groups
    (e.g. 前/后 + 左/右): each chosen combination such as 前左 FRONT LH is a line. */
export function linesFor(part: Part, groups: Group[], sel: Record<string, string[]>, qty: number, note = '', state: NewLine['state'] = 'issued'): NewLine[] | null {
  const gs = groupsOf(part, groups);
  const line = (position: string): NewLine => ({ code: part.code, name: part.name, position, qty, unit: part.unit, note, state });
  if (gs.length >= 2) {
    const picked = combosOf(gs).filter((c) => (sel[COMBO] || []).includes(comboKey(c)));
    if (!picked.length) return null;
    return picked.map((c) => { const l = comboLabel(gs, c); return line(l.en ? `${l.zh} ${l.en}` : l.zh); });
  }
  if (!gs.length) return [line('')];
  const g = gs[0];
  const chosen = g.options.filter((o) => (sel[g.id] || []).includes(o));
  return chosen.length ? chosen.map((o) => line(o)) : null;
}

export function PositionPicker({ part, sel, setSel }: { part: Part; sel: Record<string, string[]>; setSel: (s: Record<string, string[]>) => void }) {
  const { positions } = useApp();
  const gs = groupsOf(part, positions);
  if (!gs.length) return <p className="muted small" style={{ margin: 0 }}>此零件没有设定位置区分，直接加入。</p>;
  if (gs.length >= 2) {
    const all = combosOf(gs);
    const cur = sel[COMBO] || [];
    const flip = (k: string) => setSel({ ...sel, [COMBO]: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] });
    const allOn = cur.length === all.length;
    return (
      <div className="col" style={{ gap: 10 }}>
        {gs[0].options.map((first) => (
          <div key={first} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <span className="k" style={{ width: 64 }}>{first}{enOf(gs[0], first) ? ` ${enOf(gs[0], first)}` : ''}</span>
            <div className="chips">
              {all.filter((c) => c[0] === first).map((c) => {
                const k = comboKey(c);
                const on = cur.includes(k);
                const l = comboLabel(gs, c);
                return <button key={k} type="button" aria-pressed={on} className={`choice poschoice ${on ? 'on' : ''}`} onClick={() => flip(k)}><b>{l.zh}</b>{l.en && <small className="notranslate">{l.en}</small>}</button>;
              })}
            </div>
          </div>
        ))}
        <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSel({ ...sel, [COMBO]: allOn ? [] : all.map(comboKey) })}>{allOn ? '全部取消' : '全部位置'}</button>
      </div>
    );
  }
  const g = gs[0];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      <span className="k" style={{ width: 100 }}>{g.name}</span>
      <div className="chips">
        {g.options.map((o) => {
          const on = (sel[g.id] || []).includes(o);
          return <button key={o} type="button" aria-pressed={on} className={`choice poschoice ${on ? 'on' : ''}`}
            onClick={() => setSel({ ...sel, [g.id]: on ? sel[g.id].filter((x) => x !== o) : g.options.filter((x) => x === o || (sel[g.id] || []).includes(x)) })}><b>{o}</b>{enOf(g, o) && <small className="notranslate">{enOf(g, o)}</small>}</button>;
        })}
      </div>
    </div>
  );
}

export function AddPartDialog({ title, onClose, onAdd }: { title: string; onClose: () => void; onAdd: (lines: NewLine[]) => Promise<void> | void }) {
  const { positions, can } = useApp();
  const [state, setState] = useState<NewLine['state']>('issued');
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  // search the server by name or code as the person types (never load the whole parts list)
  const dq = useDebounced(q);
  const on = dq.trim().length >= 1;
  const byName = useCollection<Part>(on ? 'parts' : null, qPartsByName(dq));
  const byCode = useCollection<Part>(on ? 'parts' : null, qPartsByCode(dq));
  const parts = on ? (byName && byCode ? [...byName, ...byCode.filter((p) => !byName.some((x) => x.id === p.id))] : null) : [];
  const [pick, setPick] = useState<Part | null>(null);
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const results = useMemo(() => (parts || []).slice(0, 8), [parts]);
  const lines = pick ? linesFor(pick, positions, sel, qty, note, state) : null;
  return (
    <Modal title="加入零件" sub={title} onClose={onClose} wide>
      <label className="searchbox" style={{ maxWidth: 'none', height: 48 }}><Icon name="search" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索零件名称" aria-label="搜索零件" /></label>
      <div className="col" style={{ gap: 6 }}>
        {results.map((p) => {
          const on = pick?.id === p.id;
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => { setPick(p); setSel({}); }} className="choice" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, textAlign: 'left', ...(on ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' } : {}) }}>
              <span className="col" style={{ gap: 2, flex: 1 }}><b>{p.name}</b><span className="small muted">{p.spec}{(p.groups || []).length ? `${p.spec ? ' · ' : ''}位置：${(p.groups || []).map((g) => positions.find((x) => x.id === g)?.name).join(' · ')}` : ''}</span></span>
            </button>
          );
        })}
        {!on && <p className="muted small" style={{ margin: 0 }}>输入零件名称的开头，例如 brake</p>}
        {on && parts && results.length === 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <span className="muted">零件库里没有「{q.trim()}」。</span>
            {can('parts.edit') ? <button className="btn ghost sm" type="button" onClick={() => setAdding(true)}><Icon name="plus" />新增这个零件</button> : <span className="small muted">请仓库管理员先在仓库新增。</span>}
          </div>
        )}
      </div>
      {pick && (
        <div className="sub col" style={{ gap: 12, padding: 16 }}>
          <b>选择位置 <span className="small muted" style={{ fontWeight: 400 }}>可多选，每个组合加入一行</span></b>
          <PositionPicker part={pick} sel={sel} setSel={setSel} />
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div className="field"><span className="lbl">每个位置的数量</span>
              <div style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--line)', borderRadius: 12, background: 'var(--input)' }}>
                <button type="button" className="iconbtn" style={{ border: 0, background: 'transparent' }} aria-label="减少" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <span style={{ minWidth: 36, textAlign: 'center', fontWeight: 600 }}>{qty}</span>
                <button type="button" className="iconbtn" style={{ border: 0, background: 'transparent' }} aria-label="增加" onClick={() => setQty(qty + 1)}>+</button>
              </div>
            </div>
            <div className="field" style={{ flex: '1 1 220px' }}><label htmlFor="pnote">备注（选填）</label><input id="pnote" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：原厂件 / 顾客自备" /></div>
          </div>
          <div className="field"><span className="lbl">仓库有没有货</span>
            <div className="seg" role="radiogroup" aria-label="仓库有没有货" style={{ alignSelf: 'flex-start' }}>
              <button type="button" role="radio" aria-checked={state === 'issued'} className={state === 'issued' ? 'on' : ''} onClick={() => setState('issued')}>有货 · 已领料</button>
              <button type="button" role="radio" aria-checked={state === 'waiting'} className={state === 'waiting' ? 'on' : ''} onClick={() => setState('waiting')}>缺货 · 待料</button>
            </div>
            {state === 'waiting' && <span className="small" style={{ color: 'var(--amber-ink)' }}>加入后会通知仓库管理员订货；到货后在工作表标为已领料</span>}
          </div>
          {lines ? <div className="col" style={{ gap: 4 }}>{lines.map((l, i) => <span key={i} className="small">· {l.name}{l.position ? `（${l.position}）` : ''} × {l.qty}{l.state === 'waiting' ? ' · 待料' : ''}</span>)}</div> : <span className="small" style={{ color: 'var(--amber-ink)' }}>至少选一个位置</span>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={!lines} onClick={async () => { await onAdd(lines!); onClose(); }}>加入 {lines?.length || 0} 行</button>
      </div>
      {adding && <PartForm initialName={q.trim()} onClose={() => setAdding(false)} onSaved={(p) => { setPick(p); setSel({}); setQ(p.name); }} />}
    </Modal>
  );
}
