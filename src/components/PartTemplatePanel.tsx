import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { tplGroupsFor, tplName, UOMS, type TplGroup, type TplItem } from '../lib/partTemplates';
import type { WorksheetType, WsEntry, WsPart } from '../lib/types';
import type { NewLine } from './AddPartDialog';

type Pick = { specs: string[]; pos: string[]; qty: string; unit: string; note: string };
export type TplService = { text: string; tpl: string };

/** 默认零件清单：按工作表类型列出 ITEM 清单。
 *  零件：勾选并填规格 / 位置 / 数量 / 单位 / 型号或序号，一次加入零件清单（待料）。
 *  服务事项（洗车、喷漆、检查线路等）：勾选后加入维修事项，不进零件清单。 */
export function PartTemplatePanel({ types, parts, entries, onAdd }: { types: WorksheetType[]; parts: WsPart[]; entries: WsEntry[]; onAdd: (lines: NewLine[], services: TplService[]) => Promise<void> }) {
  const groups = useMemo(() => tplGroupsFor(types), [types]);
  const [sel, setSel] = useState<Record<string, Pick>>({});
  // 各组默认收起，同时只展开一组
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const added = useMemo(() => new Set([...parts.map((p) => p.tpl), ...entries.map((e) => e.tpl)].filter(Boolean) as string[]), [parts, entries]);
  if (!groups.length) return null;

  const isService = (it: TplItem) => it.kind === 'service';
  const qtyOk = (p: Pick) => Number(p.qty) > 0;
  const ready = (it: TplItem, p: Pick) => isService(it) || ((it.specs || []).every((_, i) => !!p.specs[i]) && (!it.pos || p.pos.length > 0) && qtyOk(p));
  const picked = groups.flatMap((g) => g.items.filter((it) => sel[it.key]).map((it) => ({ g, it, p: sel[it.key] })));
  const missing = picked.filter(({ it, p }) => !ready(it, p));
  const nParts = picked.filter(({ it }) => !isService(it)).reduce((n, { it, p }) => n + (it.pos ? Math.max(1, p.pos.length) : 1), 0);
  const nServices = picked.filter(({ it }) => isService(it)).length;

  const toggle = (it: TplItem) => setSel((s) => {
    const n = { ...s };
    if (n[it.key]) delete n[it.key];
    else n[it.key] = { specs: (it.specs || []).map((o) => (o.length === 1 ? o[0] : '')), pos: [], qty: '1', unit: 'PCS', note: '' };
    return n;
  });
  const setSpec = (it: TplItem, i: number, v: string) => setSel((s) => { const p = s[it.key]; const specs = [...p.specs]; specs[i] = v; return { ...s, [it.key]: { ...p, specs } }; });
  const setField = (it: TplItem, k: 'qty' | 'unit' | 'note', v: string) => setSel((s) => ({ ...s, [it.key]: { ...s[it.key], [k]: v } }));
  const togglePos = (it: TplItem, v: string) => setSel((s) => { const p = s[it.key]; return { ...s, [it.key]: { ...p, pos: p.pos.includes(v) ? p.pos.filter((x) => x !== v) : [...p.pos, v] } }; });

  const add = async () => {
    const lines: NewLine[] = picked.filter(({ it }) => !isService(it)).flatMap(({ g, it, p }) => {
      const base = { code: '', name: tplName(it, p.specs), qty: Number(p.qty), unit: p.unit.trim().toUpperCase(), note: [p.note.trim(), it.hint].filter(Boolean).join(' · '), state: 'waiting' as const, category: g.name, tpl: it.key };
      return it.pos ? it.pos.filter((x) => p.pos.includes(x)).map((position) => ({ ...base, position })) : [{ ...base, position: '' }];
    });
    const services: TplService[] = picked.filter(({ it }) => isService(it)).map(({ it, p }) => ({ text: [it.name, p.note.trim()].filter(Boolean).join(' · '), tpl: it.key }));
    setBusy(true);
    try { await onAdd(lines, services); setSel({}); } finally { setBusy(false); }
  };

  const isOpen = (g: TplGroup) => open === g.key;
  const summary = [nParts ? `${nParts} 行零件` : '', nServices ? `${nServices} 项服务` : ''].filter(Boolean).join('、');

  const card = (it: TplItem) => {
    const p = sel[it.key];
    const has = added.has(it.key);
    return (
      <div key={it.key} className={`tplitem ${p ? 'on' : ''} ${has ? 'has' : ''}`} onClick={(e) => { if (!p && e.target === e.currentTarget) toggle(it); }}>
        <button type="button" className="tplpick" aria-pressed={!!p} onClick={() => toggle(it)}>
          <span className="tplbox">{p && <Icon name="check" size={12} stroke={3} />}</span>
          <span className="tplname">{it.name}</span>
          {has && <span className="tag">已加入</span>}
        </button>
        {!p && <span className="tplmeta" onClick={() => toggle(it)}>{[...(it.specs || []).map((o) => o.join(' / ')), ...(it.pos ? [it.pos.join(' / ')] : []), it.hint || ''].filter(Boolean).join('　') || ' '}</span>}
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
            {it.hint && <span className="tplhint">{it.hint}</span>}
            {isService(it) ? (
              <div className="tplfields svc">
                <label><span>备注</span><input className="input" value={p.note} placeholder="选填" onChange={(e) => setField(it, 'note', e.target.value)} /></label>
              </div>
            ) : (
              <div className="tplfields">
                <label><span>{it.pos ? '数量（每个位置）' : '数量'}</span><input className="input" type="number" inputMode="decimal" min="0" step="any" value={p.qty} aria-invalid={!qtyOk(p)} onChange={(e) => setField(it, 'qty', e.target.value)} /></label>
                <label><span>单位 UOM</span><input className="input" list="tpl-uom" value={p.unit} onChange={(e) => setField(it, 'unit', e.target.value)} /></label>
                <label className="wide"><span>型号 / 序号</span><input className="input" value={p.note} placeholder="零件型号或 Serial No.（选填）" onChange={(e) => setField(it, 'note', e.target.value)} /></label>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="card tight tplcard" aria-labelledby="tpl-h">
      <datalist id="tpl-uom">{UOMS.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="tplhead">
        <h2 id="tpl-h">默认零件清单</h2>
        <span className="small muted">零件加入后为待料并通知货仓；服务事项加入维修事项</span>
      </div>
      {picked.length > 0 && (
        <div className="tplbar">
          <span className="small">{missing.length ? `还要选规格、位置或填数量：${missing.map((m) => m.it.name).join('、')}` : `已选 ${summary}`}</span>
          <div className="chips">
            <button type="button" className="btn ghost sm" onClick={() => setSel({})}>清除</button>
            <button type="button" className="btn sm" disabled={busy || missing.length > 0} onClick={add}><Icon name="plus" />加入</button>
          </div>
        </div>
      )}
      {groups.map((g) => {
        const done = g.items.filter((it) => added.has(it.key)).length;
        const svcs = g.items.filter(isService);
        const prts = g.items.filter((it) => !isService(it));
        return (
          <div key={g.key} className="tplgroup">
            <button type="button" className="tplgtitle" aria-expanded={isOpen(g)} onClick={() => setOpen((o) => (o === g.key ? null : g.key))}>
              <span>{g.name}</span>
              <span className="small muted">{done ? `已加入 ${done} / ${g.items.length}` : `${g.items.length} 项`}</span>
              <Icon name={isOpen(g) ? 'up' : 'down'} size={14} />
            </button>
            {isOpen(g) && <>
              {svcs.length > 0 && <>
                <div className="tplsub">服务事项 · 加入维修事项</div>
                <div className="tplitems">{svcs.map(card)}</div>
                <div className="tplsub">零件 · 加入零件清单（待料）</div>
              </>}
              <div className="tplitems">{prts.map(card)}</div>
            </>}
          </div>
        );
      })}
    </section>
  );
}
