import { useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/app';
import { useCollection } from '../lib/store';
import { qPartsByCode, qPartsByName, qWords, useDebounced } from '../lib/queries';
import type { Part, WsPart } from '../lib/types';
import { includesAny, oneDot } from '../lib/utils';
import { Icon } from './Icon';
import { PartForm } from './PartForm';
import { Sheet } from './Sheet';
import { ActButton } from './ui';
import { TplList, useTplPick, type TplService } from './PartTemplatePanel';
import { wsTypeLabel, type WorksheetType, type WsEntry } from '../lib/types';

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
export function linesFor(part: Part, groups: Group[], sel: Record<string, string[]>, qty: number, note = '', state: NewLine['state'] = 'ready'): NewLine[] | null {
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

/** 加入零件：从右边滑出（手机从下方滑上）。有默认清单的工作表类型，第一个分页是「xx 清单」，第二个是搜索零件库。 */
export function AddPartDialog({ title, onClose, onAdd, tpl }: {
  title: string; onClose: () => void; onAdd: (lines: NewLine[]) => Promise<void> | void;
  tpl?: { types: WorksheetType[]; parts: WsPart[]; entries: WsEntry[]; onAdd: (lines: NewLine[], services: TplService[]) => Promise<void> };
}) {
  const { positions, can } = useApp();
  const t = useTplPick(tpl?.types || [], tpl?.parts || [], tpl?.entries || []);
  const hasTpl = !!tpl && t.groups.length > 0;
  const [tab, setTab] = useState<'tpl' | 'search'>(hasTpl ? 'tpl' : 'search');
  const [state, setState] = useState<NewLine['state']>('ready');
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  // search the server by name or code as the person types (never load the whole parts list)
  const dq = useDebounced(q);
  const on = dq.trim().length >= 1;
  const byName = useCollection<Part>(on ? 'parts' : null, qPartsByName(dq));
  const byCode = useCollection<Part>(on ? 'parts' : null, qPartsByCode(dq));
  // 名字中间的字（打 FILTER 找到 OIL FILTER）
  const wq = qWords(dq, 20);
  const byWord = useCollection<Part>(on && wq ? 'parts' : null, wq || {});
  const parts = on ? (byName && byCode ? [...new Map([...byName, ...byCode, ...(byWord || []).filter((p) => includesAny([p.name, p.code], dq))].map((p) => [p.id, p])).values()] : null) : [];
  const [pick, setPick] = useState<Part | null>(null);
  const [sel, setSel] = useState<Record<string, string[]>>({});
  // 数量可以直接打（含半个，例如 0.5），也可以按 − / +
  const [qtyText, setQtyText] = useState('1');
  const qty = Number(qtyText) || 0;
  const setQty = (n: number) => setQtyText(String(n));
  const searchRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const results = useMemo(() => (parts || []).slice(0, 8), [parts]);
  const placed = pick ? linesFor(pick, positions, sel, qty, note, state) : null;
  const lines = qty > 0 ? placed : null;
  const close = onClose;
  const addTpl = async () => {
    const { lines: ls, services } = t.build();
    await tpl!.onAdd(ls, services); t.clear(); close();
  };
  // 加入后留在这里，清空搜索，接着找下一个零件
  const addMore = async () => {
    await onAdd(lines!);
    setPick(null); setSel({}); setQty(1); setNote(''); setQ('');
    searchRef.current?.focus();
  };
  // 搜索时也会列出默认清单里名称相符的零件（例如 DRAG LINK），勾选后用默认清单的方式加入
  const tplHits = !!tpl && on ? t.allGroups.some((g) => g.items.some((it) => it.name.toUpperCase().includes(dq.trim().toUpperCase()) || (it.code || '').toUpperCase().includes(dq.trim().toUpperCase()))) : false;
  const foot = tab === 'tpl' || (t.picked.length > 0 && !lines) ? (
    <>
      <span className="small qfoot-note">{t.picked.length === 0 ? '点一行勾选，可以一次选多项' : t.missing.length ? `还要选规格、位置或填数量：${t.missing.map((m) => m.it.name).join('、')}` : `已选 ${t.summary}`}</span>
      {t.picked.length > 0 && <button className="btn ghost" type="button" onClick={t.clear}>清除</button>}
      <ActButton className="btn" disabled={t.picked.length === 0 || t.missing.length > 0} onClick={addTpl}><Icon name="plus" />加入</ActButton>
    </>
  ) : (
    <>
      <button className="btn ghost" type="button" onClick={close}>取消</button>
      {pick && <ActButton className="btn ghost" disabled={!lines} onClick={addMore}>加入并继续</ActButton>}
      <ActButton className="btn" disabled={!lines} onClick={async () => { await onAdd(lines!); close(); }}>加入 {lines?.length || 0} 行</ActButton>
    </>
  );
  return (
    <Sheet label="加入零件" title="加入零件" sub={title} onClose={close} foot={foot} wide>
      {hasTpl && (
        <div className="seg qtabs" role="tablist" aria-label="加入方式">
          <button type="button" role="tab" aria-selected={tab === 'tpl'} className={tab === 'tpl' ? 'on' : ''} onClick={() => setTab('tpl')}>默认清单</button>
          <button type="button" role="tab" aria-selected={tab === 'search'} className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>搜索零件</button>
        </div>
      )}
      {tab === 'tpl' && hasTpl && <>
        {/* 按工作表类型列出；每个类型一个小标签（多个类型时不会挤成一长串） */}
        <div className="tpltypes"><span className="small muted">按类型列出</span>{tpl!.types.map((t) => <span key={t} className="tag">{wsTypeLabel(t)}</span>)}</div>
        <p className="small muted" style={{ margin: 0 }}>零件加入后为待料并通知货仓；服务事项加入维修事项</p>
        <TplList t={t} />
      </>}
      {tab === 'search' && <>
      <label className="searchbox" style={{ maxWidth: 'none', height: 48 }}><Icon name="search" /><input ref={searchRef} autoFocus={!hasTpl} value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索零件名称或编号" aria-label="搜索零件" /></label>
      {tplHits && <TplList t={t} query={dq} />}
      <div className="col" style={{ gap: 6 }}>
        {tplHits && results.length > 0 && <div className="tsub">零件库</div>}
        {results.map((p) => {
          const on = pick?.id === p.id;
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => { setPick(p); setSel({}); }} className="choice" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, textAlign: 'left', ...(on ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' } : {}) }}>
              <span className="col" style={{ gap: 2, flex: 1 }}><b>{p.name}</b><span className="small muted">{p.spec}{(p.groups || []).length ? `${p.spec ? ' · ' : ''}位置：${(p.groups || []).map((g) => positions.find((x) => x.id === g)?.name).join(' · ')}` : ''}</span></span>
            </button>
          );
        })}
        {!on && <p className="muted small" style={{ margin: 0 }}>打零件名称的任何一段，例如 brake</p>}
        {on && parts && results.length === 0 && !tplHits && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <span className="muted">零件库里没有「{q.trim()}」。</span>
            {can('parts.edit') ? <button className="btn ghost sm" type="button" onClick={() => setAdding(true)}><Icon name="plus" />新增这个零件</button> : <span className="small muted">请货仓管理员先在货仓新增。</span>}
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
                <button type="button" className="iconbtn" style={{ border: 0, background: 'transparent' }} aria-label="减少" onClick={() => setQty(Math.max(1, Math.ceil(qty) - 1))}>−</button>
                <input className="qtyinput" type="text" inputMode="decimal" value={qtyText} aria-label="每个位置的数量" aria-invalid={!(qty > 0)} onFocus={(e) => e.target.select()} onChange={(e) => setQtyText(oneDot(e.target.value.replace(',', '.')))} />
                <button type="button" className="iconbtn" style={{ border: 0, background: 'transparent' }} aria-label="增加" onClick={() => setQty(Math.floor(qty) + 1)}>+</button>
              </div>
            </div>
            <div className="field" style={{ flex: '1 1 220px' }}><label htmlFor="pnote">备注（选填）</label><input id="pnote" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：原厂件 / 顾客自备" /></div>
          </div>
          <div className="field"><span className="lbl">零件准备好了吗</span>
            <div className="seg" role="radiogroup" aria-label="零件准备好了吗" style={{ alignSelf: 'flex-start' }}>
              <button type="button" role="radio" aria-checked={state === 'ready'} className={state === 'ready' ? 'on' : ''} onClick={() => setState('ready')}>已备好 · 通知维修员领取</button>
              <button type="button" role="radio" aria-checked={state === 'waiting'} className={state === 'waiting' ? 'on' : ''} onClick={() => setState('waiting')}>待料 · 准备中 / 订货</button>
            </div>
            {state === 'waiting' && <span className="small" style={{ color: 'var(--amber-ink)' }}>备好后在工作表标为已备好，会通知维修员来领取</span>}
          </div>
          {lines ? <div className="col" style={{ gap: 4 }}>{lines.map((l, i) => <span key={i} className="small">· {l.name}{l.position ? `（${l.position}）` : ''} × {l.qty}{l.state === 'waiting' ? ' · 待料' : ' · 已备好'}</span>)}</div> : <span className="small" style={{ color: 'var(--amber-ink)' }}>{placed ? '数量要大过 0' : '至少选一个位置'}</span>}
        </div>
      )}
      </>}
      {adding && <PartForm initialName={q.trim()} onClose={() => setAdding(false)} onSaved={(p) => { setPick(p); setSel({}); setQ(p.name); }} />}
    </Sheet>
  );
}
