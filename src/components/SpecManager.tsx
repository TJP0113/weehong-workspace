/* 仓库 · 默认清单规格：加入零件时，项目下面可以点选的规格（例如 ENGINE OIL 的 4L / 5L / 18L）。
   每一组规格只能选一个；可以加选项、删选项、加一组新的规格（例如 12V / 24V），或恢复系统默认。
   只存改过的项目（settings/partSpecs），没改的照用 partTemplates.ts 的默认。 */
import { useState } from 'react';
import { useApp } from '../lib/app';
import { friendlyError } from '../lib/friendlyError';
import { cleanSpecs, TPL_GROUPS, type TplItem } from '../lib/partTemplates';
import { store } from '../lib/store';
import { Icon } from './Icon';
import { Modal, useUi } from './ui';

const same = (a: string[][], b: string[][]) => JSON.stringify(cleanSpecs(a)) === JSON.stringify(cleanSpecs(b));

export function SpecManager({ onClose }: { onClose: () => void }) {
  const { partSpecs } = useApp();
  const { toast } = useUi();
  const [over, setOver] = useState<Record<string, string[][]>>(() => ({ ...partSpecs }));
  const [group, setGroup] = useState(TPL_GROUPS[0].key);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const specsOf = (it: TplItem) => over[it.key] ?? it.specs ?? [];
  const summary = (it: TplItem) => cleanSpecs(specsOf(it)).map((o) => o.join(' / ')).join('　') || '没有规格';
  const changed = (it: TplItem) => it.key in over && !same(over[it.key], it.specs || []);
  const setSpecs = (it: TplItem, specs: string[][]) => setOver((o) => ({ ...o, [it.key]: specs }));
  const addOpt = (it: TplItem, gi: number) => {
    const k = `${it.key}#${gi}`;
    const v = (draft[k] || '').trim().toUpperCase();
    if (!v) return;
    const specs = specsOf(it).map((o) => [...o]);
    if (!specs[gi]) specs[gi] = [];
    if (!specs[gi].includes(v)) specs[gi].push(v);
    setSpecs(it, specs);
    setDraft((d) => ({ ...d, [k]: '' }));
  };
  const delOpt = (it: TplItem, gi: number, v: string) => setSpecs(it, specsOf(it).map((o, i) => (i === gi ? o.filter((x) => x !== v) : o)).filter((o, i) => o.length || i !== gi));
  const reset = (it: TplItem) => setOver((o) => { const n = { ...o }; delete n[it.key]; return n; });

  const save = async () => {
    setBusy(true);
    try {
      const items: Record<string, { specs: { o: string[] }[] }> = {};
      for (const g of TPL_GROUPS) for (const it of g.items) if (it.key in over && !same(over[it.key], it.specs || [])) items[it.key] = { specs: cleanSpecs(over[it.key]).map((o) => ({ o })) };
      await store.set('settings/partSpecs', { items });
      toast('已保存默认清单规格');
      onClose();
    } catch (x) { toast(friendlyError(x), undefined, 'error'); } finally { setBusy(false); }
  };

  const items = TPL_GROUPS.find((g) => g.key === group)!.items.filter((it) => it.kind !== 'service');
  return (
    <Modal title="默认清单规格" sub="加入零件时，项目下面可以点选的规格，例如 ENGINE OIL 的 4L / 5L / 18L" onClose={onClose} changed={JSON.stringify(over) !== JSON.stringify(partSpecs)}>
      <div className="seg" role="tablist" aria-label="组别">
        {TPL_GROUPS.map((g) => <button key={g.key} type="button" role="tab" aria-selected={group === g.key} className={group === g.key ? 'on' : ''} onClick={() => { setGroup(g.key); setOpen(null); }}>{g.name}{g.items.some(changed) ? ' •' : ''}</button>)}
      </div>
      <div className="speclist">
        {items.map((it) => {
          const specs = specsOf(it);
          const on = open === it.key;
          return (
            <div key={it.key} className={`specitem ${on ? 'on' : ''}`}>
              <button type="button" className="specrow" aria-expanded={on} onClick={() => setOpen(on ? null : it.key)}>
                <b>{it.name}</b>
                <span className="small muted">{summary(it)}</span>
                {changed(it) && <span className="choice-role">已修改</span>}
                <Icon name={on ? 'up' : 'down'} size={14} />
              </button>
              {on && <div className="specedit">
                {specs.map((o, gi) => (
                  <div key={gi} className="field">
                    <span className="lbl">{specs.length > 1 ? `规格 ${gi + 1}（选一个）` : '规格（选一个）'}</span>
                    <div className="uomlist" role="list">
                      {o.map((v) => (
                        <span key={v} className="uomchip" role="listitem">
                          <span className="uomchip-name" style={{ cursor: 'default' }}>{v}</span>
                          <button type="button" className="uomchip-x" aria-label={`删除 ${v}`} onClick={() => delOpt(it, gi, v)}><Icon name="x" size={13} /></button>
                        </span>
                      ))}
                    </div>
                    <form className="uomadd" onSubmit={(e) => { e.preventDefault(); addOpt(it, gi); }}>
                      <input className="input" value={draft[`${it.key}#${gi}`] || ''} onChange={(e) => setDraft((d) => ({ ...d, [`${it.key}#${gi}`]: e.target.value.toUpperCase() }))} placeholder="新选项，例如 32L" aria-label={`${it.name} 新选项`} />
                      <button className="btn ghost" type="submit" disabled={!(draft[`${it.key}#${gi}`] || '').trim()}><Icon name="plus" />加入</button>
                    </form>
                  </div>
                ))}
                <div className="chips">
                  <button className="btn ghost sm" type="button" onClick={() => setSpecs(it, [...specs, []])}><Icon name="plus" />加一组规格</button>
                  {changed(it) && <button className="btn ghost sm" type="button" onClick={() => reset(it)}>恢复默认</button>}
                </div>
              </div>}
            </div>
          );
        })}
      </div>
      <span className="small muted">改了之后，新加入的零件才会用新的选项；已经加在工作表里的零件不会变。</span>
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy} onClick={save}>{busy ? '保存中…' : '保存'}</button>
      </div>
    </Modal>
  );
}
