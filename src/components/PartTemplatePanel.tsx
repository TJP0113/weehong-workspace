import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { tplGroupsFor, tplName, type TplGroup, type TplItem } from '../lib/partTemplates';
import type { WorksheetType, WsPart } from '../lib/types';
import type { NewLine } from './AddPartDialog';

type Pick = { specs: string[]; pos: string[]; qty: string; note: string };

/** 默认零件清单：按工作表类型列出 ITEM 清单，勾选（并点选规格 / 位置）后一次加入零件清单，状态为待料。 */
export function PartTemplatePanel({ types, parts, onAdd }: { types: WorksheetType[]; parts: WsPart[]; onAdd: (lines: NewLine[]) => Promise<void> }) {
  const groups = useMemo(() => tplGroupsFor(types), [types]);
  const [sel, setSel] = useState<Record<string, Pick>>({});
  // 各组默认收起，同时只展开一组
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const added = useMemo(() => new Set(parts.map((p) => p.tpl).filter(Boolean) as string[]), [parts]);
  if (!groups.length) return null;

  const qtyOk = (p: Pick) => Number(p.qty) > 0;
  const ready = (it: TplItem, p: Pick) => (it.specs || []).every((_, i) => !!p.specs[i]) && (!it.pos || p.pos.length > 0) && qtyOk(p);
  const picked = groups.flatMap((g) => g.items.filter((it) => sel[it.key]).map((it) => ({ g, it, p: sel[it.key] })));
  const missing = picked.filter(({ it, p }) => !ready(it, p));
  const lineCount = picked.reduce((n, { it, p }) => n + (it.pos ? Math.max(1, p.pos.length) : 1), 0);

  const toggle = (it: TplItem) => setSel((s) => {
    const n = { ...s };
    if (n[it.key]) delete n[it.key];
    else n[it.key] = { specs: (it.specs || []).map((o) => (o.length === 1 ? o[0] : '')), pos: [], qty: '1', note: '' };
    return n;
  });
  const setSpec = (it: TplItem, i: number, v: string) => setSel((s) => { const p = s[it.key]; const specs = [...p.specs]; specs[i] = v; return { ...s, [it.key]: { ...p, specs } }; });
  const setField = (it: TplItem, k: 'qty' | 'note', v: string) => setSel((s) => ({ ...s, [it.key]: { ...s[it.key], [k]: v } }));
  const togglePos = (it: TplItem, v: string) => setSel((s) => { const p = s[it.key]; return { ...s, [it.key]: { ...p, pos: p.pos.includes(v) ? p.pos.filter((x) => x !== v) : [...p.pos, v] } }; });

  const add = async () => {
    const lines: NewLine[] = picked.flatMap(({ g, it, p }) => {
      const base = { code: '', name: tplName(it, p.specs), qty: Number(p.qty), unit: '', note: [it.hint, p.note.trim()].filter(Boolean).join(' · '), state: 'waiting' as const, category: g.name, tpl: it.key };
      return it.pos ? it.pos.filter((x) => p.pos.includes(x)).map((position) => ({ ...base, position })) : [{ ...base, position: '' }];
    });
    setBusy(true);
    try { await onAdd(lines); setSel({}); } finally { setBusy(false); }
  };

  const isOpen = (g: TplGroup) => open === g.key;

  return (
    <section className="card tight tplcard" aria-labelledby="tpl-h">
      <div className="tplhead">
        <h2 id="tpl-h">默认零件清单</h2>
        <span className="small muted">勾选这次要用的零件，加入后状态为待料，货仓会收到通知</span>
      </div>
      {picked.length > 0 && (
        <div className="tplbar">
          <span className="small">{missing.length ? `还要选规格、位置或填数量：${missing.map((m) => m.it.name).join('、')}` : `已选 ${picked.length} 项，共 ${lineCount} 行`}</span>
          <div className="chips">
            <button type="button" className="btn ghost sm" onClick={() => setSel({})}>清除</button>
            <button type="button" className="btn sm" disabled={busy || missing.length > 0} onClick={add}><Icon name="plus" />加入零件清单（待料）</button>
          </div>
        </div>
      )}
      {groups.map((g) => {
        const done = g.items.filter((it) => added.has(it.key)).length;
        return (
          <div key={g.key} className="tplgroup">
            <button type="button" className="tplgtitle" aria-expanded={isOpen(g)} onClick={() => setOpen((o) => (o === g.key ? null : g.key))}>
              <span>{g.name}</span>
              <span className="small muted">{done ? `已加入 ${done} / ${g.items.length}` : `${g.items.length} 项`}</span>
              <Icon name={isOpen(g) ? 'up' : 'down'} size={14} />
            </button>
            {isOpen(g) && (
              <div className="tplitems">
                {g.items.map((it) => {
                  const p = sel[it.key];
                  const has = added.has(it.key);
                  return (
                    <div key={it.key} className={`tplitem ${p ? 'on' : ''} ${has ? 'has' : ''}`} onClick={(e) => { if (!p && e.target === e.currentTarget) toggle(it); }}>
                      <button type="button" className="tplpick" aria-pressed={!!p} onClick={() => toggle(it)}>
                        <span className="tplbox">{p && <Icon name="check" size={12} stroke={3} />}</span>
                        <span className="tplname">{it.name}</span>
                        {has && <span className="tag">已加入</span>}
                      </button>
                      {!p && (it.specs || it.pos) && <span className="tplmeta" onClick={() => toggle(it)}>{[...(it.specs || []).map((o) => o.join(' / ')), ...(it.pos ? [it.pos.join(' / ')] : [])].join('　')}</span>}
                      {it.hint && <span className="tplhint">{it.hint}</span>}
                      {p && (
                        <div className="tplopts">
                          {(it.specs || []).map((o, i) => (
                            <div key={i} className="tplrow" role="radiogroup" aria-label={`${it.name} 规格`}>
                              {o.map((v) => <button key={v} type="button" role="radio" aria-checked={p.specs[i] === v} className={`tplchip ${p.specs[i] === v ? 'on' : ''}`} onClick={() => setSpec(it, i, v)}>{v}</button>)}
                            </div>
                          ))}
                          {it.pos && (
                            <div className="tplrow" aria-label={`${it.name} 位置`}>
                              {it.pos.map((v) => <button key={v} type="button" aria-pressed={p.pos.includes(v)} className={`tplchip ${p.pos.includes(v) ? 'on' : ''}`} onClick={() => togglePos(it, v)}>{v}</button>)}
                            </div>
                          )}
                          <div className="tplfields">
                            <label className="tplqty"><span>数量{it.pos ? '（每个位置）' : ''}</span><input className="input" type="number" inputMode="decimal" min="0" step="any" value={p.qty} aria-invalid={!qtyOk(p)} onChange={(e) => setField(it, 'qty', e.target.value)} /></label>
                            <label className="tplnote"><span>备注</span><input className="input" value={p.note} placeholder="选填" onChange={(e) => setField(it, 'note', e.target.value)} /></label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
