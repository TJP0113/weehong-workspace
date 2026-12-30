/* 一次性导入公司原本的租赁 Excel（RENTAL MACHINERY：WEE HONG 机械清单 + ALL 租约）。
   导入后续租、换机、收回都在系统里做。导错了可以用「撤回上次导入」。 */
import { useMemo, useRef, useState } from 'react';
import { machineId } from '../lib/acImport';
import { useApp } from '../lib/app';
import { friendlyError } from '../lib/friendlyError';
import { readBook } from '../lib/fleet';
import { parseLegacy, type LegacyResult } from '../lib/legacyRental';
import { store } from '../lib/store';
import { RATE_LABEL, type Machine } from '../lib/types';
import { fmtDate, now } from '../lib/utils';
import { Icon } from './Icon';
import { Modal, useUi } from './ui';

const IDENT = ['name', 'kind', 'serial', 'provider', 'supplierName'] as const;
const RENT = ['status', 'location', 'client', 'rentStart', 'rentEnd', 'rate'] as const;

export function LegacyRentalImport({ machines, onClose }: { machines: Machine[]; onClose: () => void }) {
  const { staff } = useApp();
  const { toast } = useUi();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState('');
  const [res, setRes] = useState<LegacyResult | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<'rented' | 'idle' | 'issues'>('rented');
  const have = useMemo(() => new Map(machines.map((m) => [m.id || machineId(m.code), m])), [machines]);

  const pick = async (f?: File) => {
    if (!f) return;
    setFile(f.name); setErr(''); setRes(null); setBusy('读取中…');
    try {
      const r = parseLegacy(await readBook(f));
      if (!r.machines.length) throw new Error('找不到「WEE HONG」或「ALL」工作表，请确认是公司的租赁 Excel');
      setRes(r);
    } catch (e) { setErr(friendlyError(e, '读不到这个文件')); }
    setBusy('');
  };

  const rented = res?.machines.filter((m) => m.status === 'rented') || [];
  const idle = res?.machines.filter((m) => m.status === 'idle') || [];
  const nNew = res?.machines.filter((m) => !have.has(machineId(m.code))).length || 0;

  const save = async () => {
    if (!res) return;
    const t = now();
    const undo = { at: t, by: staff!.name, file, added: [] as string[], addedState: {} as Record<string, any>, updated: [] as { id: string; before: Record<string, any>; after: Record<string, any> }[], linked: [] as string[], subs: [] as string[] };
    try {
      for (const [i, m] of res.machines.entries()) {
        if (i % 5 === 0) setBusy(`导入中… ${i + 1} / ${res.machines.length}`);
        const id = machineId(m.code);
        const rent = { status: m.status, location: m.location, client: m.client, rentStart: m.rentStart, rentEnd: m.rentEnd, rate: m.rate || '' };
        const ident = { name: m.name, kind: m.kind, serial: m.serial, provider: m.provider, supplierName: m.supplierName };
        const old = have.get(id);
        if (!old) {
          await store.set(`machines/${id}`, { code: m.code, ...ident, ...rent, nextMaintenance: '', source: 'excel', importedAt: t });
          undo.added.push(id);
          undo.addedState[id] = { status: m.status, client: m.client, rentEnd: m.rentEnd };
        } else {
          // 规则：机械本身的资料和出租资料要分两次改
          await store.update(`machines/${id}`, { ...ident, importedAt: t });
          await store.update(`machines/${id}`, rent);
          const after = { ...ident, ...rent };
          undo.updated.push({ id, after, before: { ...Object.fromEntries([...IDENT, ...RENT].map((k) => [k, (old as any)[k] ?? ''])), importedAt: (old as any).importedAt || '' } });
        }
        if (m.status === 'rented') {
          const rid = await store.add(`machines/${id}/renewals`, { from: m.rentStart, to: m.rentEnd, rate: m.rate || 'month', note: '从旧租赁表导入', invoiceNo: m.invoiceNo, by: staff!.name, at: t });
          undo.subs.push(`machines/${id}/renewals/${rid}`);
          for (const from of m.swappedFrom) {
            const sid = await store.add(`machines/${id}/swaps`, { date: m.rentStart, from, to: m.code, toName: m.name, client: m.client, location: m.location, reason: '旧租赁表里的换机记录（日期不详）', oldTo: 'idle', by: staff!.name, at: t });
            undo.subs.push(`machines/${id}/swaps/${sid}`);
          }
        }
      }
      await store.set('settings/importUndo-machines', undo);
      await store.set('settings/imports', { legacyRental: { at: t, by: staff!.name, file, total: res.machines.length, rented: rented.length, issues: res.issues.length } }, true);
      toast(`已导入 ${res.machines.length} 台机械，其中 ${rented.length} 台出租中`);
      onClose();
    } catch (e) { toast(friendlyError(e, '没有导入完成，请再试一次'), undefined, 'error'); }
    setBusy('');
  };

  const list = tab === 'rented' ? rented : idle;
  return (
    <Modal title="从 Excel 导入旧租赁表（一次性）" sub="读取「WEE HONG」机械清单和「ALL」租约。导入后，续租、换机、收回都在系统里做。" onClose={onClose} wide>
      <p className="small muted" style={{ margin: 0 }}>换机写成「旧 ➤ 新」的，以最后一台为现在的机械，之前的记成换机记录。RETURN 以下（已收回）的不导入。</p>
      <div className="chips">
        <button className="btn ghost" type="button" disabled={!!busy} onClick={() => ref.current?.click()}><Icon name="folder" />{file ? '换一个文件' : '选择 Excel 文件'}</button>
        {file && <span className="small">{file}</span>}
        <input ref={ref} type="file" data-nodirty accept=".xlsx" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {busy && <span className="small">{busy}</span>}
      {err && <span className="small" style={{ color: 'var(--red-ink)' }}>{err}</span>}
      {res && <>
        <div className="chips">
          <span className="tag green">机械 {res.machines.length}</span>
          <span className="tag">出租中 {rented.length}</span>
          <span className="tag">在闲置 {idle.length}</span>
          <span className="tag">新增 {nNew}</span>
          <span className="tag">更新 {res.machines.length - nNew}</span>
          {res.issues.length > 0 && <span className="tag amber">要手动处理 {res.issues.length}</span>}
          <span className="small muted">已收回 {res.skippedReturned} 行没有导入</span>
        </div>
        <div className="seg" role="tablist" aria-label="预览">
          {([['rented', `出租中 ${rented.length}`], ['idle', `在闲置 ${idle.length}`], ['issues', `要手动处理 ${res.issues.length}`]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        <div style={{ maxHeight: 320, overflow: 'auto' }}>
          {tab === 'issues' ? (
            <table className="mini">
              <thead><tr><th>工作表 · 行</th><th>机号</th><th>顾客 / 地点</th><th>原因</th></tr></thead>
              <tbody>{res.issues.map((x, i) => <tr key={i}><td className="num">{x.sheet} · {x.row}</td><td><b>{x.unit}</b></td><td>{x.client || '—'}</td><td>{x.why}</td></tr>)}</tbody>
            </table>
          ) : (
            <table className="mini">
              <thead><tr><th>机号</th><th>种类</th><th>来源</th>{tab === 'rented' ? <><th>顾客</th><th>地点</th><th>租期</th><th>开单</th></> : <th>名称</th>}</tr></thead>
              <tbody>{list.map((m) => (
                <tr key={m.code}>
                  <td><b>{m.code}</b>{!have.has(machineId(m.code)) && <span className="tag green" style={{ marginLeft: 6 }}>新增</span>}{m.swappedFrom.length > 0 && <div className="small muted">换自 {m.swappedFrom.join(' ➤ ')}</div>}</td>
                  <td>{m.kind}</td>
                  <td>{m.provider === 'own' ? '自有' : m.supplierName}</td>
                  {tab === 'rented' ? <><td>{m.client}</td><td>{m.location || '—'}</td><td className="num">{fmtDate(m.rentStart)} – {fmtDate(m.rentEnd)} · {m.rate ? `按${RATE_LABEL[m.rate]}` : ''}</td><td className="num">{m.invoiceNo}</td></> : <td>{m.name}</td>}
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </>}
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={!!busy || !res?.machines.length} onClick={save}>{res ? `导入 ${res.machines.length} 台` : '导入'}</button>
      </div>
    </Modal>
  );
}
