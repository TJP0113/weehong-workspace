/* 从 AutoCount 导出的 Excel 导入机械或顾客。同一个编号再导入只会更新名称等资料，不会重复，也不会动到出租状态和 WhatsApp 电话。 */
import { useMemo, useRef, useState } from 'react';
import { COLS, guessHeader, looksLikeMachine, parseRows, safeId, type ImportKind, type Parsed } from '../lib/acImport';
import { readSheet } from '../lib/fleet';
import { useApp } from '../lib/app';
import { store } from '../lib/store';
import type { Customer, Machine } from '../lib/types';
import { now } from '../lib/utils';
import { Icon } from './Icon';
import { Modal, useUi } from './ui';

const TITLE: Record<ImportKind, string> = { machines: '从 Excel 导入机械', customers: '从 Excel 导入顾客' };
const HOWTO: Record<ImportKind, string> = {
  machines: '在 AutoCount 打开 Stock › Stock Item Listing（物料清单），导出成 Excel，再上传到这里。零件也在同一个清单里，下面选哪些物料组是出租的机械。',
  customers: '在 AutoCount 打开 Sales › Debtor Listing（顾客清单），导出成 Excel，再上传到这里。',
};

export function AcImportDialog({ kind, machines, onClose }: { kind: ImportKind; machines?: Machine[]; onClose: () => void }) {
  const { staff, general } = useApp();
  const { toast } = useUi();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState('');
  const [rows, setRows] = useState<unknown[][] | null>(null);
  const [head, setHead] = useState(0);
  const [map, setMap] = useState<Record<string, number>>({});
  const [groups, setGroups] = useState<string[]>([]);
  const [prefix, setPrefix] = useState('');
  const [known, setKnown] = useState<Map<string, Customer>>(new Map());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  const pick = async (f?: File) => {
    if (!f) return;
    setFile(f.name); setErr(''); setBusy('读取中…');
    try {
      const rs = await readSheet(f);
      const g = guessHeader(rs, kind);
      setRows(rs); setHead(g.row); setMap(g.map);
      if (kind === 'machines' && g.map.group !== undefined) {
        const all = [...new Set(parseRows(rs, g.row, g.map).map((p) => p.group).filter(Boolean))];
        setGroups(all.filter(looksLikeMachine));
      }
      if (kind === 'customers') {
        // 先看哪些顾客已经在系统里（不用整批读，只按编号逐个看）
        const list = parseRows(rs, g.row, g.map);
        const found = new Map<string, Customer>();
        for (let i = 0; i < list.length; i += 50) {
          const got = await Promise.all(list.slice(i, i + 50).map((c) => store.get<Customer>(`customers/${safeId(c.code)}`)));
          got.forEach((x) => { if (x) found.set(x.id, x); });
        }
        setKnown(found);
      }
    } catch (e: any) { setErr(e.message || '读不到这个文件'); setRows(null); }
    setBusy('');
  };

  const all = useMemo(() => (rows ? parseRows(rows, head, map) : []), [rows, head, map]);
  const groupCount = useMemo(() => { const m = new Map<string, number>(); all.forEach((p) => p.group && m.set(p.group, (m.get(p.group) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [all]);
  const prefixes = prefix.split(/[,，\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const chosen: Parsed[] = kind === 'customers' ? all : all.filter((p) => (groups.length && groups.includes(p.group)) || (prefixes.length && prefixes.some((x) => p.code.startsWith(x))));
  const mById = useMemo(() => new Map((machines || []).map((m) => [safeId(m.code), m])), [machines]);
  const kindOf = (p: Parsed) => p.type || general.machineKinds.find((k) => p.name.toUpperCase().includes(k.toUpperCase())) || '机械';

  // 新增 / 有变动 / 没变
  const plan = chosen.map((p) => {
    const id = safeId(p.code);
    if (kind === 'machines') {
      const old = mById.get(id);
      const data = { name: p.name, kind: kindOf(p), serial: p.serial, provider: p.supplier ? 'supplier' : 'own', supplierName: p.supplier };
      const diff = !old ? data : Object.fromEntries(Object.entries(data).filter(([k, v]) => (old as any)[k] !== v && !(k === 'serial' && !v && old.serial)));
      return { p, id, isNew: !old, data: diff };
    }
    const old = known.get(id);
    const data = { code: p.code, name: p.name, nameLower: p.name.toLowerCase(), phone: p.phone, active: p.active };
    const diff = !old ? data : Object.fromEntries(Object.entries(data).filter(([k, v]) => (old as any)[k] !== v && !(k === 'phone' && !v)));
    return { p, id, isNew: !old, data: diff };
  });
  const nNew = plan.filter((x) => x.isNew).length;
  const nUpd = plan.filter((x) => !x.isNew && Object.keys(x.data).length).length;
  const todo = plan.filter((x) => x.isNew || Object.keys(x.data).length);
  const missing = COLS[kind].filter((d) => d.need && map[d.k] === undefined);
  const headers = (rows?.[head] || []).map((v, i) => ({ i, l: String(v ?? '').trim() || `第 ${i + 1} 栏` }));

  const save = async () => {
    setBusy('导入中…');
    const t = now();
    try {
      for (let i = 0; i < todo.length; i += 40) {
        setBusy(`导入中… ${Math.min(i + 40, todo.length)} / ${todo.length}`);
        await Promise.all(todo.slice(i, i + 40).map((x) => {
          if (kind === 'machines') {
            return x.isNew
              ? store.set(`machines/${x.id}`, { code: x.p.code, ...x.data, status: 'idle', location: '公司场地', client: '', rentStart: '', rentEnd: '', rate: '', nextMaintenance: '', source: 'excel', importedAt: t })
              : store.update(`machines/${x.id}`, { ...x.data, importedAt: t });
          }
          return store.set(`customers/${x.id}`, { ...x.data, importedAt: t }, true);
        }));
      }
      // 新顾客：之前开单时手打名字的工作表、验车、租赁，补上 AutoCount 编号，顾客页面就能把它们连起来。
      // 第一次整批导入（很多新顾客）时系统里还没有单，不用找。
      const fresh = kind === 'customers' ? todo.filter((x) => x.isNew) : [];
      if (fresh.length && fresh.length <= 200) {
        for (const [n, x] of fresh.entries()) {
          setBusy(`连接旧单… ${n + 1} / ${fresh.length}`);
          await linkOld(x.p.name, x.p.code);
        }
      }
      await store.set('settings/imports', { [kind]: { at: t, by: staff!.name, file, total: chosen.length, added: nNew, updated: nUpd } }, true);
      toast(`已导入：新增 ${nNew}，更新 ${nUpd}`);
      onClose();
    } finally { setBusy(''); }
  };

  return (
    <Modal title={TITLE[kind]} sub="不用订阅 AOTG。同一个编号再导入只会更新资料，不会重复。" onClose={onClose} wide>
      <p className="small muted" style={{ margin: 0, lineHeight: 1.6 }}>{HOWTO[kind]}</p>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn" type="button" disabled={!!busy} onClick={() => ref.current?.click()}><Icon name="folder" />选择 Excel 文件</button>
        <span className="small muted">{busy || file || 'Excel（.xlsx）或 CSV'}</span>
        <input ref={ref} type="file" hidden accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {err && <span className="small" style={{ color: 'var(--red-ink)' }}>{err}</span>}

      {rows && <>
        <fieldset className="impmap">
          <legend>每一栏对应 Excel 的哪一栏</legend>
          {COLS[kind].map((d) => (
            <label key={d.k}><span>{d.l}{d.need && ' *'}</span>
              <select className="input" value={map[d.k] ?? ''} onChange={(e) => setMap({ ...map, [d.k]: e.target.value === '' ? (undefined as any) : Number(e.target.value) })}>
                <option value="">（没有）</option>
                {headers.map((h) => <option key={h.i} value={h.i}>{h.l}</option>)}
              </select>
            </label>
          ))}
          <label><span>表头在第几行</span><input className="input" type="number" min={1} value={head + 1} onChange={(e) => setHead(Math.max(0, Number(e.target.value) - 1))} /></label>
        </fieldset>
        {missing.length > 0 && <span className="small" style={{ color: 'var(--red-ink)' }}>还要选：{missing.map((d) => d.l).join('、')}</span>}

        {kind === 'machines' && missing.length === 0 && (
          <div className="col" style={{ gap: 8 }}>
            <b className="small">哪些是出租的机械？</b>
            {groupCount.length > 0 ? (
              <div className="chips" role="group" aria-label="机械所属的物料组，可多选">
                {groupCount.map(([g, n]) => { const on = groups.includes(g); return <button key={g} type="button" aria-pressed={on} className={`choice ${on ? 'on' : ''}`} onClick={() => setGroups(on ? groups.filter((x) => x !== g) : [...groups, g])}>{on && <Icon name="check" size={13} stroke={3} />} {g} <span className="muted">{n}</span></button>; })}
              </div>
            ) : <span className="small muted">Excel 里没有「物料组」这一栏，请用编号开头来分。</span>}
            <label className="field" style={{ maxWidth: 420 }}><span className="lbl">或者：编号开头是（用逗号分开）</span><input className="input" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="例如：EX-, FL-, GS-" /></label>
          </div>
        )}

        {missing.length === 0 && <>
          <div className="chips">
            <span className="tag green">{kind === 'machines' ? '机械' : '顾客'} {chosen.length}</span>
            <span className="tag">新增 {nNew}</span>
            <span className="tag">更新 {nUpd}</span>
            <span className="tag">没变 {chosen.length - nNew - nUpd}</span>
            {kind === 'machines' && <span className="small muted">其余 {all.length - chosen.length} 项当作零件，不导入</span>}
          </div>
          {chosen.length > 0 && (
            <div style={{ maxHeight: 260, overflow: 'auto' }}>
              <table className="mini">
                <thead><tr><th>编号</th><th>名称</th>{kind === 'machines' ? <><th>种类</th><th>物料组</th></> : <><th>电话</th><th>有效</th></>}<th /></tr></thead>
                <tbody>{plan.slice(0, 150).map((x) => (
                  <tr key={x.id}><td><b>{x.p.code}</b></td><td>{x.p.name}</td>
                    {kind === 'machines' ? <><td>{kindOf(x.p)}</td><td>{x.p.group || '—'}</td></> : <><td className="num">{x.p.phone || '—'}</td><td>{x.p.active ? '是' : '否'}</td></>}
                    <td>{x.isNew ? <span className="tag green">新增</span> : Object.keys(x.data).length ? <span className="tag">更新</span> : <span className="muted small">没变</span>}</td></tr>
                ))}</tbody>
              </table>
              {plan.length > 150 && <p className="small muted" style={{ margin: '6px 0 0' }}>只显示前 150 项</p>}
            </div>
          )}
        </>}
      </>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={!!busy || missing.length > 0 || !todo.length} onClick={save}>{todo.length ? `导入 ${todo.length} 项` : '没有要导入的'}</button>
      </div>
    </Modal>
  );
}

/** 一次性查询（读完就停止监听） */
function queryOnce<T>(path: string, where: [string, any, any][]): Promise<(T & { id: string })[]> {
  return new Promise((resolve) => {
    let off: (() => void) | undefined;
    let done = false;
    const finish = (rows: (T & { id: string })[]) => { if (done) return; done = true; resolve(rows); setTimeout(() => off?.(), 0); };
    off = store.watch<T>(path, { where, limit: 200 }, finish, () => finish([]));
  });
}

/** 把这个名字（不分大小写）还没有顾客编号的单，补上 AutoCount 编号 */
async function linkOld(name: string, code: string) {
  const names = [...new Set([name, name.toUpperCase()])];
  const [ws, insp, fleet, rent] = await Promise.all([
    queryOnce<{ customerCode?: string }>('worksheets', [['customerLower', '==', name.toLowerCase()]]),
    queryOnce<{ customerCode?: string }>('inspections', [['customer', 'in', names]]),
    queryOnce<{ customerCode?: string }>('inspFleet', [['customer', 'in', names]]),
    queryOnce<{ customerCode?: string }>('rentalOrders', [['client', 'in', names]]),
  ]);
  const jobs: Promise<void>[] = [];
  ([['worksheets', ws], ['inspections', insp], ['inspFleet', fleet], ['rentalOrders', rent]] as const).forEach(([col, rows]) =>
    rows.filter((r) => !r.customerCode).forEach((r) => jobs.push(store.update(`${col}/${r.id}`, { customerCode: code }))));
  await Promise.all(jobs);
}
