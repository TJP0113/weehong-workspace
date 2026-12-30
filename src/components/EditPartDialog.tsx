/* 修改工作表里的一项零件：名称、编号、位置、数量、单位、型号 / 序号备注。
   只存有改动的栏位，变更记录写清楚改了什么（例如「AIR FILTER 数量 1 → 2PC」）。 */
import { useState } from 'react';
import { Modal, useUi } from './ui';
import { friendlyError } from '../lib/friendlyError';
import { store } from '../lib/store';
import { logChange } from '../lib/actions';
import type { Staff, WsPart } from '../lib/types';

export function EditPartDialog({ wsId, p, staff, onClose }: { wsId: string; p: WsPart; staff: Staff; onClose: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ name: p.name || '', code: p.code || '', position: p.position || '', qty: String(p.qty ?? 1), unit: p.unit || '', note: p.note || '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const qty = Number(f.qty);
  const err = !f.name.trim() ? '零件名称不能空白' : !(qty > 0) ? '数量要大于 0' : '';

  const save = async () => {
    if (err) { toast(err); return; }
    const next = { name: f.name.trim(), code: f.code.trim(), position: f.position.trim(), qty, unit: f.unit.trim(), note: f.note.trim() };
    const LABEL: Record<string, string> = { name: '名称', code: '编号', position: '位置', qty: '数量', unit: '单位', note: '备注' };
    const diff = Object.fromEntries(Object.entries(next).filter(([k, v]) => ((p as any)[k] ?? '') !== v));
    if (!Object.keys(diff).length) { onClose(); return; }
    setBusy(true);
    try {
      await store.update(`worksheets/${wsId}/parts/${p.id}`, diff);
      const what = Object.keys(diff).map((k) => {
        const was = (p as any)[k] ?? '', now = (next as any)[k];
        return k === 'qty' ? `数量 ${was} → ${now}${next.unit}` : `${LABEL[k]} ${was || '（空）'} → ${now || '（空）'}`;
      }).join('，');
      await logChange(wsId, staff, `修改零件 ${p.name}：${what}`);
      toast('已保存零件');
      onClose();
    } catch (e) { toast(friendlyError(e), undefined, 'error'); setBusy(false); }
  };

  return (
    <Modal title={`修改零件 ${p.name}`} sub="改错了可以再改；每次修改都会写进变更记录。" onClose={onClose}>
      <div className="field"><label htmlFor="ep-n">零件名称 *</label><input id="ep-n" className="input" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></div>
      <div className="grid2">
        <div className="field"><label htmlFor="ep-c">编号（选填）</label><input id="ep-c" className="input" value={f.code} onChange={(e) => set('code', e.target.value)} /></div>
        <div className="field"><label htmlFor="ep-p">位置（选填）</label><input id="ep-p" className="input" value={f.position} onChange={(e) => set('position', e.target.value)} placeholder="例如：前左、后轮" /></div>
      </div>
      <div className="grid2">
        <div className="field"><label htmlFor="ep-q">数量 *</label><input id="ep-q" className="input num" type="number" inputMode="decimal" min={0} step="any" value={f.qty} onChange={(e) => set('qty', e.target.value)} /></div>
        <div className="field"><label htmlFor="ep-u">单位</label><input id="ep-u" className="input" value={f.unit} onChange={(e) => set('unit', e.target.value)} placeholder="例如：PC、SET、L" /></div>
      </div>
      <div className="field"><label htmlFor="ep-note">型号 / 序号 · 备注（选填）</label><input id="ep-note" className="input" value={f.note} onChange={(e) => set('note', e.target.value)} /></div>
      {err && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>{err}</span>}
      <div className="dlgfoot">
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy} onClick={save}>{busy ? '保存中…' : '保存'}</button>
      </div>
    </Modal>
  );
}
