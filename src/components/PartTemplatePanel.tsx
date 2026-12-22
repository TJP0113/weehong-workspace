/* 默认零件清单（按工作表类型），放在「加入零件」面板的第一个分页。
   一行一项：点一行勾选，在那行下面展开规格 / 位置 / 数量 / 单位 / 型号；各组默认收起，同时只展开一组。
   零件加入零件清单（待料）；服务事项（洗车、喷漆、检查线路等）加入维修事项。 */
import { useMemo, useState } from 'react';
import { useApp } from '../lib/app';
import { useCollection } from '../lib/store';
import { UomInput } from './UomInput';
import { Icon } from './Icon';
import { TPL_CATEGORIES, TPL_GROUPS, tplGroupsFor, tplName, withCustomParts, withSpecs, type TplGroup, type TplItem } from '../lib/partTemplates';
import type { Part, WorksheetType, WsEntry, WsPart } from '../lib/types';
import type { NewLine } from './AddPartDialog';

type Pick = { specs: string[]; pos: string[]; qty: string; unit: string; note: string };
export type TplService = { text: string; tpl: string };

const isService = (it: TplItem) => it.kind === 'service';
const qtyOk = (p: Pick) => Number(p.qty) > 0;
const ready = (it: TplItem, p: Pick) => isService(it) || ((it.specs || []).every((_, i) => !!p.specs[i]) && (!it.pos || p.pos.length > 0) && qtyOk(p));

/** 勾选状态和加入前的检查；面板底部的按钮用它算出要加入的零件和服务事项。 */
export function useTplPick(types: WorksheetType[], parts: WsPart[], entries: WsEntry[]) {
  const { uoms, general, partSpecs } = useApp();
  // 仓库新增、选了分类的零件也列进对应的组（旧资料的分类可能是 Repair、Repair Wheel Brake 这种大小写）
  const catVals = useMemo(() => [...new Set([...TPL_CATEGORIES, ...general.partCategories.filter((c) => TPL_CATEGORIES.includes(c.trim().toUpperCase()))])], [general.partCategories]);
  const custom = useCollection<Part>('parts', { where: [['category', 'in', catVals]] });
  const groups = useMemo(() => withCustomParts(withSpecs(tplGroupsFor(types), partSpecs), custom || []), [types.join('|'), custom, partSpecs]); // eslint-disable-line react-hooks/exhaustive-deps
  // 搜索时用全部分组（不限这张工作表的类型），例如保养单也能搜到 DRAG LINK
  const allGroups = useMemo(() => withCustomParts(withSpecs(TPL_GROUPS, partSpecs), custom || []), [custom, partSpecs]);
  const [sel, setSel] = useState<Record<string, Pick>>({});
  // 只有一组时直接展开；多组时默认收起，同时只展开一组
  const [open, setOpen] = useState<string | null>(groups.length === 1 ? groups[0].key : null);
  const added = useMemo(() => new Set([...parts.map((p) => p.tpl), ...entries.map((e) => e.tpl)].filter(Boolean) as string[]), [parts, entries]);
  const seen = new Set<string>();
  const picked = allGroups.flatMap((g) => g.items.filter((it) => sel[it.key] && !seen.has(it.key) && seen.add(it.key)).map((it) => ({ g, it, p: sel[it.key] })));
  const missing = picked.filter(({ it, p }) => !ready(it, p));
  const nParts = picked.filter(({ it }) => !isService(it)).reduce((n, { it, p }) => n + (it.pos ? Math.max(1, p.pos.length) : 1), 0);
  const nServices = picked.filter(({ it }) => isService(it)).length;

  const toggle = (it: TplItem) => setSel((s) => {
    const n = { ...s };
    if (n[it.key]) delete n[it.key];
    else n[it.key] = { specs: (it.specs || []).map((o) => (o.length === 1 ? o[0] : '')), pos: [], qty: '1', unit: it.unit?.toUpperCase() || uoms[0] || 'PC', note: '' };
    return n;
  });
  const setSpec = (it: TplItem, i: number, v: string) => setSel((s) => { const p = s[it.key]; const specs = [...p.specs]; specs[i] = v; return { ...s, [it.key]: { ...p, specs } }; });
  const setField = (it: TplItem, k: 'qty' | 'unit' | 'note', v: string) => setSel((s) => ({ ...s, [it.key]: { ...s[it.key], [k]: v } }));
  const togglePos = (it: TplItem, v: string) => setSel((s) => { const p = s[it.key]; return { ...s, [it.key]: { ...p, pos: p.pos.includes(v) ? p.pos.filter((x) => x !== v) : [...p.pos, v] } }; });

  const build = () => {
    const lines: NewLine[] = picked.filter(({ it }) => !isService(it)).flatMap(({ g, it, p }) => {
      const base = { code: it.code || '', name: tplName(it, p.specs), qty: Number(p.qty), unit: p.unit.trim().toUpperCase(), note: [p.note.trim(), it.hint].filter(Boolean).join(' · '), state: 'waiting' as const, category: g.name, tpl: it.key };
      return it.pos ? it.pos.filter((x) => p.pos.includes(x)).map((position) => ({ ...base, position })) : [{ ...base, position: '' }];
    });
    const services: TplService[] = picked.filter(({ it }) => isService(it)).map(({ it, p }) => ({ text: [it.name, p.note.trim()].filter(Boolean).join(' · '), tpl: it.key }));
    return { lines, services };
  };
  const summary = [nParts ? `${nParts} 行零件` : '', nServices ? `${nServices} 项服务` : ''].filter(Boolean).join('、');
  return { groups, allGroups, sel, open, setOpen, added, picked, missing, summary, toggle, setSpec, setField, togglePos, build, clear: () => setSel({}) };
}
export type TplPick = ReturnType<typeof useTplPick>;

/** query：搜索时只列出名称包含关键字的项目（不分组、不用展开），可以直接勾选 */
export function TplList({ t, query }: { t: TplPick; query?: string }) {
  const row = (it: TplItem) => {
    const p = t.sel[it.key];
    const has = t.added.has(it.key);
    const meta = [...(it.specs || []).map((o) => o.join(' / ')), ...(it.pos ? [it.pos.join(' / ')] : []), it.hint || ''].filter(Boolean).join('　');
    return (
      <div key={it.key} className={`trow ${p ? 'on' : ''} ${has ? 'has' : ''}`}>
        <button type="button" className="trow-pick" aria-pressed={!!p} onClick={() => t.toggle(it)}>
          <span className="tplbox">{p && <Icon name="check" size={12} stroke={3} />}</span>
          <span className="trow-name">{it.name}</span>
          {!p && meta && <span className="trow-meta">{meta}</span>}
          {has && <span className="tag">已加入</span>}
        </button>
        {p && (
          <div className="trow-opts">
            {(it.specs || []).map((o, i) => (
              <div key={i} className="tplrow" role="radiogroup" aria-label={`${it.name} 规格`}>
                {o.map((v) => <button key={v} type="button" role="radio" aria-checked={p.specs[i] === v} className={`tplchip ${p.specs[i] === v ? 'on' : ''}`} onClick={() => t.setSpec(it, i, v)}>{v}</button>)}
              </div>
            ))}
            {it.pos && (
              <div className="tplrow" aria-label={`${it.name} 位置`}>
                {it.pos.map((v) => <button key={v} type="button" aria-pressed={p.pos.includes(v)} className={`tplchip ${p.pos.includes(v) ? 'on' : ''}`} onClick={() => t.togglePos(it, v)}>{v}</button>)}
              </div>
            )}
            {it.hint && <span className="tplhint">{it.hint}</span>}
            {isService(it) ? (
              <div className="tplfields svc">
                <label><span>备注</span><input className="input" value={p.note} placeholder="选填" onChange={(e) => t.setField(it, 'note', e.target.value)} /></label>
              </div>
            ) : (
              <div className="tplfields">
                <label><span>数量</span><input className="input" type="number" inputMode="decimal" min="0" step="any" value={p.qty} aria-invalid={!qtyOk(p)} onChange={(e) => t.setField(it, 'qty', e.target.value)} /></label>
                <div className="lbl2"><span>单位 UOM</span><UomInput value={p.unit} onChange={(v) => t.setField(it, 'unit', v)} label={`${it.name} 单位`} /></div>
                <label className="wide"><span>型号 / 序号</span><input className="input" value={p.note} placeholder="零件型号或 Serial No.（选填）" onChange={(e) => t.setField(it, 'note', e.target.value)} /></label>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const isOpen = (g: TplGroup) => t.open === g.key;
  const q = (query || '').trim().toUpperCase();
  if (q) {
    const keys = new Set<string>();
    const hits = t.allGroups.flatMap((g) => g.items.filter((it) => (it.name.toUpperCase().includes(q) || (it.code || '').toUpperCase().includes(q)) && !keys.has(it.key) && keys.add(it.key)));
    if (!hits.length) return null;
    return <div className="tlist"><section className="tgroup"><div className="tsub">默认清单</div>{hits.map(row)}</section></div>;
  }
  return (
    <div className="tlist">
      {t.groups.map((g) => {
        const done = g.items.filter((it) => t.added.has(it.key)).length;
        const chosen = g.items.filter((it) => t.sel[it.key]).length;
        const svcs = g.items.filter(isService);
        const prts = g.items.filter((it) => !isService(it));
        return (
          <section key={g.key} className="tgroup">
            <button type="button" className="tgroup-h" aria-expanded={isOpen(g)} onClick={() => t.setOpen((o) => (o === g.key ? null : g.key))}>
              <span>{g.name}</span>
              <span className="small muted">{[chosen ? `已选 ${chosen}` : '', done ? `已加入 ${done} / ${g.items.length}` : `${g.items.length} 项`].filter(Boolean).join(' · ')}</span>
              <Icon name={isOpen(g) ? 'up' : 'down'} size={14} />
            </button>
            {isOpen(g) && <>
              {svcs.length > 0 && <><div className="tsub">服务事项 · 加入维修事项</div>{svcs.map(row)}<div className="tsub">零件 · 加入零件清单（待料）</div></>}
              {prts.map(row)}
            </>}
          </section>
        );
      })}
    </div>
  );
}
