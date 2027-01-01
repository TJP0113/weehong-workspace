/* 每个列表的「筛选」：列表上方一个「筛选」按钮（显示设了几个条件），按下打开面板。
   面板里有排序和几组条件（可多选，旁边显示笔数）；电脑版停在右边、不盖住列表，勾选后列表马上更新；
   手机从下面滑上来，选好按「显示 N 笔」。设了的条件排在列表上方，按 × 单独拿掉。
   条件在这次打开网页期间都记得；按「设为我的默认」连同排序存在自己的员工资料（换电脑、手机也一样）。 */
import { useEffect, useId, useState } from 'react';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { useIsPhone } from '../components/glass';
import { useUi } from '../components/ui';
import { useApp } from './app';
import { store } from './store';
import { dirLabel, type useSort } from './useSort';

/** always: 没有资料也一直列出来（例如「只更新路税」） */
export interface FOpt { v: string; l: string; always?: boolean }
export interface FGroup<T> {
  k: string;
  l: string;
  opts: FOpt[];
  test: (r: T, v: string) => boolean;
  /** 一次只能选一项（例如到期年份） */
  single?: boolean;
  /** 不显示笔数（列表是按这个条件从资料库读的，算不出其他选项的笔数） */
  noCount?: boolean;
}
export type Sel = Record<string, string[]>;
type Sorter<T> = ReturnType<typeof useSort<T>>;

const read = (id: string): Sel | undefined => {
  try { const v = sessionStorage.getItem(`filter.${id}`); return v === null ? undefined : (JSON.parse(v) as Sel); } catch { return undefined; }
};
const write = (id: string, v: Sel) => { try { sessionStorage.setItem(`filter.${id}`, JSON.stringify(v)); } catch { /* 无痕视窗：只是不记得 */ } };
const clean = (s: Sel | undefined): Sel => Object.fromEntries(Object.entries(s || {}).filter(([, v]) => v?.length).map(([k, v]) => [k, [...v].sort()]));
const key = (s: Sel | undefined) => JSON.stringify(Object.entries(clean(s)).sort(([a], [b]) => (a > b ? 1 : -1)));

export function useListFilter<T>(id: string, sorter: Sorter<T>, groups: FGroup<T>[], onChange?: (s: Sel) => void) {
  const { staff } = useApp();
  const { toast } = useUi();
  const mineF = clean(staff?.sortDefaults?.[id]?.f);
  const [sel, setSel] = useState<Sel>(() => clean(read(id) ?? mineF));
  // 员工资料可能比第一次画面晚到：这次还没自己选过，就用存好的默认
  const mineKey = key(mineF);
  useEffect(() => { if (read(id) === undefined && mineKey !== '[]' && key(sel) !== mineKey) { setSel(mineF); onChange?.(mineF); } }, [mineKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false);

  const put = (s: Sel) => { const c = clean(s); setSel(c); write(id, c); onChange?.(c); };
  const setGroup = (k: string, v: string[]) => put({ ...sel, [k]: v });
  const toggle = (g: FGroup<T>, v: string) => {
    const cur = sel[g.k] || [];
    setGroup(g.k, cur.includes(v) ? cur.filter((x) => x !== v) : g.single ? [v] : [...cur, v]);
  };
  // 只算现在还有的选项（选项会跟着资料变，例如阶段只列有车的）
  const live = (g: FGroup<T>) => (sel[g.k] || []).filter((v) => g.opts.some((o) => o.v === v));
  const pass = (r: T, skip?: string) => groups.every((g) => { const v = live(g); return g.k === skip || !v.length || v.some((x) => g.test(r, x)); });
  const filter = (list: T[]) => list.filter((r) => pass(r));
  const apply = (list: T[]) => sorter.apply(filter(list));
  const active = groups.filter((g) => live(g).length);
  const count = active.length + (sorter.sort ? 1 : 0);

  const isDefault = key(sel) === mineKey && (sorter.sort?.k || '') === (sorter.mine?.k || '') && (!sorter.sort || sorter.sort.dir === sorter.mine?.dir);
  const saveDefault = async () => {
    if (!staff) return;
    const f = clean(sel);
    const has = Object.keys(f).length > 0;
    const v = sorter.sort || has ? { k: sorter.sort?.k || '', dir: sorter.sort?.dir || 'asc', ...(has ? { f } : {}) } : null;
    await store.update(`users/${staff.id}`, { sortDefaults: { ...(staff.sortDefaults || {}), [id]: v } });
    toast('已设为你的默认：下次打开这一页就是现在的筛选和排序');
  };
  const clearAll = () => { put({}); sorter.choose(''); };
  const sortLabel = sorter.sort ? sorter.opts.find((o) => o.k === sorter.sort!.k)?.l : '';

  /** 列表上方：「筛选」按钮 + 打开的面板。base = 还没按条件筛选的列表（算每个选项的笔数） */
  const button = (base: T[] | null) => (
    <>
      <button className={`fpill ffbtn ${count ? 'on' : ''}`} type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}
        aria-label={count ? `筛选与排序，已设 ${count} 个条件` : '筛选与排序'}>
        <Icon name="set" size={16} /><span>筛选</span>{count > 0 && <span className="num ffn">{count}</span>}
      </button>
      {open && <FilterPanel groups={groups} sorter={sorter} base={base || []} live={live} pass={pass} toggle={toggle}
        onClear={clearAll} canSave={!!staff} isDefault={isDefault} onSave={saveDefault} onClose={() => setOpen(false)} />}
    </>
  );

  /** 设了的条件：一个一个排在列表上方，按 × 拿掉 */
  const chips = count > 0 ? (
    <div className="fchips" role="group" aria-label="目前的筛选和排序">
      {active.map((g) => {
        const ls = live(g).map((v) => g.opts.find((o) => o.v === v)!.l);
        return (
          <button key={g.k} type="button" className="fchip" onClick={() => setGroup(g.k, [])} aria-label={`拿掉筛选：${g.l} ${ls.join('、')}`}>
            <span>{g.l}</span><span aria-hidden="true">：</span>{ls.map((l, i) => <span key={l}>{i > 0 && <span aria-hidden="true">、</span>}<span>{l}</span></span>)}<Icon name="x" size={13} stroke={2.4} />
          </button>
        );
      })}
      {sorter.sort && (
        <button type="button" className="fchip sort" onClick={() => sorter.choose('')} aria-label={`拿掉排序：${sortLabel}，改回系统排序`}>
          <Icon name={sorter.sort.dir === 'asc' ? 'up' : 'down'} size={13} stroke={2.4} /><span>{sortLabel}</span><Icon name="x" size={13} stroke={2.4} />
        </button>
      )}
      {count > 1 && <button type="button" className="fclear" onClick={clearAll}>全部清除</button>}
    </div>
  ) : null;

  /** 只拿掉条件，排序照旧（空白时的「清除筛选」用） */
  const clear = () => put({});
  return { sel, setGroup, filter, apply, button, chips, count, clear, filtered: active.length > 0 };
}

function FilterPanel<T>({ groups, sorter, base, live, pass, toggle, onClear, canSave, isDefault, onSave, onClose }: {
  groups: FGroup<T>[]; sorter: Sorter<T>; base: T[]; live: (g: FGroup<T>) => string[]; pass: (r: T, skip?: string) => boolean;
  toggle: (g: FGroup<T>, v: string) => void; onClear: () => void; canSave: boolean; isDefault: boolean; onSave: () => void; onClose: () => void;
}) {
  const phone = useIsPhone();
  const uid = useId().replace(/:/g, '');
  const total = base.filter((r) => pass(r)).length;
  const st = sorter.sort;
  return (
    <Sheet docked label="筛选与排序" title="筛选与排序" onClose={onClose}
      foot={<>
        <button className="btn ghost" type="button" onClick={onClear}>全部清除</button>
        <button className="btn" type="button" onClick={onClose}>{phone ? `显示 ${total} 笔` : '完成'}</button>
      </>}>
      {/* 排序：选项很多，平时收成一行（显示现在用哪一种），按一下展开 */}
      <details className="qsec fgrp fsort">
        <summary>
          <span className="fgl" id={`${uid}-sort`}>排序</span>
          <span className="fcur"><span>{st ? sorter.opts.find((o) => o.k === st.k)?.l : '系统排序'}</span></span>
          <span className="fchev" aria-hidden="true"><Icon name="chev" size={16} /></span>
        </summary>
        <div className="flist" role="radiogroup" aria-labelledby={`${uid}-sort`}>
          {[{ k: '', l: '系统排序' }, ...sorter.opts].map((o) => (
            <label key={o.k || '-'} className="frow">
              <input type="radio" name={`${uid}-sort`} checked={(st?.k || '') === o.k} onChange={() => sorter.choose(o.k)} />
              <span className="fbox radio" aria-hidden="true" /><span className="fl">{o.l}</span>
            </label>
          ))}
        </div>
        {st && !sorter.opts.find((o) => o.k === st.k)?.noDir && (
          <div className="fdir" role="radiogroup" aria-label="排序方向">
            {(['asc', 'desc'] as const).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={st.dir === d} className={st.dir === d ? 'on' : ''} onClick={() => sorter.set({ ...st, dir: d })}>
                <Icon name={d === 'asc' ? 'up' : 'down'} size={14} stroke={2.4} /><span>{dirLabel(sorter.opts.find((o) => o.k === st.k), d)}</span>
              </button>
            ))}
          </div>
        )}
      </details>
      {groups.map((g) => {
        const on = live(g);
        const others = g.noCount ? base : base.filter((r) => pass(r, g.k));
        const opts = g.opts.map((o) => ({ ...o, n: g.noCount ? undefined : others.filter((r) => g.test(r, o.v)).length }))
          .filter((o) => g.noCount || o.always || o.n! > 0 || on.includes(o.v));
        if (!opts.length) return null;
        return (
          <section key={g.k} className="qsec fgrp" aria-labelledby={`${uid}-${g.k}`}>
            <h3 id={`${uid}-${g.k}`}><span>{g.l}</span><span className="fhint">{g.single ? '选一项' : '可多选'}</span></h3>
            <div className="flist">
              {opts.map((o) => (
                <label key={o.v} className="frow">
                  <input type="checkbox" checked={on.includes(o.v)} onChange={() => toggle(g, o.v)} />
                  <span className="fbox" aria-hidden="true"><Icon name="check" size={14} stroke={3} /></span>
                  <span className="fl">{o.l}</span>{o.n !== undefined && <span className="num">{o.n}</span>}
                </label>
              ))}
            </div>
          </section>
        );
      })}
      {canSave && (
        <div className="fsave">
          <button className="btn ghost sm" type="button" disabled={isDefault} onClick={onSave}>
            <Icon name="star" size={15} style={isDefault ? { fill: 'currentColor' } : undefined} />{isDefault ? '这是我的默认' : '设为我的默认'}</button>
          <span className="qnote">下次打开这一页就是现在的筛选和排序（换电脑、手机也一样）</span>
        </div>
      )}
      {!phone && <p className="qnote" style={{ margin: 0 }}>勾选后左边列表马上更新。</p>}
    </Sheet>
  );
}
