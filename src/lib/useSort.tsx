/* Sorting for every list: a 排序 picker in the list bar (phones included) and, on computers, clickable
   column headers. Pages sort the whole list before paging, so page 2 continues the order.
   Each person can save a list's sort as their own default (kept on their staff record, so it follows
   them to every device). A sort picked without saving lasts for this browser session only. */
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { useUi } from '../components/ui';
import { useApp } from './app';
import { store } from './store';

export type Dir = 'asc' | 'desc';
export interface SortState { k: string; dir: Dir }
export interface SortOpt<T> {
  k: string;
  l: string;
  v: (r: T) => unknown;
  /** direction used when this option is first picked (dates you look ahead to: asc; "newest": desc) */
  dir?: Dir;
  /** 日期：方向写「由旧到新」；标签有「日期 / 到期 / 通知 / 修改」的自动当日期 */
  date?: boolean;
  /** 没有方向可选（例如「注意的排前面」） */
  noDir?: boolean;
}
const isDate = (o?: { l: string; date?: boolean }) => o?.date ?? /日期|到期|日$|通知|修改|保养/.test(o?.l || '');
/** 排序方向的文字：日期说新旧，其他说大小 */
export const dirLabel = (o: { l: string; date?: boolean } | undefined, d: Dir) => (isDate(o) ? (d === 'asc' ? '由旧到新' : '由新到旧') : d === 'asc' ? '由小到大' : '由大到小');

// this session's pick: undefined = none yet (use the person's default), null = the system order
const read = (id: string): SortState | null | undefined => {
  try { const v = sessionStorage.getItem(`sort.${id}`); return v === null ? undefined : (JSON.parse(v) as SortState | null); } catch { return undefined; }
};
const write = (id: string, v: SortState | null) => {
  try { sessionStorage.setItem(`sort.${id}`, JSON.stringify(v)); } catch { /* private window: just not remembered */ }
};
const same = (a: SortState | null | undefined, b: SortState | null | undefined) => (a?.k || '') === (b?.k || '') && (!a || a.dir === b?.dir);

const collator = new Intl.Collator(['zh-Hans-CN-u-co-pinyin', 'en'], { numeric: true, sensitivity: 'base' });
const empty = (x: unknown) => x === undefined || x === null || x === '';
function compare(a: unknown, b: unknown) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return collator.compare(String(a), String(b));
}

export function useSort<T>(id: string, opts: SortOpt<T>[]) {
  const { staff } = useApp();
  const { toast } = useUi();
  const valid = (s: SortState | null | undefined) => (s && opts.some((o) => o.k === s.k) ? s : null);
  const mine = valid(staff?.sortDefaults?.[id]);
  const [st, setSt] = useState<SortState | null>(() => { const s = read(id); return s === undefined ? mine : valid(s); });
  // the staff record can arrive after the first render: take the saved default if nothing was picked yet
  const mineKey = JSON.stringify(mine);
  useEffect(() => { if (read(id) === undefined) setSt(mine); }, [mineKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (v: SortState | null) => { setSt(v); write(id, v); };
  const isDefault = same(st, mine);
  const saveDefault = async () => {
    if (!staff) return;
    await store.update(`users/${staff.id}`, { sortDefaults: { ...(staff.sortDefaults || {}), [id]: st } });
    toast(st ? `已设为你的默认排序：${opts.find((o) => o.k === st.k)?.l}（${dirLabel(opts.find((o) => o.k === st.k), st.dir)}）` : '已设为你的默认排序：系统排序');
  };
  /** pick a sort key; picking the current one again flips the direction; '' = the page's own order */
  const choose = (k: string) => {
    if (!k) { set(null); return; }
    const o = opts.find((x) => x.k === k);
    set(st?.k === k && !o?.noDir ? { k, dir: st.dir === 'asc' ? 'desc' : 'asc' } : { k, dir: o?.dir || 'asc' });
  };
  const apply = (list: T[]): T[] => {
    const o = st && opts.find((x) => x.k === st.k);
    if (!st || !o) return list;
    const m = st.dir === 'asc' ? 1 : -1;
    // stable; empty values always go last
    return list.map((r, i) => ({ r, i, v: o.v(r) })).sort((a, b) => {
      if (empty(a.v) || empty(b.v)) return empty(a.v) && empty(b.v) ? a.i - b.i : empty(a.v) ? 1 : -1;
      return compare(a.v, b.v) * m || a.i - b.i;
    }).map((x) => x.r);
  };
  const pill = <SortPill opts={opts} sort={st} mine={mine} isDefault={isDefault} canSave={!!staff} onSave={saveDefault} onPick={choose} onFlip={() => st && set({ ...st, dir: st.dir === 'asc' ? 'desc' : 'asc' })} />;
  return { sort: st, choose, apply, pill, opts, set, mine };
}

function SortPill<T>({ opts, sort, mine, isDefault, canSave, onSave, onPick, onFlip }: { opts: SortOpt<T>[]; sort: SortState | null; mine: SortState | null; isDefault: boolean; canSave: boolean; onSave: () => void; onPick: (k: string) => void; onFlip: () => void }) {
  // 「我的默认」用星号标在选项后面，选单不会因为字太长被截断
  const tag = (k: string) => (mine?.k || '') === k ? ' ★' : '';
  const cur = opts.find((o) => o.k === sort?.k);
  return (
    <span className="sortpill">
      <label className="fpill"><Icon name="sort" size={15} /><span className="sr">排序方式</span>
        <select value={sort?.k || ''} onChange={(e) => onPick(e.target.value)} aria-label="排序方式">
          <option value="">默认排序{tag('')}</option>
          {opts.map((o) => <option key={o.k} value={o.k}>{o.l}{tag(o.k)}</option>)}
        </select>
        <Icon name="chev" size={14} />
      </label>
      {sort && !cur?.noDir && (
        <button className="fpill sortdir" type="button" onClick={onFlip} aria-label={`排序方向：${dirLabel(cur, sort.dir)}`} title={dirLabel(cur, sort.dir)}>
          <Icon name={sort.dir === 'asc' ? 'up' : 'down'} size={15} stroke={2.2} />
        </button>
      )}
      {canSave && (
        <button className={`fpill sortdir sortstar ${isDefault ? 'on' : ''}`} type="button" disabled={isDefault} onClick={onSave}
          aria-label={isDefault ? '这是你的默认排序' : '把现在的排序设为我的默认'} title={isDefault ? '这是你的默认排序' : '设为我的默认排序（换电脑、手机也一样）'}>
          <Icon name="star" size={15} stroke={2} style={isDefault ? { fill: 'currentColor' } : undefined} />
        </button>
      )}
    </span>
  );
}
